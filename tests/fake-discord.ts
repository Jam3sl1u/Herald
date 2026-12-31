import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { WebSocketServer, type WebSocket } from 'ws';

/**
 * A local stand-in for Discord: its HTTP API and its gateway. The real discord.js client connects to
 * it, so tests cover real events, permissions and requests without a Discord account.
 */
export const BOT_ID = '900000000000000001';
export const GUILD_ID = '800000000000000001';
const BOT_ROLE_ID = '900000000000000002';
const DAY = 86_400_000;
const EPOCH = 1420070400000n;

export type Request = { method: string; path: string; body: any };
export type PostOptions = { at?: number; images?: string[]; mentions?: Member[]; webhook?: boolean; forward?: string; type?: number; silent?: boolean };
export type Member = { id: string; name: string; bot: boolean; roles: string[]; manageServer: boolean; joinedAt: number; left: boolean; dmsOff: boolean; dms: any[] };
/** Something with buttons: a message, or Herald's private reply. */
export type Shown = Interaction | any;
type Failure = { method: string; path: RegExp; status: number; code: number; times: number; afterwards: boolean; body: RegExp };

/** Like Discord's: so many requests per window. `denied` counts the ones that were refused. */
type Limit = { method: string; path: RegExp; allowed: number; seconds: number; times: number; global: boolean; used: number; resetAt: number; denied: number };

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

/** Discord only recognises a repeated post for a few minutes. */
const NONCE_MS = 3 * 60_000;

export class FakeDiscord {
  readonly requests: Request[] = [];
  readonly identifies: any[] = [];
  /** The current time for everything this server creates. Tests can move it. */
  now = () => Date.now();
  commands: any[] = [];
  /** While set, requests for active threads wait for it. */
  hold?: Promise<void>;
  /** Set by the test harness: waits for Herald to finish what it started. */
  settle = async () => {};
  private readonly roles = new Map<string, any>();
  private readonly channels = new Map<string, any>();
  private readonly threads = new Map<string, any>();
  private readonly members = new Map<string, Member>();
  private readonly messages = new Map<string, Map<string, any>>();
  private readonly interactions = new Map<string, Interaction>();
  /** What the gateway leaves out: its first message, or its answer to a sign-in. */
  silent?: 'hello' | 'ready';
  private down = false;
  private readonly failures: Failure[] = [];
  private readonly limits: Limit[] = [];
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
  get options() { return { rest: { api: `http://127.0.0.1:${this.port}/api`, retries: 0 }, waitGuildTimeout: 2_000 }; }

  async stop() {
    for (const socket of this.wss.clients) socket.terminate();
    this.http.closeAllConnections();
    await new Promise(resolve => this.http.close(resolve));
  }

  id(at = Date.now()) { return String(((BigInt(Math.floor(at)) - EPOCH) << 22n) + (this.counter++ & 0x3fffffn)); }

  /** Makes matching requests fail, as Discord would. With `afterwards`, the request works but its answer is lost. */
  fail(method: string, path: RegExp, status: number, code: number, times = Infinity, { afterwards = false, body = /^/ } = {}) {
    this.failures.push({ method, path, status, code, times, afterwards, body });
  }
  /** Ends every limit. */
  unlimit() { this.limits.length = 0; }
  recover() { this.failures.length = 0; }
  sent(method: string, path: RegExp) { return this.requests.filter(r => r.method === method && path.test(r.path)); }

