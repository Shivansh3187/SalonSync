const http = require('node:http');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { connect, mongoose } = require('./db');
const { identity } = require('./auth');
const { config } = require('./config');
const { log } = require('./http');
const { createApp } = require('./app');
async function start() {
  await connect();
  const server = http.createServer(createApp());
  const io = new Server(server, { cors: { origin: config.origin, credentials: true } });
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token;
      socket.data.user = await identity(token);
      socket.data.exp = jwt.decode(token).exp;
      next();
    } catch {
      next(new Error('Session expired'));
    }
  });
  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join('user:' + user.id);
    if (user.role === 'admin') socket.join('admins');
    const timer = setTimeout(
      () => socket.disconnect(true),
      Math.max(1, socket.data.exp * 1000 - Date.now()),
    );
    socket.on('disconnect', () => clearTimeout(timer));
  });
  const stream = mongoose.connection.watch(
    [
      {
        $match: {
          'ns.coll': { $in: ['appointments', 'notifications', 'metrics', 'users'] },
          operationType: { $in: ['insert', 'update', 'replace'] },
        },
      },
    ],
    { fullDocument: 'updateLookup' },
  );
  stream.on('change', (c) => {
    const doc = c.fullDocument;
    if (!doc) return;
    if (c.ns.coll === 'users' && !doc.active) {
      io.in('user:' + doc._id).disconnectSockets(true);
      return;
    }
    if (c.ns.coll === 'users') return;
    let rooms = io.to('admins');
    for (const id of [doc.customer, doc.employee, doc.user].filter(Boolean))
      rooms = rooms.to('user:' + id);
    rooms.emit('changed', { resource: c.ns.coll });
  });
  stream.on('error', (e) => {
    log('realtime.error', { error: e.message });
    process.exitCode = 1;
    void stop();
  });
  server.listen(config.port, process.env.HOST || '127.0.0.1', () =>
    log('api.ready', { port: config.port }),
  );
  async function stop() {
    await stream.close();
    await io.close();
    await mongoose.disconnect();
  }
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}
start().catch((e) => {
  log('startup.error', { error: e.message });
  process.exit(1);
});
