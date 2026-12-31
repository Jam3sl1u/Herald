/** An error whose message Herald wrote, so it is safe to print. */
export class SetupError extends Error {}

/**
 * The parts of an error that are safe to print. Discord, Telegram and database errors can contain
 * tokens, message text and IDs, so only their codes are kept.
 */
export function describeError(error: unknown): string {
  if (error instanceof SetupError) return error.message;
  const { code, status } = (typeof error === 'object' && error ? error : {}) as { code?: unknown; status?: unknown };
  const parts: string[] = [];
  if (typeof code === 'number' || (typeof code === 'string' && /^[A-Z](?:[A-Za-z_]{2,40}|[A-Z0-9_]{2,40})$/.test(code))) parts.push(`code ${code}`);
  if (typeof status === 'number') parts.push(`HTTP ${status}`);
  return parts.join(', ') || 'unknown error';
}

export const log = {
  info: (message: string) => console.log(message),
  error: (context: string, error: unknown) => console.error(`${context}: ${describeError(error)}`),
};
