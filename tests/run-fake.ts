// Runs the real program against a fake Discord whose address is the first argument.
// A test that starts it may also move its clock, or make its minutes pass faster.
import { run } from '../src/bot.js';
import { loadConfig } from '../src/config.js';

const { now } = Date;
let ahead = 0;
Date.now = () => now() + ahead;
process.on('message', (message: { ahead: number }) => {
  ahead = message.ahead;
  process.send!(ahead);
});
process.channel?.unref();

const minute = Number(process.env.TEST_MINUTE_MS ?? 60_000);
const { setInterval } = globalThis;
globalThis.setInterval = ((work: () => void, ms: number, ...rest: []) => setInterval(work, ms === 60_000 ? minute : ms, ...rest)) as typeof setInterval;

const config = loadConfig();
if (config.telegram) config.telegram.api = process.env.TELEGRAM_API;

await run(config, { rest: { api: process.argv[2], retries: 0 } });
