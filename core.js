// Pure logic: no DOM, no storage. Shared by the app and easy to test in Node.

export const MAX_SECONDS = 6 * 3600;
const MAX_ROUNDS = 5000; // far more than any real class, so nothing real is ever refused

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

// ---------- Games file ----------
// The file is edited by hand, so a slip in one game must not break the rest, and every game needs an id that
// works in share codes. Repairs give the same result on every phone. Returns { cats, games, problems }.
const GAME_ID = /^[A-Za-z0-9-]{1,16}$/;
export const cleanGames = data => {
  if (!Array.isArray(data?.games)) throw new SyntaxError('It has no "games" list.');
  const problems = [], cats = [], games = [], seen = new Set(['Free-Roll']), copies = new Set();
  const str = v => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const texts = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => str(x?.description ?? x)).filter(t => t.trim());
  for (const c of Array.isArray(data.categories) ? data.categories : []) {
    const id = str(c?.id);
    if (!id || cats.some(x => x.id === id)) problems.push(`A position has ${id ? `the same id as another: ${id}` : 'no id'}, so it was skipped.`);
    else cats.push({ id, name: str(c.name) || id });
  }
  data.games.forEach((g, i) => {
    if (!g || typeof g !== 'object' || Array.isArray(g)) return problems.push(`Entry ${i + 1} is not a game, so it was skipped.`);
    const given = str(g.id), name = str(g.name).trim() ? str(g.name) : given || `Game ${i + 1}`, copy = JSON.stringify(g);
    if (copies.has(copy)) return problems.push(`"${name}" is in the file twice, so the second copy was skipped.`);
    copies.add(copy);
    if (name !== g.name) problems.push(`Entry ${i + 1} has no name. It shows as "${name}".`);
    let id = given;
    if (!GAME_ID.test(id) || seen.has(id)) {
      problems.push(!id ? `"${name}" has no id.` : seen.has(id) ? `"${name}" has the same id as another game: ${id}` : `"${name}" has an id that can't be shared: ${id}. Use only letters, numbers and dashes, 16 at most.`);
      for (let n = 0; n === 0 || seen.has(id); n++) id = `X-${check(`${given}\n${name}\n${n || ''}`)}`;
    }
    seen.add(id);
    const at = str(g.category_id), cat = cats.find(c => c.id === at) || (at && cats.find(c => same(c.id, at) || same(c.name, at)));
    if (!cat) problems.push(`"${name}" has ${at ? `a position that isn't in the file: ${at}` : 'no position'}. It is listed under Other.`);
    if (!Array.isArray(g.objectives)) problems.push(`"${name}" has no list of objectives.`);
    games.push({
      ...g, id, name, category_id: cat ? cat.id : 'other', archived: g.archived === true || g.archived === 'true',
      subcategory: str(g.subcategory), starting_position: str(g.starting_position), coaching_notes: str(g.coaching_notes),
      objectives: (Array.isArray(g.objectives) ? g.objectives : g.objectives ? [g.objectives] : []).map(o => ({ role: str(o?.role).trim() || 'objective', description: str(o?.description ?? o) })).filter(o => o.description.trim()),
      constraints: texts(g.constraints), progressions: texts(g.progressions), reset_conditions: texts(g.reset_conditions),
    });
  });
  if (games.some(g => g.category_id === 'other') && !cats.some(c => c.id === 'other')) cats.push({ id: 'other', name: 'Other' });
  return { cats, games, problems };
};