  /** Limits matching requests, as Discord does. With 0 allowed, refuses `times` requests and then none. */
  limit(method: string, path: RegExp, allowed: number, seconds: number, { times = allowed ? Infinity : 1, global = false } = {}) {
    const limit: Limit = { method, path, allowed, seconds, times, global, used: 0, resetAt: 0, denied: 0 };
    this.limits.push(limit);
    return limit;
  }
  /** Answers "too many requests" when a limit is reached. Otherwise tells Herald how many are left. */
  private isLimited(method: string, path: string, res: ServerResponse) {
    const limit = this.limits.find(l => l.method === method && l.path.test(path) && l.times > 0);
    if (!limit) return false;
    if (Date.now() >= limit.resetAt) Object.assign(limit, { used: 0, resetAt: Date.now() + limit.seconds * 1000 });
    const wait = Math.max(0.001, (limit.resetAt - Date.now()) / 1000);
    const refuse = limit.used++ >= limit.allowed;
    if (limit.allowed) {
      res.setHeader('x-ratelimit-limit', limit.allowed);
      res.setHeader('x-ratelimit-remaining', Math.max(0, limit.allowed - limit.used));
      res.setHeader('x-ratelimit-reset-after', wait);
      res.setHeader('x-ratelimit-bucket', `${method}-${limit.path.source.length}`);
    }
    if (!refuse) return false;
    limit.times--;
    limit.denied++;
    if (limit.global) res.setHeader('x-ratelimit-global', 'true');
    res.writeHead(429, { 'content-type': 'application/json', 'retry-after': String(wait), 'x-ratelimit-scope': limit.global ? 'global' : 'user' });
    res.end(JSON.stringify({ message: 'You are being rate limited.', retry_after: wait, global: limit.global }));
    return true;
  }

  dispatch(event: string, data: unknown) {
    this.socket?.send(JSON.stringify({ op: 0, t: event, s: ++this.sequence, d: data }));
  }
  /** Ends the connection with one of Discord's codes. 4009 means "sign in again". */
  drop(code = 4009) { this.socket!.close(code); }
  /** Stops answering without closing the connection, like a network that went down. */
  freeze() { (this.socket as unknown as { _socket: Socket })._socket.pause(); }

  /** Waits until Herald has received everything sent so far. */
  delivered() {
    return new Promise<void>(resolve => {
      this.socket!.once('pong', () => resolve());
      this.socket!.ping();
    });
  }

  private connect(socket: WebSocket) {
    this.socket = socket;
    const send = (op: number, d: unknown) => socket.send(JSON.stringify({ op, d }));
    if (this.silent !== 'hello') send(10, { heartbeat_interval: 45_000 });
    socket.on('message', raw => {
      const packet = JSON.parse(String(raw));
      if (packet.op === 1) send(11, null);
      if (packet.op === 6) send(9, false);
      if (packet.op !== 2) return;
      this.identifies.push(packet.d);
      if (this.silent === 'ready') return;
      this.dispatch('READY', {
        v: 10, user: this.user(BOT_ID, 'Herald', true), guilds: [{ id: GUILD_ID, unavailable: true }],
        session_id: `session-${this.identifies.length}`, resume_gateway_url: `ws://127.0.0.1:${this.port}`,
        application: { id: BOT_ID, flags: 0 },
      });
      if (!this.down) this.dispatch('GUILD_CREATE', this.guild());
    });
  }
  /** Makes the server unavailable, as in a Discord outage, and brings it back. */
  outage(down: boolean) {
    this.down = down;
    if (down) this.dispatch('GUILD_DELETE', { id: GUILD_ID, unavailable: true });
    else this.dispatch('GUILD_CREATE', this.guild());
  }

  // The server and its people

  private user(id: string, username: string, bot = false) {
    return { id, username, discriminator: '0', global_name: null, avatar: null, bot };
  }

  role(name: string) {
    const role = { id: this.id(), name, permissions: '0', position: 1, color: 0, colors: { primary_color: 0 }, hoist: false, managed: false, mentionable: false, flags: 0 };
    this.roles.set(role.id, role);
    this.dispatch('GUILD_ROLE_CREATE', { guild_id: GUILD_ID, role });
    return role.id;
  }
  deleteRole(id: string) {
    this.roles.delete(id);
    this.dispatch('GUILD_ROLE_DELETE', { guild_id: GUILD_ID, role_id: id });
  }

  member(name: string, options: { days?: number; accountDays?: number; roles?: string[]; bot?: boolean; manageServer?: boolean } = {}): Member {
    const now = this.now();
    const member: Member = {
      id: this.id(now - (options.accountDays ?? 999) * DAY), name, bot: options.bot ?? false, roles: options.roles ?? [], manageServer: options.manageServer ?? false,
      joinedAt: now - (options.days ?? 60) * DAY, left: false, dmsOff: false, dms: [],
    };
    this.members.set(member.id, member);
    return member;
  }
  names() { return [...this.members.values()].map(member => member.name); }
  private memberData(member: Member) {
    return { roles: member.roles, joined_at: new Date(member.joinedAt).toISOString(), deaf: false, mute: false, flags: 0, nick: null, avatar: null, premium_since: null, pending: false };
  }
  private memberWithUser(member: Member) { return { user: this.user(member.id, member.name, member.bot), ...this.memberData(member) }; }

