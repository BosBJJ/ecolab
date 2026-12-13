import { newGameId, makeGame, exportGames, cleanGames, packCoaching, unpackCoaching, newId, localDate, isDate, clock, human, total, byGame, encode, decode, cleanClass, GI, isTaken, isTaught, cleanNote, NOTE_MAX, original, without, coachKey, coachList, rotate, haveMet, gameUse, suggestOrder, isHere, hereCount, topStudents, shortName, milestone, studentStats, daysAgo, combineStudents, mergeCoaching, attendanceText, readAttendance, backupText, readBackup, backupMark, backupDue, stats, streak, progress, timerState, MAX_SECONDS } from './core.js';

const $ = s => document.querySelector(s);
const view = $('#view'), dlg = $('#dlg');
const KEY = 'ecojj.v1';
const GAMES_FILE = 'ecological_jiu_jitsu_games.json';
const IDLE = 6 * 3600e3; // an unfinished class is closed after this long, once the date has changed
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const niceDate = (d, o = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, o);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : w.endsWith('s') ? 'es' : 's'}`;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// ---------- Data ----------
// me: this person's name. locked: the name is on a backup, so it can't change any more.
// coaching: coach mode and its attendance records. Never part of a class code, link or class picture.
// Only the coach's own Share coaching picture can name students, and the coach can leave anyone out.
// partners: today's pairs, { id: class id, now, prev, away: [students not pairing], sit: spare person sits out }.
// role: the last teaching choice, used for the next class. See isTaken in core.js.
// favs: ids of this person's favorite games. Kept on this phone and in backups, never in a shared class.
// added: games written in the app that aren't in the published games file yet.
// active: class being run now. timer: the running round. classes: finished or imported.
const blank = () => ({ active: null, timer: null, classes: [], lengths: {}, me: '', cheered: {}, backup: {}, locked: false, coaching: { on: false, students: [], classes: [] }, partners: null, role: '', favs: [], added: [] });
// Some browsers block storage altogether. The app still runs, but says nothing is being saved.
let store = null;
try { store = window.localStorage; store.getItem(KEY); } catch { store = null; }
// unsaved: the last save failed. tight: there is little room left. size: characters used by the last save.
let unsaved = !store, tight = false, size = 0;
let state = load();
let damaged = !!store && store.getItem(KEY + '.damaged') !== null;
let games = new Map(), cats = [], repeated = new Set(), fileProblems = [], gamesFile = null;
// The published file plus games added on this phone.
function buildGames() {
  const data = cleanGames({ ...gamesFile, games: [...gamesFile.games, ...state.added] });
  cats = data.cats; fileProblems = data.problems;
  games = new Map([...data.games, FREE].map(g => [g.id, g]));
  repeated = new Set(data.games.map(g => g.name).filter((n, i, all) => all.indexOf(n) !== i));
}
const isAdded = id => state.added.some(g => g.id === id);
// Rolling without a set game. Timed and shared like a game, but not in the games file, suggestions or game use.
// Older versions of the app show the id as its name, so keep it readable.
const FREE = { id: 'Free-Roll', name: 'Free Roll', category_id: 'free', objectives: [] };

function load() {
  const raw = store?.getItem(KEY);
  if (!raw) return blank();
  try {
    const s = JSON.parse(raw);
    if (!Array.isArray(s.classes)) throw 0;
    if (typeof s.cheered === 'number') s.cheered = { classes: s.cheered }; // saved before there were other milestones
    if (s.coaching) s.coaching = unpackCoaching(s.coaching, new Map(liveClasses(s).map(c => [c.id, c])));
    size = raw.length;
    return { ...blank(), ...s };
  } catch {
    // Keep what was there. If there isn't room for two copies, move it instead.
    const keep = KEY + '.damaged';
    try { store.setItem(keep, raw); } catch {
      store.removeItem(KEY);
      try { store.setItem(keep, raw); } catch { store.setItem(keep, raw.slice(0, -keep.length)); }
    }
    return blank();
  }
}
function liveClasses(s) { return [...s.classes, ...(s.active ? [s.active] : [])]; }
// Returns false when it could not be saved. What was saved before is still there.
function save() {
  const live = new Map(liveClasses(state).map(c => [c.id, c]));
  // Attendance keeps its own copy of each class's details, so it survives without the class itself.
  if (state.coaching.classes.length) {
    for (const r of state.coaching.classes) {
      const c = live.get(r.id);
      if (c) Object.assign(r, { date: c.date, name: c.name || '', coach: c.coach || '', games: [...new Set(original(c).rounds.map(x => x.g))] });
    }
  }
  let ok = false;
  try {
    const text = JSON.stringify({ ...state, coaching: packCoaching(state.coaching, live) });
    size = text.length;
    store.setItem(KEY, text); ok = true;
  } catch { /* full or blocked: the notice says so until a save works */ }
  if (unsaved === ok) { unsaved = !ok; showTrouble(); }
  return ok;
}
// For big additions: makes the change only if it can be saved.
function attempt(change) {
  const before = structuredClone(state), was = unsaved;
  change();
  if (save() || !store) return true;
  state = before; unsaved = was; showTrouble();
  return false;
}
// Limits differ between browsers, so try whether there is room for a quarter more than is used now.
function checkRoom() {
  tight = false;
  if (!store || size < 4e5) return;
  try { store.setItem(KEY + '.room', 'x'.repeat(size >> 2)); } catch { tight = true; }
  store.removeItem(KEY + '.room');
}
// Stays on screen, whichever page you are on, until saving works again.
function showTrouble() {
  $('#trouble')?.remove();
  if (unsaved) view.insertAdjacentHTML('afterbegin', `<div id="trouble" role="alert">${store ? `<b>Not saved: storage is full</b><p>Your latest changes will be lost if you close the app. Save a backup first, then make room.</p>
    <div class="actions"><button data-do="backup">Save backup</button><button data-do="make-room">Make room</button></div>`
    : '<b>Nothing is being saved</b><p>This browser is blocking storage. Turn off private browsing or allow site data, then open the app again.</p>'}</div>`);
}
const noRoom = (extra = '') => openDialog(`<h2>Not enough room</h2><p>This doesn't fit in the space your browser gives the app, so nothing was changed.</p><div class="actions"><button data-do="close">Close</button>${extra || '<button class="primary" data-do="make-room">Make room</button>'}</div>`);
// Some games share a name ("Lock Your Hands"), so those also show their position.
const gameName = id => {
  const g = games.get(id);
  return !g ? id : repeated.has(g.name) ? `${g.name} (${catName(g.category_id)})` : g.name;
};
const catName = id => id === FREE.category_id ? 'Free rolling' : cats.find(c => c.id === id)?.name || 'Other';
const title = c => c.name || 'Class';
const when = c => [niceDate(c.date), GI[c.gi]].filter(Boolean).join(' · ');
// Only classes trained in count towards someone's own totals, streaks, milestones and pictures.
const taken = () => state.classes.filter(isTaken);
const taught = () => state.classes.filter(isTaught);
const coached = c => c.coach ? `Coach: ${c.coach}` : '';

function active() {
  if (!state.active) state.active = { id: newId(), date: localDate(), name: '', coach: '', games: [], rounds: [], touched: Date.now(), gi: '', role: state.coaching.on ? state.role : '' };
  return state.active;
}
// A class left open from an earlier day goes to history instead of absorbing today's rounds.
function rollOver() {
  const a = state.active;
  if (!a || state.timer || a.date === localDate() || Date.now() - a.touched < IDLE) return;
  if (a.rounds.length) { archive(); toast(`Your class from ${niceDate(a.date)} was saved to History`, 5000); }
  else {
    // Attendance was taken but nothing was timed: leave that class on its own day and start a new one.
    if (hereCount(attendance(a.id))) a.id = newId();
    a.date = localDate(); a.touched = Date.now(); a.started = false;
  }
  save();
}
const attendance = id => state.coaching.classes.find(c => c.id === id);
const coachData = () => state.coaching.students.length ? { students: state.coaching.students, classes: state.coaching.classes } : undefined;
const started = () => !!state.active && !!(state.active.started || state.active.rounds.length || state.timer);
function archive() {
  const { id, date, name, coach = '', rounds, note, gi, role } = state.active;
  state.classes.push({ id, date, name, coach, rounds, imported: false, ...(note && { note }), ...(gi && { gi }), ...(role && { role }) });
  state.active = null;
  return id;
}

// ---------- Timer ----------
const LONG = 3600; // a stopwatch round this long was probably left running
let audio, wake, tooLong = null;
function startRound(g) {
  rollOver();
  if (state.timer) stopRound();
  const a = active();
  if (!a.games.includes(g)) a.games.push(g);
  a.touched = Date.now();
  state.timer = { g, start: Date.now(), target: state.lengths[g] || 0 };
  save();
  // Sound has to be unlocked by a tap, so do it here rather than when time runs out.
  try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { /* no sound */ }
  keepAwake();
  navigator.storage?.persist?.().catch(() => {});
  render(); askLong();
}
function stopRound() {
  const t = state.timer;
  if (!t) return;
  const { secs, done } = timerState(t);
  state.timer = null;
  if (secs >= 1) {
    const a = active();
    a.rounds.push({ g: t.g, s: secs });
    if (!t.target && secs >= LONG) tooLong = a.rounds.length - 1;
    a.touched = Date.now();
  }
  const ok = save();
  if (secs < 1) toast('Under a second, so not saved');
  else toast(ok ? `${done ? 'Time! ' : ''}Round saved: ${clock(secs)}` : done ? 'Time!' : 'Round not saved yet');
  wake?.release().catch(() => {}); wake = null;
  if (done) beep();
}
function askLong() {
  if (tooLong === null) return;
  editing = { list: state.active, i: tooLong }; tooLong = null;
  const r = editing.list.rounds[editing.i];
  timeDialog('Did you leave the timer on?', r.s, 'save-round', '<button class="danger" data-do="delete-round">Delete round</button>', `${gameName(r.g)} was saved as ${human(r.s)}. If that's wrong, enter the real time or delete the round.`, 'Keep it');
}
function beep() {
  navigator.vibrate?.([300, 120, 300, 120, 500]);
  if (audio?.state !== 'running') return;
  [0, .35, .7].forEach((d, i) => {
    const o = audio.createOscillator(), v = audio.createGain(), at = audio.currentTime + d, len = i === 2 ? .7 : .22;
    o.frequency.value = 880; o.type = 'square';
    v.gain.setValueAtTime(.35, at); v.gain.exponentialRampToValueAtTime(.001, at + len);
    o.connect(v).connect(audio.destination); o.start(at); o.stop(at + len);
  });
}
async function keepAwake() {
  try { wake = await navigator.wakeLock?.request('screen'); if (!state.timer) { wake?.release(); wake = null; } } catch { /* not supported */ }
}
function tick() {
  const t = state.timer, bar = $('#running');
  if (t && timerState(t).done) {
    stopRound();
    if (view.contains(document.activeElement) && document.activeElement.matches('input, textarea')) bar.hidden = true; // don't wipe what is being typed
    else render();
    return;
  }
  const here = t && location.hash === `#/game/${t.g}`;
  bar.hidden = !t || here;
  if (!t) return;
  const text = clock(timerState(t).shown);
  if (here) { const o = $('#clock'); if (o) { o.textContent = text; o.classList.toggle('long', text.length > 5); } }
  else { bar.href = `#/game/${t.g}`; bar.innerHTML = `<span>${esc(gameName(t.g))}</span><span class="num">${text}</span>`; }
}

// ---------- Small UI helpers ----------
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
let onClose = null;
function openDialog(html, closed) {
  if (dlg.open) dlg.close();
  onClose?.(); onClose = closed || null;
  dlg.innerHTML = html;
  dlg.showModal();
}
// The close event arrives late, so cleanup runs here as well as on Esc / Android back.
function closeDialog() { if (dlg.open) dlg.close(); const f = onClose; onClose = null; f?.(); }
dlg.addEventListener('cancel', () => { const f = onClose; onClose = null; f?.(); });

const belt = n => n ? `<span class="belt" role="img" aria-label="${plural(n, 'round')}">${'<i></i>'.repeat(Math.min(n, 8))}</span>` : '';
const starButton = g => { const on = state.favs.includes(g); return games.has(g) ? `<button class="side star" data-do="fav" data-g="${esc(g)}" aria-pressed="${on}" aria-label="Favorite ${esc(gameName(g))}">${on ? '★' : '☆'}</button>` : ''; };
const favCount = () => state.favs.filter(g => games.has(g)).length;
const roundList = (rounds, where) => `<ul class="list">${rounds.map(({ r, i }, n) => `<li><button class="row" data-do="${where === 'shared' ? 'remove-round' : 'edit-round'}" data-where="${where}" data-i="${i}">
  <span class="grow"><b>${where === 'game' ? `Round ${n + 1}` : esc(gameName(r.g))}</b></span><span class="num">${clock(r.s)}</span><span class="small muted">${where === 'shared' ? 'Remove' : 'Edit'}</span></button>${where === 'game' ? '' : starButton(r.g)}</li>`).join('')}</ul>`;