// Games written in the app, in the same shape as the games file. The random ending means two coaches' new
// games never clash, and once a game is in the published file its id is how the app knows.
export const newGameId = (cat, used) => {
  const start = cat.replace(/[^A-Za-z0-9]/g, '').slice(0, 10) || 'G';
  for (;;) { const id = `${start}-${newId().slice(0, 4)}`; if (!used(id)) return id; }
};
// Tidies a game from the form or a backup. Returns null when unusable.
export const makeGame = g => {
  const line = (v, max = 1000) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  const lines = v => (Array.isArray(v) ? v : []).slice(0, 30).map(x => line(x?.description ?? x)).filter(Boolean);
  if (!g || !GAME_ID.test(g.id) || !line(g.name)) return null;
  return {
    id: g.id, name: line(g.name, 80), category_id: line(g.category_id, 40), subcategory: line(g.subcategory) || null, starting_position: line(g.starting_position) || null,
    objectives: (Array.isArray(g.objectives) ? g.objectives : []).slice(0, 10).map(o => ({ role: line(o?.role, 40).toLowerCase().replace(/ /g, '_') || 'objective', description: line(o?.description) })).filter(o => o.description),
    constraints: lines(g.constraints), progressions: lines(g.progressions).map(description => ({ description })), reset_conditions: lines(g.reset_conditions),
    tags: [], coaching_notes: typeof g.coaching_notes === 'string' ? g.coaching_notes.trim().slice(0, 2000) : '', archived: false,
  };
};
export const cleanAdded = a => (Array.isArray(a) ? a : []).map(makeGame).filter(Boolean);
// The published file with the new games on the end. Everything already in it stays as it was.
export const exportGames = (file, added) => {
  const have = new Set(file.games.map(g => g?.id));
  return JSON.stringify({ ...file, games: [...file.games, ...added.filter(g => !have.has(g.id))] }, null, 2);
};

// ---------- Share codes ----------
// EJ1.<id>.<yyyymmdd>.<name>.<check>.<game>_<sec>_<sec>.<game>_<sec>
// Only URL-safe characters, so it survives links, chats and QR codes.
// The name part holds "class name\ncoach\ngi", with empty ends left off. Older codes have fewer parts.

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
  const head = [c.id, c.date.replace(/-/g, ''), b64([c.name || '', c.coach || '', GI[c.gi] ? c.gi : ''].join('\n').replace(/\n+$/, '')) || '-'];
  const body = groups.map(g => g.join('_'));
  return ['EJ1', ...head, check([...head, ...body].join('.')), ...body].join('.');
};

