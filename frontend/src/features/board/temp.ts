/** Ids of items created optimistically, before the server answers. */
export const TEMP_PREFIX = 'temp-';

export function tempId(): string {
  return `${TEMP_PREFIX}${crypto.randomUUID()}`;
}

export function isTemp(id: string): boolean {
  return id.startsWith(TEMP_PREFIX);
}
