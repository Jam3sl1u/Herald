import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';

type Answer = { status: number; retryAfter?: unknown; raw?: string } | 'hang up' | 'never';

/** Stands in for Telegram. Queue answers with `next`; anything else succeeds. */
export async function fakeTelegram(t: TestContext) {
  const received: { path: string; body: any }[] = [];
  const next: Answer[] = [];
  /** Messages that arrived in the group. */
  const delivered: string[] = [];
  const limit = { perMinute: Infinity, now: Date.now, since: 0, used: 0 };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    received.push({ path: req.url!, body: JSON.parse(Buffer.concat(chunks).toString()) });
    if (limit.now() - limit.since >= 60_000) Object.assign(limit, { since: limit.now(), used: 0 });
    const answer = next.shift() ?? (limit.used++ >= limit.perMinute ? { status: 429, retryAfter: Math.ceil((limit.since + 60_000 - limit.now()) / 1000) } : { status: 200 });
    if (answer === 'never') return;
    if (answer === 'hang up') return req.socket.destroy();
    res.writeHead(answer.status, { 'content-type': 'application/json' });
    const { status, retryAfter, raw } = answer;
    if (status === 200) delivered.push(received.at(-1)!.body.text);
    res.end(raw ?? JSON.stringify(status === 200 ? { ok: true, result: {} } : { ok: false, error_code: status, description: `Bad token ${TOKEN}`, ...(retryAfter !== undefined ? { parameters: { retry_after: retryAfter } } : {}) }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { received, next, delivered, limit, config: { token: TOKEN, chatId: '-100123', api: `http://127.0.0.1:${(server.address() as AddressInfo).port}` } };
}
export const TOKEN = '123456:very-secret';
