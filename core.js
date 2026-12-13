// Pure logic: no DOM, no storage. Shared by the app and easy to test in Node.

export const MAX_SECONDS = 6 * 3600;
const MAX_ROUNDS = 300;

export const newId = () => {
  const a = crypto.getRandomValues(new Uint8Array(8));
  return [...a].map(b => (b % 36).toString(36)).join('');
};

export const localDate = (t = Date.now()) => {
  const d = new Date(t);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const isDate = s => {
  if (!/^\d{4}-\d\d-\d\d$/.test(s)) return false;
  const d = new Date(s + 'T12:00:00');
  return !isNaN(d) && localDate(d.getTime()) === s;
};

// 75 -> "1:15", 3675 -> "1:01:15"
export const clock = sec => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};

// For totals: "45s", "12m", "2h 5m"
export const human = sec => {
  if (sec < 60) return `${sec}s`;
  const m = Math.round(sec / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
};

export const total = rounds => rounds.reduce((n, r) => n + r.s, 0);

// [{g, s}] -> [{g, s: total, n: rounds}] in first-played order
export const byGame = rounds => {
  const m = new Map();
  for (const r of rounds) {
    const e = m.get(r.g) || { g: r.g, s: 0, n: 0 };
    e.s += r.s; e.n++;
    m.set(r.g, e);
  }
  return [...m.values()];
};

// ---------- Share codes ----------
// EJ1.<id>.<yyyymmdd>.<name>.<check>.<game>_<sec>_<sec>.<game>_<sec>
// Only URL-safe characters, so it survives links, chats and QR codes.
// The name part holds "class name\ncoach". Codes made before coaches existed have just the name.

const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => new TextDecoder('utf-8', { fatal: true })
  .decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));

const check = s => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36).padStart(7, '0');
};

export const encode = c => {
  const groups = [];
  for (const r of c.rounds) {
    const last = groups[groups.length - 1];
    if (last && last[0] === r.g) last.push(r.s); else groups.push([r.g, r.s]);
  }
  const head = [c.id, c.date.replace(/-/g, ''), c.name || c.coach ? b64(c.coach ? `${c.name}\n${c.coach}` : c.name) : '-'];
  const body = groups.map(g => g.join('_'));
  return ['EJ1', ...head, check([...head, ...body].join('.')), ...body].join('.');
};