  channel(name: string, options: { type?: ChannelType; hideFrom?: string[]; denyBot?: bigint } = {}) {
    const deny = [...(options.hideFrom ?? []).map(id => ({ id, type: this.roles.has(id) || id === GUILD_ID ? 0 : 1, allow: '0', deny: String(PermissionFlagsBits.ViewChannel) }))];
    if (options.denyBot) deny.push({ id: BOT_ID, type: 1, allow: '0', deny: String(options.denyBot) });
    else if (options.hideFrom?.length) deny.push({ id: BOT_ID, type: 1, allow: String(PermissionFlagsBits.ViewChannel), deny: '0' });
    const channel = { id: this.id(), guild_id: GUILD_ID, name, type: options.type ?? ChannelType.GuildText, position: 0, permission_overwrites: deny, parent_id: null as string | null, topic: null, nsfw: false };
    this.channels.set(channel.id, channel);
    this.dispatch('CHANNEL_CREATE', channel);
    return channel.id;
  }
  thread(parentId: string, name: string, type = ChannelType.PublicThread) {
    const thread = {
      id: this.id(), guild_id: GUILD_ID, parent_id: parentId, owner_id: BOT_ID, name, type, message_count: 0, member_count: 1, rate_limit_per_user: 0, permission_overwrites: undefined,
      thread_metadata: { archived: false, auto_archive_duration: 1440, archive_timestamp: new Date(this.now()).toISOString(), locked: false },
    };
    this.threads.set(thread.id, thread);
    this.dispatch('THREAD_CREATE', thread);
    return thread.id;
  }
  deleteChannel(id: string) {
    const channel = this.channels.get(id);
    this.channels.delete(id);
    this.dispatch('CHANNEL_DELETE', channel);
  }

  private guild() {
    const everyone = PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages | PermissionFlagsBits.ReadMessageHistory;
    const herald = PermissionFlagsBits.ManageMessages | PermissionFlagsBits.EmbedLinks | PermissionFlagsBits.MentionEveryone;
    const role = (id: string, name: string, permissions: bigint) => ({ id, name, permissions: String(permissions), position: 0, color: 0, colors: { primary_color: 0 }, hoist: false, managed: false, mentionable: false, flags: 0 });
    return {
      id: GUILD_ID, name: 'Test Church', owner_id: '1', unavailable: false, member_count: 1, large: false,
      roles: [role(GUILD_ID, '@everyone', everyone), role(BOT_ROLE_ID, 'Herald', herald), ...this.roles.values()],
      channels: [...this.channels.values()], threads: [...this.threads.values()],
      emojis: [], stickers: [], features: [], voice_states: [], presences: [], stage_instances: [], guild_scheduled_events: [], soundboard_sounds: [],
      members: [{ user: this.user(BOT_ID, 'Herald', true), roles: [BOT_ROLE_ID], joined_at: '2020-01-01T00:00:00.000Z', deaf: false, mute: false, flags: 0 }],
      preferred_locale: 'en-US', premium_tier: 0, verification_level: 0, default_message_notifications: 0, explicit_content_filter: 0, mfa_level: 0, nsfw_level: 0, afk_timeout: 300, system_channel_flags: 0,
    };
  }

  // Messages

  /** Everything still visible in a channel, oldest first. */
  messagesIn(channelId: string): any[] { return [...(this.messages.get(channelId)?.values() ?? [])]; }

