/** Only the bot's repeat tracker needs hashes, and no page here uses it. */
export const createHash = (): never => {
  throw new Error('Hashing is not available in the design previews.');
};