const decodeOne = text => {
  const [, id, d, name, sum, ...body] = text.split('.');
  if (!body.length || check([id, d, name, ...body].join('.')) !== sum) return null;
  const [title, coach = '', gi] = name === '-' ? [''] : unb64(name).split('\n');
  const c = {
    id, date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`,
    name: title, coach, gi,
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

export const GI = { gi: 'Gi', nogi: 'Nogi' };
// role is this person's own part in a class, so like notes it is never in share codes:
// 'teach' = only taught it, 'both' = taught and trained, nothing = trained.
export const isTaken = c => c.role !== 'teach';
export const isTaught = c => c.role === 'teach' || c.role === 'both';

// A person's own notes on a class. Private: share codes never include them, backups do.
export const NOTE_MAX = 2000;
export const cleanNote = s => typeof s === 'string' ? s.replace(/\r\n?/g, '\n').trim().slice(0, NOTE_MAX) : '';

// Validates untrusted data (share codes, backup files). Returns null when unusable.
export const cleanClass = c => {
  if (!c || typeof c !== 'object' || !/^[a-z0-9]{4,20}$/.test(c.id) || !isDate(c.date) || !Array.isArray(c.rounds)) return null;
  if (!c.rounds.length || c.rounds.length > MAX_ROUNDS) return null;
  const rounds = [];
  for (const r of c.rounds) {
    if (!r || !GAME_ID.test(r.g) || !Number.isInteger(r.s) || r.s < 1 || r.s > MAX_SECONDS) return null;
    rounds.push({ g: r.g, s: r.s });
  }
  const out = { id: c.id, date: c.date, name: text(c.name), coach: text(c.coach), rounds, imported: !!c.imported };
  const full = c.full && cleanClass({ ...c, rounds: c.full, full: null });
  if (full) out.full = full.rounds;
  const note = cleanNote(c.note);
  if (note) out.note = note;
  if (Object.hasOwn(GI, c.gi)) out.gi = c.gi;
  if (c.role === 'teach' || c.role === 'both') out.role = c.role;
  return out;
};

// On a shared class, `rounds` is what this student took part in. Once they remove some, `full` keeps
// everything the coach ran, so passing the class on never spreads a shortened copy.
export const original = c => c.full ? { ...c, rounds: c.full } : c;
export const without = (c, gone) => ({ ...c, full: c.full || c.rounds, rounds: c.rounds.filter((_, i) => !gone.has(i)) });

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

// ---------- Planning ----------
// records: [{ id, date, games }]. Returns Map of game -> { n: classes it was used in since `from`, last: latest date ever }.
// The same class listed twice (history and attendance) counts once.
export const gameUse = (records, from = '') => {
  const seen = new Set(), use = new Map();
  for (const r of records) for (const g of r.games) {
    if (seen.has(`${r.id} ${g}`)) continue;
    seen.add(`${r.id} ${g}`);
    const u = use.get(g) || { n: 0, last: '' };
    if (r.date >= from) u.n++;
    if (r.date > u.last) u.last = r.date;
    use.set(g, u);
  }
  return use;
};
// Order to suggest games in: shuffled, or longest unused first (never used before all, ties shuffled).
export const suggestOrder = (ids, use, fresh, rand = Math.random) => {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return fresh ? a.sort((x, y) => (use.get(x)?.last || '').localeCompare(use.get(y)?.last || '')) : a;
};

// ---------- Partners ----------
// Round-robin circle: the first person stays put and everyone else moves one seat each rotation, so each
// pair meets once before any repeats. '' is the empty seat when numbers are odd.
const seatPairs = (ring, step) => {
  const n = ring.length, at = i => i === 0 ? ring[0] : ring[1 + (i - 1 + step) % (n - 1)];
  return [...Array(n / 2)].map((_, i) => [at(i), at(n - 1 - i)]);
};
const pairKey = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;
export const haveMet = (p, a, b) => p.met[pairKey(a, b)] || 0;

// When people arrive or leave, seat everyone again so the next few rotations repeat as little as possible.
const seat = (ids, p, rand) => {
  const ring = suggestOrder(ids.length % 2 ? [...ids, ''] : ids, new Map(), false, rand), steps = Math.min(4, ring.length - 1);
  const cost = () => {
    let c = 0;
    for (let s = 0; s < steps; s++) for (const [a, b] of seatPairs(ring, s)) c += 10 ** (3 - s) * (a && b ? haveMet(p, a, b) : 2 * (p.odd[a || b] || 0));
    return c;
  };
  let best = cost();
  for (let k = 0; best && k < 3000; k++) {
    const i = Math.floor(rand() * ring.length), j = Math.floor(rand() * ring.length);
    [ring[i], ring[j]] = [ring[j], ring[i]];
    const c = cost();
    if (c <= best) best = c; else [ring[i], ring[j]] = [ring[j], ring[i]];
  }
  return ring;
};

// p: { ring, step, round, met, odd, groups, out } or null to begin. odd = times each person was the spare one.
// three: the spare person joins a pair instead of sitting out. Needs at least 2 people.
export const rotate = (p, ids, three, rand = Math.random) => {
  p = p ? structuredClone(p) : { ring: [], step: 0, round: 0, met: {}, odd: {}, groups: [], out: '' };
  const seated = p.ring.filter(Boolean);
  if (seated.length === ids.length && ids.every(i => seated.includes(i))) p.step = (p.step + 1) % (p.ring.length - 1);
  else { p.ring = seat(ids, p, rand); p.step = 0; }
  const pairs = seatPairs(p.ring, p.step), spare = pairs.find(x => x.includes(''))?.find(Boolean) || '';
  p.groups = pairs.filter(x => !x.includes(''));
  p.out = '';
  if (spare) {
    p.odd[spare] = (p.odd[spare] || 0) + 1;
    if (three) {
      const known = g => haveMet(p, spare, g[0]) + haveMet(p, spare, g[1]);
      p.groups.reduce((a, g) => known(g) < known(a) ? g : a).push(spare);
    } else p.out = spare;
  }
  for (const g of p.groups) g.forEach((a, i) => g.slice(i + 1).forEach(b => { p.met[pairKey(a, b)] = haveMet(p, a, b) + 1; }));
  p.round++;
  return p;
};

// ---------- Attendance (coach mode) ----------
// students: [{ id, name, off?, noPic?, also? }]. off = stopped coming. noPic = leave out of shared pictures. also = this person's ids on other coaches' phones.
// classes: [{ id, date, name, coach, games, marks }]. marks: { studentId: time }, negative when unticked.
// Keeping the time of every tick lets two coaches' lists combine with the latest answer winning.
const ID = /^[a-z0-9]{8}$/;
export const isHere = (c, id) => c.marks[id] > 0;
export const hereCount = c => Object.values(c?.marks || {}).filter(t => t > 0).length;
const latest = (a, b) => b === undefined || Math.abs(a) >= Math.abs(b) ? a : b;

export const studentStats = (students, classes, today = localDate()) => {
  const month = localDate(new Date(today + 'T12:00:00').getTime() - 29 * 864e5);
  return students.map(s => {
    const list = classes.filter(c => isHere(c, s.id) && c.date <= today).sort((a, b) => b.date.localeCompare(a.date));
    return { ...s, list, n: list.length, recent: list.filter(c => c.date >= month).length, last: list[0]?.date || '' };
  });
};
// Students who came to the given classes, most often first.
export const topStudents = (coaching, classes) => {
  const ids = new Set(classes.map(c => c.id)), list = coaching.classes.filter(c => ids.has(c.id));
  return coaching.students.map(s => ({ ...s, n: list.filter(c => isHere(c, s.id)).length })).filter(s => s.n).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
};
// "Ana Maria Cruz" -> "Ana C."
export const shortName = name => { const p = name.trim().split(/\s+/); return p.length < 2 ? name.trim() : `${p[0]} ${[...p[p.length - 1]][0].toUpperCase()}.`; };
export const daysAgo = (d, today = localDate()) => Math.round((Date.parse(today) - Date.parse(d)) / 864e5);

// Two entries that are the same person become one (keeps `to`).
export const combineStudents = (d, from, to) => ({
  students: d.students.filter(s => s.id !== from).map(s => s.id !== to ? s : { ...s, ...(d.students.find(x => x.id === from)?.noPic && { noPic: true }), also: [...new Set([...(s.also || []), from, ...(d.students.find(x => x.id === from)?.also || [])])] }),
  classes: d.classes.map(c => {
    if (!Object.hasOwn(c.marks, from)) return c;
    const { [from]: t, ...marks } = c.marks;
    // Either entry being ticked means they were there.
    return { ...c, marks: { ...marks, [to]: marks[to] === undefined ? t : Math.max(t, marks[to]) } };
  }),
});

// Adds another coach's list to mine. Same student = same id, or same name. Same class = same id.
export const mergeCoaching = (mine, theirs) => {
  const students = mine.students.map(s => ({ ...s })), classes = mine.classes.map(c => ({ ...c, marks: { ...c.marks } })), ids = new Map(), added = [];
  for (const t of theirs.students) {
    const all = [t.id, ...(t.also || [])];
    let s = students.find(x => [x.id, ...(x.also || [])].some(i => all.includes(i))) || students.find(x => coachKey(x.name) === coachKey(t.name));
    if (!s) { s = { ...t }; students.push(s); added.push(s.name); }
    const also = [...new Set([...(s.also || []), ...all])].filter(i => i !== s.id);
    if (also.length) s.also = also;
    if (t.noPic) s.noPic = true; // either coach leaving someone out is enough
    ids.set(t.id, s.id);
  }
  let newClasses = 0;
  for (const t of theirs.classes) {
    let c = classes.find(x => x.id === t.id);
    if (!c) { c = { ...t, marks: {} }; classes.push(c); newClasses++; }
    for (const [id, time] of Object.entries(t.marks)) if (ids.has(id)) c.marks[ids.get(id)] = latest(time, c.marks[ids.get(id)]);
  }
  return { students, classes, added, newClasses };
};

// Validates untrusted data. Returns null when unusable.
export const cleanCoaching = d => {
  if (!Array.isArray(d?.students) || !Array.isArray(d.classes)) return null;
  const students = d.students.filter(s => s && ID.test(s.id) && text(s.name)).map(s => {
    const also = Array.isArray(s.also) ? s.also.filter(i => ID.test(i)) : [];
    return { id: s.id, name: text(s.name), ...(s.off && { off: true }), ...(s.noPic && { noPic: true }), ...(also.length && { also }) };
  });
  const known = new Set(students.map(s => s.id));
  const classes = d.classes.filter(c => c && /^[a-z0-9]{4,20}$/.test(c.id) && isDate(c.date) && c.marks && typeof c.marks === 'object').map(c => ({
    id: c.id, date: c.date, name: text(c.name), coach: text(c.coach),
    games: (Array.isArray(c.games) ? c.games : []).filter(g => GAME_ID.test(g)),
    marks: Object.fromEntries(Object.entries(c.marks).filter(([id, t]) => known.has(id) && Number.isFinite(t) && t)),
  }));
  return { students, classes };
};
export const attendanceText = d => JSON.stringify({ app: 'ecojj-attendance', v: 1, students: d.students, classes: d.classes });
export const readAttendance = raw => {
  try { const d = JSON.parse(raw); return d.app === 'ecojj-attendance' ? cleanCoaching(d) : null; } catch { return null; }
};

// ---------- Saving attendance in less room ----------
// Phones give a website only a few megabytes, and attendance is most of what a busy coach stores. On the phone
// it is kept as packed: { ids, list: [[class id, marks, date?, name, coach, games]] }. Details are left out for
// classes the phone already has. marks is "s<time> <student>+<later>...", in seconds (or "m", milliseconds), base 36,
// with - for unticked. Nothing is lost: unpacking gives back exactly the same data. Backups don't use this.
const packed = new WeakMap(); // marks object -> its text, so only what changed is worked out again
let packedFor = '';
const packMarks = (marks, at) => {
  let unit = 1000, min = Infinity;
  const all = Object.entries(marks);
  for (const [id, t] of all) {
    if (!at.has(id) || !Number.isSafeInteger(t) || !t) return marks; // unexpected, so keep it as it is
    if (t % 1000) unit = 1;
    min = Math.min(min, Math.abs(t));
  }
  return (unit === 1000 ? 's' : 'm') + (all.length ? min / unit : 0).toString(36) + all.map(([id, t]) => ` ${at.get(id)}${t > 0 ? '+' : '-'}${t === min || t === -min ? '' : ((Math.abs(t) - min) / unit).toString(36)}`).join('');
};
const unpackMarks = (m, ids) => {
  if (typeof m !== 'string') return m || {};
  const [head, ...rest] = m.split(' '), unit = head[0] === 's' ? 1000 : 1, min = parseInt(head.slice(1), 36), out = {};
  for (const x of rest) {
    const [, who, sign, later] = /^(\w+)([+-])(\w*)$/.exec(x);
    out[ids[parseInt(who, 36)]] = (min + (later ? parseInt(later, 36) : 0)) * unit * (sign === '+' ? 1 : -1);
  }
  return out;
};
// Marks objects must be replaced, not changed in place, or the remembered text goes stale.
export const packCoaching = (coaching, live) => {
  const ids = coaching.students.map(s => s.id), at = new Map(ids.map((id, i) => [id, i.toString(36)])), key = ids.join(), fresh = packedFor !== key;
  packedFor = key;
  const list = coaching.classes.map(c => {
    let m = fresh ? undefined : packed.get(c.marks);
    if (m === undefined) packed.set(c.marks, m = packMarks(c.marks, at));
    return live.has(c.id) ? [c.id, m] : [c.id, m, c.date, c.name, c.coach, c.games];
  });
  return { ...coaching, classes: [], packed: { ids, list } };
};
export const unpackCoaching = (coaching, live) => {
  if (!coaching?.packed) return coaching;
  const { packed: { ids, list }, ...rest } = coaching, newer = new Map(rest.classes.map(c => [c.id, c])), classes = [];
  for (const [id, m, date, name, who, games] of list) {
    const c = live.get(id), extra = newer.get(id);
    if (!date && !c) continue;
    const marks = unpackMarks(m, ids);
    // Only an older copy of the app writes to `classes` next to a packed list.
    if (extra) { for (const [s, t] of Object.entries(extra.marks)) marks[s] = latest(t, marks[s]); newer.delete(id); }
    classes.push(date ? { id, date, name, coach: who, games, marks } : { id, date: c.date, name: c.name || '', coach: c.coach || '', games: [...new Set(original(c).rounds.map(r => r.g))], marks });
  }
  return { ...rest, classes: [...classes, ...newer.values()] };
};

// ---------- Backup ----------
// b: { at, sum, later } = when the last backup was made, what it contained, and when "Later" runs out.
// The owner's name is tied to the classes by a checksum, so changing the name in a text editor spoils
// the file. That stops casual copying only: all of this code is public, so it is not real security.
export const cleanFavs = a => [...new Set(Array.isArray(a) ? a : [])].filter(g => typeof g === 'string' && GAME_ID.test(g));
const seal = (name, classes) => check(`${name}\n${JSON.stringify(classes)}`);
export const backupText = (classes, name = '', coaching, favs, added) => JSON.stringify({ app: 'ecojj', v: 1, ...(name && { name, seal: seal(name, classes) }), classes, ...(coaching && { coaching }), ...(favs?.length && { favs }), ...(added?.length && { added }) });
// Returns { name, classes, coaching, favs, added } or { error: 'unreadable' | 'changed' }. Backups from before names existed have name ''.
export const readBackup = raw => {
  try {
    const d = JSON.parse(raw);
    if (d.app !== 'ecojj') return { error: 'unreadable' };
    if ((d.name || d.seal) && seal(d.name, d.classes) !== d.seal) return { error: 'changed' };
    return { name: text(d.name), classes: d.classes.map(cleanClass).filter(Boolean), coaching: cleanCoaching(d.coaching), favs: cleanFavs(d.favs), added: cleanAdded(d.added) };
  } catch { return { error: 'unreadable' }; }
};
export const backupMark = (classes, now = Date.now(), coaching, favs, added) => ({ at: now, sum: check(backupText(classes, '', coaching, favs, added)) });
// Due after 3 classes with no backup, or a month after the last one if anything has changed since.
export const backupDue = (classes, b, now = Date.now(), coaching, favs, added) => {
  if ((!classes.length && !coaching) || now < (b.later || 0)) return false;
  if (!b.at) return classes.length >= 3 || coaching?.classes.length >= 3;
  return now - b.at >= 30 * 864e5 && check(backupText(classes, '', coaching, favs, added)) !== b.sum;
};

// ---------- Timer ----------
// Derived from the start time, so a locked phone or a reload loses nothing.
export const timerState = (t, now = Date.now()) => {
  const elapsed = Math.max(0, (now - t.start) / 1000);
  const done = t.target > 0 && elapsed >= t.target;
  const secs = Math.min(done ? t.target : Math.floor(elapsed), MAX_SECONDS);
  return { done, secs, shown: t.target ? Math.ceil(Math.max(0, t.target - elapsed)) : Math.floor(elapsed) };
};
