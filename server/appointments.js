const express = require('express');
const { DateTime } = require('luxon');
const { User, Employee, Service, Appointment, Slot, Review, tx, insert } = require('./db');
const { auth, allow } = require('./auth');
const { z, objectId, date, ensure, list } = require('./http');
const { emit, bookingData } = require('./events');
const { config } = require('./config');
const zone = config.zone;
const router = express.Router();
const instant = z.iso.datetime({ offset: true }).transform((s) => new Date(s));
const booking = z.object({ employee: objectId, service: objectId, start: instant }).strict();
const quantum = 15 * 60000;
function validStart(profile, start, duration, now = Date.now()) {
  const local = DateTime.fromJSDate(start, { zone });
  const minute = local.hour * 60 + local.minute;
  return (
    start.getTime() > now &&
    start.getTime() <= now + 180 * 86400000 &&
    start.getTime() % quantum === 0 &&
    profile.days.includes(local.weekday) &&
    !profile.daysOff.includes(local.toISODate()) &&
    minute >= profile.open &&
    minute + duration <= profile.close
  );
}
async function staffProfile(employee, service, session, lock = false) {
  const filter = { user: employee, services: service };
  const profile = lock
    ? await Employee.findOneAndUpdate(filter, { $inc: { revision: 1 } }, { session, new: true })
    : await Employee.findOne(filter).session(session);
  ensure(
    profile &&
      (await User.exists({ _id: employee, active: true, role: 'employee' }).session(session)),
    404,
    'Specialist unavailable for this service',
  );
  return profile;
}
router.get('/availability', async (req, res) => {
  const q = z.object({ employee: objectId, service: objectId, date }).parse(req.query);
  const service = await Service.findOne({ _id: q.service, active: true });
  ensure(service, 404, 'Service unavailable');
  const profile = await staffProfile(q.employee, q.service, null);
  const day = DateTime.fromISO(q.date, { zone }).startOf('day');
  const occupied = new Set(
    (
      await Slot.find({
        employee: q.employee,
        time: { $gte: day.toJSDate(), $lt: day.plus({ days: 1 }).toJSDate() },
      })
    ).map((s) => +s.time),
  );
  const slots = [];
  for (let minute = profile.open; minute + service.duration <= profile.close; minute += 15) {
    const start = day.plus({ minutes: minute }).toJSDate();
    if (
      validStart(profile, start, service.duration) &&
      !Array.from({ length: service.duration / 15 }, (_, i) =>
        occupied.has(+start + i * quantum),
      ).some(Boolean)
    )
      slots.push(start.toISOString());
  }
  res.json({ date: q.date, timezone: zone, slots });
});
const population = [
  { path: 'customer', select: 'name' },
  { path: 'employee', select: 'name' },
];
router.get('/appointments', auth, async (req, res) => {
  const { user, query } = req;
  const filter =
    user.role === 'admin' ? {} : { [user.role === 'customer' ? 'customer' : 'employee']: user.id };
  if (query.status)
    filter.status = z.enum(['booked', 'in_progress', 'completed', 'cancelled']).parse(query.status);
  if (query.date) {
    const day = DateTime.fromISO(date.parse(query.date), { zone });
    filter.start = { $gte: day.toJSDate(), $lt: day.plus({ days: 1 }).toJSDate() };
  } else if (query.upcoming === 'true') filter.start = { $gte: new Date() };
  res.json(
    await list(Appointment, filter, query, {
      sort: { start: query.upcoming === 'true' || query.date ? 1 : -1 },
      populate: population,
    }),
  );
});
async function reserve(a, session) {
  const rows = Array.from({ length: a.duration / 15 }, (_, i) => ({
    employee: a.employee,
    appointment: a._id,
    time: new Date(+a.start + i * quantum),
  }));
  await Slot.insertMany(rows, { session, ordered: true });
}
function reminder(start) {
  return new Date(Math.max(Date.now(), +start - 86400000));
}
async function book(customer, input, actor = customer) {
  return tx(async (s) => {
    const service = await Service.findOne({ _id: input.service, active: true }).session(s);
    ensure(service, 404, 'Service unavailable');
    const profile = await staffProfile(input.employee, input.service, s, true);
    ensure(
      validStart(profile, input.start, service.duration),
      422,
      'Choose an available future time',
    );
    const a = await insert(
      Appointment,
      {
        ...input,
        customer,
        name: service.name,
        duration: service.duration,
        price: service.price,
        end: new Date(+input.start + service.duration * 60000),
        reminderAt: reminder(input.start),
      },
      s,
    );
    await reserve(a, s);
    await emit(s, 'appointment.created', a.id, actor, bookingData(a));
    return a;
  });
}
router.post('/appointments', auth, allow('customer', 'admin'), async (req, res) => {
  const { customer, ...fields } = req.body;
  const owner = req.user.role === 'admin' ? objectId.parse(customer) : req.user.id;
  if (owner !== req.user.id)
    ensure(
      await User.exists({ _id: owner, role: 'customer', active: true }),
      404,
      'Customer unavailable',
    );
  res.status(201).json(await book(owner, booking.parse(fields), req.user.id));
});
router.patch('/appointments/:id', auth, async (req, res) => {
  const input = z
    .discriminatedUnion('action', [
      z.object({ action: z.literal('reschedule'), start: instant }).strict(),
      ...['cancel', 'start', 'complete'].map((action) =>
        z.object({ action: z.literal(action) }).strict(),
      ),
    ])
    .parse(req.body);
  const a = await tx(async (s) => {
    const a = await Appointment.findById(objectId.parse(req.params.id)).session(s);
    ensure(a, 404, 'Appointment unavailable');
    const admin = req.user.role === 'admin',
      customer = req.user.id === String(a.customer),
      staff = req.user.id === String(a.employee);
    ensure(
      admin || (['start', 'complete'].includes(input.action) ? staff : customer || staff),
      403,
      'Access denied',
    );
    ensure(
      a.status === 'booked' || (a.status === 'in_progress' && input.action === 'complete'),
      409,
      'Appointment status has changed',
    );
    let type;
    if (input.action === 'reschedule') {
      ensure(+a.start > Date.now(), 409, 'This visit has already started');
      const profile = await staffProfile(a.employee, a.service, s, true);
      ensure(validStart(profile, input.start, a.duration), 422, 'Choose an available future time');
      await Slot.deleteMany({ appointment: a._id }, { session: s });
      a.start = input.start;
      a.end = new Date(+a.start + a.duration * 60000);
      a.reminderAt = reminder(a.start);
      await reserve(a, s);
      type = 'rescheduled';
    } else if (input.action === 'cancel') {
      a.status = 'cancelled';
      a.reminderAt = null;
      await Slot.deleteMany({ appointment: a._id }, { session: s });
      type = 'cancelled';
    } else {
      ensure(+a.start <= Date.now(), 409, 'This visit has not started yet');
      a.status = input.action === 'start' ? 'in_progress' : 'completed';
      a.reminderAt = null;
      type = input.action === 'start' ? 'started' : 'completed';
    }
    await a.save({ session: s });
    await emit(s, 'appointment.' + type, a.id, req.user.id, bookingData(a));
    return a;
  });
  res.json(a);
});
router.post('/reviews', auth, allow('customer'), async (req, res) => {
  const data = z
    .object({
      appointment: objectId,
      rating: z.number().int().min(1).max(5),
      comment: z.string().trim().min(2).max(1000),
    })
    .strict()
    .parse(req.body);
  res.status(201).json(
    await tx(async (s) => {
      const a = await Appointment.findOne({
        _id: data.appointment,
        customer: req.user.id,
        status: 'completed',
      }).session(s);
      ensure(a, 403, 'A completed visit is required');
      const review = await insert(
        Review,
        { ...data, employee: a.employee, customer: req.user.id, name: a.name },
        s,
      );
      await emit(s, 'review.created', a.id, req.user.id, bookingData(a));
      return review;
    }),
  );
});
module.exports = { router, book, validStart };
