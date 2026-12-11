const mongoose = require('mongoose');
const { config } = require('./config');
const { Schema } = mongoose;
const id = Schema.Types.ObjectId;
const ref = (name) => ({ type: id, ref: name, required: true });
const required = { type: String, required: true };
function model(name, fields, indexes = []) {
  const schema = new Schema(fields, { timestamps: true, versionKey: false });
  for (const [keys, options] of indexes) schema.index(keys, options);
  return mongoose.model(name, schema);
}
const User = model('User', {
  name: required,
  email: { ...required, unique: true },
  hash: { ...required, select: false },
  role: { type: String, enum: ['admin', 'customer', 'employee'], required: true },
  phone: String,
  active: { type: Boolean, default: true },
});
const Employee = model('Employee', {
  user: { ...ref('User'), unique: true },
  title: required,
  bio: String,
  services: [ref('Service')],
  days: [Number],
  open: Number,
  close: Number,
  daysOff: [String],
  revision: { type: Number, default: 0 },
});
const Service = model('Service', {
  name: { ...required, unique: true },
  category: required,
  description: String,
  duration: Number,
  price: Number,
  active: { type: Boolean, default: true },
});
const Appointment = model(
  'Appointment',
  {
    customer: ref('User'),
    employee: ref('User'),
    service: ref('Service'),
    name: required,
    start: Date,
    end: Date,
    price: Number,
    duration: Number,
    status: {
      type: String,
      enum: ['booked', 'in_progress', 'completed', 'cancelled'],
      default: 'booked',
    },
    paymentStatus: { type: String, default: 'unpaid' },
    reminderAt: Date,
  },
  [[{ employee: 1, start: 1 }], [{ customer: 1, start: -1 }], [{ reminderAt: 1 }]],
);
const Slot = model('Slot', { employee: ref('User'), appointment: ref('Appointment'), time: Date }, [
  [{ employee: 1, time: 1 }, { unique: true }],
  [{ appointment: 1 }],
]);
const Payment = model(
  'Payment',
  {
    appointment: { ...ref('Appointment'), unique: true },
    customer: ref('User'),
    amount: Number,
    provider: required,
    order: String,
    transaction: String,
    status: { type: String, default: 'pending' },
  },
  [[{ order: 1 }, { unique: true, sparse: true }]],
);
const Review = model('Review', {
  appointment: { ...ref('Appointment'), unique: true },
  customer: ref('User'),
  employee: ref('User'),
  name: String,
  rating: Number,
  comment: String,
});
const Session = model('Session', { user: ref('User'), digest: required, expires: Date }, [
  [{ expires: 1 }, { expireAfterSeconds: 0 }],
]);
const Counter = model('Counter', { _id: String, value: Number });
const Outbox = model(
  'Outbox',
  {
    sequence: { type: Number, unique: true },
    event: Schema.Types.Mixed,
    published: Date,
    leaseUntil: Date,
    lease: String,
    attempts: { type: Number, default: 0 },
  },
  [[{ published: 1, sequence: 1 }]],
);
const Processed = model('Processed', { group: String, eventId: String }, [
  [{ group: 1, eventId: 1 }, { unique: true }],
]);
const Notification = model(
  'Notification',
  { user: ref('User'), title: String, body: String, read: { type: Boolean, default: false } },
  [[{ user: 1, createdAt: -1 }]],
);
const Mail = model(
  'Mail',
  {
    to: String,
    subject: String,
    body: String,
    next: Date,
    attempts: { type: Number, default: 0 },
    sent: Date,
    lease: String,
  },
  [[{ sent: 1, next: 1 }]],
);
const Metric = model(
  'Metric',
  {
    day: String,
    employee: String,
    service: String,
    booked: { type: Number, default: 0 },
    completed: { type: Number, default: 0 },
    cancelled: { type: Number, default: 0 },
    revenue: { type: Number, default: 0 },
  },
  [[{ day: 1, employee: 1, service: 1 }, { unique: true }]],
);
const Audit = model(
  'Audit',
  { eventId: { ...required, unique: true }, type: String, actor: String, key: String, at: Date },
  [[{ at: -1 }]],
);
const db = {
  User,
  Employee,
  Service,
  Appointment,
  Slot,
  Payment,
  Review,
  Session,
  Outbox,
  Processed,
  Notification,
  Mail,
  Metric,
  Audit,
  Counter,
};
async function connect(uri = config.mongo) {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    ...(config.portfolio && { dbName: 'salonsync_portfolio', maxPoolSize: 5 }),
  });
  await Promise.all(Object.values(db).map((m) => m.init()));
}
const tx = (fn) =>
  mongoose.connection.transaction(fn, {
    readPreference: 'primary',
    writeConcern: { w: 'majority' },
  });
const insert = async (Model, data, session) => (await Model.create([data], { session }))[0];
module.exports = { ...db, mongoose, connect, tx, insert };
