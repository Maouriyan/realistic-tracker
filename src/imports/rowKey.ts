/** What makes a bank row "the same" within one account: its type and import hash (a refund isn't its purchase). */
export const rowKey = (r: { type: string; importHash: string | null }): string => `${r.type}|${r.importHash}`;
