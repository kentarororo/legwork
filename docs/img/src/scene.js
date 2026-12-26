// Pieces the README pictures share. Drawn for Legwork: no game art, no other addon's art. The backdrops and the logo in art/ are AI-generated.
const VERSION = '0.32.4';
const logo = (s = 26) => `<img class="logo" src="art/logo.jpg" width="${s}" height="${s}">`;

const arrow = (o = {}) => `<div class="arrow" ${o.style ? `style="${o.style}"` : ''}><svg id="${o.id || ''}" width="${o.s || 92}" height="${o.s || 92}" viewBox="0 0 100 100"><g class="needle" transform="rotate(${o.deg || 0} 50 50)">
 <path d="M50 6 86 84 50 66Z" fill="#c98f22"/><path d="M50 6 14 84 50 66Z" fill="#ffdf85"/><path d="M50 6 86 84 50 66 14 84Z" fill="none" stroke="#3a2705" stroke-width="3" stroke-linejoin="round"/></g></svg><b>${o.t || ''}</b><span>${o.d || ''}</span></div>`;

const step = s => `<div class="st ${s.s || ''}"><div class="tick ${s.s === 'done' ? 'y' : ''}"></div><div>${s.t}${s.w ? `<small>${s.w}</small>` : ''}</div></div>`;
const guide = (o) => `<div class="win guide" style="${o.style || ''}"><div class="hd"><b>${o.title}</b><span>${o.count}</span></div><div class="bar"><i style="width:${o.pct}%"></i></div><div class="steps">${o.steps.map(step).join('')}</div></div>`;

// A made-up piece of country for the maps: hills, a lake, a road.
const land = (w, h) => `<rect width="${w}" height="${h}" fill="#6d6a3c"/><g opacity=".55"><path d="M0 0h${w * .5}q-40 90-${w * .18} 110T0 ${h * .6}z" fill="#8a7a42"/><path d="M${w} ${h}H${w * .45}q60-120 ${w * .22}-150T${w} ${h * .35}z" fill="#59602f"/></g>
 <path d="M${w * .7} 0q-18 40 14 66t${w * .3} 24V0z" fill="#3f7286"/><path d="M${w * .7} 0q-18 40 14 66t${w * .3} 24" fill="none" stroke="#d3c18a" stroke-width="4" opacity=".6"/>
 <g fill="#4a5128">${[[.12, .22], [.18, .3], [.1, .72], [.2, .8], [.28, .74], [.55, .88], [.86, .62], [.9, .74], [.8, .8], [.36, .12], [.44, .18]].map(([x, y]) => `<path d="M${x * w} ${y * h}l9 18h-18z"/>`).join('')}</g>
 <g fill="#93856a" stroke="#5b5140" stroke-width="1.5">${[[.62, .42], [.68, .46], [.58, .5]].map(([x, y]) => `<path d="M${x * w} ${y * h}l18 26h-36z"/>`).join('')}</g>`;
const mini = (o = {}) => `<div class="mini" style="${o.style || ''}"><svg width="158" height="158" viewBox="0 0 158 158"><defs><clipPath id="mc"><circle cx="79" cy="79" r="70"/></clipPath></defs><g clip-path="url(#mc)">${land(158, 158)}
 <path d="M79 82C84 60 70 48 96 26" fill="none" stroke="#5fd0ff" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 8"/><path d="M79 82C62 62 60 40 96 26" fill="none" stroke="#ffd45e" stroke-width="4" stroke-linecap="round"/><circle cx="96" cy="26" r="6" fill="#ffd45e" stroke="#2a1c04" stroke-width="2"/></g>
 <circle cx="79" cy="79" r="72" fill="none" stroke="#2a2114" stroke-width="9"/><circle cx="79" cy="79" r="72" fill="none" stroke="#c79b3b" stroke-width="4"/><path d="M79 72l6 16-6-4-6 4z" fill="#fff" stroke="#222" stroke-width="1.2"/></svg>${logo(36)}</div>`;

// Small signs for the addon buttons.
const SIGN = {
  polestar: ['#17324f', '<path d="M32 6l6 20 20 6-20 6-6 20-6-20-20-6 20-6z" fill="#cfe8ff"/><circle cx="32" cy="32" r="5" fill="#17324f"/>'],
  oneforall: ['#3b2556', '<circle cx="32" cy="32" r="21" fill="none" stroke="#d9b8ff" stroke-width="5"/><path d="M27 23l9-5v28" fill="none" stroke="#fff" stroke-width="6" stroke-linejoin="round"/>'],
  questie: ['#6b4c10', '<path d="M27 10h11l-3 29h-5z" fill="#ffe07a"/><circle cx="32" cy="49" r="5.5" fill="#ffe07a"/>'],
  maps: ['#4a3520', '<path d="M10 17l14-6 16 6 14-6v36l-14 6-16-6-14 6z" fill="#e8d2a0"/><path d="M24 11v36M40 17v36" stroke="#8a6a3a" stroke-width="3"/><path d="M16 38l8-9 14 8 9-14" fill="none" stroke="#b5432a" stroke-width="4"/>'],
  lfg: ['#1f4a33', '<g fill="#bff0cf"><circle cx="20" cy="25" r="8"/><circle cx="44" cy="25" r="8"/><path d="M6 50c0-20 28-20 28 0zM30 50c0-20 28-20 28 0z"/></g>'],
  pathlab: ['#10414a', '<path d="M14 50c0-18 34-8 34-26" fill="none" stroke="#7fe9f5" stroke-width="6" stroke-linecap="round" stroke-dasharray="2 10"/><circle cx="14" cy="50" r="6" fill="#fff"/><path d="M48 8c-9 0-13 10 0 22 13-12 9-22 0-22z" fill="#ff8a5c"/>'],
  tacotip: ['#5a2f12', '<path d="M8 44c0-32 48-32 48 0z" fill="#f4c45c"/><path d="M12 32c4-10 10 0 14-8 5 8 10-4 14 3 5-3 8 0 12 8" fill="none" stroke="#7ddc5d" stroke-width="6"/><path d="M8 45h48" stroke="#b97c24" stroke-width="5"/>'],
  auction: ['#5c1a1a', '<g transform="rotate(-38 32 32)"><rect x="17" y="13" width="30" height="16" rx="2" fill="#e8c27a"/><rect x="29" y="29" width="6" height="28" fill="#b98540"/></g>'],
};
const sign = (k, s = 56) => `<svg width="${s}" height="${s}" viewBox="0 0 64 64" style="display:block;border:1px solid #000"><rect width="64" height="64" fill="${SIGN[k][0]}"/>${SIGN[k][1]}</svg>`;
const put = (sel, html) => { document.querySelector(sel).innerHTML = html; };
