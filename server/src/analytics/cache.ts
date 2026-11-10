// Small time-bucketed memo cache. Analytics are pure functions of sim time,
// so results can be reused for `ttlMs` of sim time.
const store = new Map<string, { at: number; v: unknown }>();

export function memo<T>(key: string, t: number, ttlMs: number, fn: () => T): T {
  const hit = store.get(key);
  if (hit && Math.abs(t - hit.at) < ttlMs) return hit.v as T;
  const v = fn();
  store.set(key, { at: t, v });
  if (store.size > 5000) store.delete(store.keys().next().value!);
  return v;
}
/** Permanent memo for values that never change (closed days). */
const forever = new Map<string, unknown>();
export function once<T>(key: string, fn: () => T): T {
  if (forever.has(key)) return forever.get(key) as T;
  const v = fn();
  forever.set(key, v);
  return v;
}
/** Drop live (memo) results, e.g. after an approved write changes the simulation. Closed-day results stay. */
export function invalidate(prefix = '') {
  for (const k of [...store.keys()]) if (k.startsWith(prefix)) store.delete(k);
}
