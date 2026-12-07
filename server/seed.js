const bcrypt = require('bcryptjs');
const { DateTime } = require('luxon');
const { config, localSecret } = require('./config');
const {
  connect,
  mongoose,
  User,
  Employee,
  Service,
  Appointment,
  Payment,
  Review,
  tx,
  insert,
} = require('./db');
const { emit, bookingData } = require('./events');
const { log } = require('./http');
const menu = [
  [
    'Signature cut',
    'Hair',
    'A considered consultation, precision cut and soft finish.',
    60,
    145000,
  ],
  ['Blowout', 'Hair', 'A wash and tailored blow-dry for natural movement.', 45, 95000],
  ['Tonal gloss', 'Colour', 'A luminous refresh for shine, depth and tone.', 60, 240000],
  [
    'Dimensional colour',
    'Colour',
    'Hand-painted highlights and a personalised toner.',
    120,
    490000,
  ],
  ['Scalp ritual', 'Care', 'A restorative cleanse, scalp massage and treatment.', 45, 180000],
  ['Bond repair', 'Care', 'A strengthening treatment and gentle finish.', 30, 125000],
];
async function seed() {
  const secret = process.env.DEMO_PASSWORD || localSecret('demo-password');
  if (secret.length < 10) throw new Error('Demo password requires at least ten characters');
  const hash = await bcrypt.hash(secret, 12);
  return tx(async (s) => {
    if (await User.exists({ email: 'owner@salonsync.test' }).session(s)) return false;
    const services = [];
    for (const [name, category, description, duration, price] of menu)
      services.push(await insert(Service, { name, category, description, duration, price }, s));
    const users = [];
    for (const [name, email, role] of [
      ['Mira Shah', 'owner', 'admin'],
      ['Asha Rao', 'customer', 'customer'],
      ['Leena Das', 'employee', 'employee'],
      ['Dev Mehta', 'dev', 'employee'],
      ['Nila Sen', 'nila', 'employee'],
    ]) {
      users.push(await insert(User, { name, email: email + '@salonsync.test', role, hash }, s));
    }
    const specialties = ['Creative director', 'Colour specialist', 'Care specialist'];
    const bios = [
      'Precision shapes, soft texture and effortless movement.',
      'Dimensional colour and understated, sunlit tones.',
      'Restorative treatments and healthy, luminous finishes.',
    ];
    for (const [i, u] of users.slice(2).entries())
      await insert(
        Employee,
        {
          user: u.id,
          title: specialties[i],
          bio: bios[i],
          services: services.map((s) => s.id),
          days: [1, 2, 3, 4, 5, 6, 7],
          open: 540,
          close: 1140,
          daysOff: [],
        },
        s,
      );
    for (let i = 1; i <= 12; i++) {
      const svc = services[i % services.length],
        employee = users[2 + (i % 3)],
        customer = users[1];
      const start = DateTime.now()
        .setZone(config.zone)
        .minus({ days: i })
        .set({ hour: 11, minute: 0, second: 0, millisecond: 0 })
        .toJSDate();
      const a = await insert(
        Appointment,
        {
          customer: customer.id,
          employee: employee.id,
          service: svc.id,
          name: svc.name,
          price: svc.price,
          duration: svc.duration,
          start,
          end: new Date(+start + svc.duration * 60000),
          status: i % 5 === 0 ? 'cancelled' : 'completed',
          paymentStatus: i % 5 === 0 ? 'unpaid' : 'paid',
        },
        s,
      );
      const data = bookingData(a);
      // Backdate the event envelope for historical seed projections before the transaction commits.
      const record = async (type, d) => {
        const event = await emit(s, type, a.id, users[0].id, d);
        await require('./db').Outbox.updateOne(
          { 'event.id': event.id },
          { $set: { 'event.at': start.toISOString() } },
          { session: s },
        );
      };
      await record('appointment.created', data);
      await record('appointment.' + a.status, data);
      if (a.paymentStatus === 'paid') {
        await insert(
          Payment,
          {
            appointment: a.id,
            customer: customer.id,
            amount: a.price,
            provider: 'demo',
            order: 'seed_' + a.id,
            transaction: 'sim_' + a.id,
            status: 'paid',
          },
          s,
        );
        await record('payment.success', { ...data, amount: a.price });
      }
      if (i === 1) {
        await insert(
          Review,
          {
            appointment: a.id,
            customer: customer.id,
            employee: employee.id,
            name: a.name,
            rating: 5,
            comment: 'Loved the finish and the attention to detail.',
          },
          s,
        );
        await record('review.created', data);
      }
    }
    return true;
  });
}
if (require.main === module)
  connect()
    .then(seed)
    .then((created) => log('seed.ready', { created }))
    .then(() => mongoose.disconnect())
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
module.exports = { seed };