const decodeOne = text => {
  const [, id, d, name, sum, ...body] = text.split('.');
  if (!body.length || check([id, d, name, ...body].join('.')) !== sum) return null;
  const [title, coach = ''] = name === '-' ? [''] : unb64(name).split('\n');
  const c = {
    id, date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`,
    name: title, coach,
    rounds: body.flatMap(b => { const [g, ...s] = b.split('_'); return s.map(x => ({ g, s: Number(x) })); }),
  };
  return cleanClass(c);
};

// Finds a class code anywhere in some text (a bare code, a link, a whole message).
export const decode = text => {
  for (const t of [text, text.replace(/\s+/g, '')]) {
    for (const m of t.match(/EJ1(?:\.[A-Za-z0-9_-]+)+/g) || []) {
      try { const c = decodeOne(m); if (c) return c; } catch { /* try the next match */ }
    }
  }
  return null;
};

const text = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60);

// Validates untrusted data (share codes, backup files). Returns null when unusable.
export const cleanClass = c => {
  if (!c || typeof c !== 'object' || !/^[a-z0-9]{4,20}$/.test(c.id) || !isDate(c.date) || !Array.isArray(c.rounds)) return null;
  if (!c.rounds.length || c.rounds.length > MAX_ROUNDS) return null;
  const rounds = [];
  for (const r of c.rounds) {
    if (!r || !/^[A-Za-z0-9-]{1,16}$/.test(r.g) || !Number.isInteger(r.s) || r.s < 1 || r.s > MAX_SECONDS) return null;
    rounds.push({ g: r.g, s: r.s });
  }
  return { id: c.id, date: c.date, name: text(c.name), coach: text(c.coach), rounds, imported: !!c.imported };
};

// "Sam" and "sam " are the same coach.
export const coachKey = s => (s || '').trim().toLowerCase();
// Every coach once, most recent class first.
export const coachList = classes => {
  const m = new Map();
  for (const c of [...classes].sort((a, b) => b.date.localeCompare(a.date))) if (c.coach && !m.has(coachKey(c.coach))) m.set(coachKey(c.coach), c.coach);
  return [...m.values()];
};

// ---------- Stats ----------
export const stats = (classes, games) => {
  const rounds = classes.flatMap(c => c.rounds);
  const cats = new Map();
  for (const e of byGame(rounds)) {
    const id = games.get(e.g)?.category_id || 'other';
    const c = cats.get(id) || { id, s: 0, games: [] };
    c.s += e.s; c.games.push(e);
    cats.set(id, c);
  }
  const list = [...cats.values()].sort((a, b) => b.s - a.s);
  list.forEach(c => c.games.sort((a, b) => b.s - a.s));
  return { days: new Set(classes.map(c => c.date)).size, seconds: total(rounds), rounds: rounds.length, cats: list, played: byGame(rounds).sort((a, b) => b.s - a.s) };
};

// Weeks run Sunday to Saturday, like the calendar. Counted in UTC so clock changes can't shift a day.
const week = d => Math.floor((Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)) / 864e5 + 4) / 7);
// now: weeks in a row up to this week (a week still in progress doesn't break it). best: longest ever.
// start identifies the current streak.
export const streak = (classes, today = localDate()) => {
  const on = new Set(classes.map(c => week(c.date))), end = week(today);
  let best = 0, run = 0, prev = null;
  for (const w of [...on].filter(w => w <= end).sort((a, b) => a - b)) { run = w - 1 === prev ? run + 1 : 1; prev = w; best = Math.max(best, run); }
  const now = prev !== null && prev >= end - 1 ? run : 0;
  return { now, best, start: now ? prev - now + 1 : 0 };
};

// Highest milestone reached, 0 for none yet.
// Classes, days and hours: 10, 25, 50, 75, 100, then every 50. Weeks in a row: 4, 8, 12, 26, 52, then every 26.
export const milestone = (n, lead) => lead === 'weeks'
  ? (n >= 52 ? Math.floor(n / 26) * 26 : [26, 12, 8, 4].find(m => n >= m) || 0)
  : (n >= 100 ? Math.floor(n / 50) * 50 : [75, 50, 25, 10].find(m => n >= m) || 0);

// Numbers for the progress picture. period: '' (all time), 'year' or 'month'; lead: 'classes', 'days', 'time' or 'weeks'.
export const progress = (classes, games, period, lead, today = localDate()) => {
  if (lead === 'weeks') period = ''; // a streak runs across months and years
  const prefix = { year: today.slice(0, 4), month: today.slice(0, 7) }[period] || '';
  const list = classes.filter(c => c.date.startsWith(prefix)), s = stats(list, games), st = streak(classes, today);
  const hours = Math.floor(s.seconds / 3600);
  const [n, unit] = lead === 'weeks' ? [st.now || st.best, 'week'] : lead === 'days' ? [s.days, 'day']
    : lead === 'time' ? (hours ? [hours, 'hour'] : [Math.round(s.seconds / 60), 'minute']) : [list.length, 'class'];
  const past = lead === 'weeks' && !st.now; // showing the best streak, not a current one
  const mark = period || unit === 'minute' || past ? 0 : milestone(n, lead);
  return { ...s, classes: list.length, n, unit, mark, exact: mark === n, past, start: st.start };
};

// ---------- Timer ----------
// Derived from the start time, so a locked phone or a reload loses nothing.
export const timerState = (t, now = Date.now()) => {
  const elapsed = Math.max(0, (now - t.start) / 1000);
  const done = t.target > 0 && elapsed >= t.target;
  const secs = Math.min(done ? t.target : Math.floor(elapsed), MAX_SECONDS);
  return { done, secs, shown: t.target ? Math.ceil(Math.max(0, t.target - elapsed)) : Math.floor(elapsed) };
};
