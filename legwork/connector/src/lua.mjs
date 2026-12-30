// Small Lua literal reader/writer for SavedVariables and the Legwork inbox file.
// Handles: tables ({ [k]=v, k=v, v }), strings ("..", '..', [[..]]), numbers, true/false/nil, comments.

export function parseAssignments(text) {
  const p = new Parser(text);
  const out = {};
  p.ws();
  while (!p.eof()) {
    const name = p.ident();
    if (!name) throw new Error(`Expected a variable name at ${p.i}`);
    p.ws(); p.expect('='); p.ws();
    out[name] = p.value();
    p.ws();
    if (p.peek() === ';') { p.i++; p.ws(); }
  }
  return out;
}

class Parser {
  constructor(s) { this.s = s; this.i = 0; }
  eof() { return this.i >= this.s.length; }
  peek(n = 0) { return this.s[this.i + n]; }
  expect(c) { if (this.s[this.i] !== c) throw new Error(`Expected '${c}' at ${this.i}, got '${this.s[this.i]}'`); this.i++; }
  ws() {
    for (;;) {
      while (!this.eof() && /\s/.test(this.peek())) this.i++;
      if (this.s.startsWith('--', this.i)) {
        const m = /^--\[(=*)\[/.exec(this.s.slice(this.i, this.i + 20));
        if (m) { const end = this.s.indexOf(`]${m[1]}]`, this.i); this.i = end < 0 ? this.s.length : end + m[1].length + 2; }
        else { const nl = this.s.indexOf('\n', this.i); this.i = nl < 0 ? this.s.length : nl + 1; }
        continue;
      }
      break;
    }
  }
  ident() { const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.s.slice(this.i, this.i + 200)); if (!m) return null; this.i += m[0].length; return m[0]; }
  value() {
    this.ws();
    const c = this.peek();
    if (c === '{') return this.table();
    if (c === '"' || c === "'") return this.string();
    if (c === '[' && /^\[=*\[/.test(this.s.slice(this.i, this.i + 10))) return this.longString();
    const m = /^-?(0x[0-9a-fA-F]+|\d+\.?\d*(e[+-]?\d+)?|\.\d+|inf|nan)/i.exec(this.s.slice(this.i, this.i + 64));
    if (m) { this.i += m[0].length; return Number(m[0]); }
    const id = this.ident();
    if (id === 'true') return true;
    if (id === 'false') return false;
    if (id === 'nil') return null;
    throw new Error(`Unexpected '${c}' at ${this.i}`);
  }
  longString() {
    const m = /^\[(=*)\[/.exec(this.s.slice(this.i, this.i + 20));
    const close = `]${m[1]}]`; const start = this.i + m[0].length;
    const end = this.s.indexOf(close, start);
    this.i = end + close.length;
    let v = this.s.slice(start, end); if (v.startsWith('\n')) v = v.slice(1); return v;
  }
  string() {
    const q = this.peek(); this.i++;
    let out = '';
    while (!this.eof()) {
      const c = this.s[this.i++];
      if (c === q) return out;
      if (c === '\\') {
        const n = this.s[this.i++];
        const map = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', '\\': '\\', '"': '"', "'": "'", '\n': '\n' };
        if (n in map) out += map[n];
        else if (/\d/.test(n)) {
          let d = n; while (d.length < 3 && /\d/.test(this.s[this.i])) d += this.s[this.i++];
          out += String.fromCharCode(Number(d));
        } else out += n;
      } else out += c;
    }
    throw new Error('Unterminated string');
  }
  table() {
    this.expect('{');
    const arr = []; const obj = {}; let hasKeys = false;
    for (;;) {
      this.ws();
      if (this.peek() === '}') { this.i++; break; }
      let key;
      if (this.peek() === '[' && !/^\[=*\[/.test(this.s.slice(this.i, this.i + 10))) {
        this.i++; key = this.value(); this.ws(); this.expect(']'); this.ws(); this.expect('=');
        hasKeys = true; obj[key] = this.value();
      } else {
        const save = this.i; const id = this.ident(); this.ws();
        if (id && this.peek() === '=' && this.peek(1) !== '=') { this.i++; hasKeys = true; obj[id] = this.value(); }
        else { this.i = save; arr.push(this.value()); }
      }
      this.ws();
      if (this.peek() === ',' || this.peek() === ';') this.i++;
    }
    if (!hasKeys) return arr;
    arr.forEach((v, idx) => { obj[idx + 1] = v; });
    // Integer keys 1..n with nothing else: an array.
    const ks = Object.keys(obj);
    if (ks.length && ks.every((k, i) => k === String(i + 1))) return ks.map(k => obj[k]);
    return obj;
  }
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = new Set('and break do else elseif end false for function goto if in local nil not or repeat return then true until while'.split(' '));

export function toLua(v, indent = '') {
  if (v === null || v === undefined) return 'nil';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  if (typeof v === 'string') return luaString(v);
  const inner = indent + '  ';
  if (Array.isArray(v)) {
    if (!v.length) return '{}';
    return '{\n' + v.map(x => inner + toLua(x, inner) + ',').join('\n') + '\n' + indent + '}';
  }
  const ks = Object.keys(v).filter(k => v[k] !== undefined && v[k] !== null);
  if (!ks.length) return '{}';
  return '{\n' + ks.map(k => {
    const key = IDENT.test(k) && !RESERVED.has(k) ? k : (/^-?\d+$/.test(k) ? `[${k}]` : `[${luaString(k)}]`);
    return `${inner}${key} = ${toLua(v[k], inner)},`;
  }).join('\n') + '\n' + indent + '}';
}

function luaString(s) {
  return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, c => '\\' + c.charCodeAt(0)) + '"';
}
