import {
  ActionRowBuilder, ApplicationCommandType, ChannelSelectMenuBuilder, ChannelType, ContextMenuCommandBuilder, MessageFlags, PermissionFlagsBits, PermissionsBitField, RoleSelectMenuBuilder, SlashCommandBuilder, UserSelectMenuBuilder, escapeMarkdown,
  type AnySelectMenuInteraction, type ChatInputCommandInteraction, type Guild, type GuildBasedChannel, type MessageActionRowComponentBuilder, type PermissionResolvable,
} from 'discord.js';
import { cleanText } from './clean.js';
import { imitatesOfficialSite, siteFrom } from './links.js';
import { DEFAULT_POINTS, RULE_LABELS, type PointRule } from './rules.js';
import type { Level } from './score.js';
import type { Store, TermKind } from './store.js';
import { listOf, pages, plural } from './text.js';

const TERM_LISTS: Record<TermKind, string> = { harmful: 'harmful words', safe_phrase: 'safe phrases', good_site: 'known-good sites' };
const POINT_RULES = Object.keys(DEFAULT_POINTS) as PointRule[];

export const COMMANDS = [
  new SlashCommandBuilder().setName('herald').setDescription('Manage Herald, the safety alert bot')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(s => s.setName('setup').setDescription('Choose the staff channel, roles and admin list'))
    .addSubcommand(s => s.setName('channels').setDescription('Choose which channels Herald watches')
      .addStringOption(o => o.setName('action').setDescription('Start or stop watching').setRequired(true)
        .addChoices({ name: 'Add channels', value: 'add' }, { name: 'Remove channels', value: 'remove' })))
    .addSubcommand(s => s.setName('words').setDescription('Manage harmful words, safe phrases and known-good sites')
      .addStringOption(o => o.setName('action').setDescription('What to do').setRequired(true)
        .addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }, { name: 'List', value: 'list' }))
      .addStringOption(o => o.setName('list').setDescription('Which list').setRequired(true)
        .addChoices(...Object.entries(TERM_LISTS).map(([value, name]) => ({ name, value }))))
      .addStringOption(o => o.setName('entry').setDescription('The word, phrase or site').setMaxLength(100))
      .addStringOption(o => o.setName('level').setDescription('For harmful words: how serious (medium if left out)')
        .addChoices({ name: 'Low', value: 'low' }, { name: 'Medium', value: 'medium' }, { name: 'High', value: 'high' })))
    .addSubcommand(s => s.setName('points').setDescription('See or change how much each rule counts')
      .addStringOption(o => o.setName('rule').setDescription('Leave out to see them all')
        .addChoices(...POINT_RULES.map(value => ({ name: RULE_LABELS[value], value }))))
      .addIntegerOption(o => o.setName('points').setDescription('New points, 0 to turn the rule off').setMinValue(0).setMaxValue(100))
      .addBooleanOption(o => o.setName('reset').setDescription('Go back to the default')))
    .addSubcommand(s => s.setName('trial').setDescription('See or change trial mode, which posts alerts without pinging anyone')
      .addStringOption(o => o.setName('mode').setDescription('Leave out to see the current mode').addChoices({ name: 'On', value: 'on' }, { name: 'Off', value: 'off' })))
    .addSubcommand(s => s.setName('status').setDescription('Show what is set up and what needs fixing')),
  // Anyone can see this one, because staff and media may not have a permission in common. Herald checks who clicked.
  new ContextMenuCommandBuilder().setName('Delete and warn').setType(ApplicationCommandType.Message),
].map(command => command.toJSON());

const WATCHABLE = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum] as const;
const WATCH_PERMISSIONS: PermissionResolvable = ['ViewChannel', 'ReadMessageHistory', 'ManageMessages'];
const STAFF_PERMISSIONS: PermissionResolvable = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory', 'MentionEveryone'];
const ROLE_LISTS = { staffRoles: 'staff roles', mediaRoles: 'media roles', trustedRoles: 'trusted roles' } as const;
type RoleList = keyof typeof ROLE_LISTS;

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
const row = (menu: MessageActionRowComponentBuilder): Row => new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(menu);
const channels = (ids: string[]) => ids.map(id => `<#${id}>`).join(' ') || 'none';
const roles = (ids: string[]) => ids.map(id => `<@&${id}>`).join(' ') || 'none';
const people = (ids: string[]) => ids.map(id => `<@${id}>`).join(' ') || 'none';
/** Shows the first 10, because the setup panel has to fit in one message. The status lists everything. */
const short = (show: (ids: string[]) => string, ids: string[]) => show(ids.slice(0, 10)) + (ids.length > 10 ? ` and ${ids.length - 10} more` : '');

