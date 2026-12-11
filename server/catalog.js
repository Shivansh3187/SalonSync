const express = require('express');
const bcrypt = require('bcryptjs');
const {
  User,
  Service,
  Employee,
  Appointment,
  Payment,
  Notification,
  Review,
  Audit,
  Metric,
  Session,
  tx,
  insert,
} = require('./db');
const { auth, allow } = require('./auth');
const { z, name, email, password, objectId, date, ensure, list, search } = require('./http');
const { emit } = require('./events');
const { DateTime } = require('luxon');
const { config } = require('./config');
const router = express.Router(),
  admin = [auth, allow('admin')];
const minute = z.number().int().min(0).max(1440).multipleOf(15);
const hours = z
  .object({
    open: minute,
    close: minute,
    days: z.array(z.number().int().min(1).max(7)).max(7),
    daysOff: z.array(date).max(366),
  })
  .strict()
  .refine((v) => v.open < v.close, 'Closing time must follow opening time');
const service = z
  .object({
    name,
    category: z.enum(['Hair', 'Colour', 'Care']),
    description: z.string().trim().max(500),
    duration: z.number().int().min(15).max(480).multipleOf(15),
    price: z.number().int().min(1).max(10000000),
    active: z.boolean().default(true),
  })
  .strict();
router.get('/services', async (req, res) => {
  res.json(
    await list(
      Service,
      {
        active: true,
        name: search(req.query.q),
        ...(req.query.category ? { category: z.string().max(40).parse(req.query.category) } : {}),
      },
      req.query,
      { sort: { category: 1, name: 1 } },
    ),
  );
});
router.get('/employees', async (req, res) => {
  const ids = await User.find({
    role: 'employee',
    active: true,
    name: search(req.query.q),
  }).distinct('_id');
  const filter = { user: { $in: ids } };
  if (req.query.service) filter.services = objectId.parse(req.query.service);
  res.json(
    await list(Employee, filter, req.query, {
      populate: [
        { path: 'user', select: 'name' },
        { path: 'services', select: 'name active' },
      ],
      sort: { createdAt: 1 },
    }),
  );
});
router.get('/admin/services', ...admin, async (req, res) =>
  res.json(await list(Service, { name: search(req.query.q) }, req.query, { sort: { name: 1 } })),
);
async function saveService(req, res) {
  const fields = service.parse(req.body);
  res.status(req.params.id ? 200 : 201).json(
    await tx(async (s) => {
      const item = req.params.id
        ? await Service.findByIdAndUpdate(objectId.parse(req.params.id), fields, {
            new: true,
            session: s,
          })
        : await insert(Service, fields, s);
      ensure(item, 404, 'Service unavailable');
      await emit(s, 'service.updated', item.id, req.user.id, { name: item.name });
      return item;
    }),
  );
}
router.post('/admin/services', ...admin, saveService);
router.put('/admin/services/:id', ...admin, saveService);
router.get('/admin/users', ...admin, async (req, res) => {
  const filter = {
    name: search(req.query.q),
    role: z.enum(['customer', 'employee']).parse(req.query.role || 'customer'),
  };
  res.json(await list(User, filter, req.query, { sort: { name: 1 } }));
});
const staffFields = {
  title: name,
  bio: z.string().max(500),
  services: z.array(objectId).min(1).max(100),
};
async function checkServices(ids, s) {
  ensure(
    (await Service.countDocuments({ _id: { $in: ids } }).session(s)) === new Set(ids).size,
    422,
    'Unknown service',
  );
}
router.post('/admin/employees', ...admin, async (req, res) => {
  const data = z
    .object({ name, email, password, ...staffFields })
    .strict()
    .parse(req.body);
  const hash = await bcrypt.hash(data.password, 12);
  res.status(201).json(
    await tx(async (s) => {
      await checkServices(data.services, s);
      const u = await insert(
        User,
        { name: data.name, email: data.email, hash, role: 'employee' },
        s,
      );
      await insert(
        Employee,
        { ...data, user: u.id, days: [1, 2, 3, 4, 5, 6], open: 540, close: 1080, daysOff: [] },
        s,
      );
      await emit(s, 'user.registered', u.id, req.user.id, { employee: u.id });
      return { id: u.id };
    }),
  );
});
router.get('/admin/employees/:id', ...admin, async (req, res) => {
  const profile = await Employee.findOne({ user: objectId.parse(req.params.id) });
  ensure(profile, 404, 'Employee unavailable');
  res.json(profile);
});
router.put('/admin/employees/:id', ...admin, async (req, res) => {
  const data = z.object(staffFields).strict().parse(req.body);
  res.json(
    await tx(async (s) => {
      await checkServices(data.services, s);
      const doc = await Employee.findOneAndUpdate({ user: objectId.parse(req.params.id) }, data, {
        new: true,
        session: s,
      });
      ensure(doc, 404, 'Employee unavailable');
      await emit(s, 'staff.updated', doc.user, req.user.id, { employee: String(doc.user) });
      return doc;
    }),
  );
});
router.patch('/admin/users/:id', ...admin, async (req, res) => {
  const data = z
    .object({ name: name.optional(), active: z.boolean().optional() })
    .strict()
    .refine((o) => Object.keys(o).length)
    .parse(req.body);
  res.json(
    await tx(async (s) => {
      const u = await User.findOneAndUpdate(
        { _id: objectId.parse(req.params.id), role: { $ne: 'admin' } },
        data,
        { session: s, new: true },
      );
      ensure(u, 404, 'Account unavailable');
      if (data.active === false) {
        await Session.deleteMany({ user: u.id }, { session: s });
        await Employee.updateOne({ user: u.id }, { $inc: { revision: 1 } }, { session: s });
      }
      await emit(s, 'user.updated', u.id, req.user.id, {});
      return u;
    }),
  );
});
router.get('/hours', auth, allow('employee'), async (req, res) =>
  res.json(await Employee.findOne({ user: req.user.id })),
);
router.put('/hours', auth, allow('employee'), async (req, res) => {
  const fields = hours.parse(req.body);
  res.json(
    await tx(async (s) => {
      const p = await Employee.findOneAndUpdate({ user: req.user.id }, fields, {
        new: true,
        session: s,
      });
      const upcoming = await Appointment.find({
        employee: req.user.id,
        start: { $gt: new Date() },
        status: 'booked',
      }).session(s);
      for (const a of upcoming) {
        const t = DateTime.fromJSDate(a.start, { zone: config.zone }),
          m = t.hour * 60 + t.minute;
        ensure(
          fields.days.includes(t.weekday) &&
            !fields.daysOff.includes(t.toISODate()) &&
            m >= fields.open &&
            m + a.duration <= fields.close,
          409,
          'Reschedule existing visits before closing their hours',
        );
      }
      await emit(s, 'staff.updated', req.user.id, req.user.id, { employee: req.user.id });
      return p;
    }),
  );
});
router.get('/notifications', auth, async (req, res) => {
  if (require('./config').config.portfolio) await require('./processing').remindOne(req.user.id);
  res.json(await list(Notification, { user: req.user.id }, req.query));
});
router.patch('/notifications/:id', auth, async (req, res) => {
  const n = await Notification.findOneAndUpdate(
    { _id: objectId.parse(req.params.id), user: req.user.id },
    { read: true },
    { new: true },
  );
  ensure(n, 404, 'Notification unavailable');
  res.json(n);
});
router.get('/reviews', auth, async (req, res) => {
  const filter =
    req.user.role === 'admin'
      ? {}
      : { [req.user.role === 'employee' ? 'employee' : 'customer']: req.user.id };
  res.json(
    await list(Review, filter, req.query, { populate: [{ path: 'customer', select: 'name' }] }),
  );
});
router.get('/payments', auth, allow('customer', 'admin'), async (req, res) =>
  res.json(
    await list(Payment, req.user.role === 'admin' ? {} : { customer: req.user.id }, req.query, {
      populate: [{ path: 'appointment', select: 'name start' }],
    }),
  ),
);
router.get('/audit', ...admin, async (req, res) =>
  res.json(await list(Audit, { type: search(req.query.q) }, req.query, { sort: { at: -1 } })),
);
router.get('/analytics', auth, allow('employee', 'admin'), async (req, res) => {
  const period = z.enum(['day', 'week', 'month']).parse(req.query.period || 'week');
  const today = DateTime.now().setZone(config.zone);
  const since = today.minus({ days: { day: 0, week: 6, month: 29 }[period] }).toISODate();
  const match = {
    day: { $gte: since, $lte: today.toISODate() },
    ...(req.user.role === 'employee' ? { employee: req.user.id } : {}),
  };
  const sums = Object.fromEntries(
    ['booked', 'completed', 'cancelled', 'revenue'].map((k) => [k, { $sum: '$' + k }]),
  );
  const group = (field) => [{ $group: { _id: field, ...sums } }, { $sort: { booked: -1, _id: 1 } }];
  const [result] = await Metric.aggregate([
    { $match: match },
    {
      $facet: {
        days: [{ $group: { _id: '$day', ...sums } }, { $sort: { _id: 1 } }],
        services: group('$service'),
        employees: group('$employee'),
        total: group(null),
      },
    },
  ]);
  for (const [key, Model] of [
    ['services', Service],
    ['employees', User],
  ]) {
    const names = await Model.find({ _id: { $in: result[key].map((r) => r._id) } }).select('name');
    const labels = new Map(names.map((n) => [n.id, n.name]));
    result[key].forEach((row) => {
      row.name = labels.get(row._id) || 'Archived';
    });
  }
  res.json(result);
});
module.exports = { router };
