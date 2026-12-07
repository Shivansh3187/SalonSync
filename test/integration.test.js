const request = require('supertest');
const { randomBytes, createHmac } = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { DateTime } = require('luxon');
const {
  connect,
  mongoose,
  User,
  Employee,
  Service,
  Appointment,
  Slot,
  Outbox,
  Metric,
  Audit,
  Notification,
  Mail,
  Payment,
  tx,
  insert,
} = require('../server/db');
const { createApp } = require('../server/app');
const { emit } = require('../server/events');
const {
  publishOne,
  consume,
  processEvent,
  deliverOne,
  remindOne,
} = require('../server/processing');
const { config } = require('../server/config');
const app = createApp(),
  base = '/api/v1',
  pass = randomBytes(15).toString('hex');
let repl, customer, other, employee, admin, svc, staff, bookingId, order, token, cookie;
const day = DateTime.now().setZone(config.zone).plus({ days: 2 }).startOf('day');
const at = (h, m = 0) => day.set({ hour: h, minute: m }).toUTC().toISO();
function send(method, path, bearer) {
  const client = request(app);
  return client[method](base + path).set('Authorization', 'Bearer ' + bearer);
}
async function login(email) {
  const r = await request(app)
    .post(base + '/auth/login')
    .send({ email, password: pass })
    .expect(200);
  return r.body.accessToken;
}
beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({
    replSet: {
      count: 1,
      storageEngine: 'wiredTiger',
      configSettings: { electionTimeoutMillis: 10000 },
    },
  });
  await connect(repl.getUri('integration'));
  const hash = await bcrypt.hash(pass, 4);
  [other, staff, admin] = await User.create(
    ['customer', 'employee', 'admin'].map((role) => ({
      name: role + ' Test',
      role,
      email: role + '@tests.local',
      hash,
    })),
  );
  svc = await Service.create({
    name: 'Cut',
    category: 'Hair',
    duration: 60,
    price: 150000,
    active: true,
  });
  await Employee.create({
    user: staff.id,
    title: 'Stylist',
    services: [svc.id],
    days: [1, 2, 3, 4, 5, 6, 7],
    open: 540,
    close: 1080,
    daysOff: [],
  });
  employee = await login(staff.email);
  admin = await login(admin.email);
});
afterAll(async () => {
  await mongoose.disconnect();
  if (repl) await repl.stop();
});
test('registration issues an httpOnly, strict cookie and atomically records welcome event', async () => {
  const r = await request(app)
    .post(base + '/auth/register')
    .send({ name: 'New Customer', email: 'hello@tests.local', password: pass })
    .expect(201);
  customer = r.body.user;
  token = r.body.accessToken;
  cookie = r.headers['set-cookie'][0].split(';')[0];
  expect(r.headers['set-cookie'][0]).toMatch(/HttpOnly/);
  expect(r.headers['set-cookie'][0]).toMatch(/SameSite=Strict/);
  expect(
    await Outbox.exists({ 'event.type': 'user.registered', 'event.key': customer.id }),
  ).toBeTruthy();
});
test('refresh rotation rejects reuse and cross-origin refresh', async () => {
  await request(app)
    .post(base + '/auth/refresh')
    .set('Cookie', cookie)
    .set('Origin', 'https://different.test')
    .send({})
    .expect(403);
  await request(app)
    .post(base + '/auth/refresh')
    .set('Cookie', cookie)
    .send({})
    .expect(200);
  await request(app)
    .post(base + '/auth/refresh')
    .set('Cookie', cookie)
    .send({})
    .expect(401);
});
test('invalid password, expired access, missing access, privileged input and role boundaries', async () => {
  await request(app)
    .post(base + '/auth/login')
    .send({ email: other.email, password: 'incorrect' })
    .expect(401);
  const expired = jwt.sign({ kind: 'access' }, config.secret, {
    subject: other.id,
    issuer: 'salonsync',
    expiresIn: -1,
  });
  await send('get', '/appointments', expired).expect(401);
  await request(app)
    .get(base + '/appointments')
    .expect(401);
  await send('get', '/audit', token).expect(403);
  await request(app)
    .post(base + '/auth/register')
    .send({ name: 'Role Test', email: 'role@tests.local', password: pass, role: 'admin' })
    .expect(422);
});
test('two overlapping concurrent requests with different starts and durations yield one reservation', async () => {
  const short = await Service.create({
    name: 'Finish',
    category: 'Hair',
    duration: 30,
    price: 55000,
  });
  await Employee.updateOne({ user: staff.id }, { $push: { services: short.id } });
  const responses = await Promise.all(
    [
      [svc.id, at(10)],
      [short.id, at(10, 15)],
    ].map(([service, start]) =>
      send('post', '/appointments', token).send({ employee: staff.id, service, start }),
    ),
  );
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  const a = responses.find((r) => r.status === 201).body;
  bookingId = a._id;
  expect(await Slot.countDocuments({ appointment: a._id })).toBe(a.duration / 15);
  expect(await Outbox.countDocuments({ 'event.type': 'appointment.created' })).toBe(1);
});
test('availability excludes occupied time and hourly validation rejects invalid times', async () => {
  const r = await request(app)
    .get(base + '/availability')
    .query({ date: day.toISODate(), service: svc.id, employee: staff.id })
    .expect(200);
  expect(r.body.slots).not.toContain(at(10));
  expect(r.body.slots).toContain(at(12));
  for (const start of [at(6), at(9, 1), new Date(Date.now() - 86400000).toISOString()])
    await send('post', '/appointments', token)
      .send({ service: svc.id, employee: staff.id, start })
      .expect(422);
});
test('ownership checks and atomic rescheduling preserve both bookings when destination is occupied', async () => {
  const stranger = await login(other.email);
  await send('patch', '/appointments/' + bookingId, stranger)
    .send({ action: 'cancel' })
    .expect(403);
  const second = await send('post', '/appointments', stranger)
    .send({ service: svc.id, employee: staff.id, start: at(13) })
    .expect(201);
  const before = await Appointment.findById(bookingId);
  await send('patch', '/appointments/' + bookingId, token)
    .send({ action: 'reschedule', start: at(13, 15) })
    .expect(409);
  expect(+(await Appointment.findById(bookingId)).start).toBe(+before.start);
  expect(await Slot.countDocuments({ appointment: bookingId })).toBe(before.duration / 15);
  await send('patch', '/appointments/' + bookingId, token)
    .send({ action: 'reschedule', start: at(12) })
    .expect(200);
  await send('patch', '/appointments/' + second.body._id, stranger)
    .send({ action: 'cancel' })
    .expect(200);
  expect(await Slot.countDocuments({ appointment: second.body._id })).toBe(0);
});
test('working hours cannot close existing reservations and customers cannot set staff status', async () => {
  await send('put', '/hours', employee)
    .send({ open: 540, close: 600, days: [1], daysOff: [] })
    .expect(409);
  await send('patch', '/appointments/' + bookingId, token)
    .send({ action: 'complete' })
    .expect(403);
  await send('patch', '/appointments/' + bookingId, employee)
    .send({ action: 'complete' })
    .expect(409);
});
test('server-priced demo payments survive failure and duplicate success', async () => {
  const r = await send('post', '/payments/order', token)
    .send({ appointment: bookingId, amount: 1 })
    .expect(200);
  order = r.body.order;
  expect(r.body.amount).toBe((await Appointment.findById(bookingId)).price);
  const second = await send('post', '/payments/order', token)
    .send({ appointment: bookingId })
    .expect(200);
  expect(second.body.order).toBe(order);
  await send('post', '/payments/demo', token).send({ order, success: false }).expect(200);
  expect((await Appointment.findById(bookingId)).paymentStatus).toBe('failed');
  await Promise.all(
    [true, true].map((success) =>
      send('post', '/payments/demo', token).send({ order, success }).expect(200),
    ),
  );
  expect(
    await Outbox.countDocuments({ 'event.type': 'payment.success', 'event.key': bookingId }),
  ).toBe(1);
  expect((await Appointment.findById(bookingId)).paymentStatus).toBe('paid');
});
test('raw signed webhook validates amount, rejects invalid signatures and deduplicates capture', async () => {
  const original = config.provider;
  config.provider = 'razorpay';
  config.webhookSecret = randomBytes(32).toString('hex');
  try {
    const a = await Appointment.create({
      name: 'Webhook visit',
      customer: customer.id,
      employee: staff.id,
      service: svc.id,
      start: new Date(),
      price: 25000,
    });
    const p = await Payment.create({
      appointment: a.id,
      customer: customer.id,
      provider: 'razorpay',
      amount: 25000,
      order: 'order_test',
    });
    const post = async (amount, valid = true) => {
      const body = JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: { entity: { order_id: p.order, id: 'pay_test', amount, currency: 'INR' } },
        },
      });
      return request(app)
        .post(base + '/payments/webhook')
        .set('Content-Type', 'application/json')
        .set(
          'x-razorpay-signature',
          valid ? createHmac('sha256', config.webhookSecret).update(body).digest('hex') : 'bad',
        )
        .send(body);
    };
    expect((await post(25000, false)).status).toBe(400);
    expect((await post(1)).status).toBe(422);
    expect((await post(25000)).status).toBe(204);
    expect((await post(25000)).status).toBe(204);
    expect(
      await Outbox.countDocuments({ 'event.type': 'payment.success', 'event.key': a.id }),
    ).toBe(1);
  } finally {
    config.provider = original;
    config.webhookSecret = undefined;
  }
});
test('failure rolls back business data and its outbox record together', async () => {
  const before = await Outbox.countDocuments();
  await expect(
    tx(async (s) => {
      const a = await insert(Service, { name: 'Rollback', category: 'Care' }, s);
      await emit(s, 'service.updated', a.id, customer.id, { name: a.name });
      throw new Error('abort');
    }),
  ).rejects.toThrow('abort');
  expect(await Outbox.countDocuments()).toBe(before);
  expect(await Service.exists({ name: 'Rollback' })).toBeNull();
});
test('broker outage preserves the head; successful retry publishes the original key and payload', async () => {
  const failed = { send: jest.fn().mockRejectedValue(new Error('offline')) };
  await expect(publishOne(failed)).rejects.toThrow('offline');
  expect(await publishOne(failed)).toBe(false);
  const head = await Outbox.findOne({ published: null }).sort({ sequence: 1 });
  await Outbox.updateOne({ _id: head.id }, { $set: { leaseUntil: new Date(0) } });
  const producer = { send: jest.fn().mockResolvedValue([]) };
  expect(await publishOne(producer)).toBe(true);
  expect(producer.send.mock.calls[0][0].messages[0].key).toBe(head.event.key);
  expect((await Outbox.findById(head.id)).published).toBeTruthy();
});
test('each consumer group processes a duplicate event once, including concurrent delivery', async () => {
  const { event } = await Outbox.findOne({ 'event.type': 'appointment.created' });
  for (const group of ['analytics', 'notifications', 'audit']) {
    const result = await Promise.all([processEvent(group, event), processEvent(group, event)]);
    expect(result.sort()).toEqual([false, true]);
  }
  expect((await Metric.findOne()).booked).toBe(1);
  expect(await Audit.countDocuments({ eventId: event.id })).toBe(1);
  expect(await Notification.countDocuments({ user: customer.id, title: 'Booking confirmed' })).toBe(
    1,
  );
});
test('notification delivery retries SMTP failures and reminders persist exactly once in MongoDB', async () => {
  const m = await Mail.findOne();
  await Mail.updateMany({}, { $set: { next: new Date(Date.now() + 60000) } });
  await Mail.updateOne({ _id: m.id }, { $set: { next: new Date(0) } });
  await expect(
    deliverOne({
      sendMail: async () => {
        throw new Error('smtp down');
      },
    }),
  ).rejects.toThrow('smtp down');
  expect((await Mail.findById(m.id)).sent).toBeFalsy();
  await Mail.updateOne({ _id: m.id }, { $set: { next: new Date(0) } });
  expect(await deliverOne({ sendMail: async () => true })).toBe(true);
  await Appointment.updateOne({ _id: bookingId }, { $set: { reminderAt: new Date(0) } });
  expect(await remindOne()).toBe(true);
  expect(await remindOne()).toBe(false);
});
test('invalid event goes to dead-letter topic after retries; failed DLQ publication propagates', async () => {
  const m = { key: Buffer.from('x'), value: Buffer.from('{}'), offset: '2' },
    producer = { send: jest.fn().mockResolvedValue([]) };
  await consume('audit', m, producer, 0);
  expect(producer.send.mock.calls[0][0].topic).toBe('salonsync.dead.v1');
  await expect(
    consume(
      'audit',
      m,
      {
        send: async () => {
          throw new Error('broker down');
        },
      },
      0,
    ),
  ).rejects.toThrow('broker down');
});
test('employee completion unlocks one review and employee analytics stay scoped', async () => {
  const a = await Appointment.findById(bookingId);
  a.start = new Date(Date.now() - 7200000);
  a.end = new Date(Date.now() - 3600000);
  await a.save();
  await send('patch', '/appointments/' + a.id, employee)
    .send({ action: 'start' })
    .expect(200);
  await send('patch', '/appointments/' + a.id, employee)
    .send({ action: 'complete' })
    .expect(200);
  const body = { appointment: a.id, rating: 5, comment: 'Excellent finish' };
  await send('post', '/reviews', token).send(body).expect(201);
  await send('post', '/reviews', token).send(body).expect(409);
  const result = await send('get', '/analytics', employee).expect(200);
  expect(result.body.employees.every((e) => e._id === staff.id)).toBe(true);
  await send('get', '/admin/users', admin).expect(200);
});
test('readiness reports lost database connectivity', async () => {
  const ping = jest
    .spyOn(mongoose.mongo.Admin.prototype, 'ping')
    .mockRejectedValue(new Error('db down'));
  try {
    await request(app).get('/health/ready').expect(503);
  } finally {
    ping.mockRestore();
  }
});