  private build(member: Member, channelId: string, content: string, options: PostOptions) {
    const at = options.at ?? this.now();
    const attachments = (options.images ?? []).map(name => ({ id: this.id(), filename: name, size: 1000, url: `https://cdn.discordapp.com/${name}`, proxy_url: 'https://media.discordapp.net/x' }));
    return {
      ...this.blankMessage(channelId, at), author: this.user(member.id, member.name, member.bot), content, attachments, type: options.type ?? 0,
      mentions: (options.mentions ?? []).map(m => this.user(m.id, m.name)), mention_everyone: false,
      ...(options.webhook ? { webhook_id: this.id() } : {}),
      ...(options.forward !== undefined ? { message_reference: { type: 1, channel_id: '1', message_id: '1' }, message_snapshots: [{ message: { type: 0, content: options.forward, embeds: [], attachments: [], timestamp: new Date(at).toISOString(), edited_timestamp: null, flags: 0, mentions: [], mention_roles: [], components: [] } }] } : {}),
    };
  }
  /** What the gateway adds to a message. Webhooks and people who left have no member. */
  private live(message: any) {
    const member = this.members.get(message.author.id);
    return { ...message, guild_id: GUILD_ID, ...(member && !member.left && !message.webhook_id ? { member: this.memberData(member) } : {}) };
  }
  /** Posts a message as a member. `silent` stores it without telling Herald, as when Herald is offline. */
  post(member: Member, channelId: string, content: string, options: PostOptions = {}): string {
    const message = this.build(member, channelId, content, options);
    if (!this.messages.has(channelId)) this.messages.set(channelId, new Map());
    this.messages.get(channelId)!.set(message.id, message);
    if (!options.silent) this.dispatch('MESSAGE_CREATE', this.live(message));
    return message.id;
  }

  private find(messageId: string) {
    for (const channel of this.messages.values()) if (channel.has(messageId)) return channel.get(messageId);
    throw new Error('No such message');
  }
  edit(messageId: string, content: string) {
    const message = Object.assign(this.find(messageId), { content, edited_timestamp: new Date(this.now()).toISOString() });
    this.dispatch('MESSAGE_UPDATE', this.live(message));
  }
  /** Deletes messages, as another person or bot would. */
  remove(...messageIds: string[]) {
    const channelId = this.find(messageIds[0]).channel_id;
    for (const id of messageIds) this.messages.get(channelId)!.delete(id);
    if (messageIds.length === 1) this.dispatch('MESSAGE_DELETE', { id: messageIds[0], channel_id: channelId, guild_id: GUILD_ID });
    else this.dispatch('MESSAGE_DELETE_BULK', { ids: messageIds, channel_id: channelId, guild_id: GUILD_ID });
  }
  /** Discord also sends an update when a link's preview loads. */
  preview(messageId: string) {
    const message = Object.assign(this.find(messageId), { embeds: [{ type: 'link', url: 'https://example.com', title: 'Preview' }] });
    this.dispatch('MESSAGE_UPDATE', this.live(message));
  }
  /** Posts in a forum. Discord gives the first message the same ID as its thread. */
  forumPost(member: Member, forumId: string, title: string, content: string) {
    const id = this.thread(forumId, title);
    const message = { ...this.build(member, id, content, {}), id };
    this.messages.set(id, new Map([[id, message]]));
    this.dispatch('MESSAGE_CREATE', this.live(message));
    return id;
  }

  // Commands, buttons and menus

  /** Runs a slash command, checking its options against what Herald registered. */
  command(member: Member, subcommand: string, options: Record<string, string | number | boolean> = {}, channelId = this.anyChannel()) {
    const registered = this.commands.find(c => c.name === 'herald')?.options.find((o: any) => o.name === subcommand);
    if (!registered) throw new Error(`/herald ${subcommand} is not registered`);
    const given = Object.entries(options).map(([name, value]) => {
      const option = registered.options?.find((o: any) => o.name === name);
      if (!option) throw new Error(`/herald ${subcommand} has no option "${name}"`);
      if (option.choices && !option.choices.some((c: any) => c.value === value)) throw new Error(`"${value}" is not a choice for ${name}`);
      if (typeof value === 'number' && (value < (option.min_value ?? -Infinity) || value > (option.max_value ?? Infinity))) throw new Error(`${value} is out of range for ${name}`);
      return { name, type: option.type, value };
    });
    for (const option of registered.options ?? []) if (option.required && !(option.name in options)) throw new Error(`${option.name} is required`);
    return this.interact(member, 2, { id: this.id(), name: 'herald', type: 1, options: [{ name: subcommand, type: 1, options: given }] }, channelId);
  }

  /** Right-clicks a message and picks an action under Apps. */
  menuAction(member: Member, messageId: string, name: string) {
    if (!this.commands.some(command => command.type === 3 && command.name === name)) throw new Error(`"${name}" is not registered`);
    const message = this.find(messageId);
    return this.interact(member, 2, { id: this.id(), name, type: 3, target_id: messageId, resolved: { messages: { [messageId]: message } } }, message.channel_id);
  }

