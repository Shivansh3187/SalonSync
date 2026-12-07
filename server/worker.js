const { Kafka, logLevel } = require('kafkajs');
const { connect, mongoose } = require('./db');
const { config } = require('./config');
const { topic, dead } = require('./events');
const { publishOne, consume, remindOne, deliverOne, sleep } = require('./processing');
const { log } = require('./http');
async function main() {
  const role = process.argv[2] || process.env.WORKER;
  if (!['publisher', 'notifications', 'analytics', 'audit', 'init'].includes(role))
    throw new Error('Unknown worker role');
  const kafka = new Kafka({
    clientId: 'salonsync-' + role,
    brokers: config.brokers,
    logLevel: logLevel.ERROR,
    retry: { retries: 5 },
  });
  if (role === 'init') {
    const admin = kafka.admin();
    await admin.connect();
    await admin.createTopics({
      waitForLeaders: true,
      topics: [topic, dead].map((topic) => ({ topic, numPartitions: 3, replicationFactor: 1 })),
    });
    await admin.disconnect();
    return;
  }
  await connect();
  const producer = kafka.producer({ allowAutoTopicCreation: false });
  await producer.connect();
  let stopping = false,
    consumer;
  const loops = [];
  async function loop(fn, interval) {
    while (!stopping) {
      try {
        if (await fn()) continue;
      } catch (e) {
        log('worker.retry', { role, error: e.message });
      }
      await sleep(interval);
    }
  }
  if (role === 'publisher') loops.push(loop(() => publishOne(producer), 400));
  else {
    consumer = kafka.consumer({ groupId: 'salonsync-' + role + '-v1' });
    await consumer.connect();
    await consumer.subscribe({ topic, fromBeginning: true });
    await consumer.run({
      autoCommit: false,
      eachMessage: async ({ topic, partition, message, heartbeat }) => {
        await consume(role, message, producer, partition, heartbeat);
        await consumer.commitOffsets([
          { topic, partition, offset: (BigInt(message.offset) + 1n).toString() },
        ]);
      },
    });
    if (role === 'notifications') loops.push(loop(remindOne, 5000), loop(deliverOne, 1000));
  }
  log('worker.ready', { role });
  async function stop() {
    if (stopping) return;
    stopping = true;
    if (consumer) await consumer.disconnect();
    await Promise.all(loops);
    await producer.disconnect();
    await mongoose.disconnect();
  }
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}
main().catch((e) => {
  log('worker.error', { error: e.message });
  process.exit(1);
});
