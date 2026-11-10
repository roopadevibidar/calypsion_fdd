/** Deterministic hash in [0,1). */
export const rnd = (i: number, k = 0) => {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
/** Smooth deterministic noise in roughly [-1,1] for time t (minutes), seeded. */
export const smooth = (tMin: number, seed: number) =>
  Math.sin(tMin * 0.037 + seed) * 0.5 + Math.sin(tMin * 0.0071 + seed * 2.3) * 0.3 + Math.sin(tMin * 0.21 + seed * 5.1) * 0.2;
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export const strSeed = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 100003; return h; };
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const avg = (a: number[]) => (a.length ? a.reduce((p, c) => p + c, 0) / a.length : NaN);
export const round = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
