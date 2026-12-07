const { randomUUID } = require('node:crypto');
const nodemailer = require('nodemailer');
const { DateTime } = require('luxon');
const {
  Outbox,
  Processed,
  Metric,
  Audit,
  User,
  Notification,
  Mail,
  Appointment,
  tx,
  insert,
} = require('./db');
const { schema, topic, dead } = require('./events');
const { config } = require('./config');
const { log } = require('./http');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function publishOne(producer) {
  // Claim only the earliest unpublished record. A failed head cannot be overtaken.
  const head = await Outbox.findOne({ published: null }).sort({ sequence: 1 }).lean();
  if (!head || head.leaseUntil > new Date()) return false;
  const lease = randomUUID();
  const row = await Outbox.findOneAndUpdate(
    {
      _id: head._id,
      published: null,
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: new Date() } }],
    },
    { $set: { lease, leaseUntil: new Date(Date.now() + 60000) }, $inc: { attempts: 1 } },
    { new: true },
  );
  if (!row) return false;
  try {
    await producer.send({
      topic,
      acks: -1,
      messages: [{ key: row.event.key, value: JSON.stringify(row.event) }],
    });
    await Outbox.updateOne(
      { _id: row.id, lease },
      { $set: { published: new Date() }, $unset: { lease: 1, leaseUntil: 1 } },
    );
  } catch (error) {
    await Outbox.updateOne(
      { _id: row.id, lease },
      {
        $set: {
          leaseUntil: new Date(Date.now() + Math.min(30000, 500 * 2 ** Math.min(6, row.attempts))),
        },
      },
    );
    throw error;
  }
  return true;
}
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
async function processEvent(group, raw) {
  const event = schema.parse(raw),
    d = event.data;
  try {
    return await tx(async (s) => {
      await insert(Processed, { group, eventId: event.id }, s);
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
      return true;
    });
  } catch (error) {
    if (error.code === 11000 && (await Processed.exists({ group, eventId: event.id })))
      return false;
    throw error;
  }
}
async function consume(group, message, producer, partition, heartbeat = async () => {}) {
  let error;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await processEvent(group, JSON.parse(message.value.toString()));
      return;
    } catch (e) {
      error = e;
      if (attempt < 3) {
        await heartbeat();
        await sleep(200 * 2 ** attempt);
      }
    }
  }
  await producer.send({
    topic: dead,
    acks: -1,
    messages: [
      {
        key: message.key,
        value: JSON.stringify({
          group,
          topic,
          partition,
          offset: message.offset,
          error: error.name,
          raw: message.value.toString(),
          at: new Date(),
        }),
      },
    ],
  });
  log('event.dead', { group, partition, offset: message.offset });
}
async function remindOne() {
  return tx(async (s) => {
    const a = await Appointment.findOneAndUpdate(
      { status: 'booked', start: { $gt: new Date() }, reminderAt: { $ne: null, $lte: new Date() } },
      { $set: { reminderAt: null } },
      { session: s, sort: { reminderAt: 1 } },
    );
    if (!a) return false;
    await notify(
      s,
      a.customer,
      'Upcoming appointment',
      visitText({ name: a.name, start: a.start.toISOString() }),
    );
    return true;
  });
}
const transport = nodemailer.createTransport(config.smtp || { jsonTransport: true });
async function deliverOne(sender = transport) {
  const lease = randomUUID();
  const mail = await Mail.findOneAndUpdate(
    { sent: null, next: { $lte: new Date() } },
    { $set: { lease, next: new Date(Date.now() + 120000) }, $inc: { attempts: 1 } },
    { sort: { next: 1 }, new: true },
  );
  if (!mail) return false;
  try {
    await sender.sendMail({
      from: config.sender,
      to: mail.to,
      subject: mail.subject,
      text: mail.body,
      messageId: '<' + mail.id + '@salonsync.local>',
    });
    await Mail.updateOne({ _id: mail.id, lease }, { $set: { sent: new Date() } });
    log(config.smtp ? 'email.sent' : 'email.local-preview', { id: mail.id });
  } catch (e) {
    await Mail.updateOne(
      { _id: mail.id, lease },
      {
        $set: {
          next: new Date(Date.now() + Math.min(3600000, 1000 * 2 ** Math.min(mail.attempts, 12))),
        },
      },
    );
    throw e;
  }
  return true;
}
module.exports = { publishOne, processEvent, consume, remindOne, deliverOne, sleep };
