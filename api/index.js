const { createApp } = require('../server/app');
const { connect, User } = require('../server/db');
const { seed } = require('../server/seed');

const app = createApp();
let initialization;

async function initialize() {
  await connect();
  if (!(await User.exists({ email: 'owner@salonsync.test' }))) {
    try {
      await seed();
    } catch (error) {
      // Two cold starts can both see an empty database before one commits the seed.
      if (error.code !== 11000 || !(await User.exists({ email: 'owner@salonsync.test' })))
        throw error;
    }
  }
}

module.exports = async function handler(req, res) {
  try {
    initialization ??= initialize().catch((error) => {
      initialization = undefined;
      throw error;
    });
    await initialization;
  } catch (error) {
    console.error('portfolio.database.unavailable', error.name, error.code);
    res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(
      JSON.stringify({ error: 'The studio is temporarily unavailable. Please retry.' }),
    );
  }
  return app(req, res);
};
