import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';

/**
 * A local stand-in for Discord: its HTTP API and its gateway. The real discord.js client connects to
 * it, so tests cover real events, permissions and requests without a Discord account.
 */
export const BOT_ID = '900000000000000001';
export const GUILD_ID = '800000000000000001';
const EPOCH = 1420070400000n;

export type Request = { method: string; path: string; body: any };
type Failure = { method: string; path: RegExp; status: number; code: number; times: number };

/** Waits for something asynchronous to become true, and fails loudly if it never does. */
export async function until<T>(check: () => T | Promise<T>, what = 'condition', ms = 3_000): Promise<NonNullable<T>> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value as NonNullable<T>;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

export class FakeDiscord {
  readonly requests: Request[] = [];
  readonly identifies: any[] = [];
  private readonly failures: Failure[] = [];
  private sequence = 0;
  private counter = 0n;
  private socket?: WebSocket;
  private http!: Server;
  private wss!: WebSocketServer;
  private port = 0;

  static async start() {
    const fake = new FakeDiscord();
    fake.http = createServer((req, res) => void fake.handle(req, res));
    await new Promise<void>(resolve => fake.http.listen(0, '127.0.0.1', resolve));
    fake.port = (fake.http.address() as AddressInfo).port;
    fake.wss = new WebSocketServer({ server: fake.http });
    fake.wss.on('connection', socket => fake.connect(socket));
    return fake;
  }

  /** Client options that point discord.js at this server. */
  get options() { return { rest: { api: `http://127.0.0.1:${this.port}/api`, retries: 0 } }; }

  async stop() {
    for (const socket of this.wss.clients) socket.terminate();
    this.http.closeAllConnections();
    await new Promise(resolve => this.http.close(resolve));
  }

  id(at = Date.now()) { return String(((BigInt(Math.floor(at)) - EPOCH) << 22n) + (this.counter++ & 0x3fffffn)); }

  /** Makes matching requests fail, as Discord would. */
  fail(method: string, path: RegExp, status: number, code: number, times = Infinity) {
    this.failures.push({ method, path, status, code, times });
  }
  recover() { this.failures.length = 0; }
  sent(method: string, path: RegExp) { return this.requests.filter(r => r.method === method && path.test(r.path)); }

  dispatch(event: string, data: unknown) {
    this.socket?.send(JSON.stringify({ op: 0, t: event, s: ++this.sequence, d: data }));
  }

  private connect(socket: WebSocket) {
    this.socket = socket;
    const send = (op: number, d: unknown) => socket.send(JSON.stringify({ op, d }));
    send(10, { heartbeat_interval: 45_000 });
    socket.on('message', raw => {
      const packet = JSON.parse(String(raw));
      if (packet.op === 1) send(11, null);
      if (packet.op !== 2) return;
      this.identifies.push(packet.d);
      this.dispatch('READY', {
        v: 10, user: this.user(BOT_ID, 'Herald', true), guilds: [{ id: GUILD_ID, unavailable: true }],
        session_id: `session-${this.identifies.length}`, resume_gateway_url: `ws://127.0.0.1:${this.port}`,
        application: { id: BOT_ID, flags: 0 },
      });
      this.dispatch('GUILD_CREATE', this.guild());
    });
  }

  private user(id: string, username: string, bot = false) {
    return { id, username, discriminator: '0', global_name: null, avatar: null, bot };
  }
  private guild() {
    return {
      id: GUILD_ID, name: 'Test Church', owner_id: '1', unavailable: false, member_count: 1, large: false,
      roles: [{ id: GUILD_ID, name: '@everyone', permissions: '0', position: 0, color: 0, colors: { primary_color: 0 }, hoist: false, managed: false, mentionable: false, flags: 0 }],
      channels: [], threads: [], emojis: [], stickers: [], features: [], voice_states: [], presences: [], stage_instances: [], guild_scheduled_events: [], soundboard_sounds: [],
      members: [{ user: this.user(BOT_ID, 'Herald', true), roles: [], joined_at: '2020-01-01T00:00:00.000Z', deaf: false, mute: false, flags: 0 }],
      preferred_locale: 'en-US', premium_tier: 0, verification_level: 0, default_message_notifications: 0, explicit_content_filter: 0, mfa_level: 0, nsfw_level: 0, afk_timeout: 300, system_channel_flags: 0,
    };
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const url = new URL(req.url!, 'http://fake');
    const path = url.pathname.replace(/^\/api\/v\d+/, '');
    const text = Buffer.concat(chunks).toString();
    const body = text ? JSON.parse(text) : undefined;
    const method = req.method!;
    this.requests.push({ method, path, body });
    const reply = (status: number, data?: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(data === undefined ? undefined : JSON.stringify(data));
    };
    const failure = this.failures.find(f => f.times > 0 && f.method === method && f.path.test(path));
    if (failure) { failure.times--; return reply(failure.status, { message: 'Injected failure', code: failure.code }); }
    const result = this.route(method, path, body, url.searchParams);
    if (result === undefined) return reply(404, { message: `Not faked: ${method} ${path}`, code: 0 });
    return result === null ? reply(204) : reply(200, result);
  }

  /** Returns the response body, null for "no content", or undefined for an unknown route. */
  private route(method: string, path: string, _body: any, _query: URLSearchParams): unknown {
    if (method === 'GET' && path === '/gateway/bot') {
      return { url: `ws://127.0.0.1:${this.port}`, shards: 1, session_start_limit: { total: 1000, remaining: 1000, reset_after: 0, max_concurrency: 1 } };
    }
    return undefined;
  }
}
