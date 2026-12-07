const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { createHash, randomUUID } = require('node:crypto');
const { User, Session, tx, insert } = require('./db');
const { config } = require('./config');
const { z, name, email, password, ensure } = require('./http');
const { emit } = require('./events');
const router = express.Router();
const cookie = { httpOnly: true, sameSite: 'strict', secure: config.secure, path: '/api/v1/auth' };
const digest = (s) => createHash('sha256').update(s).digest('hex');
const publicUser = (u) => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  role: u.role,
  phone: u.phone || '',
});
function sign(user, kind, extra = {}) {
  return jwt.sign({ kind, ...extra }, config.secret, {
    subject: String(user._id),
    issuer: 'salonsync',
    algorithm: 'HS256',
    expiresIn: kind === 'access' ? '15m' : '7d',
  });
}
function decode(token, kind) {
  try {
    const payload = jwt.verify(token, config.secret, {
      issuer: 'salonsync',
      algorithms: ['HS256'],
    });
    ensure(payload.kind === kind, 401, 'Session expired');
    return payload;
  } catch {
    ensure(false, 401, 'Session expired');
  }
}
async function identity(token) {
  const claims = decode(token, 'access');
  const user = await User.findOne({ _id: claims.sub, active: true });
  ensure(user, 401, 'Session expired');
  return user;
}
async function auth(req, res, next) {
  req.user = await identity((req.headers.authorization || '').replace(/^Bearer /, ''));
  next();
}
const allow =
  (...roles) =>
  (req, res, next) => {
    ensure(roles.includes(req.user.role), 403, 'Access denied');
    next();
  };
async function tokens(user, res, old) {
  const sessionId = old?.sid || new (require('mongoose').Types.ObjectId)().toString();
  const refresh = sign(user, 'refresh', { sid: sessionId, jti: randomUUID() });
  const values = {
    digest: digest(refresh),
    expires: new Date(Date.now() + 604800000),
    user: user._id,
  };
  if (old) {
    const result = await Session.updateOne(
      { _id: sessionId, digest: digest(old.token), user: user._id },
      { $set: values },
    );
    ensure(result.modifiedCount === 1, 401, 'Session expired');
  } else await Session.create({ _id: sessionId, ...values });
  res.cookie('salonsync_refresh', refresh, { ...cookie, maxAge: 604800000 });
  return { user: publicUser(user), accessToken: sign(user, 'access') };
}
router.post('/register', async (req, res) => {
  const data = z.object({ name, email, password }).strict().parse(req.body);
  const hash = await bcrypt.hash(data.password, 12);
  const user = await tx(async (s) => {
    const u = await insert(User, { name: data.name, email: data.email, hash, role: 'customer' }, s);
    await emit(s, 'user.registered', u.id, u.id, { customer: u.id });
    return u;
  });
  res.status(201).json(await tokens(user, res));
});
router.post('/login', async (req, res) => {
  const data = z.object({ email, password: z.string().min(1).max(128) }).parse(req.body);
  const u = await User.findOne({ email: data.email, active: true }).select('+hash');
  ensure(u && (await bcrypt.compare(data.password, u.hash)), 401, 'Invalid email or password');
  res.json(await tokens(u, res));
});
router.post('/refresh', async (req, res) => {
  const token = req.cookies.salonsync_refresh,
    claims = decode(token, 'refresh');
  const user = await User.findOne({ _id: claims.sub, active: true });
  ensure(user, 401, 'Session expired');
  res.json(await tokens(user, res, { sid: claims.sid, token }));
});
router.post('/logout', async (req, res) => {
  const token = req.cookies.salonsync_refresh;
  if (token) await Session.deleteOne({ digest: digest(token) });
  res.clearCookie('salonsync_refresh', cookie).sendStatus(204);
});
router.get('/me', auth, (req, res) => res.json(publicUser(req.user)));
router.patch('/me', auth, async (req, res) => {
  const fields = z
    .object({ name, phone: z.string().trim().max(24) })
    .strict()
    .parse(req.body);
  res.json(publicUser(await User.findByIdAndUpdate(req.user.id, fields, { new: true })));
});
module.exports = { router, identity, auth, allow, publicUser };
