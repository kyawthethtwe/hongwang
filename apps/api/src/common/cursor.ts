/** Keyset cursor for newest-first pages: the last row's time and id, base64url. */
export const encodeTimeCursor = (at: Date, id: string) => Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');

export function decodeTimeCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  const [raw, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const at = new Date(raw ?? '');
  if (!id || Number.isNaN(at.getTime()) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return { at, id };
}
