const { randomUUID } = require('node:crypto');
const nodemailer = require('nodemailer');
const { project, notify, visitText } = require('./projections');
const { Outbox, Processed, Mail, Appointment, tx, insert } = require('./db');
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
async function processEvent(group, raw) {
  const event = schema.parse(raw);
  try {
    return await tx(async (s) => {
      await insert(Processed, { group, eventId: event.id }, s);
      await project(group, event, s);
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
async function remindOne(customer) {
  return tx(async (s) => {
    const a = await Appointment.findOneAndUpdate(
      {
        ...(customer ? { customer } : {}),
        status: 'booked',
        start: { $gt: new Date() },
        reminderAt: { $ne: null, $lte: new Date() },
      },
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
