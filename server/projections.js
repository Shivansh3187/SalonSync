const { DateTime } = require('luxon');
const { Audit, Metric, User, Mail, Notification, insert } = require('./db');
const { config } = require('./config');
const titles = {
  'user.registered': 'Welcome to SalonSync',
  'appointment.created': 'Booking confirmed',
  'appointment.cancelled': 'Visit cancelled',
  'appointment.rescheduled': 'Visit rescheduled',
  'appointment.started': 'Your visit has started',
  'appointment.completed': 'Visit complete',
  'payment.success': 'Payment received',
  'payment.failed': 'Payment unsuccessful',
  'review.created': 'Review received',
  'staff.updated': 'Schedule updated',
};
async function notify(s, userId, title, body) {
  const user = await User.findOne({ _id: userId, active: true }).session(s);
  if (!user) return;
  await insert(Notification, { user: userId, title, body }, s);
  if (!config.portfolio)
    await insert(Mail, { to: user.email, subject: title, body, next: new Date() }, s);
}
function visitText(d) {
  return [
    d.name,
    d.start
      ? DateTime.fromISO(d.start).setZone(config.zone).toFormat("dd LLL yyyy, h:mm a 'IST'")
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
async function project(group, event, s) {
  const d = event.data;
  if (group === 'audit') {
    await insert(
      Audit,
      {
        eventId: event.id,
        type: event.type,
        actor: event.actor,
        key: event.key,
        at: new Date(event.at),
      },
      s,
    );
  } else if (group === 'analytics') {
    const field = {
      'appointment.created': 'booked',
      'appointment.cancelled': 'cancelled',
      'appointment.completed': 'completed',
      'payment.success': 'revenue',
    }[event.type];
    if (field) {
      const day = DateTime.fromISO(event.at).setZone(config.zone).toISODate();
      await Metric.updateOne(
        { day, employee: d.employee, service: d.service },
        { $inc: { [field]: field === 'revenue' ? d.amount : 1 } },
        { upsert: true, session: s },
      );
    }
  } else if (group === 'notifications') {
    const title = titles[event.type];
    if (title)
      for (const id of new Set([d.customer, d.employee].filter(Boolean)))
        await notify(s, id, title, visitText(d) || title);
  } else throw new Error('Unknown consumer group');
}
module.exports = { project, notify, visitText };
