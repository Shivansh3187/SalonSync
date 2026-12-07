const { validStart } = require('../server/appointments');
const { signature } = require('../server/payments');
const { createHmac, randomBytes } = require('node:crypto');
test('IST opening boundary, closing boundary and day-specific leave', () => {
  const p = { days: [1], open: 540, close: 600, daysOff: [] },
    start = new Date('2030-01-07T03:30:00Z'),
    now = +start - 86400000;
  expect(validStart(p, start, 60, now)).toBe(true);
  expect(validStart(p, start, 75, now)).toBe(false);
  expect(validStart({ ...p, daysOff: ['2030-01-07'] }, start, 15, now)).toBe(false);
});
test('payment HMAC authenticates the exact raw bytes', () => {
  const key = randomBytes(32),
    body = Buffer.from('{"amount":100}'),
    mac = createHmac('sha256', key).update(body).digest('hex');
  expect(signature(body, key, mac)).toBe(true);
  expect(signature(Buffer.concat([body, Buffer.from(' ')]), key, mac)).toBe(false);
});