test('owner creates staff, assigns services, books for a customer and deactivates the account', async () => {
  const fields = {
    name: 'New Stylist',
    email: 'new.staff@tests.local',
    password: pass,
    title: 'Stylist',
    bio: 'Colour and finish',
    services: [svc.id],
  };
  const created = await send('post', '/admin/employees', admin).send(fields).expect(201);
  const id = created.body.id;
  const access = await login(fields.email);
  await send('get', '/admin/employees/' + id, admin).expect(200);
  await send('put', '/admin/employees/' + id, admin)
    .send({ title: 'Senior stylist', bio: fields.bio, services: [svc.id] })
    .expect(200);
  await send('put', '/hours', access)
    .send({ days: [1, 2, 3, 4, 5, 6, 7], open: 540, close: 1080, daysOff: [] })
    .expect(200);
  const visit = await send('post', '/appointments', admin)
    .send({ customer: other.id, employee: id, service: svc.id, start: at(15) })
    .expect(201);
  expect(visit.body.customer).toBe(other.id);
  await send('patch', '/admin/users/' + id, admin)
    .send({ active: false })
    .expect(200);
  await send('get', '/hours', access).expect(401);
  const catalogue = await request(app)
    .get(base + '/employees')
    .expect(200);
  expect(catalogue.body.items.some((p) => p.user._id === id)).toBe(false);
});

test('archiving and repricing a service preserve the confirmed price and hide it from the public menu', async () => {
  const fields = {
    name: 'Trial treatment',
    category: 'Care',
    description: 'Trial booking',
    duration: 30,
    price: 30000,
    active: true,
  };
  const service = (await send('post', '/admin/services', admin).send(fields).expect(201)).body;
  await Employee.updateOne({ user: staff.id }, { $push: { services: service._id } });
  const visit = (
    await send('post', '/appointments', token)
      .send({ employee: staff.id, service: service._id, start: at(16) })
      .expect(201)
  ).body;
  await send('put', '/admin/services/' + service._id, admin)
    .send({ ...fields, price: 60000, active: false })
    .expect(200);
  const order = (
    await send('post', '/payments/order', token).send({ appointment: visit._id }).expect(200)
  ).body;
  expect(order.amount).toBe(30000);
  const publicMenu = await request(app)
    .get(base + '/services?q=Trial')
    .expect(200);
  expect(publicMenu.body.total).toBe(0);
});
