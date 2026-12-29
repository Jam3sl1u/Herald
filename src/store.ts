import Database from 'better-sqlite3';
import { SetupError } from './log.js';
import type { Copy } from './repeats.js';
import { DEFAULT_POINTS, type PointRule } from './rules.js';
import { MIGRATIONS } from './schema.js';
import { isHigher, type Level, type Reason, type Rules } from './score.js';

export type Alert = {
  id: number;
  authorId: string;
  /** Null once the alert has expired. */
  authorName: string | null;
  content: string | null;
  joinedAt: number | null;
  fingerprint: string;
  level: Level;
  score: number;
  reasons: Reason[];
  edited: boolean;
  flaggedBy: string | null;
  status: 'open' | 'claimed' | 'deleted';
  claimedBy: string | null;
  deletedBy: string | null;
  deletedAt: number | null;
  warning: 'pending' | 'sent' | 'failed' | 'unconfirmed' | null;
  staffChannelId: string | null;
  staffMessageId: string | null;
  dirty: boolean;
  /** The highest level staff were told about. Set in trial mode too, so ending the trial pings nobody about old alerts. */
  pingedLevel: Level | null;
  telegram: 'pending' | 'sent' | 'failed' | null;
  telegramTries: number;
  telegramNextAt: number | null;
  highSince: number | null;
  /** When nobody had taken it in time, and when the ping about that got through. */
  escalatedAt: number | null;
  backupPingedAt: number | null;
  createdAt: number;
  lastCopyAt: number;
};
export type NewAlert = Pick<Alert, 'authorId' | 'fingerprint' | 'level' | 'score' | 'reasons' | 'joinedAt' | 'createdAt'> & { authorName: string; content: string; flaggedBy?: string };
export type SavedCopy = Copy & { removedAt: number | null };

export type Settings = {
  staffChannelId: string | null;
  staffRoles: string[];
  mediaRoles: string[];
  trustedRoles: string[];
  /** People, not roles. */
  admins: string[];
  points: Partial<Record<PointRule, number>>;
  trial: boolean;
  trialSince: number | null;
  /** The last daily summary: its Pacific date, and when it was made. */
  lastSummary: { date: string; at: number } | null;
  /** When alerts that were cleared but not removed were last tried again. */
  lastCleanup: number;
  /** Pages of a summary that still have to be posted. */
  summaryPages: string[];
  /** When Herald was last connected and up to date. */
  lastSeenAt: number | null;
  /** How the last Telegram message went. `error` is null when it worked. */
  lastTelegram: { at: number; error: string | null } | null;
};
const DEFAULT_SETTINGS: Settings = { staffChannelId: null, staffRoles: [], mediaRoles: [], trustedRoles: [], admins: [], points: {}, trial: true, trialSince: null, lastSummary: null, summaryPages: [], lastCleanup: 0, lastSeenAt: null, lastTelegram: null };

/** Stands before the newer text in an edited alert. */
export const EDITED_TO = '\n\n[edited to]\n';
export type TermKind = 'harmful' | 'safe_phrase' | 'good_site';
export type Term = { value: string; level: Level | null };

type Row = Record<string, unknown>;
function toAlert(row: Row): Alert {
  const alert = Object.fromEntries(Object.entries(row).map(([name, value]) => [name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()), value]));
  return { ...alert, reasons: JSON.parse(row.reasons as string), edited: row.edited === 1, dirty: row.dirty === 1 } as Alert;
}

/** Everything Herald remembers. All calls are synchronous, and each change is all-or-nothing. */
export class Store {
  readonly db: Database.Database;

  constructor(path: string) {
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('secure_delete = ON');
    const version = this.db.pragma('user_version', { simple: true }) as number;
    if (version > MIGRATIONS.length) {
      this.db.close();
      throw new SetupError('The database was made by a newer version of Herald. Update Herald first.');
    }
    this.db.transaction(() => {
      for (const sql of MIGRATIONS.slice(version)) this.db.exec(sql);
      this.db.pragma(`user_version = ${MIGRATIONS.length}`);
    })();
  }

  close() { this.db.close(); }

  private run(sql: string, ...values: unknown[]) { return this.db.prepare(sql).run(...values).changes; }
  private one(sql: string, ...values: unknown[]) {
    const row = this.db.prepare(sql).get(...values) as Row | undefined;
    return row ? toAlert(row) : null;
  }

  // Alerts