  /** Clicks a button that is really on the message. */
  click(member: Member, on: Shown, label: string) {
    const message = on instanceof Interaction ? on.message : on;
    const button = message?.components?.flatMap((row: any) => row.components).find((b: any) => b.type === 2 && b.label === label);
    if (!button) throw new Error(`No "${label}" button. Found: ${labels(message).join(', ') || 'none'}`);
    return this.interact(member, 3, { custom_id: button.custom_id, component_type: 2 }, message.channel_id, message);
  }
  /** Clicks a button that was on the message earlier, as when two people click at once. */
  clickId(member: Member, message: any, customId: string) {
    return this.interact(member, 3, { custom_id: customId, component_type: 2 }, message.channel_id, message);
  }

  /** Picks values in a menu, found by its placeholder. */
  pick(member: Member, on: Interaction, placeholder: RegExp, values: string[]) {
    const menu = on.message.components.flatMap((row: any) => row.components).find((c: any) => c.type !== 2 && placeholder.test(c.placeholder));
    if (!menu) throw new Error(`No menu matching ${placeholder}`);
    if (values.length < (menu.min_values ?? 1) || values.length > (menu.max_values ?? 1)) throw new Error(`The menu does not allow ${values.length} choices`);
    const resolved: any = {};
    for (const id of values) {
      if (menu.type === 5) {
        (resolved.users ??= {})[id] = this.memberWithUser(this.members.get(id)!).user;
        (resolved.members ??= {})[id] = this.memberData(this.members.get(id)!);
      } else if (menu.type === 6) (resolved.roles ??= {})[id] = this.roles.get(id);
      else if (menu.type === 8) (resolved.channels ??= {})[id] = { ...this.channels.get(id), permissions: '0' };
    }
    return this.interact(member, 3, { custom_id: menu.custom_id, component_type: menu.type, values, resolved }, on.message.channel_id, on.message);
  }

  private anyChannel() { return [...this.channels.keys()][0] ?? this.channel('general'); }

  /** Sends an interaction and waits for Herald's first answer, which Discord requires within 3 seconds. */
  protected async interact(member: Member, type: number, data: any, channelId: string, message?: any) {
    const interaction = new Interaction(this.id(), message);
    this.interactions.set(interaction.token, interaction);
    this.dispatch('INTERACTION_CREATE', {
      id: interaction.id, application_id: BOT_ID, type, token: interaction.token, version: 1, guild_id: GUILD_ID, guild: { id: GUILD_ID, locale: 'en-US', features: [] },
      channel_id: channelId, channel: this.channels.get(channelId) ?? this.threads.get(channelId), locale: 'en-US', guild_locale: 'en-US', app_permissions: '0', entitlements: [], attachment_size_limit: 1, authorizing_integration_owners: {},
      member: { ...this.memberWithUser(member), permissions: String(member.manageServer ? PermissionFlagsBits.ManageGuild : 0n) }, data, message,
    });
    await until(() => interaction.answered && (!interaction.deferred || interaction.finished), 'an answer to the interaction');
    await this.settle();
    return interaction;
  }

