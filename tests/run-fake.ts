// Runs the real program against a fake Discord whose address is the first argument.
import { run } from '../src/bot.js';
import { loadConfig } from '../src/config.js';

await run(loadConfig(), { rest: { api: process.argv[2], retries: 0 } });
