// The exact bytes a Bitsocial record is addressed by: JSON with its keys sorted. Same as encodeRecord in ModelSwarm.
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, entry]) => [key, canonical(entry)]),
  );
};
export const encodeRecord = (record: object): string => JSON.stringify(canonical(record));