// ---------- Screens ----------
const screens = {
  // Today has two steps: set up the class, then run it. The tab opens whichever one you are on.
  today: () => started() ? screens.run() : screens.setup(),

  setup() {
    const a = state.active || { name: '', coach: '', gi: '', role: state.coaching.on ? state.role : '', games: [] }, on = started(), here = hereNow();
    return `${on ? '<a class="back" href="#/today">‹ Games</a>' : ''}<h1>${on ? 'Class details' : 'Set up class'}</h1><p class="muted">${niceDate(a.date || localDate())}</p>${on ? '' : reminder()}
      <label>Class name (optional)<input id="class-name" maxlength="60" value="${esc(a.name)}" placeholder="Tuesday fundamentals" autocomplete="off"></label>
      ${coachField('class-coach', a.coach)}
      <div class="seg" role="group" aria-label="Gi or nogi">${Object.entries(GI).map(([v, t]) => `<button data-do="gi" data-v="${v}" aria-pressed="${a.gi === v}">${t}</button>`).join('')}</div>
      ${state.coaching.on ? `${roleField(a)}<div class="actions">${hereButton(a.id)}</div>${here.length ? `<p class="small muted">${here.map(x => esc(x.name)).join(', ')}</p>` : ''}` : ''}
      <div class="actions"><button class="primary big" data-do="next">${on ? 'Back to games' : `Next: games${a.games.length ? ` (${a.games.length} picked)` : ''}`}</button></div>
      ${on ? '' : '<h2>Was someone else timing?</h2><p>Add their class to your history from a QR code, screenshot or code.</p><button data-do="add">Add a shared class</button>'}`;
  },

  run() {
    const a = state.active;
    if (!a) return screens.setup();
    const per = new Map(byGame(a.rounds).map(e => [e.g, e])), ready = a.rounds.length || state.timer;
    return `<div class="top"><h1>${esc(a.name || "Today's class")}</h1><a class="btn" href="#/setup">Details</a></div>
      ${a.coach ? `<p class="coach">${esc(coached(a))}</p>` : ''}<p class="muted">${when(a)}${a.rounds.length ? ` · ${human(total(a.rounds))} in ${plural(a.rounds.length, 'round')}` : ''}</p>
      ${state.coaching.on ? `<div class="actions">${hereButton(a.id)}${partnersButton()}</div>` : ''}
      ${a.games.length ? `<ul class="list">${a.games.map(g => {
        const e = per.get(g), run = state.timer?.g === g;
        return `<li><a class="row" href="#/game/${esc(g)}"><span class="grow"><b>${esc(gameName(g))}</b><span class="small muted">${esc(catName(games.get(g)?.category_id))}${run ? ' · running' : ''}</span></span>
          ${belt(e?.n)}<span class="num">${e ? clock(e.s) : ''}</span></a>${e || run ? '' : `<button class="side" data-do="unpick" data-g="${esc(g)}" aria-label="Remove ${esc(gameName(g))}">Remove</button>`}</li>`;
      }).join('')}</ul>
      <div class="actions"><a class="btn" href="#/games">Add games</a>${a.games.includes(FREE.id) ? '' : freeButton}</div>
      <div class="actions finish"><button class="primary big" data-do="finish" ${ready ? '' : 'disabled'}>Finish class</button></div>
      ${ready ? '' : '<p class="small muted">Tap a game and time a round. Then you can finish the class.</p>'}`
      : `<div class="empty"><p>Which games are you playing today?</p><a class="btn primary" href="#/games">Choose games</a><div class="actions" style="margin-bottom:0">${planButtons()}${freeButton}</div></div>`}`;
  },

  games() {
    return `${started() ? '<a class="back" href="#/today">‹ Today\'s class</a>' : ''}<h1>Games</h1><p class="muted">Tap a game to read it and time rounds. Tap Add to put it on today's list, or the star to save it as a favorite.</p>
      <div class="actions">${planButtons()}${state.coaching.on ? '<a class="btn" href="#/usage">Neglected and most used</a>' : ''}</div>
      ${state.coaching.on ? `<div class="actions"><a class="btn" href="#/new-game">Add a game</a><button data-do="export-games">Export games${state.added.length ? ` (${state.added.length} new)` : ''}</button></div>${fileNotes()}` : ''}<div class="seg" role="group" aria-label="Which games"><button data-do="show-favs" data-v="" aria-pressed="${!filter.fav}">All games</button><button data-do="show-favs" data-v="1" aria-pressed="${filter.fav}">★ Favorites (<span id="fav-count">${favCount()}</span>)</button></div>
      <div class="filters"><input id="q" type="search" placeholder="Search" aria-label="Search games" value="${esc(filter.q)}">
      <select id="cat" aria-label="Position"><option value="">All positions</option>${cats.map(c => `<option value="${esc(c.id)}" ${filter.cat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div id="results">${results()}</div>`;
  },

  game(id) {
    const g = games.get(id);
    if (!g) return `<a class="back" href="#/games">‹ Games</a><h1>Game not found</h1>`;
    const run = state.timer?.g === id, other = state.timer && !run, len = state.lengths[id] || 0;
    const mine = (state.active?.rounds || []).map((r, i) => ({ r, i })).filter(x => x.r.g === id);
    const list = (t, a) => a?.length ? `<dt>${t}</dt>${a.map(x => `<dd>${esc((x.description ?? x).trim())}</dd>`).join('')}` : '';
    const presets = [0, 120, 180, 300], custom = !presets.includes(len);
    const shown = run ? timerState(state.timer).shown : len;
    return `<a class="back" href="${state.active?.games.includes(id) ? '#/today">‹ Today' : '#/games">‹ Games'}</a>
      <div class="top"><h1>${esc(g.name)}</h1>${starButton(id)}</div><p class="muted">${esc(catName(g.category_id))}${g.subcategory ? ` · ${esc(g.subcategory)}` : ''}</p>
      <section class="timer" aria-label="Round timer">
        ${run ? `<p class="muted">Round ${mine.length + 1}${state.timer.target ? ` · ${clock(state.timer.target)} round` : ''}</p>` : `<div class="seg" role="group" aria-label="Round length">${presets.map(p => `<button data-do="len" data-s="${p}" aria-pressed="${p === len}">${p ? clock(p) : 'Stopwatch'}</button>`).join('')}
          <button data-do="len-custom" aria-pressed="${custom}">${custom ? clock(len) : 'Custom'}</button></div>`}
        <output id="clock" aria-live="off" class="${clock(shown).length > 5 ? 'long' : ''}">${clock(shown)}</output>
        ${run ? '<button class="go stop" data-do="stop">Stop and save round</button>' : `<button class="go primary" data-do="start" data-g="${esc(id)}">Start round ${mine.length + 1}</button>`}
        ${other ? `<p class="small muted" style="margin:10px 0 0">Starting this saves the ${esc(gameName(state.timer.g))} round.</p>` : ''}
      </section>
      ${nearby(id)}
      ${state.coaching.on ? `<div class="actions">${partnersButton(id)}</div>` : ''}
      ${isAdded(id) ? `<div class="note"><b>You added this game</b><p style="margin:4px 0 10px">It's only on this phone until you export the games and update the site. Until then, people you share a class with see <b>${esc(id)}</b> instead of its name.</p><div class="actions" style="margin:0"><button class="danger" data-do="delete-game">Delete</button><a class="btn" href="#/edit-game/${esc(id)}">Edit</a></div></div>` : ''}
      ${mine.length ? `<h2>Rounds today · ${clock(total(mine.map(x => x.r)))}</h2>${roundList(mine, 'game')}` : ''}
      <dl class="rules">
        ${g.starting_position ? `<dt>Starting position</dt><dd>${esc(g.starting_position)}</dd>` : ''}
        ${g.objectives.map(o => `<dt>${esc(roleName(o.role))}</dt><dd>${esc(o.description)}</dd>`).join('')}
        ${list('Constraints', g.constraints)}${list('Progressions', g.progressions)}${list('Reset when', g.reset_conditions)}
        ${g.coaching_notes ? `<dt>Coaching notes</dt><dd>${esc(g.coaching_notes)}</dd>` : ''}
      </dl>`;
  },

  'new-game': () => gameForm('new'),
  'edit-game': id => isAdded(id) ? gameForm(id) : `<a class="back" href="#/games">‹ Games</a><h1>Game not found</h1><p>Only games you added on this phone can be edited here.</p>`,

  history() {
    const since = filter.range ? localDate(Date.now() - 29 * 864e5) : '';
    const split = state.coaching.on || taught().length;
    if (!split) filter.side = 'taken';
    const teaching = filter.side === 'taught', all = sideClasses().sort((a, b) => b.date.localeCompare(a.date));
    const coaches = coachList(all);
    if (!coaches.some(n => coachKey(n) === filter.coach)) filter.coach = '';
    const list = all.filter(c => c.date >= since && byCoach(c)), s = stats(list, games);
    if (!state.classes.length) return `<h1>History</h1>${reminder()}<div class="empty"><p>Finished and shared classes show up here, with your training days and time per game.</p>
      <button class="primary" data-do="add">Add a shared class</button></div>${backup()}`;
    const fresh = teaching ? [] : newMilestones(), run = streak(all);
    const tabs = split ? `<div class="seg" role="group" aria-label="Classes taken or taught" style="margin-top:12px">${[['taken', 'Taken', taken()], ['taught', 'Taught', taught()]].map(([v, t, l]) => `<button data-do="side" data-v="${v}" aria-pressed="${filter.side === v}">${t} (${l.length})</button>`).join('')}</div>` : '';
    if (!all.length) return `<h1>History</h1>${reminder()}${tabs}<p class="empty">${teaching ? 'No classes taught yet. When you set up a class, choose Teaching only or Both.' : 'No classes taken yet. Classes you only taught are under Taught.'}</p><div class="actions"><button data-do="add">Add a shared class</button></div>${backup()}`;
    return `<h1>History</h1>${reminder()}${tabs}
      ${fresh.length ? `<div class="note">${fresh.map(p => `<div class="cheer"><b>${p.exact ? 'You just hit' : "You've passed"} ${p.mark} ${units(p.mark, p.unit)}${AFTER[p.lead]}!</b><button class="primary" data-do="celebrate" data-lead="${p.lead}">Share</button></div>`).join('')}<button data-do="cheered">Dismiss</button></div>` : ''}
      <div class="seg" role="group" aria-label="Time range" style="margin-top:12px"><button data-do="range" data-v="" aria-pressed="${!filter.range}">All time</button><button data-do="range" data-v="30" aria-pressed="${!!filter.range}">Last 30 days</button></div>
      ${coaches.length ? `<select id="coach" aria-label="Coach"><option value="">All coaches</option>${coaches.map(n => `<option value="${esc(coachKey(n))}" ${coachKey(n) === filter.coach ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : ''}
      ${all.some(c => c.gi) || filter.gi ? `<select id="gi" aria-label="Gi or nogi" style="margin-top:8px"><option value="">Gi and nogi</option>${Object.entries(GI).map(([v, t]) => `<option value="${v}" ${filter.gi === v ? 'selected' : ''}>${t} only</option>`).join('')}</select>` : ''}
      <div class="tiles"><div><b>${s.days}</b><span class="small muted">${s.days === 1 ? 'day' : 'days'} ${teaching ? 'taught' : 'trained'}</span></div><div><b>${human(s.seconds)}</b><span class="small muted">game time</span></div><div><b>${s.rounds}</b><span class="small muted">${s.rounds === 1 ? 'round' : 'rounds'}</span></div></div>
      <div class="actions"><button data-do="add">Add a shared class</button>${teaching ? '<a class="btn" href="#/progress/coaching">Share coaching</a>' : '<a class="btn" href="#/progress">Share progress</a>'}</div>
      <h2>${teaching ? 'Teaching days' : 'Training days'}</h2>${teaching ? '' : `<p class="small muted">${run.now ? `<b>${plural(run.now, 'week')} in a row</b> · ` : ''}Longest streak: ${plural(run.best, 'week')}</p>`}${calendar()}
      <h2>What you've ${teaching ? 'taught' : 'played'}</h2>${playedChart(s)}
      ${list.length ? '<h2>Classes</h2>' : ''}<ul class="list" ${list.length ? '' : 'hidden'}>${some('history', list).map(c => `<li><a class="row" href="#/class/${c.id}"><span class="grow"><b>${esc(title(c))}</b>${c.coach ? `<span class="small">${esc(coached(c))}</span>` : ''}<span class="small muted">${when(c)}${c.imported ? ' · shared with you' : ''}${c.role === 'both' ? ' · taught and trained' : ''}</span>${c.note ? `<span class="small peek">${esc(c.note)}</span>` : ''}</span><span class="num">${human(total(c.rounds))}</span></a></li>`).join('')}</ul>${moreButton('history', list)}
      ${backup()}`;
  },

  class(id) {
    const c = state.classes.find(x => x.id === id);
    if (!c) return `<a class="back" href="#/history">‹ History</a><h1>Class not found</h1>`;
    const canReopen = !c.imported && c.date === localDate() && !state.active?.rounds.length && !state.timer;
    return `<a class="back" href="#/history">‹ History</a><h1>${esc(title(c))}</h1>${c.coach ? `<p class="coach">${esc(coached(c))}</p>` : ''}<p class="muted">${when(c)} · ${human(total(c.rounds))} in ${plural(c.rounds.length, 'round')}</p>
      <div class="actions"><a class="btn primary" href="#/share/${c.id}">Share</a><button data-do="template" data-id="${c.id}">Use for today</button>${c.imported ? '' : '<button data-do="edit-class">Edit details</button>'}${canReopen ? '<button data-do="reopen">Keep training</button>' : ''}</div>
      <p class="small muted">${c.imported ? `Sat one out? Tap a round to remove it from your history.${c.full ? ` You've removed ${plural(c.full.length - c.rounds.length, 'round')}.` : ''}` : 'You ran this class, so you can correct it. If you already shared it, share it again afterwards.'}</p>
      ${state.coaching.on ? `<div class="actions">${hereButton(c.id)}</div>` : ''}
      ${state.coaching.on || c.role ? roleField(c) : ''}
      ${roundList(c.rounds.map((r, i) => ({ r, i })), c.imported ? 'shared' : 'class')}
      <label>My notes<textarea id="note" rows="5" maxlength="${NOTE_MAX}" placeholder="What worked? What did you find out?">${esc(c.note)}</textarea></label>
      <p class="small muted">Only you can see these. They save as you type and aren't shared with the class.</p>
      <div class="actions"><button class="danger" data-do="delete-class">${c.imported ? 'Remove me from this class' : 'Delete class'}</button></div>`;
  },

  share(id) {
    const c = state.classes.find(x => x.id === id);
    if (!c) return `<a class="back" href="#/history">‹ History</a><h1>Class not found</h1>`;
    setTimeout(() => drawShare(original(c)));
    return `<a class="back" href="#/class/${c.id}">‹ Class details</a><h1>Share this class</h1>
      <p class="muted">Classmates can scan this, or you can send it. If they screenshot it, the whole QR code must be in the picture.</p>
      ${state.coaching.on && !c.imported && !hereCount(attendance(c.id)) ? `<div class="note">No attendance taken for this class yet.<div class="actions" style="margin:8px 0 0">${hereButton(c.id)}</div></div>` : ''}
      ${c.coach || c.imported ? '' : '<p class="note">No coach on this class yet. Add one before you share it.<br><button data-do="edit-class" style="margin-top:8px">Add coach</button></p>'}
      <img class="card" id="card" alt="Class summary with QR code">
      <div class="actions"><button class="primary" data-do="share-image" id="share-image" disabled>Share image</button><button data-do="share-link">Share link</button><button data-do="copy">Copy code</button></div>`;
  },

  progress(kind) {
    const coach = kind === 'coaching', mine = coach ? taught() : taken();
    const back = `<a class="back" href="#/history">‹ History</a><h1>Share your ${coach ? 'coaching' : 'progress'}</h1>`;
    if (!mine.length) return `${back}<p class="empty">${coach ? 'Teach a class first. When you set it up, choose Teaching only or Both.' : 'Finish or add a class you trained in first, and your totals will show up here.'}</p>`;
    const seg = (key, opts, label) => `<div class="seg" role="group" aria-label="${label}">${Object.entries(opts).map(([v, t]) => `<button data-do="progress-set" data-key="${key}" data-v="${v}" aria-pressed="${filter[key] === v}">${t}</button>`).join('')}</div>`;
    const names = state.coaching.on && coachData();
    if (coach && !names && filter.coachTop === 'students') filter.coachTop = 'games';
    const p = coach ? coaching() : progress(mine, games, filter.period, filter.lead), any = p.classes, weeks = !coach && filter.lead === 'weeks';
    const opts = o => Object.fromEntries(Object.entries(o).filter(([k]) => names || k !== 'students'));
    if (any) setTimeout(drawProgress);
    return `${back}<p class="muted">Pick what to show off, then send the picture to your teammates.${coach ? ' It covers classes you taught. Time coached is the total of their timed rounds.' : ''}</p>
      <h2>Big number</h2>${coach ? seg('coachLead', COACH_LEADS, 'Big number') : seg('lead', LEADS, 'Big number')}${weeks ? '' : `<h2>Time period</h2>${seg('period', PERIODS, 'Time period')}`}<h2>List underneath</h2>${coach ? seg('coachTop', opts(COACH_TOPS), 'List underneath') : seg('top', TOPS, 'List underneath')}
      ${coach && any && filter.coachTop === 'students' ? nameChoices(p.ranked) : ''}
      ${state.locked ? `<p style="margin-top:14px">Name on the picture: <b>${esc(state.me)}</b></p>` : `<label>Your name (optional)<input id="me" maxlength="40" value="${esc(state.me)}" placeholder="Shown on the picture" autocomplete="off" autocapitalize="words"></label>`}
      ${any ? '<img class="card" id="card" alt="Your progress"><div class="actions"><button class="primary" data-do="share-image" id="share-image" disabled>Share image</button></div>' : `<p class="empty">No classes ${PERIODS[filter.period].toLowerCase()} yet.</p>`}`;
  },

  suggest(step) {
    const n = Object.values(plan.want).reduce((a, b) => a + b, 0);
    const how = `<div class="seg" role="group" aria-label="Choose by"><button data-do="plan-fresh" data-v="" aria-pressed="${!plan.fresh}">Surprise me</button><button data-do="plan-fresh" data-v="1" aria-pressed="${plan.fresh}">Not played lately</button></div>`;
    if (step === 'class' && plan.picks.length) {
      const use = gameUse(classRecords());
      return `<a class="back" href="#/suggest">‹ Positions</a><h1>Your suggested class</h1><p class="muted">Swap any game you don't want for another from the same position.</p>${how}
        <ul class="list">${plan.picks.map(({ g }, i) => `<li><a class="row" href="#/game/${esc(g)}"><span class="grow"><b>${esc(games.get(g).name)}</b><span class="small muted">${esc(catName(games.get(g).category_id))} · ${usedText(use.get(g))}</span></span></a>${nextFor(i) ? `<button class="side" data-do="swap" data-i="${i}" aria-label="Swap ${esc(games.get(g).name)}">Swap</button>` : ''}</li>`).join('')}</ul>
        <div class="actions"><button data-do="replan">Pick again</button><button class="primary" data-do="use-plan">Add to today</button></div>`;
    }
    const row = (id, name) => {
      const left = suggestPool(id).length, v = plan.want[id] || 0;
      return `<li><span class="row"><span class="grow"><b>${esc(name)}</b><span class="small muted">${left ? `${plural(left, 'game')} to choose from` : "All on today's list"}</span></span>
        <span class="step"><button data-do="want" data-id="${esc(id)}" data-n="-1" ${v ? '' : 'disabled'} aria-label="Fewer ${esc(name)} games">−</button><b class="num" aria-label="${v} chosen">${v}</b><button data-do="want" data-id="${esc(id)}" data-n="1" ${v < Math.min(left, 10) ? '' : 'disabled'} aria-label="More ${esc(name)} games">+</button></span></span></li>`;
    };
    return `<a class="back" href="#/today">‹ Today</a><h1>Suggest a class</h1><p class="muted">Set how many games you want from each position. Use as many positions as you like.</p>${how}
      <ul class="list">${cats.map(c => row(c.id, c.name)).join('')}${row('any', 'Any position')}</ul>
      <div class="actions makeclass"><button class="primary" data-do="make-class" ${n ? '' : 'disabled'}>${n ? `Make a class with ${plural(n, 'game')}` : 'Choose at least one game'}</button></div>`;
  },

  repeat() {
    const all = [...state.classes].sort((a, b) => b.date.localeCompare(a.date)), list = filter.day ? all.filter(c => c.date === filter.day) : all;
    return `<a class="back" href="#/today">‹ Today</a><h1>Use a past class</h1><p class="muted">Its games go on today's list. The old class isn't changed.</p>
      ${all.length ? `<label>Find a day<input type="date" id="day" value="${esc(filter.day)}" max="${localDate()}"></label>${filter.day ? '<div class="actions"><button data-do="any-day">Show every day</button></div>' : ''}` : ''}
      ${list.length ? `<ul class="list">${some('repeat', list).map(c => `<li><button class="row" data-do="template" data-id="${c.id}"><span class="grow"><b>${when(c)}</b><span class="small">${esc([c.name, coached(c)].filter(Boolean).join(' · '))}</span><span class="small muted">${esc(gamesIn(c).map(gameName).join(', '))}</span></span></button></li>`).join('')}</ul>${moreButton('repeat', list)}`
      : `<p class="empty">${filter.day ? `No class on ${niceDate(filter.day)}.` : 'Finished and shared classes show up here to reuse.'}</p>`}`;
  },

  usage() {
    if (!state.coaching.on) return `<a class="back" href="#/games">‹ Games</a><h1>Game use</h1><p class="empty">Turn on coach mode in <a href="#/help">Help</a> to use this.</p>`;
    const most = filter.use === 'most', from = most && filter.useFrom ? localDate(Date.now() - (filter.useFrom - 1) * 864e5) : '';
    const records = classRecords(), use = gameUse(records, from), get = id => use.get(id) || { n: 0, last: '' };
    let list = [...games.values()].filter(g => g !== FREE && !g.archived && (!filter.useCat || g.category_id === filter.useCat)).map(g => ({ g, ...get(g.id) }));
    const never = list.filter(x => !x.last).length;
    list = most ? list.filter(x => x.n).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)) : list.sort((a, b) => a.last.localeCompare(b.last) || a.n - b.n);
    const shown = filter.useAll ? list : list.slice(0, 15), top = list[0]?.n || 1, today = new Set(state.active?.games), seg = (key, opts, label) => `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, t]) => `<button data-do="use-set" data-key="${key}" data-v="${v}" aria-pressed="${filter[key] === v}">${t}</button>`).join('')}</div>`;
    return `<a class="back" href="#/games">‹ Games</a><h1>Game use</h1><p class="muted">From ${plural(new Set(records.filter(r => r.games.length).map(r => r.id)).size, 'class')} on this phone, including ones other coaches shared with you.</p>
      ${seg('use', [['neglected', 'Neglected'], ['most', 'Most used']], 'Show')}
      ${most ? seg('useFrom', [['30', 'Last 30 days'], ['90', 'Last 90 days'], ['', 'All time']], 'Time range') : ''}
      <select id="use-cat" aria-label="Position"><option value="">All positions</option>${cats.map(c => `<option value="${esc(c.id)}" ${filter.useCat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <p class="small muted" style="margin-top:12px">${most ? 'How many classes each game was used in, and when it was last used.' : `${plural(never, 'game')} never used. The rest are listed longest ago first.`}</p>
      ${!list.length ? '<p class="empty">No games used in this time.</p>' : most
        ? `<div class="bars">${shown.map(x => `<a class="gamebar" href="#/game/${esc(x.g.id)}"><span class="lab"><span>${esc(gameName(x.g.id))} <span class="small muted">${ago(x.last)}</span></span><span class="num">${plural(x.n, 'class')}</span></span><div class="bar"><i style="width:${x.n / top * 100}%"></i></div></a>`).join('')}</div>`
        : `<ul class="list">${shown.map(x => `<li><a class="row" href="#/game/${esc(x.g.id)}"><span class="grow"><b>${esc(x.g.name)}</b><span class="small muted">${esc(catName(x.g.category_id))} · ${usedText(x)}</span></span></a>${played(x.g.id) ? '<button class="side on" disabled>Played</button>' : `<button class="side ${today.has(x.g.id) ? 'on' : ''}" data-do="pick" data-g="${esc(x.g.id)}" aria-pressed="${today.has(x.g.id)}" aria-label="${esc(x.g.name)} on today's list">${today.has(x.g.id) ? 'Added' : 'Add'}</button>`}</li>`).join('')}</ul>`}
      ${list.length > 15 ? `<button data-do="use-all" style="width:100%;margin-top:12px">${filter.useAll ? 'Show fewer' : `Show all ${list.length} games`}</button>` : ''}`;
  },

  partners(from) {
    const back = games.has(from) ? `<a class="back" href="#/game/${esc(from)}">‹ ${esc(games.get(from).name)}</a>` : '<a class="back" href="#/today">‹ Today</a>';
    if (!state.coaching.on) return `${back}<h1>Partners</h1><p class="empty">Turn on coach mode in <a href="#/help">Help</a> to use this.</p>`;
    const here = hereNow(), p = partners(), going = here.filter(s => !p.away.includes(s.id)), now = p.now, name = id => esc(state.coaching.students.find(s => s.id === id)?.name || 'Someone');
    if (here.length < 2) return `${back}<h1>Partners</h1><div class="empty"><p>Tick at least two students in Who's here? first, then pair them up.</p><a class="btn primary" href="#/here/${state.active?.id || 'new'}">Who's here?</a></div>`;
    const seated = now ? [...now.groups.flat(), now.out].filter(Boolean) : [], changed = now && (seated.length !== going.length || going.some(s => !seated.includes(s.id)));
    const done = now && !changed && going.length > 2 && going.every((a, i) => going.slice(i + 1).every(b => haveMet(now, a.id, b.id)));
    return `${back}<h1>Partners</h1><p class="muted">${now ? `Rotation ${now.round} · ` : ''}${plural(going.length, 'student')} pairing up</p>
      ${now ? `<ol class="pairs">${now.groups.map(g => `<li>${g.map(id => `<span>${name(id)}</span>`).join('')}</li>`).join('')}</ol>${now.out ? `<p class="note"><b>${name(now.out)}</b> sits out this rotation.</p>` : ''}` : ''}
      ${changed ? '<p class="note">Who\'s pairing up has changed. Tap Rotate to include the change.</p>' : done ? '<p class="note">Everyone has now worked with everyone. Rotating again starts repeating partners.</p>' : ''}
      <div class="actions makeclass"><button class="primary" data-do="rotate" ${going.length < 2 ? 'disabled' : ''}>${now ? 'Rotate' : 'Pair everyone up'}</button></div>
      ${now ? `<div class="actions">${p.prev ? '<button data-do="unrotate">Undo last rotate</button>' : ''}<button data-do="reset-partners">Start over</button></div>` : ''}
      ${going.length % 2 ? `<h2>Odd number</h2><div class="seg" role="group" aria-label="With an odd number"><button data-do="spare" data-v="" aria-pressed="${!p.sit}">Make a group of three</button><button data-do="spare" data-v="1" aria-pressed="${!!p.sit}">One sits out</button></div><p class="small muted">Everyone takes a turn at being the extra person.</p>` : ''}
      <h2>Who's pairing up</h2><p class="small muted">Untick anyone resting or who left early. They still count as here today.</p>
      <div class="present">${here.map(s => `<label class="check"><input type="checkbox" data-pairing="${s.id}" ${p.away.includes(s.id) ? '' : 'checked'}><span>${esc(s.name)}</span></label>`).join('')}</div>
      <div class="actions"><a class="btn" href="#/here/${state.active.id}">Someone else arrived?</a></div>`;
  },

  // Ticking who came. `id` is a class; "new" means today's class, which may not exist yet.
  here(id) {
    const c = id === 'new' ? state.active : classFor(id);
    if (!state.coaching.on || (id !== 'new' && !c)) return `<a class="back" href="#/today">‹ Today</a><h1>Class not found</h1>`;
    const back = !c || c === state.active ? '#/today' : state.classes.includes(c) ? `#/class/${c.id}` : '#/students';
    return `<a class="back" href="${back}">‹ Back</a><h1>Who's here?</h1><p class="muted">${c?.name ? esc(c.name) + ' · ' : ''}${niceDate(c?.date || localDate())} · <b id="here-count">${hereCount(attendance(c?.id))} here</b></p>
      <label>Find or add a student<input id="find" maxlength="60" autocomplete="off" autocapitalize="words" autocorrect="off" spellcheck="false" placeholder="Name"></label>
      <div id="present">${presentList(c?.id, '')}</div>
      <div class="actions"><a class="btn primary" href="${back}">Done</a></div><p class="small muted">Every tick is saved as you go. Students never see this list.</p>`;
  },

  students() {
    if (!state.coaching.on) return `<h1>Students</h1><p class="empty">Turn on coach mode in <a href="#/help">Help</a> to use this.</p>`;
    const all = studentStats(state.coaching.students, state.coaching.classes), list = all.filter(s => !s.off === !filter.off), gone = all.filter(s => s.off).length;
    if (!gone && filter.off) { filter.off = false; return screens.students(); }
    const sorts = { last: (a, b) => a.last.localeCompare(b.last), most: (a, b) => b.n - a.n, name: () => 0 };
    list.sort((a, b) => a.name.localeCompare(b.name)).sort(sorts[filter.sort]);
    return `<h1>${filter.off ? 'Inactive students' : 'Students'}</h1><p class="muted">${plural(list.length, 'student')} · ${plural(state.coaching.classes.filter(hereCount).length, 'class')} with attendance</p>
      <div class="actions"><button data-do="add-students" class="primary">Add students</button>${gone ? `<button data-do="show-off">${filter.off ? 'Show active' : `Show inactive (${gone})`}</button>` : ''}</div>
      ${list.length ? `<div class="seg" role="group" aria-label="Sort by">${[['last', 'Away longest'], ['most', 'Most classes'], ['name', 'Name']].map(([v, t]) => `<button data-do="sort" data-v="${v}" aria-pressed="${filter.sort === v}">${t}</button>`).join('')}</div>
      <ul class="list">${list.map(s => `<li><a class="row" href="#/student/${s.id}"><span class="grow"><b>${esc(s.name)}</b><span class="small muted">${s.last ? `Last here ${ago(s.last)}` : 'No classes yet'}</span></span><span class="num">${plural(s.n, 'class')}</span></a></li>`).join('')}</ul>`
      : '<p class="empty">Add your students once, then tick who is here from Today.</p>'}
      <h2>More than one coach?</h2><p class="small muted">Send your attendance to another coach, or add theirs to yours. The same class is never counted twice.</p>
      <div class="actions"><button data-do="send-attendance" ${coachData() ? '' : 'disabled'}>Send attendance</button><button data-do="add-attendance">Add another coach's</button></div>`;
  },

  student(id) {
    const s = state.coaching.on && studentStats(state.coaching.students, state.coaching.classes).find(x => x.id === id);
    if (!s) return `<a class="back" href="#/students">‹ Students</a><h1>Student not found</h1>`;
    const count = new Map();
    s.list.forEach(c => c.games.forEach(g => count.set(g, (count.get(g) || 0) + 1)));
    const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 8);
    return `<a class="back" href="#/students">‹ Students</a><h1>${esc(s.name)}</h1><p class="muted">${s.off ? 'Inactive · ' : ''}${s.last ? `Last here ${ago(s.last)}, ${niceDate(s.last)}` : 'No classes yet'}</p>
      <div class="tiles two"><div><b>${s.n}</b><span class="small muted">${s.n === 1 ? 'class' : 'classes'}</span></div><div><b>${s.recent}</b><span class="small muted">in the last 30 days</span></div></div>
      ${top.length ? `<h2>Games they've been there for</h2><ul class="list">${top.map(([g, n]) => `<li><span class="row"><span class="grow">${esc(gameName(g))}</span><span class="num muted">${plural(n, 'class')}</span></span></li>`).join('')}</ul>` : ''}
      ${s.n ? `<h2>Classes</h2><ul class="list">${some('student', s.list).map(c => `<li><a class="row" href="#/here/${c.id}"><span class="grow"><b>${niceDate(c.date)}</b><span class="small">${esc([c.name, coached(c)].filter(Boolean).join(' · '))}</span><span class="small muted">${c.games.length ? esc(c.games.map(gameName).join(', ')) : 'No games timed'}</span></span></a></li>`).join('')}</ul>${moreButton('student', s.list)}` : ''}
      <div class="actions"><button data-do="rename-student">Change name</button><button data-do="toggle-off">${s.off ? 'Make active' : 'Make inactive'}</button><button class="danger" data-do="delete-student">Delete</button></div>
      <p class="small muted">Inactive students keep their record but stay out of Who's here.</p>`;
  },

  help() {
    return `<div class="help"><h1>How to use this</h1>
      <h2>Run a class</h2><ol><li><b>Set up:</b> on <b>Today</b>, enter the class name and coach and tap <b>Gi</b> or <b>Nogi</b>. Everyone you share the class with will see these. Then tap <b>Next: games</b>.</li>
      <li><b>Pick games:</b> choose them yourself, get a suggested class, or reuse a past one.</li><li><b>Play:</b> tap a game, then <b>Start round</b>. Tap <b>Stop and save round</b> when you finish. Every round keeps its own time, so they can all be different.</li>
      <li><b>Just rolling?</b> Tap <b>Free Roll</b> on the games screen and time it the same way. It counts in your game time and is shared with the class.</li><li><b>Finish:</b> go back to <b>Today</b> and tap <b>Finish class</b>. Then you can share it.</li></ol>
      <p><b>Moving to the next game:</b> under the timer, <b>Previous</b> and <b>Next</b> open the other games on today's list. If a round is still running it keeps going, so you can read the next game early. Starting the next game saves that round for you.</p>
      <p>Need to fix the name or coach during class? Tap <b>Details</b> on Today.</p>
      <p>For a fixed length, pick 2:00, 3:00, 5:00 or <b>Custom</b> before you start. The timer counts down, beeps and saves the round by itself. Made a mistake? Tap a saved round to change or delete it.</p>
      <p class="note">Keep the app on screen if you need the beep, with your volume up and silent mode off. If the phone locks you may miss the sound, but the time is still right.</p>
      <h2>Plan faster</h2><ul><li><b>Suggest a class:</b> set how many games you want from each position, such as 1 Standing, 2 Half Guard and 1 Submissions, and it makes the class. Swap any game you don't want, then add them. <b>Not played lately</b> picks the ones you've left longest.</li><li><b>Use a past class:</b> pick a day and its games go on today's list. You can also open any class in History and tap <b>Use for today</b>.</li></ul>
      <h2>Add a class someone shared</h2><ol><li>Open this app and tap <b>Add a shared class</b> in <b>Today</b> or <b>History</b>.</li><li>Scan the QR code, choose a screenshot of it, or paste the code or link.</li><li>Untick any rounds you sat out, and tap the ☆ on any game you enjoyed to make it a favorite.</li><li>Tap <b>Add to my history</b>.</li></ol>
      <p>Adding the same class twice won't count it twice. Only one person needs to run the timer.</p>
      <h2>Favorite games</h2><p>Tap the ☆ next to a game to make it a favorite. You'll find it when you add a shared class, in <b>Games</b>, at the top of each game, and beside every round when you open a class in <b>History</b>. When your coach asks what to play, open <b>Games</b> and tap <b>Favorites</b>. Favorites are only on your phone and in your backup.</p>
      <h2>Keep notes</h2><p>When you add a shared class, you can write down what worked or what you found out. To add or change notes later, open the class in <b>History</b>. Notes are private: they aren't in class codes, links or pictures. They are in your backup.</p>
      <h2>Look back at your classes</h2><p><b>History</b> lists every class with its coach. Tap one to see the games and rounds. The <b>What you've played</b> chart compares time on each game or position. Choose a coach at the top to see only their classes, training days and game time.</p>
      <p><b>Classes shared with you</b> can't be edited. Open one to remove a round you sat out, or tap <b>Remove me from this class</b>. If you pass it on, teammates get the coach's full class.</p>
      <p><b>Classes you ran</b> can be corrected. Open one and tap a round or <b>Edit details</b>, then share it again so classmates can replace their copy.</p>
      <h2>Share your progress</h2><p>In <b>History</b>, tap <b>Share progress</b> for a picture of your totals. Pick the big number (classes, days, game time or weeks in a row), the time period, and whether to list your top games, top positions or neither.</p>
      <p>History tells you when you reach a milestone in any of those. Weeks run Sunday to Saturday, and one class keeps your streak going.</p>
      <h2>Put it on your phone</h2>
      <p id="install-row" ${installPrompt ? '' : 'hidden'}><button class="primary" data-do="install">Install the app</button></p>
      ${installed() ? '<p>You are using the installed app.</p>' : ''}
      <p><b>iPhone or iPad:</b> open this page in Safari, tap Share, then <b>Add to Home Screen</b>.</p>
      <p><b>Android:</b> open this page in Chrome, tap the ⋮ menu, then <b>Install app</b> or <b>Add to Home screen</b>.</p>
      <p>After the first visit it also works without a signal.</p>
      <p class="note"><b>On iPhone, choose one place and stick with it.</b> The home screen app and Safari keep separate histories. Links and the iPhone camera open Safari, so if you use the home screen app, add classes with <b>Add a shared class</b> inside it.</p>
      <h2>For coaches</h2><p>Coach mode lets you track which students come to class. It's only for whoever takes attendance.</p>
      <div class="actions"><button data-do="coach-mode" aria-pressed="${state.coaching.on}">${state.coaching.on ? 'Turn off coach mode' : 'Turn on coach mode'}</button></div>
      ${state.coaching.on ? `<ol><li>In <b>Students</b>, add everyone's name once.</li><li>On <b>Today</b>, tap <b>Who's here?</b> and tick who came. It's on the games screen too, for anyone who shows up late. You can type a new name there.</li><li>Tap <b>Partners</b> on the games screen or under a game's timer to pair up everyone who's here, then <b>Rotate</b> for new partners. Nobody repeats a partner until they have to.</li><li><b>Only teaching, or giving a private?</b> When you set up the class, set <b>My part in this class</b> to <b>Teaching only</b>. You can still share the class, but it won't count as your training. <b>Both</b> counts it as taught and trained. Your choice is remembered for the next class, and you can change it later in History.</li><li><b>History</b> has <b>Taken</b> and <b>Taught</b> at the top.</li><li>Forgot attendance? Open the class in <b>History</b> and tap <b>Who's here?</b></li><li>In <b>Students</b>, <b>Away longest</b> puts whoever has been missing at the top. Tap a student for their classes and games.</li><li>In <b>Games</b>, tap <b>Neglected and most used</b> to see what you keep coming back to and what you've been missing.</li><li><b>Add your own games:</b> in <b>Games</b>, tap <b>Add a game</b>. You can use it right away. When you want everyone to have it, tap <b>Export games</b> and follow the steps to replace the file on the site. Your new games are in your backup too.</li></ol>
      <p>Student names stay on this phone, in your backups, and in attendance files you send to another coach. They are never in class QR codes, links or class pictures.</p>
      <p><b>Share coaching</b>, under <b>Taught</b> in History, makes a picture of your classes taught, time coached and top students, ranked by classes attended. You can leave any student out, or pick <b>Top games</b> or <b>Neither</b> to name nobody.</p>` : ''}
      ${fileNotes()}<h2>Your data</h2><p>Your history is stored only on this phone. Nobody else can see it unless you share a class. It stays there between visits, but it can be lost if you clear your browser data, delete the app, or lose the phone.</p>
      <p class="note"><b>On iPhone, use the home screen app.</b> Safari can erase a website's data after about a week of using Safari without opening the site.</p>
      <p>The app reminds you to back up after your first few classes, then about once a month. Tap <b>Save backup</b> and it shows you where to put the file. Keep it somewhere off this phone, such as iCloud Drive or Google Drive.</p>
      <p><b>Running out of room?</b> Browsers only give the app a few megabytes. That's many years of classes, but taking attendance uses it faster. The app warns you before it's full and helps you make room.</p>
      <p><b>Your name is on your backup.</b> You enter it the first time, and it can't be changed after that. The app won't restore someone else's backup into your history, and your name appears on your progress picture.</p>
      <p><b>To get it back,</b> open the app on any phone, tap <b>Restore backup</b> and choose the newest file. A screenshot can't be used as a backup; it only holds one class.</p>${backup(false)}</div>`;
  },
};

