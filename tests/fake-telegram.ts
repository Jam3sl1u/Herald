import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';

type Answer = { status: number; retryAfter?: number } | 'hang up';

/** Stands in for Telegram. Queue answers with `next`; anything else succeeds. */
export async function fakeTelegram(t: TestContext) {
  const received: { path: string; body: any }[] = [];
  const next: Answer[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    received.push({ path: req.url!, body: JSON.parse(Buffer.concat(chunks).toString()) });
    const answer = next.shift() ?? { status: 200 };
    if (answer === 'hang up') return req.socket.destroy();
    res.writeHead(answer.status, { 'content-type': 'application/json' });
    const { status, retryAfter } = answer;
    res.end(JSON.stringify(status === 200 ? { ok: true, result: {} } : { ok: false, error_code: status, description: `Bad token ${TOKEN}`, ...(retryAfter ? { parameters: { retry_after: retryAfter } } : {}) }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { received, next, config: { token: TOKEN, chatId: '-100123', api: `http://127.0.0.1:${(server.address() as AddressInfo).port}` } };
}
export const TOKEN = '123456:very-secret';
