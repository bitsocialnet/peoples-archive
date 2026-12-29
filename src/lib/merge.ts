// Two tabs can change the same setting before either sees what the other did.
// This keeps both changes: what differs from `base`, the last one that both had.
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
// An address is its own name, and a vote is known by its signature.
const nameOf = (v: unknown) => (isObject(v) ? (v.cid ?? v.key ?? v.id ?? v.signature) : typeof v === 'string' ? v : undefined);

// The fields of an object, or the things in a list that all have a name of their own.
function partsOf(v: unknown): Map<string, unknown> | undefined {
  if (isObject(v)) return new Map(Object.entries(v));
  if (!Array.isArray(v)) return undefined;
  const parts = new Map(v.map((part: unknown) => [nameOf(part), part]));
  return parts.size === v.length && [...parts.keys()].every((name) => typeof name === 'string') ? (parts as Map<string, unknown>) : undefined;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const revisionOf = (v: unknown) => (isObject(v) && typeof v.revision === 'number' ? v.revision : undefined);

// Where both changed the same thing, the one that is saved last counts.
export function merge(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (same(mine, base)) return theirs;
  if (same(theirs, base)) return mine;
  // Something with a revision was published as a whole, so half of one never goes with half of another.
  const [revision, other] = [revisionOf(mine), revisionOf(theirs)];
  if (revision !== undefined && other !== undefined) return other > revision ? theirs : mine;
  const [here, there] = [partsOf(mine), partsOf(theirs)];
  if (!here || !there || Array.isArray(mine) !== Array.isArray(theirs)) return mine;
  const before = partsOf(base) ?? new Map<string, unknown>();
  // Whoever moved something in a list decides its order.
  const order = (parts: Map<string, unknown>) => [...parts.keys()].filter((name) => before.has(name) && here.has(name));
  const moved = !same(order(here), order(before));
  const [names, others] = (moved ? [here, there] : [there, here]).map((parts) => [...parts.keys()]);
  // What only the other one has goes before whatever comes after it there, or else to the end.
  others.forEach((name, i) => {
    if (names.includes(name)) return;
    const next = names.indexOf(others.slice(i + 1).find((later) => names.includes(later)) ?? '');
    names.splice(next < 0 ? names.length : next, 0, name);
  });
  const merged = names.flatMap((name): [string, unknown][] => {
    if (here.has(name) && there.has(name)) return [[name, merge(before.get(name), here.get(name), there.get(name))]];
    // Only one has it. Either that one added it, or the other took it away.
    return before.has(name) ? [] : [[name, here.has(name) ? here.get(name) : there.get(name)]];
  });
  return Array.isArray(mine) ? merged.map(([, part]) => part) : Object.fromEntries(merged);
}
