const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { randomBytes } = require('node:crypto');
const { DateTime } = require('luxon');
const request = require('supertest');

let repl, db, demo;
beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGO_URI = repl.getUri();
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  process.env.SALONSYNC_PORTFOLIO = '1';
  db = require('../server/db');
  demo = request(require('../api'));
});
afterAll(async () => {
  if (db) await db.mongoose.disconnect();
  if (repl) await repl.stop();
});
test('portfolio cold start, booking and cancellation update the dashboard without a worker', async () => {
  const base = '/api/v1';
  const [menu, staff] = await Promise.all([
    demo.get(base + '/services').expect(200),
    demo.get(base + '/employees').expect(200),
  ]);
  expect(menu.body.total).toBe(6);
  const service = menu.body.items[0]._id;
  const employee = staff.body.items[0].user._id;
  const date = DateTime.now().setZone('Asia/Kolkata').plus({ days: 1 }).toISODate();
  const available = await demo
    .get(base + '/availability')
    .query({ date, employee, service })
    .expect(200);
  const account = await demo
    .post(base + '/auth/register')
    .send({
      name: 'Portfolio Visitor',
      email: 'visitor@example.test',
      password: randomBytes(18).toString('hex'),
    })
    .expect(201);
  const auth = 'Bearer ' + account.body.accessToken;
  const booking = await demo
    .post(base + '/appointments')
    .set('Authorization', auth)
    .send({ employee, service, start: available.body.slots[0] })
    .expect(201);
  await demo
    .patch(base + '/appointments/' + booking.body._id)
    .set('Authorization', auth)
    .send({ action: 'cancel' })
    .expect(200);
  const inbox = await demo
    .get(base + '/notifications')
    .set('Authorization', auth)
    .expect(200);
  expect(inbox.body.items.map((item) => item.title)).toEqual(
    expect.arrayContaining(['Booking confirmed', 'Visit cancelled']),
  );
  expect(await db.Audit.countDocuments({ key: booking.body._id })).toBe(2);
  expect(await db.Metric.exists({ employee, service, booked: 1, cancelled: 1 })).toBeTruthy();
  expect(await db.Outbox.countDocuments()).toBe(0);
});
