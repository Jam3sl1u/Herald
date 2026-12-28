import { log } from './log.js';

/** Runs a set of jobs every minute, one round at a time. */
export class Jobs {
  private timer?: NodeJS.Timeout;
  private round?: Promise<void>;

  constructor(private readonly jobs: Record<string, () => unknown>) {}

  start() { this.timer = setInterval(() => void this.run(), 60_000); }
  stop() { clearInterval(this.timer); }
  async idle() { await this.round; }

  /** Runs every job once, or joins the round already running. A failed job never stops the others. */
  run(): Promise<void> {
    return this.round ??= (async () => {
      for (const [name, job] of Object.entries(this.jobs)) {
        try { await job(); } catch (error) { log.error(`Job "${name}"`, error); }
      }
    })().finally(() => { this.round = undefined; });
  }
}