const ROLES = { '': 'Training', teach: 'Teaching only', both: 'Both' };
const roleField = c => `<p class="small" style="margin:14px 0 6px"><b>My part in this class</b></p><div class="seg" role="group" aria-label="My part in this class">${Object.entries(ROLES).map(([v, t]) => `<button data-do="role" data-v="${v}" aria-pressed="${(c.role || '') === v}">${t}</button>`).join('')}</div>
  <p class="small muted">${c.role === 'teach' ? "Won't count in your training time, days, streaks or milestones. Students still get the full class." : c.role === 'both' ? 'Counts as a class you taught and one you trained in.' : 'Counts as a class you trained in.'}</p>`;
// A name box, plus one-tap buttons for coaches already in your history.
const coachField = (id, value) => {
  const known = coachList(state.classes).slice(0, 5);
  return `<label>Coach<input id="${id}" maxlength="60" value="${esc(value)}" placeholder="Who is teaching?" autocomplete="off" autocapitalize="words"></label>
    ${known.length ? `<div class="chips" role="group" aria-label="Recent coaches">${known.map(n => `<button data-do="use-coach" data-for="${id}" data-name="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}`;
};

const filter = { more: {}, q: '', cat: '', fav: false, range: '', coach: '', gi: '', side: 'taken', coachLead: 'classes', coachTop: 'students', fullNames: '', period: '', lead: 'classes', top: 'games', chart: 'games', allGames: false, month: localDate().slice(0, 7), sort: 'last', off: false, use: 'neglected', useCat: '', useFrom: '90', useAll: false, day: '' };
// Suggest games. want: position -> how many ('any' = any position). order: position -> games to draw from.
// picks: the class it made, [{ g, from }], where `from` is the position that game was drawn for.
const plan = { want: {}, fresh: false, order: {}, picks: [] };
// ---------- Planning ----------
// The games either side of this one on today's list. Looking at another game leaves a running timer alone.
function nearby(id) {
  const list = (state.active?.games || []).filter(g => games.has(g)), i = list.indexOf(id);
  if (i < 0 || list.length < 2) return '';
  const to = (g, label) => g ? `<button data-do="to-game" data-g="${esc(g)}"><span class="small muted">${label}</span><b>${esc(gameName(g))}</b></button>` : '<span></span>';
  return `<nav class="nearby" aria-label="Today's games">${to(list[i - 1], '‹ Previous')}${to(list[i + 1], 'Next ›')}</nav>`;
}
// Long lists are drawn a piece at a time, so years of classes don't slow the page down.
const some = (key, list) => list.slice(0, filter.more[key] || 30);
const moreButton = (key, list) => list.length > (filter.more[key] || 30) ? `<button data-do="more" data-key="${key}" style="width:100%;margin-top:12px">Show more (${list.length - (filter.more[key] || 30)} left)</button>` : '';
const freeButton = '<button data-do="free-roll">Free Roll</button>';
const planButtons = () => '<a class="btn" data-do="suggest" href="#/suggest">Suggest a class</a><a class="btn" href="#/repeat">Use a past class</a>';
const gamesIn = c => [...new Set(original(c).rounds.map(r => r.g))];
const played = g => state.timer?.g === g || !!state.active?.rounds.some(r => r.g === g);
const usedText = u => u?.last ? `last used ${ago(u.last)}` : 'never used';
// Every class this phone knows about. Attendance from another coach can include classes not in History.
const classRecords = () => [...state.classes, ...(state.active ? [state.active] : [])].map(c => ({ id: c.id, date: c.date, games: gamesIn(c) })).concat(state.coaching.classes);
const suggestPool = id => [...games.values()].filter(g => g !== FREE && !g.archived && (id === 'any' || g.category_id === id) && !state.active?.games.includes(g.id)).map(g => g.id);
// Fills every position in turn, in the order of the game list, with "any" last. Games in `avoid` are used only if nothing else is left.
function makeClass(avoid = []) {
  const use = gameUse(classRecords());
  plan.order = {}; plan.picks = [];
  for (const id of [...cats.map(c => c.id), 'any']) {
    if (!plan.want[id]) continue;
    const all = suggestOrder(suggestPool(id), use, plan.fresh);
    plan.order[id] = [...all.filter(g => !avoid.includes(g)), ...all.filter(g => avoid.includes(g))];
    for (const g of plan.order[id].filter(g => !plan.picks.some(p => p.g === g)).slice(0, plan.want[id])) plan.picks.push({ g, from: id });
  }
}
const nextFor = i => plan.order[plan.picks[i].from].find(g => !plan.picks.some(p => p.g === g));
function addGames(ids, replace) {
  const a = active();
  a.games = [...new Set([...(replace ? a.games.filter(played) : a.games), ...ids])];
  a.touched = Date.now(); save();
}

// A class in progress, in history, or known only from attendance.
const classFor = id => state.active?.id === id ? state.active : state.classes.find(c => c.id === id) || attendance(id);
const hereButton = id => { const n = hereCount(attendance(id)); return `<a class="btn" href="#/here/${id || 'new'}">Who's here?${n ? ` (${n})` : ''}</a>`; };
const partnersButton = (from = '') => `<a class="btn" href="#/partners${from && `/${esc(from)}`}">Partners</a>`;
const hereNow = () => { const r = attendance(state.active?.id); return r ? state.coaching.students.filter(s => isHere(r, s.id)).sort((a, b) => a.name.localeCompare(b.name)) : []; };
// Pairs belong to one class, so a new class starts fresh.
const partners = () => state.partners?.id === state.active?.id && state.partners ? state.partners : { id: state.active?.id, now: null, prev: null, away: [], sit: false };
const setPartners = change => { state.partners = { ...partners(), ...change }; save(); render(); };
const ago = d => { const n = daysAgo(d); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : n < 70 ? `${Math.floor(n / 7)} weeks ago` : `${Math.floor(n / 30.4)} months ago`; };
// Which students a shared picture may name. Shows enough of the ranking to fill five places.
function nameChoices(ranked) {
  if (!ranked.length) return '<p class="note">No attendance taken in classes you taught in this time.</p>';
  let shown = 0, upTo = 0;
  while (upTo < ranked.length && shown < 5) if (!ranked[upTo++].noPic) shown++;
  // Only worth asking when someone has a last name to shorten.
  const ask = ranked.some(s => shortName(s.name) !== s.name.trim());
  return `${ask ? `<h2>Student names</h2><div class="seg" role="group" aria-label="Student names"><button data-do="full-names" data-v="" aria-pressed="${!filter.fullNames}">Last initial only</button><button data-do="full-names" data-v="1" aria-pressed="${!!filter.fullNames}">Full names</button></div>` : '<p class="note">None of these students has a last name yet. Add one in <a href="#/students">Students</a> and you can choose between last initial only and full names here.</p>'}
    <p class="small muted">The first five ticked students are ranked on the picture. Students with the same number of classes share a place. Untick anyone who wouldn't want to be, and check with parents before naming kids. The app remembers who you leave out.</p>
    <div class="present">${ranked.slice(0, Math.max(8, upTo + 3)).map(s => `<label class="check"><input type="checkbox" data-pic="${s.id}" ${s.noPic ? '' : 'checked'}><span>${esc(s.name)} <span class="small muted">${plural(s.n, 'class')}</span></span></label>`).join('')}</div>`;
}
const sameName = (name, except) => state.coaching.students.find(s => s.id !== except && coachKey(s.name) === coachKey(name));
const tidy = s => s.replace(/\s+/g, ' ').trim().slice(0, 60);
function presentList(id, typed) {
  const r = attendance(id), name = tidy(typed), key = coachKey(name);
  const list = state.coaching.students.filter(s => (!s.off || (r && isHere(r, s.id)) || (key && coachKey(s.name) === key)) && coachKey(s.name).includes(key)).sort((a, b) => a.name.localeCompare(b.name));
  return `${name && !sameName(name) ? `<div class="actions"><button data-do="add-here">Add ${esc(name)}</button></div>` : ''}
    ${list.length ? `<div class="present">${list.map(s => `<label class="check"><input type="checkbox" data-student="${s.id}" ${r && isHere(r, s.id) ? 'checked' : ''}><span>${esc(s.name)}</span></label>`).join('')}</div>` : name ? '' : '<p class="empty">No students yet. Type a name above to add the first one.</p>'}`;
}
function mark(student, here) {
  let id = route()[1];
  if (id === 'new') { id = active().id; history.replaceState(null, '', `#/here/${id}`); }
  let r = attendance(id);
  if (!r) { const c = classFor(id); r = { id, date: c.date, name: c.name || '', coach: c.coach || '', games: [], marks: {} }; state.coaching.classes.push(r); }
  const now = Math.floor(Date.now() / 1000) * 1000; // whole seconds take less room
  r.marks = { ...r.marks, [student]: here ? now : -now };
  if (here) delete state.coaching.students.find(s => s.id === student).off;
  if (state.active?.id === id) state.active.touched = Date.now();
  save();
  $('#here-count').textContent = `${hereCount(r)} here`;
}

const reminder = () => damaged && !state.classes.length ? `<div class="note"><b>Your saved history couldn't be read</b><p style="margin:4px 0 10px">It was damaged, so the app started fresh. Restore your latest backup to get your history back.</p>
  <div class="actions" style="margin:0"><button data-do="drop-damaged">Remove damaged copy</button><button class="primary" data-do="restore">Restore backup</button></div></div>`
  : tight && !unsaved && !state.timer && Date.now() > (state.roomLater || 0) ? `<div class="note"><b>Storage is getting full</b><p style="margin:4px 0 10px">Everything is still saved, but there isn't much room left for new classes.</p>
  <div class="actions" style="margin:0"><button data-do="room-later">Remind me in a month</button><button class="primary" data-do="make-room">Make room</button></div></div>`
  : backupReminder();
// Slips found in the games file, for whoever edits it.
const fileNotes = () => fileProblems.length ? `<details class="note"><summary><b>${plural(fileProblems.length, 'thing')} to fix in the games file</b></summary><ul>${fileProblems.map(p => `<li>${esc(p)}</li>`).join('')}</ul><p class="small">The app works around these. Fix ids before you use the game in a class, because changing one later separates the game from its history.</p></details>` : '';
const backupReminder = () => state.timer || !backupDue(state.classes, state.backup, Date.now(), coachData(), state.favs, state.added) ? '' : `<div class="note"><b>Time to back up your history</b>
  <p style="margin:4px 0 10px">${state.backup.at ? `Your last backup was ${niceDate(localDate(state.backup.at))}.` : "You haven't saved a backup yet."} If this phone is lost or its browser data is cleared, a backup gets everything back.</p>
  <div class="actions" style="margin:0"><button data-do="backup-later">Remind me in a week</button><button class="primary" data-do="backup">Back up</button></div></div>`;
const backup = (h = true) => `${h ? '<h2>Backup</h2><p class="small muted">Your history lives only on this phone. Save a copy to move phones or to be safe.</p>' : ''}
  <p class="small">Last backup: <b>${state.backup.at ? niceDate(localDate(state.backup.at)) : 'never'}</b></p>
  <div class="actions"><button data-do="backup" ${state.classes.length || coachData() || state.favs.length || state.added.length ? '' : 'disabled'}>Save backup</button><button data-do="restore">Restore backup</button></div>`;

function results() {
  const words = filter.q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = [...games.values()].filter(g => (filter.fav ? state.favs.includes(g.id) : !g.archived) && (!filter.cat || g.category_id === filter.cat) && words.every(w =>
    `${g.name} ${catName(g.category_id)} ${g.subcategory || ''} ${g.starting_position || ''} ${g.objectives.map(o => o.description).join(' ')}`.toLowerCase().includes(w)));
  if (filter.fav && !favCount()) return '<p class="empty">No favorites yet. Tap the ☆ next to any game you enjoy and it shows up here.</p>';
  if (!hit.length) return '<p class="empty">No games match. Try a different word or position.</p>';
  const picked = new Set(state.active?.games), used = new Set(state.active?.rounds.map(r => r.g));
  if (state.timer) used.add(state.timer.g);
  return [{ id: FREE.category_id, name: catName(FREE.category_id) }, ...cats].map(c => {
    const list = hit.filter(g => g.category_id === c.id);
    return list.length ? `<h2>${esc(c.name)}</h2><ul class="list">${list.map(g => `<li><a class="row" href="#/game/${esc(g.id)}"><span class="grow"><b>${esc(g.name)}</b><span class="small muted">${esc(g.starting_position || g.objectives[0]?.description || 'No set game')}</span></span></a>${starButton(g.id)}
      ${used.has(g.id) ? '<button class="side on" disabled>Played</button>' : `<button class="side ${picked.has(g.id) ? 'on' : ''}" data-do="pick" data-g="${esc(g.id)}" aria-pressed="${picked.has(g.id)}" aria-label="${esc(g.name)} on today's list">${picked.has(g.id) ? 'Added' : 'Add'}</button>`}</li>`).join('')}</ul>` : '';
  }).join('');
}

// Bars are time played. Follows the range and coach chosen at the top of History.
function playedChart(s) {
  if (!s.played.length) return '<p class="muted">No classes match. Try changing the choices at the top.</p>';
  const tabs = `<div class="seg" role="group" aria-label="Chart by">${[['games', 'Games'], ['positions', 'Positions']].map(([v, t]) => `<button data-do="chart" data-v="${v}" aria-pressed="${filter.chart === v}">${t}</button>`).join('')}</div>`;
  const bar = (n, top) => `<div class="bar"><i style="width:${n / top * 100}%"></i></div>`;
  if (filter.chart === 'positions') return `${tabs}<p class="small muted">Time in each position. Tap one to see its games.</p><div class="bars">${s.cats.map(c => `<details><summary><span class="lab"><span>${esc(catName(c.id))}</span><span class="num">${human(c.s)}</span></span>${bar(c.s, s.cats[0].s)}</summary>
    ${c.games.map(g => `<div class="lab sub"><span>${esc(gameName(g.g))} <span class="small muted">${plural(g.n, 'round')}</span></span><span class="num">${human(g.s)}</span></div>`).join('')}</details>`).join('')}</div>`;
  const list = filter.allGames ? s.played : s.played.slice(0, 10);
  return `${tabs}<p class="small muted">Time on each game, most played first. Tap one to open it.</p><div class="bars">${list.map(g => `<a class="gamebar" href="#/game/${esc(g.g)}"><span class="lab"><span>${esc(gameName(g.g))} <span class="small muted">${plural(g.n, 'round')}</span></span><span class="num">${human(g.s)}</span></span>${bar(g.s, s.played[0].s)}</a>`).join('')}</div>
    ${s.played.length > 10 ? `<button data-do="all-games" style="width:100%;margin-top:12px">${filter.allGames ? 'Show top 10' : `Show all ${s.played.length} games`}</button>` : ''}`;
}

// What has been typed so far. It survives looking at another page or a timer ending.
let draft = { for: null };
const ROLE_PAIRS = ['Top', 'Bottom', 'Attacker', 'Defender', 'Player A', 'Player B', 'Front', 'Back'];
const roleName = s => { const t = s.replace(/_/g, ' '); return t[0].toUpperCase() + t.slice(1); };
function gameForm(id) {
  const real = cats.filter(c => gamesFile.categories?.some(x => String(x?.id) === c.id)); // not the stand-in "Other"
  if (draft.for !== id) {
    const g = state.added.find(x => x.id === id), [a, b] = g?.objectives || [], text = l => (l || []).map(x => x.description ?? x).join('\n');
    draft = { for: id, name: g?.name || '', cat: [g?.category_id, filter.cat].find(v => real.some(c => c.id === v)) || '', start: g?.starting_position || '', roleA: a ? roleName(a.role) : 'Top', doA: a?.description || '', roleB: b ? roleName(b.role) : 'Bottom', doB: b?.description || '', constraints: text(g?.constraints), progressions: text(g?.progressions), resets: text(g?.reset_conditions), notes: g?.coaching_notes || '' };
  }
  const box = (k, label, hint, rows) => `<label>${label}${rows ? `<textarea data-draft="${k}" rows="${rows}" maxlength="2000" placeholder="${hint}">${esc(draft[k])}</textarea>` : `<input data-draft="${k}" maxlength="${k === 'name' ? 80 : 1000}" value="${esc(draft[k])}" placeholder="${hint}" autocomplete="off">`}</label>`;
  const side = (n, hint) => `<div class="two who"><label>Who<input data-draft="role${n}" list="roles" maxlength="40" value="${esc(draft[`role${n}`])}" autocomplete="off"></label><label>Their goal<textarea data-draft="do${n}" rows="2" maxlength="1000" placeholder="${hint}">${esc(draft[`do${n}`])}</textarea></label></div>`;
  return `<a class="back" href="${id === 'new' ? '#/games' : `#/game/${esc(id)}`}">‹ Back</a><h1>${id === 'new' ? 'Add a game' : 'Edit game'}</h1>
    ${box('name', 'Name', 'What you call it')}
    <label>Position<select data-draft="cat"><option value="">Choose one</option>${real.map(c => `<option value="${esc(c.id)}" ${draft.cat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    ${box('start', 'Starting position (optional)', 'How they begin')}
    <h2>Goals</h2>${side('A', 'Pass to side control')}${side('B', 'Sweep or stand up')}<p class="small muted">If both have the same goal, fill in the first and leave the second goal empty.</p>
    <datalist id="roles">${ROLE_PAIRS.map(r => `<option value="${r}">`).join('')}</datalist>
    <h2>More detail (optional)</h2>${box('constraints', 'Constraints', 'One per line', 2)}${box('progressions', 'Progressions', 'One per line', 2)}${box('resets', 'Reset when', 'One per line', 2)}${box('notes', 'Coaching notes', 'Anything else', 2)}
    <div class="actions"><button class="primary big" data-do="save-game">${id === 'new' ? 'Add game' : 'Save changes'}</button></div>`;
}

const sideClasses = () => filter.side === 'taught' ? taught() : taken();
const byCoach = c => (!filter.coach || coachKey(c.coach) === filter.coach) && (!filter.gi || c.gi === filter.gi);
function calendar() {
  const [y, m] = filter.month.split('-').map(Number), first = new Date(y, m - 1, 1, 12), count = new Date(y, m, 0).getDate();
  const on = new Map(sideClasses().filter(byCoach).map(c => [c.date, c.id]));
  const wd = [...Array(7)].map((_, i) => `<span class="wd">${new Date(2023, 0, 1 + i, 12).toLocaleDateString(undefined, { weekday: 'short' })}</span>`).join('');
  const days = [...Array(count)].map((_, i) => {
    const d = `${filter.month}-${String(i + 1).padStart(2, '0')}`, now = d === localDate() ? ' now' : '';
    return on.has(d) ? `<a class="hit${now}" href="#/class/${on.get(d)}" aria-label="${niceDate(d)}, trained">${i + 1}</a>` : `<span class="${now}">${i + 1}</span>`;
  }).join('');
  return `<div class="cal"><header><button data-do="month" data-n="-1" aria-label="Previous month">‹</button>${first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}<button data-do="month" data-n="1" aria-label="Next month">›</button></header>
    <div class="grid">${wd}${'<span></span>'.repeat(first.getDay())}${days}</div></div>`;
}

const route = () => location.hash.replace(/^#\/?/, '').split('/').map(x => { try { return decodeURIComponent(x); } catch { return x; } });
function render() {
  const [name, arg] = route(), key = Object.hasOwn(screens, name) ? name : 'today';
  view.innerHTML = screens[key](arg);
  showTrouble();
  $('#tab-students').hidden = !state.coaching.on;
  const tab = { game: state.active?.games.includes(arg) ? 'today' : 'games', class: 'history', share: 'history', progress: 'history', student: 'students', setup: 'today', run: 'today', partners: 'today', suggest: 'today', repeat: 'today', usage: 'games', 'new-game': 'games', 'edit-game': 'games', here: state.active?.id === arg || arg === 'new' ? 'today' : 'history' }[key] || key;
  document.querySelectorAll('#tabs a').forEach(a => a.hash === `#/${tab}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  tick();
}
function go(hash, replace) {
  if (replace) { history.replaceState(null, '', hash); render(); scrollTo(0, 0); }
  else if (location.hash === hash) render();
  else location.hash = hash;
}

// ---------- Sharing ----------
const linkFor = c => `${location.origin}${location.pathname}#${encode(c)}`;
let cardFile = null;
function drawShare(c) {
  const img = $('#card');
  cardFile = null;
  if (!img) return;
  let qr;
  try { qr = window.qrcode(0, 'M'); qr.addData(linkFor(c)); qr.make(); }
  catch { img.replaceWith(Object.assign(document.createElement('p'), { className: 'note', textContent: 'This class has too many rounds for a QR code. Use Share link or Copy code instead.' })); return; }
  const W = 1080, pad = 70, rows = byGame(c.rounds), shown = rows.length > 10 ? rows.slice(0, 9) : rows;
  const n = qr.getModuleCount(), cell = Math.floor(800 / (n + 8)), size = cell * n, dy = c.coach ? 56 : 0, qy = 250 + dy;
  const H = qy + size + 90 + shown.length * 56 + (shown.length < rows.length ? 56 : 0) + 60;
  const cv = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = cv.getContext('2d');
  const font = (w, s) => { x.font = `${w} ${s}px system-ui, -apple-system, Roboto, sans-serif`; };
  const fit = (t, max) => { if (x.measureText(t).width <= max) return t; while (t && x.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; };
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#17211c'; font(700, 62); x.fillText(fit(title(c), W - pad * 2), pad, 110);
  if (c.coach) { font(600, 40); x.fillText(fit(coached(c), W - pad * 2), pad, 172); }
  x.fillStyle = '#56655c'; font(400, 38); x.fillText(`${niceDate(c.date)}${GI[c.gi] ? `  ·  ${GI[c.gi]}` : ''}  ·  ${human(total(c.rounds))}  ·  ${plural(c.rounds.length, 'round')}`, pad, 172 + dy);
  x.fillStyle = '#000';
  const qx = Math.round((W - size) / 2);
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) x.fillRect(qx + k * cell, qy + r * cell, cell, cell);
  let y = qy + size + 100;
  for (const g of shown) {
    x.fillStyle = '#17211c'; font(600, 36); x.textAlign = 'left'; x.fillText(fit(`${gameName(g.g)}${g.n > 1 ? `  ×${g.n}` : ''}`, W - pad * 2 - 190), pad, y);
    font(400, 36); x.textAlign = 'right'; x.fillText(clock(g.s), W - pad, y); y += 56;
  }
  if (shown.length < rows.length) { x.textAlign = 'left'; x.fillStyle = '#56655c'; x.fillText(`and ${rows.length - shown.length} more games`, pad, y); }
  img.src = cv.toDataURL('image/png');
  readyToShare(cv, img, `class-${c.date}.png`);
}
// Prepares the file ahead of time, because phones only open the share sheet straight from a tap.
function readyToShare(cv, img, name) {
  img.src = cv.toDataURL('image/png');
  cardFile = new File([Uint8Array.from(atob(img.src.split(',')[1]), c => c.charCodeAt(0))], name, { type: 'image/png' });
  const btn = $('#share-image');
  btn.disabled = false;
  btn.textContent = navigator.canShare?.({ files: [cardFile] }) ? 'Share image' : 'Save image';
}

const PERIODS = { '': 'All time', year: 'This year', month: 'This month' };
const LEADS = { classes: 'Classes', days: 'Days', time: 'Game time', weeks: 'Weeks in a row' };
const TOPS = { games: 'Top games', positions: 'Top positions', none: 'Neither' };
const AFTER = { classes: '', days: ' trained', time: ' of game time', weeks: ' in a row' };
// Milestones reached but not yet shared or dismissed. A new streak can earn its milestones again.
function newMilestones() {
  return Object.keys(LEADS).map(lead => ({ lead, ...progress(taken(), games, '', lead) }))
    .filter(p => p.mark > (p.lead === 'weeks' && state.cheered.start !== p.start ? 0 : state.cheered[p.lead] || 0));
}
function cheer(list) {
  for (const p of list) { state.cheered[p.lead] = p.mark; if (p.lead === 'weeks') state.cheered.start = p.start; }
  save();
}
const units = (n, u) => n === 1 ? u : u + (u === 'class' ? 'es' : 's');
const periodName = () => filter.period === 'year' ? String(new Date().getFullYear()) : filter.period === 'month' ? new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'All time';
const badge = (p, after) => p.mark ? `${p.exact ? 'Just hit' : 'Passed'} ${p.mark.toLocaleString()} ${units(p.mark, p.unit)}${after}` : '';
// Draws a progress picture. facts: up to three [value, label]. rows: [label, size of bar, text].
function paint({ name, sub, n, line, badge, facts, heading, rows, alt, file }) {
  const img = $('#card');
  const W = 1080, pad = 84, H = rows.length ? 1080 + rows.length * 88 : 980, cv = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = cv.getContext('2d');
  const font = (w, s) => { x.font = `${w} ${s}px system-ui, -apple-system, Roboto, sans-serif`; };
  const fit = (t, max) => { if (x.measureText(t).width <= max) return t; while (t && x.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; };
  const put = (t, px, py, color, w, s, align = 'left', max = W - pad * 2) => { x.fillStyle = color; font(w, s); x.textAlign = align; x.fillText(fit(t, max), px, py); };
  const ink = '#fff', soft = '#c4dccf', big = n.toLocaleString();
  x.fillStyle = '#174f37'; x.fillRect(0, 0, W, H);
  put(name, pad, 130, ink, 700, 56);
  put(sub, pad, 188, soft, 400, 38);
  put(big, pad - 12, 520, ink, 800, big.length > 4 ? 270 : 360);
  put(line, pad, 600, ink, 600, 52);
  if (badge) {
    font(700, 40);
    const w = x.measureText(badge).width + 56;
    x.fillStyle = '#fff'; x.fillRect(pad, 644, w, 76);
    put(badge, pad + 28, 696, '#174f37', 700, 40);
  }
  const col = (W - pad * 2) / 3;
  facts.forEach(([v, l], i) => { put(v, pad + i * col, 848, ink, 700, 56, 'left', col - 20); put(l, pad + i * col, 898, soft, 400, 34, 'left', col - 20); });
  if (rows.length) put(heading, pad, 1010, soft, 400, 34);
  rows.forEach(([label, size, text], i) => {
    const y = 1068 + i * 88;
    put(label, pad, y, ink, 600, 40, 'left', W - pad * 2 - 220);
    put(text, W - pad, y, ink, 400, 40, 'right');
    x.fillStyle = '#7fd0a6'; x.fillRect(pad, y + 18, Math.max(6, (W - pad * 2) * size / rows[0][1]), 12);
  });
  img.alt = `${state.me ? state.me + ': ' : ''}${big} ${alt}`;
  readyToShare(cv, img, file);
}
const topRows = (p, top) => top === 'games' ? p.played.slice(0, 5).map(g => [gameName(g.g), g.s, human(g.s)]) : top === 'positions' ? p.cats.slice(0, 5).map(c => [catName(c.id), c.s, human(c.s)]) : [];
const pickFacts = (all, lead) => all.filter(f => f[0] !== lead).slice(0, 3).map(f => f.slice(1));
function drawProgress() {
  cardFile = null;
  if (!$('#card')) return;
  if (route()[1] === 'coaching') return drawCoaching();
  const p = progress(taken(), games, filter.period, filter.lead), weeks = filter.lead === 'weeks';
  paint({
    name: state.me || 'My jiu jitsu progress', n: p.n, sub: weeks ? (p.past ? 'Longest streak' : 'Current streak') : periodName(),
    line: `${units(p.n, p.unit)} ${weeks ? 'in a row' : filter.lead === 'time' ? 'of game time' : 'of ecological jiu jitsu'}`, badge: badge(p, weeks ? ' in a row' : ''),
    facts: pickFacts([['classes', p.classes.toLocaleString(), units(p.classes, 'class')], ['days', p.days.toLocaleString(), `${units(p.days, 'day')} trained`], ['time', human(p.seconds), 'game time'], ['', p.rounds.toLocaleString(), units(p.rounds, 'round')]], filter.lead),
    heading: filter.top === 'games' ? 'Most played games' : 'Most played positions', rows: topRows(p, filter.top),
    alt: `${units(p.n, p.unit)}${AFTER[filter.lead]}${weeks ? '' : `, ${PERIODS[filter.period].toLowerCase()}`}`, file: `jiu-jitsu-progress-${localDate()}.png`,
  });
}

// The coach's version: only classes they taught, and only attendance from those classes.
const COACH_LEADS = { classes: 'Classes', time: 'Time coached', days: 'Days' };
const COACH_TOPS = { students: 'Top students', games: 'Top games', none: 'Neither' };
function coaching() {
  const prefix = { year: localDate().slice(0, 4), month: localDate().slice(0, 7) }[filter.period] || '';
  const p = progress(taught(), games, filter.period, filter.coachLead), ranked = state.coaching.on ? topStudents(state.coaching, taught().filter(c => c.date.startsWith(prefix))) : [];
  return { ...p, ranked };
}
function drawCoaching() {
  const p = coaching(), lead = filter.coachLead, after = lead === 'time' ? ' coached' : ' taught', who = filter.fullNames ? s => s.name : s => shortName(s.name);
  const named = p.ranked.filter(s => !s.noPic), place = s => named.findIndex(x => x.n === s.n) + 1; // ties share a place
  paint({
    name: state.me || 'My coaching', sub: `Coaching · ${periodName()}`, n: p.n, line: units(p.n, p.unit) + after, badge: badge(p, after),
    facts: pickFacts([['classes', p.classes.toLocaleString(), `${units(p.classes, 'class')} taught`], ['time', human(p.seconds), 'coached'], ['days', p.days.toLocaleString(), units(p.days, 'day')], ['', p.rounds.toLocaleString(), units(p.rounds, 'round')]], lead),
    heading: filter.coachTop === 'students' ? 'Top students by classes attended' : 'Most taught games',
    rows: filter.coachTop === 'students' ? named.slice(0, 5).map(s => [`#${place(s)}  ${who(s)}`, s.n, plural(s.n, 'class')]) : topRows(p, filter.coachTop),
    alt: `${units(p.n, p.unit)}${after}, ${PERIODS[filter.period].toLowerCase()}`, file: `coaching-${localDate()}.png`,
  });
}
async function shareFile(file) {
  // Returns false when the person closes the share menu without choosing anything.
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  return download(file);
}
function download(file) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { openDialog(`<h2>Copy this</h2><textarea readonly rows="5">${esc(text)}</textarea><div class="actions"><button data-do="close">Done</button></div>`); dlg.querySelector('textarea').select(); }
}

// ---------- Importing ----------
function addDialog(msg = '') {
  openDialog(`<h2>Add a shared class</h2>${msg ? `<p class="note" role="alert">${esc(msg)}</p>` : ''}
    <div class="actions"><button class="primary" data-do="scan">Scan QR code</button><button data-do="pick-image">Choose screenshot</button></div>
    <label>Or paste a code or link<textarea id="code" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="EJ1…"></textarea></label>
    <div class="actions"><button data-do="close">Cancel</button><button data-do="paste-code">Use this code</button></div>`);
}
let pending = null;
function preview(c) {
  pending = c;
  const mine = state.classes.find(x => x.id === c.id), running = state.active?.id === c.id;
  const sameDay = !mine && !running && (taken().some(x => x.date === c.date) || (state.active?.date === c.date && state.active.rounds.length && isTaken(state.active)));
  openDialog(`<h2>${esc(title(c))}</h2>${c.coach ? `<p class="coach">${esc(coached(c))}</p>` : ''}<p class="muted">${when(c)} · ${human(total(c.rounds))} in ${plural(c.rounds.length, 'round')}</p>
    ${running ? '<p class="note">This is the class you are running now, so it will be in your history when you finish it.</p>' : mine ? '<p class="note">This class is already in your history. You can replace your copy with this one.</p>' : ''}
    ${sameDay ? '<p class="note">You already have a class on this day. If you timed the same one yourself, adding this would count it twice.</p>' : ''}
    ${isIOS && !installed() ? '<p class="note">This will be saved in this browser. If you use the home screen app, copy the code and add it there instead.<br><button data-do="copy-pending" style="margin-top:8px">Copy code</button></p>' : ''}
    ${running ? '' : `<p class="small">Untick any rounds you sat out. Tap ☆ on a game you enjoyed to save it to your favorites.</p>${c.rounds.map((r, i) => `<div class="pick"><label class="check"><input type="checkbox" data-r="${i}" checked><span>${esc(gameName(r.g))}</span><span class="num">${clock(r.s)}</span></label>${starButton(r.g)}</div>`).join('')}
    <label>My notes (optional)<textarea id="new-note" rows="3" maxlength="${NOTE_MAX}" placeholder="What worked? What did you find out?">${esc(mine?.note)}</textarea></label><p class="small muted">Only you can see these. You can add or change them later in History.</p>`}
    <div class="actions"><button data-do="close">${running ? 'Close' : 'Cancel'}</button>${running ? '' : `<button class="primary" data-do="accept">${mine ? 'Replace my copy' : 'Add to my history'}</button>`}</div>`);
}
const backupFile = () => new File([backupText(state.classes, state.me, coachData(), state.favs, state.added)], `eco-jj-backup-${localDate()}.txt`, { type: 'text/plain' });
// Every backup needs an owner. Once one has been made, the name is fixed.
function takeName() {
  if (state.locked) return true;
  const name = $('#owner').value.replace(/\s+/g, ' ').trim();
  if (!name) { toast('Enter your name first'); $('#owner').focus(); return false; }
  state.me = name; save();
  return true;
}
let toRestore = null;
// own: take on the backup's name as well. Either all of it is restored or nothing changes.
function restoreFrom(b, own) {
  let done;
  if (!attempt(() => { if (own) { state.me = b.name; state.locked = true; } done = addBackup(b); })) {
    toRestore = { ...b, own };
    return noRoom(b.coaching?.classes.some(c => c.date < yearsAgo(2)) ? '<button class="primary" data-do="restore-recent">Restore without attendance over 2 years old</button>' : '');
  }
  done(); checkRoom(); closeDialog();
}
const yearsAgo = n => { const d = new Date(); d.setFullYear(d.getFullYear() - n); return localDate(d.getTime()); };
function addBackup(b) {
  const have = new Set([...state.classes.map(c => c.id), state.active?.id]);
  const fresh = b.classes.filter(c => !have.has(c.id) && have.add(c.id));
  const stars = b.favs.filter(g => !state.favs.includes(g));
  const empty = !state.classes.length && !coachData() && !state.favs.length && !state.added.length, before = JSON.stringify(coachData());
  state.classes.push(...fresh); state.favs.push(...stars);
  const made = b.added.filter(g => !games.has(g.id));
  state.added.push(...made);
  // Bring back notes for classes already here, but never write over one.
  let notes = 0;
  for (const c of b.classes) { const mine = state.classes.find(x => x.id === c.id); if (c.note && mine && !mine.note) { mine.note = c.note; notes++; } }
  if (b.coaching?.students.length) {
    const { students, classes } = mergeCoaching(state.coaching, b.coaching);
    state.coaching = { on: true, students, classes };
  }
  return () => {
    buildGames();
    if (empty && b.name) { state.backup = backupMark(state.classes, Date.now(), coachData(), state.favs, state.added); save(); } // a new phone that now matches its backup
    render();
    const roster = JSON.stringify(coachData()) !== before;
    toast(roster ? `${plural(fresh.length, 'class')} and student attendance restored` : fresh.length ? `${plural(fresh.length, 'class')} restored` : notes ? `Notes restored for ${plural(notes, 'class')}` : stars.length ? `${plural(stars.length, 'favorite game')} restored` : made.length ? `${plural(made.length, 'game')} you added restored` : 'Everything in that backup is already here', 4000);
  };
}
function backedUp(mark) { state.locked = true; state.backup = mark; save(); closeDialog(); render(); toast('Backup made. Check the file is where you want it.', 5000); }
const pickFile = accept => new Promise(res => {
  const i = Object.assign(document.createElement('input'), { type: 'file', accept, hidden: true });
  i.onchange = () => { res(i.files[0]); i.remove(); };
  i.oncancel = () => i.remove();
  document.body.append(i); i.click();
});
function readQR(src, w, h, max) {
  const k = Math.min(1, max / Math.max(w, h)), cv = document.createElement('canvas');
  cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  const x = cv.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
  x.drawImage(src, 0, 0, cv.width, cv.height);
  return window.jsQR(x.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height)?.data || '';
}
async function fromImage(file) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url; await img.decode();
    for (const max of [1600, 1000, 2400, 700]) {
      const c = decode(readQR(img, img.naturalWidth, img.naturalHeight, max));
      if (c) return preview(c);
    }
    addDialog('No class QR code found in that picture. Make sure the whole code is visible and not blurry.');
  } catch { addDialog('That file could not be opened as a picture.'); }
  finally { URL.revokeObjectURL(url); }
}
async function scan() {
  let stream, stopped = false;
  openDialog('<h2>Scan QR code</h2><video playsinline muted></video><p class="muted" style="margin-top:10px">Point the camera at the class QR code.</p><div class="actions"><button data-do="add">Back</button></div>',
    () => { stopped = true; stream?.getTracks().forEach(t => t.stop()); });
  const v = dlg.querySelector('video');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
    if (stopped) return stream.getTracks().forEach(t => t.stop());
    v.srcObject = stream; await v.play();
  } catch { if (!stopped) addDialog('The camera is not available. Allow camera access for this site, or choose a screenshot instead.'); return; }
  const look = () => {
    if (stopped) return;
    const text = v.videoWidth ? readQR(v, v.videoWidth, v.videoHeight, 1000) : '', c = text && decode(text);
    if (c) return preview(c);
    if (text) toast('That QR code is not a class');
    setTimeout(look, 180);
  };
  look();
}

// ---------- Editing ----------
let editing = null;
function timeDialog(heading, secs, kind, extra = '', note = '', cancel = 'Cancel') {
  openDialog(`<h2>${esc(heading)}</h2>${note ? `<p>${esc(note)}</p>` : ''}<div class="two"><label>Minutes<input id="mm" type="number" inputmode="numeric" min="0" max="360" value="${Math.floor(secs / 60)}"></label><label>Seconds<input id="ss" type="number" inputmode="numeric" min="0" max="59" value="${secs % 60}"></label></div>
    <div class="actions">${extra}<button data-do="close">${cancel}</button><button class="primary" data-do="${kind}">Save</button></div>`);
}
function readTime() {
  const s = (parseInt($('#mm').value, 10) || 0) * 60 + (parseInt($('#ss').value, 10) || 0);
  if (s >= 1 && s <= MAX_SECONDS) return s;
  toast('Enter a time between 1 second and 6 hours');
  return 0;
}
let incoming = null, exported = null;
const student = () => state.coaching.students.find(s => s.id === route()[1]);
const here = () => state.classes.find(c => c.id === route()[1]);
const commit = () => { save(); closeDialog(); render(); };

const actions = {
  start: d => startRound(d.g),
  stop() { stopRound(); render(); askLong(); },
  'to-game'(d) { go(`#/game/${d.g}`, true); }, // replaces the page, so the phone's back button still leaves the timer in one step
  fav(d) {
    const on = !state.favs.includes(d.g);
    state.favs = on ? [...state.favs, d.g] : state.favs.filter(g => g !== d.g);
    save(); navigator.storage?.persist?.().catch(() => {});
    // Changed in place, so the list doesn't jump and a slip can be undone with another tap.
    document.querySelectorAll('[data-do=fav]').forEach(b => { if (b.dataset.g === d.g) { b.textContent = on ? '★' : '☆'; b.setAttribute('aria-pressed', on); } });
    const n = $('#fav-count'); if (n) n.textContent = favCount();
    toast(on ? 'Added to favorites' : 'Removed from favorites');
  },
  'show-favs'(d) { filter.fav = !!d.v; render(); },
  len(d) { state.lengths[route()[1]] = +d.s; save(); render(); },
  'len-custom'() { timeDialog('Round length', state.lengths[route()[1]] || 240, 'save-len'); },
  'save-len'() { const s = readTime(); if (s) { state.lengths[route()[1]] = s; commit(); } },
  pick(d, el) {
    rollOver();
    const a = active(), on = a.games.includes(d.g);
    a.games = on ? a.games.filter(g => g !== d.g) : [...a.games, d.g];
    a.touched = Date.now(); save();
    el.textContent = on ? 'Add' : 'Added'; el.classList.toggle('on', !on); el.setAttribute('aria-pressed', !on);
  },
  unpick(d) { state.active.games = state.active.games.filter(g => g !== d.g); save(); render(); },
  finish() {
    if (state.timer) stopRound();
    if (!state.active?.rounds.length || tooLong !== null) { render(); return askLong(); }
    const id = archive(); if (save()) checkRoom(); go(`#/share/${id}`);
  },
  reopen() {
    const c = here();
    state.classes = state.classes.filter(x => x !== c);
    state.active = { id: c.id, date: c.date, name: c.name, coach: c.coach, rounds: c.rounds, note: c.note, gi: c.gi || '', role: c.role || '', games: [...new Set([...c.rounds.map(r => r.g), ...(state.active?.games || [])])], touched: Date.now() };
    save(); go('#/today', true);
  },
  'edit-round'(d) {
    const list = d.where === 'class' ? here() : state.active;
    editing = { list, i: +d.i };
    const r = list.rounds[editing.i];
    timeDialog(gameName(r.g), r.s, 'save-round', d.where === 'class' && list.rounds.length === 1 ? '' : '<button class="danger" data-do="delete-round">Delete round</button>');
  },
  'save-round'() { const s = readTime(); if (s) { editing.list.rounds[editing.i].s = s; commit(); } },
  'delete-round'() { editing.list.rounds.splice(editing.i, 1); commit(); toast('Round deleted'); },
  'edit-class'() {
    const c = here();
    openDialog(`<h2>Edit class</h2><label>Name<input id="c-name" maxlength="60" value="${esc(c.name)}"></label>${coachField('c-coach', c.coach)}<label>Gi or nogi<select id="c-gi"><option value="">Not set</option>${Object.entries(GI).map(([v, t]) => `<option value="${v}" ${c.gi === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label>Date<input id="c-date" type="date" value="${c.date}"></label><div class="actions"><button data-do="close">Cancel</button><button class="primary" data-do="save-class">Save</button></div>`);
  },
  'save-class'() {
    const c = here(), date = $('#c-date').value;
    if (!isDate(date)) return toast('Pick a date');
    c.name = $('#c-name').value.trim(); c.coach = $('#c-coach').value.trim(); c.date = date;
    if ($('#c-gi').value) c.gi = $('#c-gi').value; else delete c.gi;
    commit();
  },
  'use-coach'(d) { const i = document.getElementById(d.for); i.value = d.name; i.dispatchEvent(new Event('input', { bubbles: true })); },
  'remove-round'(d) {
    const c = here(), r = c.rounds[+d.i];
    if (c.rounds.length === 1) return actions['delete-class']();
    openDialog(`<h2>Remove this round?</h2><p>${esc(gameName(r.g))}, ${clock(r.s)}, will no longer count in your history. To get it back, add the coach's class again.</p><div class="actions"><button data-do="close">Keep it</button><button class="danger" data-do="really-remove" data-i="${+d.i}">Remove round</button></div>`);
  },
  'really-remove'(d) { const c = here(); state.classes[state.classes.indexOf(c)] = without(c, new Set([+d.i])); commit(); toast('Round removed'); },
  'delete-class'() { const c = here(); if (c.imported) return openDialog(`<h2>Remove yourself from this class?</h2><p>${esc(title(c))}, ${niceDate(c.date)}, will no longer count in your history. To get it back, add the coach's class again.${c.note ? ' <b>Your notes on it will be deleted for good.</b>' : ''}</p><div class="actions"><button data-do="close">Keep it</button><button class="danger" data-do="really-delete">Remove me</button></div>`); openDialog(`<h2>Delete this class?</h2><p>${esc(title(c))}, ${niceDate(c.date)}, will be removed from your history${hereCount(attendance(c.id)) ? ', along with its attendance' : ''}. ${c.note ? 'Your notes on it go too. ' : ''}This can't be undone.</p><div class="actions"><button data-do="close">Keep it</button><button class="danger" data-do="really-delete">Delete class</button></div>`); },
  'really-delete'() { const c = here(); if (!c.imported) state.coaching.classes = state.coaching.classes.filter(r => r.id !== c.id); state.classes = state.classes.filter(x => x !== c); save(); closeDialog(); go('#/history', true); toast(c.imported ? 'Removed from your history' : 'Class deleted'); },

  add: () => { closeDialog(); addDialog(); },
  close: closeDialog,
  scan,
  async 'pick-image'() { const f = await pickFile('image/*'); if (f) fromImage(f); },
  'paste-code'() { const c = decode($('#code').value); c ? preview(c) : addDialog('That code is not complete. Copy the whole message and try again.'); },
  'copy-pending': () => copy(encode(pending), 'Code copied'),
  accept() {
    const keep = new Set([...dlg.querySelectorAll('[data-r]:checked')].map(x => +x.dataset.r));
    if (!keep.size) return toast('Tick at least one round');
    const old = state.classes.find(x => x.id === pending.id);
    const gone = new Set(pending.rounds.map((_, i) => i).filter(i => !keep.has(i)));
    const c = { ...(gone.size ? without(pending, gone) : pending), imported: old ? old.imported : true };
    if (old?.role) c.role = old.role;
    const note = cleanNote($('#new-note').value);
    if (note) c.note = note;
    if (!c.imported) delete c.full; // the person who ran the class edits it directly
    if (!attempt(() => { state.classes = [...state.classes.filter(x => x.id !== c.id), c]; })) return noRoom();
    checkRoom();
    filter.month = c.date.slice(0, 7); filter.side = isTaken(c) ? 'taken' : 'taught';
    navigator.storage?.persist?.().catch(() => {});
    closeDialog(); go('#/history'); toast('Added to your history');
  },

  'full-names'(d) { filter.fullNames = d.v; render(); },
  'progress-set'(d) { filter[d.key] = d.v; render(); },
  'save-game'() {
    const d = draft, name = d.name.replace(/\s+/g, ' ').trim(), rows = t => t.split('\n');
    if (!name) { toast('Give the game a name'); return $('[data-draft=name]').focus(); }
    if (!d.cat) { toast('Choose a position'); return $('[data-draft=cat]').focus(); }
    if (!d.doA.trim()) { toast('Fill in the first goal'); return $('[data-draft=doA]').focus(); }
    if ([...games.values()].some(g => g.id !== d.for && g.category_id === d.cat && coachKey(g.name) === coachKey(name))) return toast(`${catName(d.cat)} already has a game with that name`, 4000);
    const g = makeGame({
      id: d.for === 'new' ? newGameId(d.cat, id => games.has(id)) : d.for, name, category_id: d.cat, starting_position: d.start, coaching_notes: d.notes,
      objectives: [{ role: d.roleA, description: d.doA }, { role: d.roleB, description: d.doB }],
      constraints: rows(d.constraints), progressions: rows(d.progressions), reset_conditions: rows(d.resets),
    });
    if (!attempt(() => { state.added = d.for === 'new' ? [...state.added, g] : state.added.map(x => x.id === g.id ? g : x); })) return noRoom();
    const fresh = d.for === 'new';
    draft = { for: null }; buildGames(); go(`#/game/${g.id}`, true); toast(fresh ? 'Game added' : 'Game saved');
  },
  'delete-game'() {
    const id = route()[1], n = classRecords().filter(r => r.games.includes(id)).length;
    if (state.timer?.g === id) return toast('Stop the timer first');
    openDialog(`<h2>Delete ${esc(gameName(id))}?</h2><p>${n ? `It was played in ${plural(n, 'class')}. Those keep their times but will show ${esc(id)} instead of its name. ` : ''}This can't be undone.</p><div class="actions"><button data-do="close">Keep it</button><button class="danger" data-do="really-delete-game">Delete</button></div>`);
  },
  'really-delete-game'() {
    const id = route()[1];
    if (state.active && !played(id)) state.active.games = state.active.games.filter(g => g !== id);
    state.added = state.added.filter(g => g.id !== id); state.favs = state.favs.filter(g => g !== id);
    save(); buildGames(); closeDialog(); go('#/games', true); toast('Game deleted');
  },
  async 'export-games'() {
    // Start from what is on the site right now, so a change made there since this page loaded isn't undone.
    let file = gamesFile, latest = false;
    try {
      const f = await (await fetch(`${GAMES_FILE}?${Date.now()}`, { cache: 'no-store' })).json();
      cleanGames(f); file = f; latest = true;
    } catch { /* offline: use the copy already loaded */ }
    const have = new Set(file.games.map(g => g?.id)), fresh = state.added.filter(g => !have.has(g.id));
    exported = new File([exportGames(file, state.added)], GAMES_FILE, { type: 'application/json' });
    openDialog(`<h2>Export games</h2><p>This makes a new games file with the ${plural(file.games.length, 'game')} on the site${fresh.length ? ` and ${fresh.length} you added:` : ". You haven't added any new ones."}</p>
      ${fresh.length ? `<ul>${fresh.map(g => `<li>${esc(g.name)} <span class="small muted">${esc(catName(g.category_id))}</span></li>`).join('')}</ul>` : ''}
      ${latest ? '' : '<p class="note">The app couldn\'t check the site, so this uses the copy on your phone. If the file on the site was changed recently, connect and export again.</p>'}
      <p><b>To update the site:</b></p><ol><li>Save the file.</li><li>On GitHub, open the folder that has the app's files and choose <b>Add file</b>, then <b>Upload files</b>.</li><li>Upload it and tap <b>Commit changes</b>. It replaces the old one.</li></ol>
      <p class="small muted">The name must be exactly <b>${GAMES_FILE}</b>. If your device added something like (1), rename it first. Everyone gets the new games the second time they open the app after the site updates.</p>
      <div class="actions"><button data-do="close">Cancel</button><button class="primary" data-do="save-export">Save file</button></div>`);
  },
  async 'save-export'() { if (isIOS ? await shareFile(exported) : download(exported)) closeDialog(); },
  more(d) { filter.more[d.key] = (filter.more[d.key] || 30) + 50; render(); $('[data-do=more]')?.focus({ preventScroll: true }); },
  cheered() { cheer(newMilestones()); render(); },
  chart(d) { filter.chart = d.v; render(); },
  'all-games'() { filter.allGames = !filter.allGames; render(); },
  celebrate(d) { cheer(newMilestones().filter(p => p.lead === d.lead)); filter.period = ''; filter.lead = d.lead; go('#/progress'); },
  rotate() {
    const p = partners(), ids = hereNow().map(s => s.id).filter(i => !p.away.includes(i));
    if (ids.length < 2) return;
    if (state.active) state.active.touched = Date.now();
    setPartners({ now: rotate(p.now, ids, !p.sit), prev: p.now }); scrollTo(0, 0);
  },
  unrotate() { setPartners({ now: partners().prev, prev: null }); },
  'reset-partners'() { setPartners({ now: null, prev: null }); scrollTo(0, 0); },
  spare(d) { setPartners({ sit: !!d.v }); if (partners().now) toast('This applies from the next rotate'); },
  // The link itself opens the screen. Numbers are kept, but never more than there are games left.
  suggest() { rollOver(); plan.picks = []; for (const id in plan.want) plan.want[id] = Math.min(plan.want[id], suggestPool(id).length); },
  want(d) {
    plan.want[d.id] = (plan.want[d.id] || 0) + +d.n; render();
    const b = [...document.querySelectorAll(`[data-do=want][data-id="${d.id}"]`)];
    (b.find(x => x.dataset.n === d.n && !x.disabled) || b.find(x => !x.disabled))?.focus();
  },
  'make-class'() { makeClass(); go('#/suggest/class'); },
  'plan-fresh'(d) { plan.fresh = !!d.v; if (route()[1] === 'class') makeClass(); render(); },
  replan() { makeClass(plan.picks.map(p => p.g)); render(); },
  swap(d) {
    const p = plan.picks[+d.i], next = nextFor(+d.i), order = plan.order[p.from];
    order.push(...order.splice(order.indexOf(p.g), 1)); // the one swapped out goes to the back of the line
    p.g = next; render();
  },
  'use-plan'() { const ids = plan.picks.map(p => p.g); addGames(ids); plan.picks = []; plan.want = {}; go('#/today'); toast(`${plural(ids.length, 'game')} added to today`); },
  'any-day'() { filter.day = ''; render(); },
  template(d) {
    rollOver();
    const c = state.classes.find(x => x.id === d.id), ids = gamesIn(c).filter(g => games.has(g)), waiting = state.active?.games.some(g => !played(g));
    if (!ids.length) return toast('None of its games are in the current game list', 4000);
    openDialog(`<h2>Use this class today?</h2><p class="muted">${esc([c.name, when(c), coached(c)].filter(Boolean).join(' · '))}</p><ul>${ids.map(g => `<li>${esc(gameName(g))}</li>`).join('')}</ul>
      <p class="small muted">${waiting ? 'You already have games planned for today. Add these to them, or replace the ones you haven\'t played yet.' : 'Only the games are copied. Times, coach and attendance start fresh.'}</p>
      <div class="actions"><button data-do="close">Cancel</button>${waiting ? `<button data-do="use-template" data-id="${c.id}" data-replace="1">Replace</button>` : ''}<button class="primary" data-do="use-template" data-id="${c.id}">${waiting ? 'Add' : 'Use these games'}</button></div>`);
  },
  'use-template'(d) { addGames(gamesIn(state.classes.find(x => x.id === d.id)).filter(g => games.has(g)), !!d.replace); closeDialog(); go('#/today'); toast("Today's games are ready"); },
  'use-set'(d) { filter[d.key] = d.v; filter.useAll = false; render(); },
  'use-all'() { filter.useAll = !filter.useAll; render(); },
  'coach-mode'() { state.coaching.on = !state.coaching.on; save(); render(); toast(state.coaching.on ? 'Coach mode is on. See the Students tab.' : 'Coach mode is off. Your student list is kept.', 4000); },
  'add-here'() {
    const name = tidy($('#find').value);
    if (!name || sameName(name)) return;
    const s = { id: newId(), name };
    state.coaching.students.push(s);
    mark(s.id, true);
    $('#find').value = ''; $('#present').innerHTML = presentList(route()[1], ''); $('#find').focus();
    toast(`${name} added and marked here`);
  },
  'add-students'() { openDialog('<h2>Add students</h2><label>Names, one per line<textarea id="names" rows="7" autocapitalize="words" spellcheck="false"></textarea></label><p class="small muted">If two people share a name, add a last initial.</p><div class="actions"><button data-do="close">Cancel</button><button class="primary" data-do="save-students">Add</button></div>'); },
  'save-students'() {
    const names = $('#names').value.split('\n').map(tidy).filter(Boolean);
    if (!names.length) return toast('Type at least one name');
    let n = 0;
    for (const name of names) if (!sameName(name)) { state.coaching.students.push({ id: newId(), name }); n++; }
    filter.off = false; commit();
    toast(`${plural(n, 'student')} added${n < names.length ? `. ${names.length - n} already on the list` : ''}`, 4000);
  },
  sort(d) { filter.sort = d.v; render(); },
  'show-off'() { filter.off = !filter.off; render(); },
  'toggle-off'() { const s = student(); if (s.off) delete s.off; else s.off = true; save(); render(); },
  'rename-student'() { openDialog(`<h2>Change name</h2><label>Name<input id="s-name" maxlength="60" value="${esc(student().name)}" autocapitalize="words"></label><div class="actions"><button data-do="close">Cancel</button><button class="primary" data-do="save-student">Save</button></div>`); },
  'save-student'() {
    const name = tidy($('#s-name').value), other = sameName(name, student().id);
    if (!name) return toast('Enter a name');
    if (!other) { student().name = name; return commit(); }
    openDialog(`<h2>Combine with ${esc(other.name)}?</h2><p>${esc(other.name)} is already on your list. If this is the same person, combine them into one record. This can't be undone.</p><div class="actions"><button data-do="close">Cancel</button><button class="primary" data-do="combine" data-id="${other.id}">Combine</button></div>`);
  },
  combine(d) { Object.assign(state.coaching, combineStudents(state.coaching, student().id, d.id)); save(); closeDialog(); go(`#/student/${d.id}`, true); toast('Combined into one student'); },
  'delete-student'() { openDialog(`<h2>Delete ${esc(student().name)}?</h2><p>This erases their name and attendance from this phone. It can't be undone. Backups and files you already sent still have them.</p><p>If they just stopped coming, make them inactive instead.</p><div class="actions"><button data-do="close">Keep</button><button class="danger" data-do="really-delete-student">Delete</button></div>`); },
  'really-delete-student'() {
    const { id } = student();
    state.coaching.students = state.coaching.students.filter(s => s.id !== id);
    state.coaching.classes.forEach(c => { if (Object.hasOwn(c.marks, id)) { const { [id]: _, ...marks } = c.marks; c.marks = marks; } });
    save(); closeDialog(); go('#/students', true); toast('Student deleted');
  },
  'send-attendance'() { openDialog('<h2>Send attendance</h2><p>This makes a file with your student names and who came to each class. Send it only to another coach.</p><p class="small muted">They open Students and tap <b>Add another coach\'s</b>. To match both ways, have them send theirs back.</p><div class="actions"><button data-do="close">Cancel</button><button class="primary" data-do="really-send">Send file</button></div>'); },
  async 'really-send'() { if (await shareFile(new File([attendanceText(state.coaching)], `eco-jj-attendance-${localDate()}.txt`, { type: 'text/plain' }))) closeDialog(); },
  async 'add-attendance'() {
    const f = await pickFile('.txt,text/plain');
    if (!f) return;
    incoming = readAttendance(await f.text());
    if (!incoming) return openDialog('<h2>Can\'t use this file</h2><p>This is not an attendance file. Ask the other coach to tap <b>Send attendance</b> in Students.</p><div class="actions"><button data-do="close">OK</button></div>');
    const m = mergeCoaching(state.coaching, incoming);
    openDialog(`<h2>Add this attendance?</h2><p>${plural(incoming.classes.filter(hereCount).length, 'class')} in the file, ${m.newClasses} new to you.</p>
      ${m.added.length ? `<p><b>New students:</b> ${esc(m.added.join(', '))}</p><p class="small muted">If one of these is someone you already have under a different spelling, add the file, then change their name to match yours. You'll be asked to combine them.</p>` : '<p>Every student in it is already on your list.</p>'}
      <div class="actions"><button data-do="close">Cancel</button><button class="primary" data-do="merge-attendance">Add</button></div>`);
  },
  'merge-attendance'() {
    if (!attempt(() => { const { students, classes } = mergeCoaching(state.coaching, incoming); Object.assign(state.coaching, { students, classes }); })) return noRoom();
    checkRoom(); closeDialog(); render(); toast('Attendance added');
  },
  'share-image': () => cardFile && shareFile(cardFile),
  async 'share-link'() {
    const url = linkFor(original(here()));
    if (!navigator.share) return copy(url, 'Link copied');
    try { await navigator.share({ title: title(here()), url }); } catch (e) { if (e.name !== 'AbortError') copy(url, 'Link copied'); }
  },
  copy: () => copy(encode(original(here())), 'Code copied'),

  side(d) { filter.side = d.v; render(); },
  'free-roll'() { rollOver(); addGames([FREE.id]); go(`#/game/${FREE.id}`); },
  next() { rollOver(); active().started = true; save(); go('#/today'); scrollTo(0, 0); },
  gi(d) { const a = active(); a.gi = a.gi === d.v ? '' : d.v; save(); render(); }, // tapping the chosen one again clears it
  role(d) {
    const c = route()[0] === 'class' ? here() : active();
    if (c === state.active) state.role = d.v;
    if (d.v) c.role = d.v; else delete c.role;
    save(); render();
  },
  range(d) { filter.range = d.v; render(); },
  month(d) { const [y, m] = filter.month.split('-').map(Number); filter.month = localDate(new Date(y, m - 1 + +d.n, 1, 12).getTime()).slice(0, 7); $('.cal').outerHTML = calendar(); },
  backup() {
    // A .txt file, because Android's share menu does not accept .json.
    const file = backupFile(), canSend = !!navigator.canShare?.({ files: [file] });
    const steps = isIOS ? `<li>Tap <b>${canSend ? 'Choose where to save' : 'Download'}</b> below.</li><li>Choose <b>Save to Files</b>.</li><li>Pick <b>iCloud Drive</b>, then tap <b>Save</b>.</li>`
      : canSend ? '<li>Tap <b>Choose where to save</b> below.</li><li>Choose <b>Drive</b>, then tap <b>Save</b>.</li>'
      : '<li>Tap <b>Download</b> below. The file goes to your Downloads folder.</li><li>Upload it to Google Drive or another place off this device.</li>';
    openDialog(`<h2>Save a backup</h2><p>This makes one small file (${Math.max(1, Math.round(file.size / 1024))} KB) with all ${plural(state.classes.length, 'class')}${coachData() ? ', your student attendance' : ''}${state.favs.length ? ` and ${plural(state.favs.length, 'favorite game')}` : ''}.</p>${coachData() ? '<p class="note">It includes student names, so keep it somewhere private.</p>' : ''}
      ${state.locked ? `<p>It will be saved as <b>${esc(state.me)}</b>'s history.</p>` : `<label>Your name<input id="owner" maxlength="40" value="${esc(state.me)}" placeholder="First and last name" autocomplete="name" autocapitalize="words"></label><p class="small muted">This marks the backup as yours. Check the spelling, because it can't be changed after your first backup.</p>`}
      <ol>${steps}</ol><p class="small muted">No cloud storage? Email the file to yourself instead. Each backup has everything, so you only need the newest one.</p>
      <p class="small muted">File name: ${esc(file.name)}</p>
      <div class="actions"><button data-do="close">Cancel</button>${canSend && !isIOS ? '<button data-do="backup-download">Download</button>' : ''}<button class="primary" data-do="${canSend ? 'backup-send' : 'backup-download'}">${canSend ? 'Choose where to save' : 'Download'}</button></div>`);
  },
  async 'backup-send'() { if (!takeName()) return; const mark = backupMark(state.classes, Date.now(), coachData(), state.favs, state.added); if (await shareFile(backupFile())) backedUp(mark); },
  'backup-download'() { if (!takeName()) return; const mark = backupMark(state.classes, Date.now(), coachData(), state.favs, state.added); download(backupFile()); backedUp(mark); },
  'backup-later'() { state.backup.later = Date.now() + 7 * 864e5; save(); render(); },
  async restore() {
    const f = await pickFile('.txt,.json,text/plain,application/json');
    if (!f) return;
    const b = readBackup(await f.text());
    if (b.error) return openDialog(`<h2>Can't use this file</h2><p>${b.error === 'changed' ? 'This backup was changed or damaged after it was saved. Try another copy of it.' : 'This is not a backup from this app. Look for a file named eco-jj-backup.'}</p><div class="actions"><button data-do="close">OK</button></div>`);
    if (!b.name || (state.locked && coachKey(b.name) === coachKey(state.me))) return restoreFrom(b);
    if (state.locked) return openDialog(`<h2>This is ${esc(b.name)}'s backup</h2><p>This app belongs to ${esc(state.me)}, so it can't take in someone else's history. Nothing was changed.</p><p>To add a class you were in, ask for the class QR code or link.</p><div class="actions"><button data-do="close">OK</button></div>`);
    toRestore = b;
    openDialog(`<h2>Are you ${esc(b.name)}?</h2><p>This backup belongs to <b>${esc(b.name)}</b>. Restoring it sets this app to that name, and it can't be changed afterwards.</p><div class="actions"><button data-do="close">Cancel</button><button class="primary" data-do="restore-owner">Yes, restore</button></div>`);
  },
  'restore-owner'() { closeDialog(); restoreFrom(toRestore, true); },
  'restore-recent'() { closeDialog(); restoreFrom({ ...toRestore, coaching: { ...toRestore.coaching, classes: toRestore.coaching.classes.filter(c => c.date >= yearsAgo(2)) } }, toRestore.own); },
  'room-later'() { state.roomLater = Date.now() + 30 * 864e5; save(); render(); },
  'make-room'() {
    const years = [1, 2, 3, 4, 5].map(y => [y, state.coaching.classes.filter(c => c.date < yearsAgo(y)).length]).filter(x => x[1]);
    openDialog(`<h2>Make room</h2>${damaged ? '<p>A damaged copy of your old history is taking up space. Once your history is restored, remove it.</p><div class="actions"><button data-do="drop-damaged">Remove damaged copy</button></div>' : ''}
      <p><b>1. Save a backup.</b> It keeps everything, including what you remove here. Last backup: ${state.backup.at ? niceDate(localDate(state.backup.at)) : 'never'}.</p><div class="actions"><button data-do="backup">Save backup</button></div>
      ${years.length ? `<p><b>2. Remove old attendance.</b> Your classes and their times stay in History, but students' class counts will only go back this far.</p>
      <select id="old-years" aria-label="Which attendance to remove">${years.reverse().map(([y, n]) => `<option value="${y}">Older than ${plural(y, 'year')} (${plural(n, 'class')})</option>`).join('')}</select>
      <div class="actions"><button data-do="close">Cancel</button><button class="danger" data-do="clear-old">Remove</button></div>`
      : '<p><b>2. Delete old classes.</b> Open ones you no longer need in History and remove them.</p><div class="actions"><button data-do="close">Close</button></div>'}`);
  },
  'clear-old'() {
    const y = +$('#old-years').value, n = state.coaching.classes.filter(c => c.date < yearsAgo(y)).length;
    openDialog(`<h2>Remove this attendance?</h2><p>Who came to ${plural(n, 'class')} before ${niceDate(yearsAgo(y))} will be erased from this phone. ${state.backup.at ? `Only a backup can bring it back, and your last one was ${niceDate(localDate(state.backup.at))}.` : "<b>You haven't saved a backup, so it can't be brought back.</b>"}</p><div class="actions"><button data-do="close">Keep it</button><button class="danger" data-do="really-clear-old" data-y="${y}">Remove</button></div>`);
  },
  'really-clear-old'(d) { state.coaching.classes = state.coaching.classes.filter(c => c.date >= yearsAgo(+d.y)); const ok = save(); checkRoom(); closeDialog(); render(); if (ok) toast('Old attendance removed'); },
  'drop-damaged'() { openDialog('<h2>Remove the damaged copy?</h2><p>The app can\'t read it, and this can\'t be undone. If you have no backup, download it first in case someone can recover it.</p><div class="actions"><button data-do="close">Keep it</button><button data-do="save-damaged">Download</button><button class="danger" data-do="really-drop-damaged">Remove</button></div>'); },
  'save-damaged'() { download(new File([store.getItem(KEY + '.damaged')], 'eco-jj-damaged.txt', { type: 'text/plain' })); },
  'really-drop-damaged'() { store.removeItem(KEY + '.damaged'); damaged = false; save(); checkRoom(); closeDialog(); render(); toast('Damaged copy removed'); },
  async install() { await installPrompt?.prompt(); installPrompt = null; render(); },
};

// ---------- Events ----------
document.addEventListener('click', e => {
  const el = e.target.closest('[data-do]');
  if (el && !el.disabled) actions[el.dataset.do](el.dataset, el);
});
document.addEventListener('input', e => {
  if (e.target.id === 'q' || e.target.id === 'cat') { filter[e.target.id] = e.target.value; $('#results').innerHTML = results(); }
  if (e.target.id === 'use-cat') { filter.useCat = e.target.value; filter.useAll = false; render(); $('#use-cat').focus(); }
  if (e.target.id === 'find') $('#present').innerHTML = presentList(route()[1], e.target.value);
  if (e.target.dataset.draft) draft[e.target.dataset.draft] = e.target.value;
  if (e.target.dataset.pic) {
    const s = state.coaching.students.find(x => x.id === e.target.dataset.pic);
    if (e.target.checked) delete s.noPic; else s.noPic = true;
    save(); render(); $(`[data-pic="${s.id}"]`)?.focus({ preventScroll: true });
  }
  if (e.target.dataset.pairing) {
    const id = e.target.dataset.pairing, away = partners().away.filter(i => i !== id);
    setPartners({ away: e.target.checked ? away : [...away, id] }); $(`[data-pairing="${id}"]`).focus({ preventScroll: true });
  }
  if (e.target.dataset.student) mark(e.target.dataset.student, e.target.checked);
  if (e.target.id === 'gi') { filter.gi = e.target.value; render(); $('#gi')?.focus(); }
  if (e.target.id === 'coach') { filter.coach = e.target.value; render(); $('#coach')?.focus(); }
  if (e.target.id === 'note') {
    const c = here(), note = cleanNote(e.target.value);
    if (note) c.note = note; else delete c.note;
    save();
  }
  if (e.target.id === 'me') { state.me = e.target.value.trim(); save(); drawProgress(); }
  if (e.target.id === 'class-coach') { active().coach = e.target.value.trim(); save(); }
  if (e.target.id === 'class-name') { active().name = e.target.value.trim(); save(); }
});
// Date boxes fire while a date is still being typed, so wait until it is finished.
document.addEventListener('change', e => { if (e.target.id === 'day') { filter.day = e.target.value; render(); } });
function arrive() {
  const c = location.hash.startsWith('#EJ1') && decode(location.hash);
  if (location.hash.startsWith('#EJ1')) {
    history.replaceState(null, '', '#/history'); render();
    c ? preview(c) : addDialog('That link is not complete. Ask for it again, or use the QR code.');
    return;
  }
  closeDialog(); render(); scrollTo(0, 0);
}
addEventListener('hashchange', arrive);
addEventListener('beforeunload', e => { if (unsaved && store) e.preventDefault(); });
addEventListener('storage', e => { if (e.key === KEY) { state = load(); if (gamesFile) buildGames(); closeDialog(); render(); } });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (state.timer) keepAwake();
  else if (state.active) { const before = state.active; rollOver(); if (state.active !== before) render(); }
  tick();
});
let installPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; const r = $('#install-row'); if (r) r.hidden = false; });

// ---------- Start ----------
try {
  const res = await fetch(GAMES_FILE);
  if (!res.ok) throw new Error(res.status);
  const text = await res.text();
  if (text.trimStart().startsWith('<')) throw new Error('Got a web page instead of the games'); // such as a wifi sign-in page
  gamesFile = JSON.parse(text.replace(/^\uFEFF/, ''));
  cleanGames(gamesFile); // stops here if it isn't a games file at all
  // Once an added game is in the published file, the file's version is the one to use.
  const published = new Set(gamesFile.games.map(g => g?.id));
  if (state.added.some(g => published.has(g.id))) { state.added = state.added.filter(g => !published.has(g.id)); save(); }
  buildGames();
  checkRoom();
  rollOver();
  arrive();
  if (state.timer) keepAwake();
  setInterval(tick, 200);
} catch (e) {
  console.error(e);
  view.innerHTML = e instanceof SyntaxError ? `<h1>The games file has a mistake</h1><p>The app can't read <b>${GAMES_FILE}</b>. Whoever edits it should look for a missing or extra comma, quote or bracket. Your history is safe.</p><p class="small muted">${esc(e.message)}</p>`
    : '<h1>Could not load the games</h1><p>Check your connection and open the app again. Your history is safe.</p>';
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
