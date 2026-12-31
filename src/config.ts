import { SetupError } from './log.js';

export type Config = {
  token: string;
  guildId: string;
  dbPath: string;
  /** `api` is only for tests. */
  telegram: { token: string; chatId: string; api?: string } | null;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const optional = (name: string) => env[name]?.trim() || undefined;
  const required = (name: string) => {
    const value = optional(name);
    if (!value) throw new SetupError(`Missing environment variable: ${name}`);
    return value;
  };
  const config = { token: required('DISCORD_BOT_TOKEN'), guildId: required('DISCORD_GUILD_ID'), dbPath: required('HERALD_DB_PATH') };
  if (!/^\d{17,20}$/.test(config.guildId)) throw new SetupError('DISCORD_GUILD_ID must be the server ID, a number of 17 to 20 digits.');
  if (!optional('TELEGRAM_BOT_TOKEN') && !optional('TELEGRAM_CHAT_ID')) return { ...config, telegram: null };
  return { ...config, telegram: { token: required('TELEGRAM_BOT_TOKEN'), chatId: required('TELEGRAM_CHAT_ID') } };
}