  /** Saves an alert and its copies. Returns null when every copy already belongs to another alert. */
  createAlert(alert: NewAlert, copies: Copy[]): Alert | null {
    return this.db.transaction(() => {
      const fresh = copies.filter(copy => !this.alertForMessage(copy.messageId));
      if (!fresh.length) return null;
      const { lastInsertRowid } = this.db.prepare(`
        INSERT INTO alerts (author_id, author_name, content, joined_at, fingerprint, level, score, reasons, flagged_by, high_since, created_at, last_copy_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        alert.authorId, alert.authorName, alert.content, alert.joinedAt, alert.fingerprint, alert.level, alert.score, JSON.stringify(alert.reasons),
        alert.flaggedBy ?? null, alert.level === 'high' ? alert.createdAt : null, alert.createdAt, Math.max(...fresh.map(copy => copy.at)));
      this.addCopies(Number(lastInsertRowid), fresh);
      return this.alert(Number(lastInsertRowid));
    })();
  }

  alert(id: number) { return this.one('SELECT * FROM alerts WHERE id = ?', id); }

  alertForMessage(messageId: string) {
    return this.one('SELECT a.* FROM alerts a JOIN alert_messages m ON m.alert_id = a.id WHERE m.message_id = ?', messageId);
  }

  /** The newest unfinished alert for this person and message whose last copy was posted at or after `since`. */
  recentAlert(authorId: string, fingerprint: string, since: number) {
    return this.one(`SELECT * FROM alerts WHERE author_id = ? AND fingerprint = ? AND last_copy_at >= ? AND status <> 'deleted' AND content IS NOT NULL ORDER BY id DESC LIMIT 1`, authorId, fingerprint, since);
  }

  copies(alertId: number): SavedCopy[] {
    return this.db.prepare('SELECT message_id AS messageId, channel_id AS channelId, posted_at AS at, removed_at AS removedAt FROM alert_messages WHERE alert_id = ? ORDER BY posted_at, message_id').all(alertId) as SavedCopy[];
  }

  /** Adds copies that are not in any alert yet, and returns how many were added. */
  addCopies(alertId: number, copies: Copy[]): number {
    return this.db.transaction(() => {
      let added = 0;
      for (const copy of copies) {
        if (!this.run('INSERT INTO alert_messages (message_id, alert_id, channel_id, posted_at, removed_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (message_id) DO NOTHING', copy.messageId, alertId, copy.channelId, copy.at, copy.removedAt ?? null)) continue;
        this.run('UPDATE alerts SET last_copy_at = max(last_copy_at, ?), dirty = 1 WHERE id = ?', copy.at, alertId);
        added++;
      }
      return added;
    })();
  }

  /** Raises an alert's level, or its score within the same level. Returns false, changing nothing, when it wouldn't go up. */
  raise(id: number, to: { level: Level; score: number; reasons: Reason[] }, at: number): boolean {
    const current = this.alert(id);
    if (!current || isHigher(current.level, to.level) || (to.level === current.level && to.score <= current.score)) return false;
    this.run('UPDATE alerts SET level = ?, score = ?, reasons = ?, high_since = ?, dirty = 1 WHERE id = ?', to.level, to.score, JSON.stringify(to.reasons), current.highSince ?? (to.level === 'high' ? at : null), id);
    return true;
  }

  /** Notes that a flagged message was edited. `newText` is added below the original when the edit made things worse. */
  markEdited(id: number, newText?: string) {
    this.run('UPDATE alerts SET edited = 1, content = content || ?, dirty = 1 WHERE id = ?', newText === undefined ? '' : EDITED_TO + newText, id);
  }

  /** Alerts for the same person before this one. Alerts are kept for 30 days. */
  earlierAlerts(id: number): number {
    return this.db.prepare('SELECT count(*) FROM alerts WHERE id < ? AND content IS NOT NULL AND author_id = (SELECT author_id FROM alerts WHERE id = ?)').pluck().get(id, id) as number;
  }

  // The staff post

  /** Alerts whose staff post is missing or out of date, oldest first. Low alerts have no post. */
  unsynced() { return this.db.prepare(`SELECT id FROM alerts WHERE dirty = 1 AND (level <> 'low' OR staff_message_id IS NOT NULL) ORDER BY id`).pluck().all() as number[]; }
  posted(id: number, channelId: string, messageId: string, announced: Level, changed = false) {
    this.run('UPDATE alerts SET staff_channel_id = ?, staff_message_id = ?, pinged_level = ?, dirty = ? WHERE id = ?', channelId, messageId, announced, changed ? 1 : 0, id);
  }
  synced(id: number, announced: Level, changed = false) { this.run('UPDATE alerts SET pinged_level = ?, dirty = ? WHERE id = ?', announced, changed ? 1 : 0, id); }
  /** Forgets a staff post that someone deleted, so a new one is made. */
  unpost(id: number) { this.run('UPDATE alerts SET staff_channel_id = NULL, staff_message_id = NULL, dirty = 1 WHERE id = ?', id); }

  // Summary

  private many(sql: string, ...values: unknown[]) { return (this.db.prepare(sql).all(...values) as Row[]).map(toAlert); }
  lowAlerts(after: number, upTo: number) { return this.many(`SELECT * FROM alerts WHERE level = 'low' AND created_at > ? AND created_at <= ? ORDER BY id`, after, upTo); }
  /** Alerts Herald made itself, not ones staff flagged by hand. */
  alertsSince(after: number) { return this.many('SELECT * FROM alerts WHERE flagged_by IS NULL AND created_at > ? ORDER BY id', after); }

  // Cleanup

  /** Alerts made before a time. Ones already cleared are included only when asked for. */
  expired(before: number, withCleared: boolean) {
    return this.db.prepare('SELECT id FROM alerts WHERE created_at < ? AND (content IS NOT NULL OR ?) ORDER BY id').pluck().all(before, withCleared ? 1 : 0) as number[];
  }
  /** Empties an alert until its post can be updated. Its messages count as new again, and nothing more is sent about it. */
  clear(id: number) {
    this.run('UPDATE alerts SET content = NULL, author_name = NULL, dirty = 0, telegram = NULL WHERE id = ?', id);
    this.run('DELETE FROM alert_messages WHERE alert_id = ?', id);
  }
  remove(id: number) { this.run('DELETE FROM alerts WHERE id = ?', id); }
  /** Empties the database's log file, which can still hold old text. */
  emptyLog() { this.db.pragma('wal_checkpoint(TRUNCATE)'); }

  // Backup ping

  /** Marks high alerts that nobody has taken since `before`, and returns them. Each alert is returned once. */
  escalate(before: number, now: number) {
    return this.db.prepare(`UPDATE alerts SET escalated_at = ? WHERE level = 'high' AND status = 'open' AND flagged_by IS NULL AND content IS NOT NULL AND escalated_at IS NULL AND high_since <= ? RETURNING id`).pluck().all(now, before) as number[];
  }
  /** Marked alerts whose ping hasn't got through, unless someone has them now. */
  backupPingsDue() { return this.db.prepare(`SELECT id FROM alerts WHERE status = 'open' AND content IS NOT NULL AND escalated_at IS NOT NULL AND backup_pinged_at IS NULL ORDER BY id`).pluck().all() as number[]; }
  /** Also used in trial mode, so that ending the trial doesn't ping about old alerts. */
  backupPinged(id: number, now: number) { this.run('UPDATE alerts SET escalated_at = coalesce(escalated_at, ?), backup_pinged_at = ? WHERE id = ?', now, now, id); }

  /** Forgets every ping still waiting, so that ending the trial doesn't send them. */
  clearBackupPings(now: number) { this.run('UPDATE alerts SET backup_pinged_at = ? WHERE escalated_at IS NOT NULL AND backup_pinged_at IS NULL', now); }

  // Telegram

  /** Asks for a Telegram message about an alert. */
  queueTelegram(id: number, at: number) { this.run(`UPDATE alerts SET telegram = 'pending', telegram_tries = 0, telegram_next_at = ? WHERE id = ?`, at, id); }
  telegramDue(now: number) { return this.db.prepare(`SELECT id FROM alerts WHERE telegram = 'pending' AND telegram_next_at <= ? ORDER BY telegram_next_at, id`).pluck().all(now) as number[]; }
  /** Records one try. After the last one, the alert says that Telegram failed. */
  telegramTried(id: number, sent: boolean, nextAt: number) {
    this.run(`UPDATE alerts SET telegram_tries = telegram_tries + 1, telegram_next_at = ?, telegram = CASE WHEN ? THEN 'sent' WHEN telegram_tries >= 2 THEN 'failed' ELSE 'pending' END WHERE id = ?`, nextAt, sent ? 1 : 0, id);
    this.run(`UPDATE alerts SET dirty = 1 WHERE id = ? AND telegram = 'failed'`, id);
  }
  telegramLater(id: number, at: number) { this.run('UPDATE alerts SET telegram_next_at = ? WHERE id = ?', at, id); }
  dropTelegram(id: number) { this.run('UPDATE alerts SET telegram = NULL WHERE id = ?', id); }

  /** Flagged messages in a channel that still exist as far as Herald knows. */
  messagesIn(channelId: string) { return this.db.prepare('SELECT message_id FROM alert_messages WHERE channel_id = ? AND removed_at IS NULL').pluck().all(channelId) as string[]; }

  /** Notes that a flagged message no longer exists. Returns its alert the first time, otherwise null. */
  markRemoved(messageId: string, at: number): number | null {
    return this.db.transaction(() => {
      if (!this.run('UPDATE alert_messages SET removed_at = ? WHERE message_id = ? AND removed_at IS NULL', at, messageId)) return null;
      const { id } = this.alertForMessage(messageId)!;
      this.run('UPDATE alerts SET dirty = 1 WHERE id = ?', id);
      return id;
    })();
  }

  // Ownership. Each is one conditional update, and returns false when someone else got there first.

  claim(id: number, by: string) {
    return this.run(`UPDATE alerts SET status = 'claimed', claimed_by = ?, dirty = 1 WHERE id = ? AND status = 'open'`, by, id) === 1;
  }
  handBack(id: number, from: string) {
    return this.run(`UPDATE alerts SET status = 'open', claimed_by = NULL, dirty = 1 WHERE id = ? AND status = 'claimed' AND claimed_by = ?`, id, from) === 1;
  }
  takeOver(id: number, from: string, by: string) {
    return this.run(`UPDATE alerts SET claimed_by = ?, dirty = 1 WHERE id = ? AND status = 'claimed' AND claimed_by = ?`, by, id, from) === 1;
  }
  /** Records the decision to delete, before anything is deleted, so it can only happen once. */
  markDeleted(id: number, by: string, at: number) {
    return this.run(`UPDATE alerts SET status = 'deleted', deleted_by = ?, deleted_at = ?, warning = 'pending', dirty = 1 WHERE id = ? AND status <> 'deleted'`, by, at, id) === 1;
  }

  /** Puts an alert back as it was, when not one copy could be deleted. */
  /** Turns a low alert into one that staff picked by hand, so that it gets a post. */
  flagByHand(id: number, by: string) { this.run(`UPDATE alerts SET flagged_by = ?, level = 'medium', dirty = 1 WHERE id = ? AND level = 'low'`, by, id); }

  undoDelete(id: number) {
    this.run(`UPDATE alerts SET status = iif(claimed_by IS NULL, 'open', 'claimed'), deleted_by = NULL, deleted_at = NULL, warning = NULL, dirty = 1 WHERE id = ? AND status = 'deleted'`, id);
  }
  setWarning(id: number, warning: NonNullable<Alert['warning']>) { this.run('UPDATE alerts SET warning = ?, dirty = 1 WHERE id = ?', warning, id); }
  /** After a stop nobody knows whether these arrived. A missed warning is better than two. */
  closeUnfinishedWarnings() { this.run(`UPDATE alerts SET warning = 'unconfirmed', dirty = 1 WHERE warning = 'pending'`); }

  // Settings

  get<K extends keyof Settings>(key: K): Settings[K] {
    const value = this.db.prepare('SELECT value FROM settings WHERE key = ?').pluck().get(key) as string | undefined;
    return value === undefined ? structuredClone(DEFAULT_SETTINGS[key]) : JSON.parse(value);
  }
  set<K extends keyof Settings>(key: K, value: Settings[K]) {
    this.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
  }

  watched() { return this.db.prepare('SELECT channel_id FROM watched_channels ORDER BY rowid').pluck().all() as string[]; }
  watch(channelIds: string[]) {
    return this.db.transaction(() => channelIds.reduce((count, id) => count + this.run('INSERT INTO watched_channels VALUES (?) ON CONFLICT DO NOTHING', id), 0))();
  }
  unwatch(channelIds: string[]) {
    return this.db.transaction(() => channelIds.reduce((count, id) => count + this.run('DELETE FROM watched_channels WHERE channel_id = ?', id), 0))();
  }

  terms(kind: TermKind) { return this.db.prepare('SELECT value, level FROM terms WHERE kind = ? ORDER BY value').all(kind) as Term[]; }
  addTerm(kind: TermKind, value: string, level: Level | null = null): 'added' | 'updated' | 'exists' {
    const current = this.terms(kind).find(term => term.value === value);
    if (current?.level === level) return 'exists';
    this.run('INSERT INTO terms (kind, value, level) VALUES (?, ?, ?) ON CONFLICT (kind, value) DO UPDATE SET level = excluded.level', kind, value, level);
    return current ? 'updated' : 'added';
  }
  removeTerm(kind: TermKind, value: string) { return this.run('DELETE FROM terms WHERE kind = ? AND value = ?', kind, value) === 1; }

  /** The scoring rules with every admin change applied. */
  rules(): Rules {
    return {
      points: { ...DEFAULT_POINTS, ...this.get('points') },
      harmful: this.terms('harmful').map(term => ({ value: term.value, level: term.level! })),
      safePhrases: this.terms('safe_phrase').map(term => term.value),
      goodSites: this.terms('good_site').map(term => term.value),
    };
  }
}
