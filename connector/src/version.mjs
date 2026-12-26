// One version for the connector, the extension manifest and the addon (build.mjs keeps them in step).
export const VERSION = '0.32.6';

// a newer than b? Every number counts (0.5.0.1 is a hotfix of 0.5.0), and "6.20.0-beta1" comes before 6.20.0.
export function newer(a, b) {
  const cut = v => { const [main, ...pre] = String(v || '').trim().replace(/^v/i, '').split('-'); return [main.split('.').map(x => parseInt(x, 10) || 0), pre.join('-')]; };
  const [x, xp] = cut(a), [y, yp] = cut(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return !xp && !!yp;
}
