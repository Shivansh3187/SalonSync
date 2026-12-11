const { randomUUID } = require('node:crypto');
const { z } = require('zod');
const { Counter, Outbox, insert } = require('./db');
const { objectId } = require('./http');
const visit = z.strictObject({
  customer: objectId,
  employee: objectId,
  service: objectId,
  name: z.string().min(1),
  start: z.iso.datetime(),
});
const payment = visit.extend({ amount: z.number().int().positive() });
const staff = z.strictObject({ employee: objectId });
const payloads = {
  'user.registered': z.union([z.strictObject({ customer: objectId }), staff]),
  'appointment.created': visit,
  'appointment.cancelled': visit,
  'appointment.rescheduled': visit,
  'appointment.started': visit,
  'appointment.completed': visit,
  'payment.success': payment,
  'payment.failed': payment,
  'review.created': visit,
  'staff.updated': staff,
  'service.updated': z.strictObject({ name: z.string().min(1) }),
  'user.updated': z.strictObject({}),
};
const schema = z.discriminatedUnion(
  'type',
  Object.entries(payloads).map(([type, data]) =>
    z.strictObject({
      id: z.uuid(),
      version: z.literal(1),
      type: z.literal(type),
      key: objectId,
      actor: z.string().min(1),
      at: z.iso.datetime(),
      data,
    }),
  ),
);
const { project } = require('./projections');
const { config } = require('./config');
async function emit(session, type, key, actor, data, at = new Date()) {
  const event = schema.parse({
    id: randomUUID(),
    version: 1,
    type,
    key: String(key),
    actor: String(actor),
    at: at.toISOString(),
    data,
  });
  if (config.portfolio) {
    for (const group of ['audit', 'analytics', 'notifications'])
      await project(group, event, session);
    return event;
  }
  const counter = await Counter.findByIdAndUpdate(
    'outbox',
    { $inc: { value: 1 } },
    { upsert: true, new: true, session },
  );
  await insert(Outbox, { sequence: counter.value, event }, session);
  return event;
}
const bookingData = (a) => ({
  customer: String(a.customer),
  employee: String(a.employee),
  service: String(a.service),
  name: a.name,
  start: a.start.toISOString(),
});
module.exports = {
  emit,
  bookingData,
  schema,
  topic: 'salonsync.domain.v1',
  dead: 'salonsync.dead.v1',
};