  /** Rejects messages the real Discord would reject. */
  private invalid(body: any): string | null {
    if ((body.nonce?.length ?? 0) > 25) return 'nonce is too long';
    if ((body.content?.length ?? 0) > 2000) return 'content is over 2000 characters';
    let total = 0;
    for (const embed of body.embeds ?? []) {
      if ((embed.title?.length ?? 0) > 256) return 'embed title is too long';
      if ((embed.description?.length ?? 0) > 4096) return 'embed description is too long';
      if ((embed.fields?.length ?? 0) > 25) return 'too many embed fields';
      total += (embed.title?.length ?? 0) + (embed.description?.length ?? 0) + (embed.footer?.text.length ?? 0);
      for (const field of embed.fields ?? []) {
        if (!field.name || !field.value) return 'empty embed field';
        if (field.name.length > 256 || field.value.length > 1024) return 'embed field is too long';
        total += field.name.length + field.value.length;
      }
    }
    if (total > 6000) return 'embeds are over 6000 characters';
    if ((body.components?.length ?? 0) > 5) return 'too many component rows';
    const ids = new Set<string>();
    for (const part of (body.components ?? []).flatMap((row: any) => (row.components.length > 5 ? [null] : row.components))) {
      if (!part) return 'too many components in a row';
      if (part.custom_id && (ids.has(part.custom_id) || part.custom_id.length > 100)) return 'bad custom_id';
      ids.add(part.custom_id);
      if ((part.default_values?.length ?? 0) > (part.max_values ?? 1)) return 'too many default values';
    }
    return null;
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const url = new URL(req.url!, 'http://fake');
    const path = decodeURIComponent(url.pathname).replace(/^\/api\/v\d+/, '');
    const text = Buffer.concat(chunks).toString();
    const body = text ? JSON.parse(text) : undefined;
    const method = req.method!;
    if (this.isLimited(method, path, res)) return;
    this.requests.push({ method, path, body });
    const reply = (status: number, data?: unknown) => {
      res.writeHead(status, data === undefined ? {} : { 'content-type': 'application/json' });
      res.end(data === undefined ? undefined : JSON.stringify(data));
    };
    if (path.endsWith('/threads/active')) await this.hold;
    const failure = this.failures.find(f => f.times > 0 && f.method === method && f.path.test(path) && f.body.test(text));
    if (failure) {
      failure.times--;
      if (failure.afterwards) this.route(method, path, body, url.searchParams);
      return reply(failure.status, { message: 'Injected failure', code: failure.code });
    }
    const result = this.route(method, path, body, url.searchParams);
    if (result === undefined) return reply(404, { message: `Not faked: ${method} ${path}`, code: 0 });
    if (result instanceof ApiError) return reply(result.status, { message: result.message, code: result.code });
    return result === null ? reply(204) : reply(200, result);
  }

