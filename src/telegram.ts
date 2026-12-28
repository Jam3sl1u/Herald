import type { Config } from './config.js';

/** Why a message wasn't sent. Holds codes only, because the address contains the bot's token. */
export type TelegramFailure = { status?: number; code?: string; retryAfterMs?: number };

export class Telegram {
  private readonly address: string;
  constructor(private readonly settings: NonNullable<Config['telegram']>) {
    this.address = `${settings.api ?? 'https://api.telegram.org'}/bot${settings.token}/sendMessage`;
  }

  /** Sends plain text to the group. Returns null when it worked. Never throws. */
  async send(text: string): Promise<TelegramFailure | null> {
    try {
      const response = await fetch(this.address, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: this.settings.chatId, text, link_preview_options: { is_disabled: true } }),
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) return null;
      const answer = await response.json().catch(() => null) as { parameters?: { retry_after?: number } } | null;
      return { status: response.status, retryAfterMs: (answer?.parameters?.retry_after ?? 0) * 1000 };
    } catch {
      return { code: 'NO_ANSWER' };
    }
  }
}
