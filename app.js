import { newId, localDate, isDate, clock, human, total, byGame, encode, decode, cleanClass, original, without, coachKey, coachList, isHere, hereCount, studentStats, daysAgo, combineStudents, mergeCoaching, attendanceText, readAttendance, backupText, readBackup, backupMark, backupDue, stats, streak, progress, timerState, MAX_SECONDS } from './core.js';

const $ = s => document.querySelector(s);
const view = $('#view'), dlg = $('#dlg');
const KEY = 'ecojj.v1';
const IDLE = 6 * 3600e3; // an unfinished class is closed after this long, once the date has changed
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const niceDate = (d, o = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, o);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : w.endsWith('s') ? 'es' : 's'}`;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// ---------- Data ----------
// me: this person's name. locked: the name is on a backup, so it can't change any more.
// coaching: coach mode and its attendance records. Never part of a class code, link or picture.
// active: class being run now. timer: the running round. classes: finished or imported.
const blank = () => ({ active: null, timer: null, classes: [], lengths: {}, me: '', cheered: {}, backup: {}, locked: false, coaching: { on: false, students: [], classes: [] } });
let state = load();
let games = new Map(), cats = [], repeated = new Set();

function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return blank();
  try {
    const s = JSON.parse(raw);
    if (!Array.isArray(s.classes)) throw 0;
    if (typeof s.cheered === 'number') s.cheered = { classes: s.cheered }; // saved before there were other milestones
    return { ...blank(), ...s };
  } catch {
    localStorage.setItem(KEY + '.damaged', raw);
    return blank();
  }
}
function save() {
  // Attendance keeps its own copy of each class's details, so it survives without the class itself.
  if (state.coaching.classes.length) {
    const live = new Map([...state.classes, ...(state.active ? [state.active] : [])].map(c => [c.id, c]));
    for (const r of state.coaching.classes) {
      const c = live.get(r.id);
      if (c) Object.assign(r, { date: c.date, name: c.name || '', coach: c.coach || '', games: [...new Set(original(c).rounds.map(x => x.g))] });
    }
  }
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { toast('Could not save. Your browser storage is full or turned off.', 6000); }
}
// Some games share a name ("Lock Your Hands"), so those also show their position.
const gameName = id => {
  const g = games.get(id);
  return !g ? id : repeated.has(g.name) ? `${g.name} (${catName(g.category_id)})` : g.name;
};
const catName = id => cats.find(c => c.id === id)?.name || 'Other';
const title = c => c.name || 'Class';
const coached = c => c.coach ? `Coach: ${c.coach}` : '';

function active() {
  if (!state.active) state.active = { id: newId(), date: localDate(), name: '', coach: '', games: [], rounds: [], touched: Date.now() };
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
    a.date = localDate(); a.touched = Date.now();
  }
  save();
}
const attendance = id => state.coaching.classes.find(c => c.id === id);
const coachData = () => state.coaching.students.length ? { students: state.coaching.students, classes: state.coaching.classes } : undefined;
function archive() {
  const { id, date, name, coach = '', rounds } = state.active;
  state.classes.push({ id, date, name, coach, rounds, imported: false });
  state.active = null;
  return id;
}

// ---------- Timer ----------
let audio, wake;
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
  render();
}
function stopRound() {
  const t = state.timer;
  if (!t) return;
  const { secs, done } = timerState(t);
  state.timer = null;
  if (secs >= 1) {
    const a = active();
    a.rounds.push({ g: t.g, s: secs });
    a.touched = Date.now();
    toast(`${done ? 'Time! ' : ''}Round saved: ${clock(secs)}`);
  } else toast('Under a second, so not saved');
  save();
  wake?.release().catch(() => {}); wake = null;
  if (done) beep();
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
    if (view.contains(document.activeElement) && document.activeElement.matches('input')) bar.hidden = true; // don't wipe what is being typed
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
const roundList = (rounds, where) => `<ul class="list">${rounds.map(({ r, i }, n) => `<li><button class="row" data-do="${where === 'shared' ? 'remove-round' : 'edit-round'}" data-where="${where}" data-i="${i}">
  <span class="grow"><b>${where === 'game' ? `Round ${n + 1}` : esc(gameName(r.g))}</b></span><span class="num">${clock(r.s)}</span><span class="small muted">${where === 'shared' ? 'Remove' : 'Edit'}</span></button></li>`).join('')}</ul>`;

// ---------- Screens ----------
const screens = {
  today() {
    const a = state.active;
    if (!a || !a.games.length) return `<h1>Today</h1><p class="muted">${niceDate(localDate())}</p>${reminder()}
      <div class="empty"><p>No games picked yet. Choose the games for class, or open any game and start its timer.</p>
      <a class="btn primary" href="#/games">Choose games</a></div>
      ${state.coaching.on ? `<div class="actions">${hereButton(a?.id)}</div>` : ''}
      <h2>Was someone else timing?</h2><p>Add their class to your history from a QR code, screenshot or code.</p>
      <button data-do="add">Add a shared class</button>`;
    const per = new Map(byGame(a.rounds).map(e => [e.g, e]));
    return `<h1>Today</h1><p class="muted">${niceDate(a.date)} · ${human(total(a.rounds))} in ${plural(a.rounds.length, 'round')}</p>
      <label>Class name (optional)<input id="class-name" maxlength="60" value="${esc(a.name)}" placeholder="Tuesday no-gi" autocomplete="off"></label>
      ${coachField('class-coach', a.coach)}
      ${state.coaching.on ? `<div class="actions">${hereButton(a.id)}</div>` : ''}
      <ul class="list">${a.games.map(g => {
        const e = per.get(g), run = state.timer?.g === g;
        return `<li><a class="row" href="#/game/${esc(g)}"><span class="grow"><b>${esc(gameName(g))}</b><span class="small muted">${esc(catName(games.get(g)?.category_id))}${run ? ' · running' : ''}</span></span>
          ${belt(e?.n)}<span class="num">${e ? clock(e.s) : ''}</span></a>${e || run ? '' : `<button class="side" data-do="unpick" data-g="${esc(g)}" aria-label="Remove ${esc(gameName(g))}">Remove</button>`}</li>`;
      }).join('')}</ul>
      <div class="actions"><a class="btn" href="#/games">Add games</a><button class="primary" data-do="finish" ${a.rounds.length || state.timer ? '' : 'disabled'}>Finish and share</button></div>
      ${a.rounds.length || state.timer ? '' : '<p class="small muted">Open a game and time a round to finish the class.</p>'}`;
  },

  games() {
    return `<h1>Games</h1><p class="muted">Tap a game to read it and time rounds. Tap Add to put it on today's list.</p>
      <div class="filters"><input id="q" type="search" placeholder="Search" aria-label="Search games" value="${esc(filter.q)}">
      <select id="cat" aria-label="Position"><option value="">All positions</option>${cats.map(c => `<option value="${esc(c.id)}" ${filter.cat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div id="results">${results()}</div>`;
  },

  game(id) {
    const g = games.get(id);
    if (!g) return `<a class="back" href="#/games">‹ Games</a><h1>Game not found</h1>`;
    const run = state.timer?.g === id, other = state.timer && !run, len = state.lengths[id] || 0;
    const mine = (state.active?.rounds || []).map((r, i) => ({ r, i })).filter(x => x.r.g === id);
    const role = s => { const t = s.replace(/_/g, ' '); return t[0].toUpperCase() + t.slice(1); };
    const list = (t, a) => a?.length ? `<dt>${t}</dt>${a.map(x => `<dd>${esc((x.description ?? x).trim())}</dd>`).join('')}` : '';
    const presets = [0, 120, 180, 300], custom = !presets.includes(len);
    const shown = run ? timerState(state.timer).shown : len;
    return `<a class="back" href="${state.active?.games.includes(id) ? '#/today">‹ Today' : '#/games">‹ Games'}</a>
      <h1>${esc(g.name)}</h1><p class="muted">${esc(catName(g.category_id))}${g.subcategory ? ` · ${esc(g.subcategory)}` : ''}</p>
      <section class="timer" aria-label="Round timer">
        ${run ? `<p class="muted">Round ${mine.length + 1}${state.timer.target ? ` · ${clock(state.timer.target)} round` : ''}</p>` : `<div class="seg" role="group" aria-label="Round length">${presets.map(p => `<button data-do="len" data-s="${p}" aria-pressed="${p === len}">${p ? clock(p) : 'Stopwatch'}</button>`).join('')}
          <button data-do="len-custom" aria-pressed="${custom}">${custom ? clock(len) : 'Custom'}</button></div>`}
        <output id="clock" aria-live="off" class="${clock(shown).length > 5 ? 'long' : ''}">${clock(shown)}</output>
        ${run ? '<button class="go stop" data-do="stop">Stop and save round</button>' : `<button class="go primary" data-do="start" data-g="${esc(id)}">Start round ${mine.length + 1}</button>`}
        ${other ? `<p class="small muted" style="margin:10px 0 0">Starting this saves the ${esc(gameName(state.timer.g))} round.</p>` : ''}
      </section>
      ${mine.length ? `<h2>Rounds today · ${clock(total(mine.map(x => x.r)))}</h2>${roundList(mine, 'game')}` : ''}
      <dl class="rules">
        ${g.starting_position ? `<dt>Starting position</dt><dd>${esc(g.starting_position)}</dd>` : ''}
        ${g.objectives.map(o => `<dt>${esc(role(o.role))}</dt><dd>${esc(o.description)}</dd>`).join('')}
        ${list('Constraints', g.constraints)}${list('Progressions', g.progressions)}${list('Reset when', g.reset_conditions)}
        ${g.coaching_notes ? `<dt>Coaching notes</dt><dd>${esc(g.coaching_notes)}</dd>` : ''}
      </dl>`;
  },

  history() {
    const since = filter.range ? localDate(Date.now() - 29 * 864e5) : '';
    const all = [...state.classes].sort((a, b) => b.date.localeCompare(a.date));
    const coaches = coachList(all);
    if (!coaches.some(n => coachKey(n) === filter.coach)) filter.coach = '';
    const list = all.filter(c => c.date >= since && byCoach(c)), s = stats(list, games), top = s.cats[0]?.s || 1;
    if (!all.length) return `<h1>History</h1><div class="empty"><p>Finished and shared classes show up here, with your training days and time per game.</p>
      <button class="primary" data-do="add">Add a shared class</button></div>${backup()}`;
    const fresh = newMilestones(), run = streak(all);
    return `<h1>History</h1>${reminder()}
      ${fresh.length ? `<div class="note">${fresh.map(p => `<div class="cheer"><b>${p.exact ? 'You just hit' : "You've passed"} ${p.mark} ${units(p.mark, p.unit)}${AFTER[p.lead]}!</b><button class="primary" data-do="celebrate" data-lead="${p.lead}">Share</button></div>`).join('')}<button data-do="cheered">Dismiss</button></div>` : ''}
      <div class="seg" role="group" aria-label="Time range" style="margin-top:12px"><button data-do="range" data-v="" aria-pressed="${!filter.range}">All time</button><button data-do="range" data-v="30" aria-pressed="${!!filter.range}">Last 30 days</button></div>
      ${coaches.length ? `<select id="coach" aria-label="Coach"><option value="">All coaches</option>${coaches.map(n => `<option value="${esc(coachKey(n))}" ${coachKey(n) === filter.coach ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : ''}
      <div class="tiles"><div><b>${s.days}</b><span class="small muted">${s.days === 1 ? 'day' : 'days'} trained</span></div><div><b>${human(s.seconds)}</b><span class="small muted">game time</span></div><div><b>${s.rounds}</b><span class="small muted">${s.rounds === 1 ? 'round' : 'rounds'}</span></div></div>
      <div class="actions"><button data-do="add">Add a shared class</button><a class="btn" href="#/progress">Share progress</a></div>
      <h2>Training days</h2><p class="small muted">${run.now ? `<b>${plural(run.now, 'week')} in a row</b> · ` : ''}Longest streak: ${plural(run.best, 'week')}</p>${calendar()}
      <h2>What you've played</h2>${playedChart(s)}
      ${list.length ? '<h2>Classes</h2>' : ''}<ul class="list" ${list.length ? '' : 'hidden'}>${list.map(c => `<li><a class="row" href="#/class/${c.id}"><span class="grow"><b>${esc(title(c))}</b>${c.coach ? `<span class="small">${esc(coached(c))}</span>` : ''}<span class="small muted">${niceDate(c.date)}${c.imported ? ' · shared with you' : ''}</span></span><span class="num">${human(total(c.rounds))}</span></a></li>`).join('')}</ul>
      ${backup()}`;
  },

  class(id) {
    const c = state.classes.find(x => x.id === id);
    if (!c) return `<a class="back" href="#/history">‹ History</a><h1>Class not found</h1>`;
    const canReopen = !c.imported && c.date === localDate() && !state.active?.rounds.length && !state.timer;
    return `<a class="back" href="#/history">‹ History</a><h1>${esc(title(c))}</h1>${c.coach ? `<p class="coach">${esc(coached(c))}</p>` : ''}<p class="muted">${niceDate(c.date)} · ${human(total(c.rounds))} in ${plural(c.rounds.length, 'round')}</p>
      <div class="actions"><a class="btn primary" href="#/share/${c.id}">Share</a>${c.imported ? '' : '<button data-do="edit-class">Edit name, coach or date</button>'}${canReopen ? '<button data-do="reopen">Keep training</button>' : ''}</div>
      <p class="small muted">${c.imported ? `Sat one out? Tap a round to remove it from your history.${c.full ? ` You've removed ${plural(c.full.length - c.rounds.length, 'round')}.` : ''}` : 'You ran this class, so you can correct it. If you already shared it, share it again afterwards.'}</p>
      ${state.coaching.on ? `<div class="actions">${hereButton(c.id)}</div>` : ''}
      ${roundList(c.rounds.map((r, i) => ({ r, i })), c.imported ? 'shared' : 'class')}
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

  progress() {
    const back = '<a class="back" href="#/history">‹ History</a><h1>Share your progress</h1>';
    if (!state.classes.length) return `${back}<p class="empty">Finish or add a class first, and your totals will show up here.</p>`;
    const seg = (key, opts, label) => `<div class="seg" role="group" aria-label="${label}">${Object.entries(opts).map(([v, t]) => `<button data-do="progress-set" data-key="${key}" data-v="${v}" aria-pressed="${filter[key] === v}">${t}</button>`).join('')}</div>`;
    const any = progress(state.classes, games, filter.period, filter.lead).classes;
    if (any) setTimeout(drawProgress);
    return `${back}<p class="muted">Pick what to show off, then send the picture to your teammates.</p>
      <h2>Big number</h2>${seg('lead', LEADS, 'Big number')}${filter.lead === 'weeks' ? '' : `<h2>Time period</h2>${seg('period', PERIODS, 'Time period')}`}<h2>List underneath</h2>${seg('top', TOPS, 'List underneath')}
      ${state.locked ? `<p style="margin-top:14px">Name on the picture: <b>${esc(state.me)}</b></p>` : `<label>Your name (optional)<input id="me" maxlength="40" value="${esc(state.me)}" placeholder="Shown on the picture" autocomplete="off" autocapitalize="words"></label>`}
      ${any ? '<img class="card" id="card" alt="Your progress"><div class="actions"><button class="primary" data-do="share-image" id="share-image" disabled>Share image</button></div>' : `<p class="empty">No classes ${PERIODS[filter.period].toLowerCase()} yet.</p>`}`;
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
      ${s.n ? `<h2>Classes</h2><ul class="list">${s.list.map(c => `<li><a class="row" href="#/here/${c.id}"><span class="grow"><b>${niceDate(c.date)}</b><span class="small">${esc([c.name, coached(c)].filter(Boolean).join(' · '))}</span><span class="small muted">${c.games.length ? esc(c.games.map(gameName).join(', ')) : 'No games timed'}</span></span></a></li>`).join('')}</ul>` : ''}
      <div class="actions"><button data-do="rename-student">Change name</button><button data-do="toggle-off">${s.off ? 'Make active' : 'Make inactive'}</button><button class="danger" data-do="delete-student">Delete</button></div>
      <p class="small muted">Inactive students keep their record but stay out of Who's here.</p>`;
  },

  help() {
    return `<div class="help"><h1>How to use this</h1>
      <h2>Run a class</h2><ol><li>In <b>Games</b>, tap <b>Add</b> on the games you want today.</li><li>Open a game from <b>Today</b> and tap <b>Start round</b>.</li>
      <li>Tap <b>Stop and save round</b> when you finish. Every round keeps its own time, so they can all be different.</li><li>On <b>Today</b>, enter who is coaching. Everyone you share the class with will see it.</li><li>When class is over, tap <b>Finish and share</b>.</li></ol>
      <p>For a fixed length, pick 2:00, 3:00, 5:00 or <b>Custom</b> before you start. The timer counts down, beeps and saves the round by itself. Made a mistake? Tap a saved round to change or delete it.</p>
      <p class="note">Keep the app on screen if you need the beep, with your volume up and silent mode off. If the phone locks you may miss the sound, but the time is still right.</p>
      <h2>Add a class someone shared</h2><ol><li>Open this app and tap <b>Add a shared class</b> in <b>Today</b> or <b>History</b>.</li><li>Scan the QR code, choose a screenshot of it, or paste the code or link.</li><li>Untick any rounds you sat out, then tap <b>Add to my history</b>.</li></ol>
      <p>Adding the same class twice won't count it twice. Only one person needs to run the timer.</p>
      <h2>Look back at your classes</h2><p><b>History</b> lists every class with its coach. Tap one to see the games and rounds. The <b>What you've played</b> chart compares time on each game or position. Choose a coach at the top to see only their classes, training days and game time.</p>
      <p><b>Classes shared with you</b> can't be edited. Open one to remove a round you sat out, or tap <b>Remove me from this class</b>. If you pass it on, teammates get the coach's full class.</p>
      <p><b>Classes you ran</b> can be corrected. Open one and tap a round or <b>Edit name, coach or date</b>, then share it again so classmates can replace their copy.</p>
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
      ${state.coaching.on ? `<ol><li>In <b>Students</b>, add everyone's name once.</li><li>On <b>Today</b>, tap <b>Who's here?</b> and tick who came. You can type a new name there too.</li><li>Forgot? Open the class in <b>History</b> and tap <b>Who's here?</b></li><li>In <b>Students</b>, <b>Away longest</b> puts whoever has been missing at the top. Tap a student for their classes and games.</li></ol>
      <p>Student names stay on this phone, in your backups, and in attendance files you send to another coach. They are never in class QR codes, links or pictures.</p>` : ''}
      <h2>Your data</h2><p>Your history is stored only on this phone. Nobody else can see it unless you share a class. It stays there between visits, but it can be lost if you clear your browser data, delete the app, or lose the phone.</p>
      <p class="note"><b>On iPhone, use the home screen app.</b> Safari can erase a website's data after about a week of using Safari without opening the site.</p>
      <p>The app reminds you to back up after your first few classes, then about once a month. Tap <b>Save backup</b> and it shows you where to put the file. Keep it somewhere off this phone, such as iCloud Drive or Google Drive.</p>
      <p><b>Your name is on your backup.</b> You enter it the first time, and it can't be changed after that. The app won't restore someone else's backup into your history, and your name appears on your progress picture.</p>
      <p><b>To get it back,</b> open the app on any phone, tap <b>Restore backup</b> and choose the newest file. A screenshot can't be used as a backup; it only holds one class.</p>${backup(false)}</div>`;
  },
};

// A name box, plus one-tap buttons for coaches already in your history.
const coachField = (id, value) => {
  const known = coachList(state.classes).slice(0, 5);
  return `<label>Coach<input id="${id}" maxlength="60" value="${esc(value)}" placeholder="Who is teaching?" autocomplete="off" autocapitalize="words"></label>
    ${known.length ? `<div class="chips" role="group" aria-label="Recent coaches">${known.map(n => `<button data-do="use-coach" data-for="${id}" data-name="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}`;
};

const filter = { q: '', cat: '', range: '', coach: '', period: '', lead: 'classes', top: 'games', chart: 'games', allGames: false, month: localDate().slice(0, 7), sort: 'last', off: false };
// A class in progress, in history, or known only from attendance.
const classFor = id => state.active?.id === id ? state.active : state.classes.find(c => c.id === id) || attendance(id);
const hereButton = id => { const n = hereCount(attendance(id)); return `<a class="btn" href="#/here/${id || 'new'}">Who's here?${n ? ` · ${n} here` : ''}</a>`; };
const ago = d => { const n = daysAgo(d); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : n < 70 ? `${Math.floor(n / 7)} weeks ago` : `${Math.floor(n / 30.4)} months ago`; };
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
  r.marks[student] = here ? Date.now() : -Date.now();
  if (here) delete state.coaching.students.find(s => s.id === student).off;
  if (state.active?.id === id) state.active.touched = Date.now();
  save();
  $('#here-count').textContent = `${hereCount(r)} here`;
}

const reminder = () => state.timer || !backupDue(state.classes, state.backup, Date.now(), coachData()) ? '' : `<div class="note"><b>Time to back up your history</b>
  <p style="margin:4px 0 10px">${state.backup.at ? `Your last backup was ${niceDate(localDate(state.backup.at))}.` : "You haven't saved a backup yet."} If this phone is lost or its browser data is cleared, a backup gets everything back.</p>
  <div class="actions" style="margin:0"><button data-do="backup-later">Remind me in a week</button><button class="primary" data-do="backup">Back up</button></div></div>`;
const backup = (h = true) => `${h ? '<h2>Backup</h2><p class="small muted">Your history lives only on this phone. Save a copy to move phones or to be safe.</p>' : ''}
  <p class="small">Last backup: <b>${state.backup.at ? niceDate(localDate(state.backup.at)) : 'never'}</b></p>
  <div class="actions"><button data-do="backup" ${state.classes.length || coachData() ? '' : 'disabled'}>Save backup</button><button data-do="restore">Restore backup</button></div>`;

function results() {
  const words = filter.q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = [...games.values()].filter(g => !g.archived && (!filter.cat || g.category_id === filter.cat) && words.every(w =>
    `${g.name} ${catName(g.category_id)} ${g.subcategory || ''} ${g.starting_position || ''} ${g.objectives.map(o => o.description).join(' ')}`.toLowerCase().includes(w)));
  if (!hit.length) return '<p class="empty">No games match. Try a different word or position.</p>';
  const picked = new Set(state.active?.games), used = new Set(state.active?.rounds.map(r => r.g));
  if (state.timer) used.add(state.timer.g);
  return cats.map(c => {
    const list = hit.filter(g => g.category_id === c.id);
    return list.length ? `<h2>${esc(c.name)}</h2><ul class="list">${list.map(g => `<li><a class="row" href="#/game/${esc(g.id)}"><span class="grow"><b>${esc(g.name)}</b><span class="small muted">${esc(g.starting_position || g.objectives[0]?.description)}</span></span></a>
      ${used.has(g.id) ? '<button class="side on" disabled>Played</button>' : `<button class="side ${picked.has(g.id) ? 'on' : ''}" data-do="pick" data-g="${esc(g.id)}" aria-pressed="${picked.has(g.id)}" aria-label="${esc(g.name)} on today's list">${picked.has(g.id) ? 'Added' : 'Add'}</button>`}</li>`).join('')}</ul>` : '';
  }).join('');
}

// Bars are time played. Follows the range and coach chosen at the top of History.
function playedChart(s) {
  if (!s.played.length) return '<p class="muted">No classes match. Try All time or All coaches.</p>';
  const tabs = `<div class="seg" role="group" aria-label="Chart by">${[['games', 'Games'], ['positions', 'Positions']].map(([v, t]) => `<button data-do="chart" data-v="${v}" aria-pressed="${filter.chart === v}">${t}</button>`).join('')}</div>`;
  const bar = (n, top) => `<div class="bar"><i style="width:${n / top * 100}%"></i></div>`;
  if (filter.chart === 'positions') return `${tabs}<p class="small muted">Time in each position. Tap one to see its games.</p><div class="bars">${s.cats.map(c => `<details><summary><span class="lab"><span>${esc(catName(c.id))}</span><span class="num">${human(c.s)}</span></span>${bar(c.s, s.cats[0].s)}</summary>
    ${c.games.map(g => `<div class="lab sub"><span>${esc(gameName(g.g))} <span class="small muted">${plural(g.n, 'round')}</span></span><span class="num">${human(g.s)}</span></div>`).join('')}</details>`).join('')}</div>`;
  const list = filter.allGames ? s.played : s.played.slice(0, 10);
  return `${tabs}<p class="small muted">Time on each game, most played first. Tap one to open it.</p><div class="bars">${list.map(g => `<a class="gamebar" href="#/game/${esc(g.g)}"><span class="lab"><span>${esc(gameName(g.g))} <span class="small muted">${plural(g.n, 'round')}</span></span><span class="num">${human(g.s)}</span></span>${bar(g.s, s.played[0].s)}</a>`).join('')}</div>
    ${s.played.length > 10 ? `<button data-do="all-games" style="width:100%;margin-top:12px">${filter.allGames ? 'Show top 10' : `Show all ${s.played.length} games`}</button>` : ''}`;
}

const byCoach = c => !filter.coach || coachKey(c.coach) === filter.coach;
function calendar() {
  const [y, m] = filter.month.split('-').map(Number), first = new Date(y, m - 1, 1, 12), count = new Date(y, m, 0).getDate();
  const on = new Map(state.classes.filter(byCoach).map(c => [c.date, c.id]));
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
  $('#tab-students').hidden = !state.coaching.on;
  const tab = { game: state.active?.games.includes(arg) ? 'today' : 'games', class: 'history', share: 'history', progress: 'history', student: 'students', here: state.active?.id === arg || arg === 'new' ? 'today' : 'history' }[key] || key;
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
  x.fillStyle = '#56655c'; font(400, 38); x.fillText(`${niceDate(c.date)}  ·  ${human(total(c.rounds))}  ·  ${plural(c.rounds.length, 'round')}`, pad, 172 + dy);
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
  return Object.keys(LEADS).map(lead => ({ lead, ...progress(state.classes, games, '', lead) }))
    .filter(p => p.mark > (p.lead === 'weeks' && state.cheered.start !== p.start ? 0 : state.cheered[p.lead] || 0));
}
function cheer(list) {
  for (const p of list) { state.cheered[p.lead] = p.mark; if (p.lead === 'weeks') state.cheered.start = p.start; }
  save();
}
const units = (n, u) => n === 1 ? u : u + (u === 'class' ? 'es' : 's');
function drawProgress() {
  const img = $('#card');
  cardFile = null;
  if (!img) return;
  const p = progress(state.classes, games, filter.period, filter.lead), now = new Date();
  const W = 1080, pad = 84, top = filter.top === 'none' ? [] : filter.top === 'games' ? p.played.slice(0, 5).map(g => [gameName(g.g), g.s]) : p.cats.slice(0, 5).map(c => [catName(c.id), c.s]);
  const H = top.length ? 1080 + top.length * 88 : 980, cv = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = cv.getContext('2d');
  const font = (w, s) => { x.font = `${w} ${s}px system-ui, -apple-system, Roboto, sans-serif`; };
  const fit = (t, max) => { if (x.measureText(t).width <= max) return t; while (t && x.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; };
  const put = (t, px, py, color, w, s, align = 'left', max = W - pad * 2) => { x.fillStyle = color; font(w, s); x.textAlign = align; x.fillText(fit(t, max), px, py); };
  const ink = '#fff', soft = '#c4dccf';
  x.fillStyle = '#174f37'; x.fillRect(0, 0, W, H);
  put(state.me || 'My jiu jitsu progress', pad, 130, ink, 700, 56);
  put(filter.lead === 'weeks' ? (p.past ? 'Longest streak' : 'Current streak') : filter.period === 'year' ? String(now.getFullYear()) : filter.period === 'month' ? now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'All time', pad, 188, soft, 400, 38);
  const big = p.n.toLocaleString();
  put(big, pad - 12, 520, ink, 800, big.length > 4 ? 270 : 360);
  put(`${units(p.n, p.unit)} ${filter.lead === 'weeks' ? 'in a row' : filter.lead === 'time' ? 'of game time' : 'of ecological jiu jitsu'}`, pad, 600, ink, 600, 52);
  if (p.mark) {
    const t = `${p.exact ? 'Just hit' : 'Passed'} ${p.mark.toLocaleString()} ${units(p.mark, p.unit)}${filter.lead === 'weeks' ? ' in a row' : ''}`;
    font(700, 40);
    const w = x.measureText(t).width + 56;
    x.fillStyle = '#fff'; x.fillRect(pad, 644, w, 76);
    put(t, pad + 28, 696, '#174f37', 700, 40);
  }
  const facts = [['classes', p.classes.toLocaleString(), units(p.classes, 'class')], ['days', p.days.toLocaleString(), `${units(p.days, 'day')} trained`], ['time', human(p.seconds), 'game time'], ['', p.rounds.toLocaleString(), units(p.rounds, 'round')]].filter(f => f[0] !== filter.lead).slice(0, 3);
  const col = (W - pad * 2) / 3;
  facts.forEach(([, v, l], i) => { put(v, pad + i * col, 848, ink, 700, 56, 'left', col - 20); put(l, pad + i * col, 898, soft, 400, 34, 'left', col - 20); });
  if (top.length) put(filter.top === 'games' ? 'Most played games' : 'Most played positions', pad, 1010, soft, 400, 34);
  top.forEach(([label, secs], i) => {
    const y = 1068 + i * 88;
    put(label, pad, y, ink, 600, 40, 'left', W - pad * 2 - 220);
    put(human(secs), W - pad, y, ink, 400, 40, 'right');
    x.fillStyle = '#7fd0a6'; x.fillRect(pad, y + 18, Math.max(6, (W - pad * 2) * secs / top[0][1]), 12);
  });
  img.alt = `${state.me ? state.me + ': ' : ''}${big} ${units(p.n, p.unit)}${AFTER[filter.lead]}${filter.lead === 'weeks' ? '' : `, ${PERIODS[filter.period].toLowerCase()}`}`;
  readyToShare(cv, img, `jiu-jitsu-progress-${localDate()}.png`);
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
  const sameDay = !mine && !running && (state.classes.some(x => x.date === c.date) || (state.active?.date === c.date && state.active.rounds.length));
  openDialog(`<h2>${esc(title(c))}</h2>${c.coach ? `<p class="coach">${esc(coached(c))}</p>` : ''}<p class="muted">${niceDate(c.date)} · ${human(total(c.rounds))} in ${plural(c.rounds.length, 'round')}</p>
    ${running ? '<p class="note">This is the class you are running now, so it will be in your history when you finish it.</p>' : mine ? '<p class="note">This class is already in your history. You can replace your copy with this one.</p>' : ''}
    ${sameDay ? '<p class="note">You already have a class on this day. If you timed the same one yourself, adding this would count it twice.</p>' : ''}
    ${isIOS && !installed() ? '<p class="note">This will be saved in this browser. If you use the home screen app, copy the code and add it there instead.<br><button data-do="copy-pending" style="margin-top:8px">Copy code</button></p>' : ''}
    ${running ? '' : `<p class="small">Untick any rounds you sat out.</p>${c.rounds.map((r, i) => `<label class="check"><input type="checkbox" data-r="${i}" checked><span>${esc(gameName(r.g))}</span><span class="num">${clock(r.s)}</span></label>`).join('')}`}
    <div class="actions"><button data-do="close">${running ? 'Close' : 'Cancel'}</button>${running ? '' : `<button class="primary" data-do="accept">${mine ? 'Replace my copy' : 'Add to my history'}</button>`}</div>`);
}
const backupFile = () => new File([backupText(state.classes, state.me, coachData())], `eco-jj-backup-${localDate()}.txt`, { type: 'text/plain' });
// Every backup needs an owner. Once one has been made, the name is fixed.
function takeName() {
  if (state.locked) return true;
  const name = $('#owner').value.replace(/\s+/g, ' ').trim();
  if (!name) { toast('Enter your name first'); $('#owner').focus(); return false; }
  state.me = name; save();
  return true;
}
let toRestore = null;
function restoreFrom(b) {
  const have = new Set([...state.classes.map(c => c.id), state.active?.id]);
  const fresh = b.classes.filter(c => !have.has(c.id) && have.add(c.id));
  const empty = !state.classes.length && !coachData(), before = JSON.stringify(coachData());
  state.classes.push(...fresh);
  if (b.coaching?.students.length) {
    const { students, classes } = mergeCoaching(state.coaching, b.coaching);
    state.coaching = { on: true, students, classes };
  }
  save();
  if (empty && b.name) { state.backup = backupMark(state.classes, Date.now(), coachData()); save(); } // a new phone that now matches its backup
  render();
  const roster = JSON.stringify(coachData()) !== before;
  toast(roster ? `${plural(fresh.length, 'class')} and student attendance restored` : fresh.length ? `${plural(fresh.length, 'class')} restored` : 'Everything in that backup is already here', 4000);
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
function timeDialog(heading, secs, kind, extra = '') {
  openDialog(`<h2>${esc(heading)}</h2><div class="two"><label>Minutes<input id="mm" type="number" inputmode="numeric" min="0" max="360" value="${Math.floor(secs / 60)}"></label><label>Seconds<input id="ss" type="number" inputmode="numeric" min="0" max="59" value="${secs % 60}"></label></div>
    <div class="actions">${extra}<button data-do="close">Cancel</button><button class="primary" data-do="${kind}">Save</button></div>`);
}
function readTime() {
  const s = (parseInt($('#mm').value, 10) || 0) * 60 + (parseInt($('#ss').value, 10) || 0);
  if (s >= 1 && s <= MAX_SECONDS) return s;
  toast('Enter a time between 1 second and 6 hours');
  return 0;
}
let incoming = null;
const student = () => state.coaching.students.find(s => s.id === route()[1]);
const here = () => state.classes.find(c => c.id === route()[1]);
const commit = () => { save(); closeDialog(); render(); };

const actions = {
  start: d => startRound(d.g),
  stop() { stopRound(); render(); },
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
    if (!state.active?.rounds.length) return render();
    const id = archive(); save(); go(`#/share/${id}`);
  },
  reopen() {
    const c = here();
    state.classes = state.classes.filter(x => x !== c);
    state.active = { id: c.id, date: c.date, name: c.name, coach: c.coach, rounds: c.rounds, games: [...new Set([...c.rounds.map(r => r.g), ...(state.active?.games || [])])], touched: Date.now() };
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
    openDialog(`<h2>Edit class</h2><label>Name<input id="c-name" maxlength="60" value="${esc(c.name)}"></label>${coachField('c-coach', c.coach)}<label>Date<input id="c-date" type="date" value="${c.date}"></label><div class="actions"><button data-do="close">Cancel</button><button class="primary" data-do="save-class">Save</button></div>`);
  },
  'save-class'() {
    const c = here(), date = $('#c-date').value;
    if (!isDate(date)) return toast('Pick a date');
    c.name = $('#c-name').value.trim(); c.coach = $('#c-coach').value.trim(); c.date = date; commit();
  },
  'use-coach'(d) { const i = document.getElementById(d.for); i.value = d.name; i.dispatchEvent(new Event('input', { bubbles: true })); },
  'remove-round'(d) {
    const c = here(), r = c.rounds[+d.i];
    if (c.rounds.length === 1) return actions['delete-class']();
    openDialog(`<h2>Remove this round?</h2><p>${esc(gameName(r.g))}, ${clock(r.s)}, will no longer count in your history. To get it back, add the coach's class again.</p><div class="actions"><button data-do="close">Keep it</button><button class="danger" data-do="really-remove" data-i="${+d.i}">Remove round</button></div>`);
  },
  'really-remove'(d) { const c = here(); state.classes[state.classes.indexOf(c)] = without(c, new Set([+d.i])); commit(); toast('Round removed'); },
  'delete-class'() { const c = here(); if (c.imported) return openDialog(`<h2>Remove yourself from this class?</h2><p>${esc(title(c))}, ${niceDate(c.date)}, will no longer count in your history. To get it back, add the coach's class again.</p><div class="actions"><button data-do="close">Keep it</button><button class="danger" data-do="really-delete">Remove me</button></div>`); openDialog(`<h2>Delete this class?</h2><p>${esc(title(c))}, ${niceDate(c.date)}, will be removed from your history${hereCount(attendance(c.id)) ? ', along with its attendance' : ''}. This can't be undone.</p><div class="actions"><button data-do="close">Keep it</button><button class="danger" data-do="really-delete">Delete class</button></div>`); },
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
    if (!c.imported) delete c.full; // the person who ran the class edits it directly
    state.classes = [...state.classes.filter(x => x.id !== c.id), c];
    filter.month = c.date.slice(0, 7);
    save(); navigator.storage?.persist?.().catch(() => {});
    closeDialog(); go('#/history'); toast('Added to your history');
  },

  'progress-set'(d) { filter[d.key] = d.v; render(); },
  cheered() { cheer(newMilestones()); render(); },
  chart(d) { filter.chart = d.v; render(); },
  'all-games'() { filter.allGames = !filter.allGames; render(); },
  celebrate(d) { cheer(newMilestones().filter(p => p.lead === d.lead)); filter.period = ''; filter.lead = d.lead; go('#/progress'); },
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
    state.coaching.classes.forEach(c => delete c.marks[id]);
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
  'merge-attendance'() { const { students, classes } = mergeCoaching(state.coaching, incoming); Object.assign(state.coaching, { students, classes }); commit(); toast('Attendance added'); },
  'share-image': () => cardFile && shareFile(cardFile),
  async 'share-link'() {
    const url = linkFor(original(here()));
    if (!navigator.share) return copy(url, 'Link copied');
    try { await navigator.share({ title: title(here()), url }); } catch (e) { if (e.name !== 'AbortError') copy(url, 'Link copied'); }
  },
  copy: () => copy(encode(original(here())), 'Code copied'),

  range(d) { filter.range = d.v; render(); },
  month(d) { const [y, m] = filter.month.split('-').map(Number); filter.month = localDate(new Date(y, m - 1 + +d.n, 1, 12).getTime()).slice(0, 7); $('.cal').outerHTML = calendar(); },
  backup() {
    // A .txt file, because Android's share menu does not accept .json.
    const file = backupFile(), canSend = !!navigator.canShare?.({ files: [file] });
    const steps = isIOS ? `<li>Tap <b>${canSend ? 'Choose where to save' : 'Download'}</b> below.</li><li>Choose <b>Save to Files</b>.</li><li>Pick <b>iCloud Drive</b>, then tap <b>Save</b>.</li>`
      : canSend ? '<li>Tap <b>Choose where to save</b> below.</li><li>Choose <b>Drive</b>, then tap <b>Save</b>.</li>'
      : '<li>Tap <b>Download</b> below. The file goes to your Downloads folder.</li><li>Upload it to Google Drive or another place off this device.</li>';
    openDialog(`<h2>Save a backup</h2><p>This makes one small file (${Math.max(1, Math.round(file.size / 1024))} KB) with all ${plural(state.classes.length, 'class')}${coachData() ? ' and your student attendance' : ''}.</p>${coachData() ? '<p class="note">It includes student names, so keep it somewhere private.</p>' : ''}
      ${state.locked ? `<p>It will be saved as <b>${esc(state.me)}</b>'s history.</p>` : `<label>Your name<input id="owner" maxlength="40" value="${esc(state.me)}" placeholder="First and last name" autocomplete="name" autocapitalize="words"></label><p class="small muted">This marks the backup as yours. Check the spelling, because it can't be changed after your first backup.</p>`}
      <ol>${steps}</ol><p class="small muted">No cloud storage? Email the file to yourself instead. Each backup has everything, so you only need the newest one.</p>
      <p class="small muted">File name: ${esc(file.name)}</p>
      <div class="actions"><button data-do="close">Cancel</button>${canSend && !isIOS ? '<button data-do="backup-download">Download</button>' : ''}<button class="primary" data-do="${canSend ? 'backup-send' : 'backup-download'}">${canSend ? 'Choose where to save' : 'Download'}</button></div>`);
  },
  async 'backup-send'() { if (!takeName()) return; const mark = backupMark(state.classes, Date.now(), coachData()); if (await shareFile(backupFile())) backedUp(mark); },
  'backup-download'() { if (!takeName()) return; const mark = backupMark(state.classes, Date.now(), coachData()); download(backupFile()); backedUp(mark); },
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
  'restore-owner'() { state.me = toRestore.name; state.locked = true; closeDialog(); restoreFrom(toRestore); },
  async install() { await installPrompt?.prompt(); installPrompt = null; render(); },
};

// ---------- Events ----------
document.addEventListener('click', e => {
  const el = e.target.closest('[data-do]');
  if (el && !el.disabled) actions[el.dataset.do](el.dataset, el);
});
document.addEventListener('input', e => {
  if (e.target.id === 'q' || e.target.id === 'cat') { filter[e.target.id] = e.target.value; $('#results').innerHTML = results(); }
  if (e.target.id === 'find') $('#present').innerHTML = presentList(route()[1], e.target.value);
  if (e.target.dataset.student) mark(e.target.dataset.student, e.target.checked);
  if (e.target.id === 'coach') { filter.coach = e.target.value; render(); $('#coach')?.focus(); }
  if (e.target.id === 'me') { state.me = e.target.value.trim(); save(); drawProgress(); }
  if (e.target.id === 'class-coach' && state.active) { state.active.coach = e.target.value.trim(); save(); }
  if (e.target.id === 'class-name' && state.active) { state.active.name = e.target.value.trim(); save(); }
});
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
addEventListener('storage', e => { if (e.key === KEY) { state = load(); closeDialog(); render(); } });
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
  const res = await fetch('ecological_jiu_jitsu_games.json');
  if (!res.ok) throw new Error(res.status);
  const data = await res.json();
  cats = data.categories;
  games = new Map(data.games.map(g => [g.id, g]));
  repeated = new Set(data.games.map(g => g.name).filter((n, i, all) => all.indexOf(n) !== i));
  rollOver();
  arrive();
  if (state.timer) keepAwake();
  setInterval(tick, 200);
} catch (e) {
  console.error(e);
  view.innerHTML = '<h1>Could not load the games</h1><p>Check your connection and open the app again. Your history is safe.</p>';
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