  /** Returns the response body, null for "no content", an ApiError, or undefined for an unknown route. */
  private route(method: string, path: string, body: any, query: URLSearchParams): unknown {
    const match = (verb: string, pattern: RegExp) => (method === verb ? path.match(pattern) : null);
    let m: RegExpMatchArray | null;
    if (match('GET', /^\/gateway\/bot$/)) {
      return { url: `ws://127.0.0.1:${this.port}`, shards: 1, session_start_limit: { total: 1000, remaining: 1000, reset_after: 0, max_concurrency: 1 } };
    }
    if (match('PUT', /^\/applications\/\d+\/guilds\/\d+\/commands$/)) {
      this.commands = body.map((command: any) => ({ ...command, id: this.id(), application_id: BOT_ID, guild_id: GUILD_ID, version: '1' }));
      return this.commands;
    }
    if ((m = match('GET', /^\/guilds\/\d+\/members\/(\d+)$/))) {
      const member = this.members.get(m[1]);
      return member && !member.left ? this.memberWithUser(member) : new ApiError(404, 10007);
    }
    if ((m = match('POST', /^\/channels\/(\d+)\/messages$/))) {
      const recipient = this.members.get(m[1].slice(0, -1));
      if (recipient) {
        if (recipient.left) return new ApiError(403, 50278);
        if (recipient.dmsOff) return new ApiError(403, 50007);
        const repeat = body.enforce_nonce && recipient.dms.find(dm => dm.nonce === body.nonce);
        if (!repeat) recipient.dms.push(body);
        return { ...this.blankMessage(m[1]), ...body };
      }
      if (!this.channels.has(m[1]) && !this.threads.has(m[1])) return new ApiError(404, 10003);
      const problem = this.invalid(body);
      if (problem) return new ApiError(400, 50035, problem);
      const repeated = body.enforce_nonce && this.messagesIn(m[1]).find(other => other.nonce === body.nonce && this.now() - Date.parse(other.timestamp) < NONCE_MS);
      if (repeated) return repeated;
      const message = { ...this.blankMessage(m[1]), ...body };
      if (!this.messages.has(m[1])) this.messages.set(m[1], new Map());
      this.messages.get(m[1])!.set(message.id, message);
      this.dispatch('MESSAGE_CREATE', { ...message, guild_id: GUILD_ID });
      return message;
    }
    if ((m = match('GET', /^\/channels\/(\d+)$/))) return this.channels.get(m[1]) ?? this.threads.get(m[1]) ?? new ApiError(404, 10003);
    if ((m = match('GET', /^\/channels\/(\d+)\/messages$/))) {
      // Like Discord: the messages right after the given one, newest first.
      const after = BigInt(query.get('after') ?? 0);
      return this.messagesIn(m[1]).filter(message => BigInt(message.id) > after).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)).slice(0, Number(query.get('limit') ?? 50)).reverse();
    }
    if (match('GET', /^\/guilds\/\d+\/threads\/active$/)) return { threads: [...this.threads.values()], members: [] };
    if ((m = match('GET', /^\/channels\/(\d+)\/messages\/(\d+)$/))) return this.messages.get(m[1])?.get(m[2]) ?? new ApiError(404, 10008);
    if ((m = match('DELETE', /^\/channels\/(\d+)\/messages\/(\d+)$/))) {
      if (!this.messages.get(m[1])?.has(m[2])) return new ApiError(404, 10008);
      this.remove(m[2]);
      return null;
    }
    if (match('POST', /^\/users\/@me\/channels$/)) {
      const member = this.members.get(body.recipient_id)!;
      return { id: `${member.id}1`, type: 1, recipients: [this.user(member.id, member.name)], last_message_id: null };
    }
    if ((m = match('PATCH', /^\/channels\/(\d+)\/messages\/(\d+)$/))) {
      const message = this.messages.get(m[1])?.get(m[2]);
      if (!message) return new ApiError(404, 10008);
      const problem = this.invalid(body);
      if (problem) return new ApiError(400, 50035, problem);
      return Object.assign(message, body);
    }
    if ((m = match('POST', /^\/interactions\/\d+\/([^/]+)\/callback$/))) {
      const interaction = this.interactions.get(m[1]);
      if (!interaction) return new ApiError(404, 10062);
      if (interaction.answered) return new ApiError(400, 40060);
      const problem = this.invalid(body.data ?? {});
      if (problem) return new ApiError(400, 50035, problem);
      if (body.type === 4 || body.type === 5) interaction.message = { ...this.blankMessage(this.anyChannel()), ...body.data };
      if (body.type === 7) Object.assign(interaction.message, body.data);
      interaction.deferred = body.type === 5;
      interaction.answered = true;
      return null;
    }
    if ((m = match('PATCH', /^\/webhooks\/\d+\/([^/]+)\/messages\/@original$/))) {
      const interaction = this.interactions.get(m[1])!;
      const problem = this.invalid(body);
      if (problem) return new ApiError(400, 50035, problem);
      interaction.finished = true;
      return Object.assign(interaction.message, body);
    }
    if ((m = match('POST', /^\/webhooks\/\d+\/([^/]+)$/))) {
      const problem = this.invalid(body);
      if (problem) return new ApiError(400, 50035, problem);
      const message = { ...this.blankMessage(this.anyChannel()), ...body };
      this.interactions.get(m[1])!.followUps.push(message);
      return message;
    }
    return undefined;
  }

  private blankMessage(channelId: string, at = this.now()) {
    return {
      id: this.id(at), channel_id: channelId, author: this.user(BOT_ID, 'Herald', true), content: '', timestamp: new Date(at).toISOString(), edited_timestamp: null as string | null, tts: false,
      mention_everyone: false, mentions: [] as any[], mention_roles: [] as string[], attachments: [] as any[], embeds: [] as any[], components: [] as any[], pinned: false, type: 0, flags: 0,
    };
  }
}

/** The labels of the buttons on a message. */
export const labels = (message: any): string[] => (message?.components ?? []).flatMap((row: any) => row.components).filter((c: any) => c.type === 2).map((c: any) => c.label);

/** One command, click or choice, and what Herald showed in return. */
export class Interaction {
  readonly token = `token-${Math.random().toString(36).slice(2)}`;
  /** Herald's reply, or the message it was clicked on. */
  message: any;
  readonly followUps: any[] = [];
  answered = false;
  deferred = false;
  finished = false;
  constructor(readonly id: string, message?: any) { this.message = message; }
  get text(): string { return [this.message?.content, ...this.followUps.map(f => f.content)].filter(Boolean).join('\n'); }
  /** True when only the person who asked can see the reply. */
  get isPrivate() { return Boolean(this.message.flags & 64) && this.followUps.every(f => f.flags & 64); }
}

class ApiError { constructor(readonly status: number, readonly code: number, readonly message = 'Error') {} }
