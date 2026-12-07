// Local Node stack for developers who already have a replica set and a KRaft broker.
const { spawn } = require('node:child_process');
const path = require('node:path');
const { once } = require('node:events');
const children = new Set();
let closing = false;
function run(args) {
  const child = spawn(process.execPath, args, {
    stdio: 'inherit',
    env: process.env,
    windowsHide: true,
  });
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}
async function one(args) {
  const [code] = await once(run(args), 'exit');
  if (code !== 0) throw new Error(args.join(' ') + ' failed');
}
function stop(code = 0) {
  if (closing) return;
  closing = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
}
async function main() {
  await one(['server/worker.js', 'init']);
  await one(['server/seed.js']);
  const preview = process.argv.includes('--preview') ? ['preview', '--port', '8080', '--strictPort'] : [];
  const commands = [
    ['server/start.js'],
    ...['publisher', 'notifications', 'analytics', 'audit'].map((role) => [
      'server/worker.js',
      role,
    ]),
    [path.join('node_modules', 'vite', 'bin', 'vite.js'), ...preview, '--config', 'client/vite.config.mjs'],
  ];
  for (const args of commands)
    run(args).on('exit', (code) => {
      if (!closing) stop(code || 1);
    });
}
process.once('SIGINT', () => stop());
process.once('SIGTERM', () => stop());
main().catch((e) => {
  console.error(e.message);
  stop(1);
});