/** The `/herald` commands. Everyone who uses them needs Manage Server, and only they see the replies. */
export class Commands {
  constructor(private readonly store: Store, private readonly telegram: boolean, private readonly now: () => number) {}

  private allowed(interaction: ChatInputCommandInteraction | AnySelectMenuInteraction) {
    return interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ?? false;
  }

  async command(interaction: ChatInputCommandInteraction<'cached'>) {
    if (!this.allowed(interaction)) return this.reply(interaction, ['You need the Manage Server permission to change Herald.']);
    switch (interaction.options.getSubcommand()) {
      case 'setup': return interaction.reply({ ...this.setupPanel(interaction.guild), flags: MessageFlags.Ephemeral });
      case 'channels': return interaction.reply({ ...this.channelPanel(interaction.options.getString('action', true) as 'add' | 'remove'), flags: MessageFlags.Ephemeral });
      case 'words': return this.reply(interaction, this.words(interaction));
      case 'points': return this.reply(interaction, this.points(interaction));
      case 'trial': return this.reply(interaction, this.trial(interaction));
      case 'status':
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        return this.reply(interaction, await this.status(interaction.guild));
    }
  }

  async menu(interaction: AnySelectMenuInteraction<'cached'>) {
    if (!this.allowed(interaction)) return interaction.reply({ content: 'You need the Manage Server permission to change Herald.', flags: MessageFlags.Ephemeral });
    const [area, name] = interaction.customId.split(':');
    if (area === 'channels') return interaction.update(this.changeChannels(name as 'add' | 'remove', interaction.values, interaction.guild));
    return interaction.update(this.changeSetup(name, interaction));
  }

  /** Sends lines as one or more private messages. */
  private async reply(interaction: ChatInputCommandInteraction, lines: string[]) {
    const [first, ...rest] = pages(lines);
    if (interaction.deferred) await interaction.editReply(first);
    else await interaction.reply({ content: first, flags: MessageFlags.Ephemeral });
    for (const page of rest) await interaction.followUp({ content: page, flags: MessageFlags.Ephemeral });
  }

  // Setup

  private setupPanel(guild: Guild, notice?: string) {
    const staffChannel = this.store.get('staffChannelId');
    const lists = Object.keys(ROLE_LISTS) as RoleList[];
    const lines = [
      '**Herald setup.** Changes save as soon as you pick.',
      `1. **Staff channel:** ${channels(staffChannel ? [staffChannel] : [])}. Alerts go here. Keep it private.`,
      `2. **Staff roles:** ${short(roles, this.store.get('staffRoles'))}. Pinged for high alerts.`,
      `3. **Media roles:** ${short(roles, this.store.get('mediaRoles'))}. Pinged for medium and high alerts.`,
      `4. **Trusted roles:** ${short(roles, this.store.get('trustedRoles'))}. May post announcements in several channels.`,
      `5. **Admin list:** ${short(people, this.store.get('admins'))}. Pinged when nobody takes a high alert.`,
      ...(notice ? ['', notice] : []),
    ];
    const known = (ids: string[]) => ids.filter(id => guild.roles.cache.has(id)).slice(0, 25);
    const staffMenu = new ChannelSelectMenuBuilder().setCustomId('setup:staffChannelId').setPlaceholder('1. Staff channel').setChannelTypes(ChannelType.GuildText);
    if (staffChannel && guild.channels.cache.has(staffChannel)) staffMenu.setDefaultChannels(staffChannel);
    return {
      content: lines.join('\n'),
      components: [
        row(staffMenu),
        ...lists.map((name, i) => row(new RoleSelectMenuBuilder().setCustomId(`setup:${name}`).setPlaceholder(`${i + 2}. ${ROLE_LISTS[name]}`).setMinValues(0).setMaxValues(25).setDefaultRoles(known(this.store.get(name))))),
        row(new UserSelectMenuBuilder().setCustomId('setup:admins').setPlaceholder('5. Admin list').setMinValues(0).setMaxValues(25).setDefaultUsers(this.store.get('admins').slice(0, 25))),
      ],
      allowedMentions: { parse: [] },
    };
  }

