const express = require('express');
const { createHmac, timingSafeEqual, randomUUID } = require('node:crypto');
const { Appointment, Payment, tx, insert } = require('./db');
const { config } = require('./config');
const { auth, allow } = require('./auth');
const { z, ensure, objectId } = require('./http');
const { emit, bookingData } = require('./events');
const router = express.Router();
function signature(body, secret, supplied) {
  if (!secret || typeof supplied !== 'string' || !/^[a-f0-9]{64}$/i.test(supplied)) return false;
  return timingSafeEqual(
    createHmac('sha256', secret).update(body).digest(),
    Buffer.from(supplied, 'hex'),
  );
}
async function gateway(path, body) {
  const response = await fetch('https://api.razorpay.com/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization:
        'Basic ' + Buffer.from(config.keyId + ':' + config.keySecret).toString('base64'),
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  ensure(response.ok, 502, 'Payment gateway unavailable');
  return response.json();
}
router.post('/payments/order', auth, allow('customer'), async (req, res) => {
  const appointment = objectId.parse(req.body.appointment);
  const a = await Appointment.findOne({
    _id: appointment,
    customer: req.user.id,
    status: { $ne: 'cancelled' },
  });
  ensure(a, 404, 'Visit unavailable');
  ensure(a.paymentStatus !== 'paid', 409, 'Visit already paid');
  let p = await Payment.findOne({ appointment });
  if (!p) {
    const order =
      config.provider === 'demo'
        ? 'demo_' + randomUUID()
        : (await gateway('orders', { amount: a.price, currency: 'INR', receipt: a.id })).id;
    try {
      p = await tx(async (s) => {
        const current = await Appointment.findOneAndUpdate(
          { _id: a.id, status: { $ne: 'cancelled' }, paymentStatus: { $ne: 'paid' } },
          { $set: { paymentStatus: 'pending' } },
          { new: true, session: s },
        );
        ensure(current, 409, 'Visit unavailable');
        return insert(
          Payment,
          { appointment, customer: req.user.id, amount: a.price, provider: config.provider, order },
          s,
        );
      });
    } catch (e) {
      if (e.code !== 11000) throw e;
      p = await Payment.findOne({ appointment });
    }
  }
  res.json({
    id: p.id,
    order: p.order,
    amount: p.amount,
    provider: p.provider,
    key: p.provider === 'razorpay' ? config.keyId : undefined,
    currency: 'INR',
    status: p.status,
  });
});
async function settle(order, success, transaction, actor, amount, provider) {
  return tx(async (s) => {
    const p = await Payment.findOne({ order, provider }).session(s);
    ensure(p, 404, 'Order unavailable');
    ensure(p.amount === amount, 422, 'Payment amount mismatch');
    if (p.status === 'paid' || (!success && p.status === 'failed')) return p;
    const a = await Appointment.findById(p.appointment).session(s);
    if (provider === 'demo') ensure(a.status !== 'cancelled', 409, 'Visit cancelled');
    p.status = success ? 'paid' : 'failed';
    p.transaction = transaction;
    a.paymentStatus = p.status;
    await p.save({ session: s });
    await a.save({ session: s });
    await emit(s, success ? 'payment.success' : 'payment.failed', a.id, actor, {
      ...bookingData(a),
      amount: p.amount,
    });
    return p;
  });
}
router.post('/payments/demo', auth, allow('customer'), async (req, res) => {
  ensure(config.provider === 'demo', 404, 'Local simulator disabled');
  const data = z
    .object({ order: z.string().max(100), success: z.boolean() })
    .strict()
    .parse(req.body);
  const p = await Payment.findOne({ order: data.order, customer: req.user.id, provider: 'demo' });
  ensure(p, 404, 'Order unavailable');
  res.json(
    await settle(p.order, data.success, 'sim_' + randomUUID(), req.user.id, p.amount, 'demo'),
  );
});
router.post('/payments/verify', auth, allow('customer'), async (req, res) => {
  ensure(config.provider === 'razorpay', 404, 'Gateway disabled');
  const data = z
    .object({
      order: z.string().max(100),
      payment: z.string().regex(/^pay_[a-zA-Z0-9]+$/),
      signature: z.string(),
    })
    .parse(req.body);
  const p = await Payment.findOne({
    order: data.order,
    customer: req.user.id,
    provider: 'razorpay',
  });
  ensure(p, 404, 'Order unavailable');
  ensure(
    signature(p.order + '|' + data.payment, config.keySecret, data.signature),
    400,
    'Invalid payment signature',
  );
  const record = await gateway('payments/' + data.payment);
  ensure(
    record.order_id === p.order && record.currency === 'INR' && record.status === 'captured',
    409,
    'Awaiting gateway capture',
  );
  res.json(await settle(p.order, true, data.payment, req.user.id, record.amount, 'razorpay'));
});
async function webhook(req, res) {
  ensure(config.provider === 'razorpay', 404, 'Gateway disabled');
  ensure(
    signature(req.body, config.webhookSecret, req.headers['x-razorpay-signature']),
    400,
    'Invalid webhook signature',
  );
  const body = JSON.parse(req.body.toString());
  if (['payment.captured', 'payment.failed'].includes(body.event)) {
    const p = body.payload?.payment?.entity;
    ensure(
      p?.order_id && p.currency === 'INR' && Number.isInteger(p.amount),
      422,
      'Invalid payment event',
    );
    await settle(
      p.order_id,
      body.event === 'payment.captured',
      p.id,
      'razorpay',
      p.amount,
      'razorpay',
    );
  }
  res.sendStatus(204);
}
module.exports = { router, webhook, signature, settle };
