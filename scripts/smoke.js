// Runs against an already-started demo stack. Creates one customer and one cancelled demo booking.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const { DateTime } = require('luxon');
const { io } = require('socket.io-client');
const base = process.env.APP_ORIGIN || 'http://localhost:8080';
const password =
  process.env.DEMO_PASSWORD || fs.readFileSync('.local/demo-password', 'utf8').trim();
async function api(method, path, body, token) {
  const response = await fetch(base + '/api/v1' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  assert(response.ok, method + ' ' + path + ' ' + response.status + ' ' + JSON.stringify(data));
  return data;
}
async function eventually(fn) {
  for (let i = 0; i < 60; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Timed out waiting for asynchronous delivery');
}
async function main() {
  const seed = await api('POST', '/auth/login', { email: 'owner@salonsync.test', password });
  const email = 'smoke-' + randomBytes(6).toString('hex') + '@salonsync.test';
  const customer = await api('POST', '/auth/register', {
    name: 'Smoke Test',
    email,
    password: randomBytes(24).toString('hex'),
  });
  const token = customer.accessToken,
    socket = io(base, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      timeout: 8000,
    });
  try {
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    let changes = 0;
    socket.on('changed', () => changes++);
    const svc = (await api('GET', '/services')).items[0],
      staff = (await api('GET', '/employees?service=' + svc._id)).items[0];
    const date = DateTime.now().setZone('Asia/Kolkata').plus({ days: 3 }).toISODate();
    const slots = await api(
      'GET',
      '/availability?' + new URLSearchParams({ service: svc._id, employee: staff.user._id, date }),
    );
    const a = await api(
      'POST',
      '/appointments',
      { employee: staff.user._id, service: svc._id, start: slots.slots[0] },
      token,
    );
    const payment = await api('POST', '/payments/order', { appointment: a._id }, token);
    assert.equal(payment.provider, 'demo');
    await api('POST', '/payments/demo', { order: payment.order, success: true }, token);
    await api('PATCH', '/appointments/' + a._id, { action: 'cancel' }, token);
    await eventually(async () =>
      (await api('GET', '/notifications', null, token)).items.some(
        (n) => n.title === 'Visit cancelled',
      ),
    );
    await eventually(async () =>
      (await api('GET', '/audit?q=appointment.cancelled', null, seed.accessToken)).items.some(
        (r) => r.key === a._id,
      ),
    );
    const metrics = await eventually(
      async () => (await api('GET', '/analytics?period=day', null, seed.accessToken)).total[0],
    );
    assert(metrics.revenue >= payment.amount);
    assert(changes > 0);
    console.log(
      'PASS · booking, demo capture, cancellation, authenticated socket, notification, audit and revenue projection',
    );
  } finally {
    socket.close();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