  private changeSetup(name: string, interaction: AnySelectMenuInteraction<'cached'>) {
    let notice = 'Saved.';
    if (name === 'staffChannelId') {
      this.store.set('staffChannelId', interaction.values[0]);
      if (this.store.unwatch([interaction.values[0]])) notice = `Saved. ${channels([interaction.values[0]])} is no longer watched, because it is now the staff channel.`;
    } else if (name === 'admins' && interaction.isUserSelectMenu()) {
      const picked = interaction.values.filter(id => !interaction.users.get(id)?.bot);
      this.store.set('admins', picked);
      if (picked.length < interaction.values.length) notice = 'Saved. Bots were left off the admin list.';
    } else if (Object.hasOwn(ROLE_LISTS, name)) {
      this.store.set(name as RoleList, interaction.values);
    }
    return this.setupPanel(interaction.guild, notice);
  }

  // Watched channels

  private channelPanel(action: 'add' | 'remove', notice?: string) {
    const count = this.store.watched().length;
    return {
      content: [notice, `Herald watches ${plural(count, 'channel')}. Pick up to 25 at a time to ${action}. Threads are included. See the full list with \`/herald status\`.`].filter(Boolean).join('\n'),
      components: [row(new ChannelSelectMenuBuilder().setCustomId(`channels:${action}`).setPlaceholder(action === 'add' ? 'Add channels' : 'Remove channels').setChannelTypes(...WATCHABLE).setMinValues(1).setMaxValues(25))],
    };
  }

  private changeChannels(action: 'add' | 'remove', picked: string[], guild: Guild) {
    if (action === 'remove') {
      const missing = this.store.watched().filter(id => !guild.channels.cache.has(id));
      return this.channelPanel(action, `Removed ${plural(this.store.unwatch([...picked, ...missing]), 'channel')}.`);
    }
    const staffChannel = this.store.get('staffChannelId');
    const added = this.store.watch(picked.filter(id => id !== staffChannel));
    return this.channelPanel(action, `Added ${plural(added, 'channel')}.${staffChannel && picked.includes(staffChannel) ? ' The staff channel can\'t be watched.' : ''}`);
  }

  // Detection

