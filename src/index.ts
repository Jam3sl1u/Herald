import { run } from './bot.js';
import { loadConfig, type Config } from './config.js';
import { log } from './log.js';

let config: Config | undefined;
try {
  config = loadConfig();
} catch (error) {
  log.error('Herald could not start', error);
  process.exitCode = 1;
}
if (config) await run(config);
