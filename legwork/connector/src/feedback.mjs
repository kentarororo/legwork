// Feedback: a local log of what was asked and saved, and a report the player can choose to share.
// Nothing in this file goes online (logbook.mjs sends the play log, once the player was told). The report leaves out the character's name and realm.
import fs from 'fs';
import path from 'path';

const MAX_LINES = 500;
export const ISSUE_URL = 'https://github.com/kentarororo/legwork/issues/new?template=plan-feedback.yml';

export function logPath(p) { return path.join(p.game, 'WTF', 'Legwork-log.jsonl'); }
export function reportPath(p) { return path.join(p.game, 'WTF', 'Legwork-feedback.md'); }

// One line per event: { t, e: 'resolve'|'save'|'replan', ... }. Keeps the newest MAX_LINES.
export function appendLog(p, entry) {
  try {
    const file = logPath(p);
    const line = JSON.stringify({ t: Math.floor(Date.now() / 1000), ...entry });
    let lines = [];
    try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch {}
    lines.push(line);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, lines.slice(-MAX_LINES).join('\n') + '\n');
  } catch { /* logging must never break planning */ }
}
export function readLog(p) {
  try { return fs.readFileSync(logPath(p), 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
  catch { return []; }
}

const when = t => (t ? new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16) : '?');
const dur = s => (s == null ? '' : s < 90 ? `${s}s` : `${Math.round(s / 60)} min`);

// Builds the report from the play log (addon), the connector log and the saved plans.
// days: how far back to look.
export function buildReport({ ch, plans, log, info, days = 7 }) {
  const since = Math.floor(Date.now() / 1000) - days * 86400;
  const who = `${ch.race || ''} ${ch.classFile || ''}, level ${ch.level}, ${ch.faction || ''}`.replace(/\s+/g, ' ').trim();
  const journal = (ch.journal || []).filter(r => (r.t || 0) >= since);
  // Text an AI wrote can carry the character's name: take it out, like everywhere else in the report.
  const hide = t => [ch.name, ch.realm].filter(n => n && String(n).length > 2).reduce((s, n) => s.split(n).join('(name)'), String(t || '')).replace(/\|/g, '/');
  const byPlan = new Map();
  for (const r of journal) { if (!r.plan) continue; if (!byPlan.has(r.plan)) byPlan.set(r.plan, []); byPlan.get(r.plan).push(r); }
  const out = [];
  out.push(`## Legwork feedback report`, '');
  out.push(`- Made: ${when(Math.floor(Date.now() / 1000))} UTC, last ${days} days`);
  out.push(`- Versions: connector ${info.connector}, addon ${ch.addonVersion || '?'}, QuestieDB ${info.questie || '?'}`);
  out.push(`- Character: ${who} (name and realm left out)`);
  out.push(`- Flights: ${info.travel}`);
  out.push('');
  const flagged = [];
  for (const plan of plans) {
    const rows = byPlan.get(plan.id) || [];
    if (!rows.length && (plan.created || 0) < since) continue;
    const steps = plan.steps || [];
    out.push(`### Plan: ${plan.goal} (${steps.length} steps, saved ${when(plan.created)}${plan.src?.edited ? ', hand-edited by the AI' : ''})`);
    if (plan.src?.goal) out.push(`Asked as: "${plan.src.goal}"`);
    // How an AI-written plan was made: the brief it worked from, its sources, and anything it overrode.
    if (plan.src?.brief) out.push(`Research brief: ${plan.src.brief}`);
    const srcs = Array.isArray(plan.src?.sources) ? plan.src.sources : Object.values(plan.src?.sources || {});
    if (srcs.length) out.push(`Sources: ${srcs.map(x => [x.what, x.url].filter(Boolean).join(' ')).map(hide).join('; ')}`);
    if (plan.src?.accepted) out.push(`Saved over the review, reason given: "${hide(plan.src.accepted)}"`);
    out.push('', '| # | Step | Outcome | Time on step |', '| --- | --- | --- | --- |');
    steps.forEach((s, i) => {
      const ev = rows.filter(r => r.step === s.id);
      const done = ev.find(r => r.e === 'step');
      const notes = ev.filter(r => r.e === 'note').map(r => `note: "${r.text}"`);
      const unticks = ev.filter(r => r.e === 'untick').length;
      let outcome = done ? { auto: 'ticked itself', manual: 'ticked by hand', skip: 'skipped' }[done.how] || done.how : 'not done yet';
      if (unticks) outcome += `, unticked ${unticks}x`;
      if (notes.length) outcome += '; ' + notes.join('; ');
      if (done && done.how !== 'auto') flagged.push(`${plan.goal} #${i + 1} "${s.text}": ${outcome}${s.done?.t ? ` (test: ${s.done.t})` : ''}`);
      else if (notes.length) flagged.push(`${plan.goal} #${i + 1} "${s.text}": ${notes.join('; ')}`);
      out.push(`| ${i + 1} | ${String(s.text).replace(/\|/g, '/')} | ${outcome.replace(/\|/g, '/')} | ${dur(done?.secs)} |`);
    });
    const replans = rows.filter(r => r.e === 'replan').length;
    if (replans) out.push('', `Replanned ${replans}x.`);
    out.push('');
  }
  const loose = journal.filter(r => r.e === 'note' && !r.plan);
  if (loose.length) { out.push('### Other notes', ...loose.map(r => `- ${when(r.t)}: ${r.text}`), ''); }
  const flights = journal.filter(r => r.e === 'flight');
  if (flights.length) { out.push('### Flights flown (for calibrating flight times)', ...flights.map(r => `- node ${r.from} to ${r.to}: ${r.secs}s`), ''); }
  const asked = log.filter(r => (r.t || 0) >= since && r.e === 'resolve');
  if (asked.length) {
    out.push('### Goals asked', '| When | Goal | Kind | Steps | Data gaps |', '| --- | --- | --- | --- | --- |');
    for (const r of asked) out.push(`| ${when(r.t)} | ${String(r.goal).replace(/\|/g, '/')} | ${r.kind || 'auto'} | ${r.steps ?? '?'} | ${(r.gaps || []).length} |`);
    out.push('');
  }
  const reviews = log.filter(r => (r.t || 0) >= since && r.e === 'review');
  if (reviews.length) {
    const briefs = log.filter(r => (r.t || 0) >= since && r.e === 'brief').length;
    out.push(`### Plans the AI wrote (${reviews.length} reviewed, ${reviews.filter(r => r.saved === false).length} sent back, ${briefs} research brief${briefs === 1 ? '' : 's'})`, '| When | Score | Must fix | Should fix | Brief | Sources | Result |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const r of reviews) out.push(`| ${when(r.t)} | ${r.score ?? '?'} | ${r.must || 0} | ${r.should || 0} | ${r.brief || 'none'} | ${r.sources || 0} | ${r.saved === false ? 'sent back' : r.accepted ? `saved over the review: "${hide(r.accepted)}"` : 'saved'} |`);
    out.push('');
  }
  if (flagged.length) out.splice(6, 0, '**Steps to look at** (ticked by hand, skipped or noted):', ...flagged.map(f => `- ${f}`), '');
  return out.join('\n');
}