  /** Cleans an entry the same way as messages, or says why it can't be used. */
  private entry(list: TermKind, typed: string): { value: string } | { problem: string } {
    if (list === 'good_site') {
      const site = siteFrom(typed.toLowerCase());
      if (!site) return { problem: 'That doesn\'t look like a site. Try something like `example.com`.' };
      return imitatesOfficialSite(site) ? { problem: 'That site imitates Discord or Steam, so it can\'t be marked as good.' } : { value: site };
    }
    const value = cleanText(typed).text;
    const usable = /[\p{L}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(value) && !/^[\p{L}\p{N}]$/u.test(value);
    return usable ? { value } : { problem: 'Use at least 2 letters or numbers, or an emoji.' };
  }

  private words(interaction: ChatInputCommandInteraction): string[] {
    const action = interaction.options.getString('action', true);
    const list = interaction.options.getString('list', true) as TermKind;
    const name = TERM_LISTS[list];
    if (action === 'list') {
      const terms = this.store.terms(list);
      if (!terms.length) return [`The list of ${name} is empty.${list === 'harmful' ? '' : ' Herald\'s built-in ones still apply.'}`];
      return [`**${plural(terms.length, 'entry', 'entries')} in ${name}**`, ...terms.map(term => `- ${escapeMarkdown(term.value)}${term.level ? ` (${term.level})` : ''}`)];
    }
    const typed = interaction.options.getString('entry');
    if (!typed) return [`Type the entry you want to ${action}.`];
    const entry = this.entry(list, typed);
    if ('problem' in entry) return [entry.problem];
    const shown = `**${escapeMarkdown(entry.value)}**`;
    if (action === 'remove') return [this.store.removeTerm(list, entry.value) ? `Removed ${shown} from ${name}.` : `${shown} isn't on the list of ${name}.`];
    const level = list === 'harmful' ? (interaction.options.getString('level') ?? 'medium') as Level : null;
    const suffix = level ? ` at ${level}` : '';
    switch (this.store.addTerm(list, entry.value, level)) {
      case 'added': return [`Added ${shown} to ${name}${suffix}. It applies to the next message.`];
      case 'updated': return [`Changed ${shown} to ${level}.`];
      case 'exists': return [`${shown} is already in ${name}${suffix}.`];
    }
  }

  private points(interaction: ChatInputCommandInteraction): string[] {
    const rule = interaction.options.getString('rule') as PointRule | null;
    const points = interaction.options.getInteger('points');
    const reset = interaction.options.getBoolean('reset') ?? false;
    const show = (name: PointRule) => {
      const current = this.store.rules().points[name];
      return `${RULE_LABELS[name]}: ${current === DEFAULT_POINTS[name] ? current : `**${current}** (default ${DEFAULT_POINTS[name]})`}`;
    };
    if (!rule) {
      if (points !== null || reset) return ['Choose a rule to change.'];
      return ['**Points for each rule.** 25 or more is low, 45 is medium, 75 is high.', ...POINT_RULES.map(name => `- ${show(name)}`)];
    }
    if (points !== null && reset) return ['Pick new points or a reset, not both.'];
    if (points === null && !reset) return [show(rule)];
    const { [rule]: _, ...others } = this.store.get('points');
    this.store.set('points', reset || points === DEFAULT_POINTS[rule] ? others : { ...others, [rule]: points! });
    return [`Saved. ${show(rule)}`];
  }

  private trial(interaction: ChatInputCommandInteraction): string[] {
    const mode = interaction.options.getString('mode');
    if (mode === 'on' && !this.store.get('trial')) this.store.set('trialSince', this.now());
    if (mode) this.store.set('trial', mode === 'on');
    const on = this.store.get('trial');
    return [`Trial mode is ${mode ? 'now ' : ''}${on ? 'on. Alerts post in the staff channel, but nobody is pinged.' : 'off. Medium and high alerts ping people.'}`];
  }

  // Status

  private async status(guild: Guild): Promise<string[]> {
    const { store } = this;
    const watched = store.watched();
    const staffChannel = store.get('staffChannelId');
    const last = store.get('lastTelegram');
    const problems = await this.problems(guild);
    if (this.telegram && last?.error) problems.push(`The last Telegram message failed (${last.error}). Check the bot token and group.`);
    return [
      '**Herald status**',
      `Trial mode: ${store.get('trial') ? 'on. Alerts post, but nobody is pinged.' : 'off'}`,
      `Telegram: ${!this.telegram ? 'not set up' : !last ? 'set up. Nothing sent yet.' : last.error ? 'set up, but failing' : `set up. Last message sent <t:${Math.floor(last.at / 1000)}:R>.`}`,
      `Staff channel: ${channels(staffChannel ? [staffChannel] : [])}`,
      `Staff roles: ${roles(store.get('staffRoles'))}`,
      `Media roles: ${roles(store.get('mediaRoles'))}`,
      `Trusted roles: ${roles(store.get('trustedRoles'))}`,
      `Admin list: ${people(store.get('admins'))}`,
      '',
      problems.length ? '**Needs fixing**' : 'No problems found.',
      ...problems.map(problem => `- ${problem}`),
      '',
      `**Watching ${plural(watched.length, 'channel')}**`,
      ...watched.map(id => `- <#${id}>`),
    ];
  }

  private async problems(guild: Guild): Promise<string[]> {
    const { store } = this;
    const problems: string[] = [];
    const me = guild.members.me ?? await guild.members.fetchMe();
    const check = (id: string, needed: PermissionResolvable) => {
      const channel = guild.channels.cache.get(id);
      if (!channel) return void problems.push(`<#${id}> no longer exists, or Herald can't see it.`);
      const missing = channel.permissionsFor(me).missing(needed).map(name => name.replace(/(?<=[a-z])(?=[A-Z])/g, ' '));
      if (missing.length) problems.push(`<#${id}> is missing: ${listOf(missing)}.`);
    };

    const staffId = store.get('staffChannelId');
    if (staffId) check(staffId, STAFF_PERMISSIONS);
    else problems.push('No staff channel is set, so alerts have nowhere to go.');
    const watched = store.watched();
    if (!watched.length) problems.push('No channels are watched.');
    for (const id of watched) check(id, WATCH_PERMISSIONS);

    const alerted = [...store.get('staffRoles'), ...store.get('mediaRoles')];
    if (!alerted.length) problems.push('No staff or media roles are set, so alerts ping nobody.');
    const gone = new Set([...alerted, ...store.get('trustedRoles')].filter(id => !guild.roles.cache.has(id)));
    if (gone.size) problems.push(`${plural(gone.size, 'chosen role')} no longer exists. Pick the roles again in \`/herald setup\`.`);

    const admins = store.get('admins');
    if (!admins.length) problems.push('The admin list is empty, so staff roles are pinged again when nobody takes a high alert.');
    const staffChannel: GuildBasedChannel | undefined = staffId ? guild.channels.cache.get(staffId) : undefined;
    for (const id of admins) {
      const member = await guild.members.fetch({ user: id, force: true }).catch(() => null);
      if (!member) problems.push(`<@${id}> left the server but is on the admin list.`);
      else if (staffChannel && !staffChannel.permissionsFor(member).has(PermissionsBitField.Flags.ViewChannel)) problems.push(`<@${id}> can't see the staff channel, so pings won't reach them.`);
    }
    return problems;
  }
}
