const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const stateDir = path.resolve(process.env.STATE_DIR || '.local');
function localSecret(name) {
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const file = path.join(stateDir, name);
  try {
    fs.writeFileSync(file, crypto.randomBytes(32).toString('base64url'), {
      flag: 'wx',
      mode: 0o600,
    });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  return fs.readFileSync(file, 'utf8').trim();
}
const portfolio = process.env.SALONSYNC_PORTFOLIO === '1' || process.env.VERCEL === '1';
if (portfolio && (!process.env.JWT_SECRET || !(process.env.MONGO_URI || process.env.MONGODB_URI))) {
  throw new Error('Portfolio deployment requires a database connection and JWT_SECRET');
}
const config = {
  portfolio,
  mongo:
    process.env.MONGO_URI ||
    process.env.MONGODB_URI ||
    'mongodb://127.0.0.1:27018/salonsync?replicaSet=rs0',
  brokers: (process.env.KAFKA_BROKERS || '127.0.0.1:29092').split(','),
  origin:
    process.env.APP_ORIGIN ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL &&
      'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL) ||
    'http://localhost:8080',
  port: Number(process.env.PORT || 4000),
  zone: 'Asia/Kolkata',
  provider: portfolio ? 'demo' : process.env.PAYMENT_PROVIDER || 'demo',
  secure: process.env.VERCEL === '1' || process.env.COOKIE_SECURE === 'true',
  smtp: process.env.SMTP_URL,
  sender: process.env.MAIL_FROM || 'SalonSync <studio@salonsync.test>',
  keyId: process.env.RAZORPAY_KEY_ID,
  keySecret: process.env.RAZORPAY_KEY_SECRET,
  webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
  secret: process.env.JWT_SECRET || localSecret('jwt-key'),
};
if (config.secret.length < 32) throw new Error('JWT_SECRET requires at least 32 characters');
if (!['demo', 'razorpay'].includes(config.provider)) throw new Error('Invalid payment provider');
if (
  config.provider === 'razorpay' &&
  (!config.keyId?.startsWith('rzp_test_') || !config.keySecret || !config.webhookSecret)
)
  throw new Error('Configure all three Razorpay test credentials');
module.exports = { config, localSecret, stateDir };
