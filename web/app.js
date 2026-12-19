// Betreuungsplaner – Web-App (ohne Build-Schritt)
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, VAPID_PUBLIC_KEY } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const appEl = document.getElementById('app');
const CATEGORIES = ['Kita bringen', 'Kita abholen', 'Nachmittag', 'Abend', 'Sonstiges'];

let me = null;              // eigenes Profil
let profilesById = {};      // alle Familienmitglieder
let renderSeq = 0;          // verhindert, dass ein langsamer alter Aufruf einen neueren überschreibt
const justTaken = new Set(); // gerade übernommene Slots bleiben in "Offen" mit "Doch nicht" sichtbar
let deferredInstall = null; // Android-Installationsangebot

// ---------------------------------------------------------------- Hilfen
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => toISO(new Date());
const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d); };
const mondayOf = (s) => { const d = parseISO(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return toISO(d); };
const hm = (t) => (t || '').slice(0, 5);
const WD = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const WDS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MONS = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const fmtLong = (s) => { const d = parseISO(s); return `${WD[d.getDay()]}, ${d.getDate()}. ${MON[d.getMonth()]}`; };
const fmtShort = (s) => { const d = parseISO(s); return `${WDS[d.getDay()]}, ${d.getDate()}. ${MONS[d.getMonth()]}`; };
const range = (a, b) => `${hm(a)}\u00a0–\u00a0${hm(b)}`;
const nameOf = (id) => profilesById[id]?.name || 'Jemand';
const parentNames = () => Object.values(profilesById).filter((p) => p.role === 'parent').map((p) => p.name).join(' und ') || 'Die Eltern';

function isoWeek(s) {
  const d = parseISO(s);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const jan4 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
}

function weekLabel(mon) {
  const a = parseISO(mon); const b = parseISO(addDays(mon, 6));
  const left = a.getMonth() === b.getMonth() ? `${a.getDate()}.` : `${a.getDate()}. ${MONS[a.getMonth()]}`;
  return `${left}–${b.getDate()}. ${MON[b.getMonth()]} · KW\u00a0${isoWeek(mon)}`;
}

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const ICON = {
  plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  left: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  right: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>',
  cal: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  calAdd: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v4M10 16h4"/></svg>',
  bell: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  clock: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>',
  check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
  x: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  pen: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
};

function toast(msg) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function paint(seq, html) {
  if (seq !== renderSeq) return false;
  appEl.innerHTML = html;
  window.scrollTo(0, 0);
  return true;
}

function errorText(error) {
  if (!error) return '';
  const m = error.message || String(error);
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Keine Internetverbindung.';
  return m;
}

// ---------------------------------------------------------------- Rahmen
function tabbar(items) {
  const large = me?.role === 'grandparent' ? ' large' : '';
  return `<nav class="tabbar${large}" aria-label="Hauptmenü"><div class="inner">${items.map((t) => `
    <a href="${t.href}"${t.active ? ' aria-current="page"' : ''}><span class="tab-ico">${t.icon}${t.badge ? `<span class="badge">${t.badge}</span>` : ''}</span>${t.label}</a>`).join('')}
  </div></nav>`;
}

function parentTabs(active, unread) {
  return tabbar([
    { href: '#/plan', label: 'Plan', icon: ICON.cal, active: active === 'plan' },
    { href: '#/neuigkeiten', label: 'Neuigkeiten', icon: ICON.bell, active: active === 'news', badge: unread || 0 },
  ]);
}

function grandparentTabs(active, openCount) {
  return tabbar([
    { href: '#/offen', label: 'Offen', icon: ICON.clock, active: active === 'open', badge: openCount || 0 },
    { href: '#/termine', label: 'Meine Termine', icon: ICON.cal, active: active === 'mine' },
  ]);
}

function installHint() {
  if (isStandalone()) return '';
  try { if (localStorage.getItem('installHintHidden') === '1') return ''; } catch { /* egal */ }
  if (isIOS()) {
    return `<div class="info" id="installHint"><span>Tipp: In Safari unten auf <b>Teilen</b> und dann <b>„Zum Home-Bildschirm“</b> tippen – dann ist der Planer eine App mit Benachrichtigungen.</span><button class="linkbtn" style="padding:0 0 0 6px" data-hide-hint aria-label="Tipp ausblenden">${ICON.x}</button></div>`;
  }
  if (deferredInstall) {
    return `<div class="info" id="installHint"><span style="flex:1">Den Planer als App auf dem Handy installieren?</span><button class="btn-pill" data-install>Installieren</button></div>`;
  }
  return '';
}

function bindInstallHint() {
  appEl.querySelector('[data-hide-hint]')?.addEventListener('click', () => {
    try { localStorage.setItem('installHintHidden', '1'); } catch { /* egal */ }
    appEl.querySelector('#installHint')?.remove();
  });
  appEl.querySelector('[data-install]')?.addEventListener('click', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice.catch(() => {});
    deferredInstall = null;
    appEl.querySelector('#installHint')?.remove();
  });
}

// ---------------------------------------------------------------- Start & Routing
function currentRoute() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  return { path: path || '/', params: new URLSearchParams(qs || '') };
}

async function loadMe(userId) {
  const { data, error } = await sb.from('profiles').select('*');
  if (error) throw error;
  profilesById = Object.fromEntries((data || []).map((p) => [p.id, p]));
  me = profilesById[userId] || null;
}

async function render() {
  const seq = ++renderSeq;
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return renderLogin(seq);
  try {
    if (!me || me.id !== session.user.id) await loadMe(session.user.id);
  } catch (e) {
    return paint(seq, `<div class="screen"><main class="content"><h1>Verbindung fehlt</h1><p class="lead">${esc(errorText(e))}</p><button class="btn" onclick="location.reload()">Erneut versuchen</button></main></div>`);
  }
  if (!me) return renderNoAccess(seq, session.user.email);

  const { path, params } = currentRoute();
  try {
    if (me.role === 'parent') {
      if (path === '/neu') return await renderSlotForm(seq, null, params);
      if (path.startsWith('/slot/')) return await renderSlotForm(seq, path.slice(6), params);
      if (path === '/neuigkeiten') return await renderNews(seq);
      return await renderPlan(seq, params.get('w'));
    }
    if (path === '/termine') return await renderMine(seq);
    return await renderOpen(seq);
  } catch (e) {
    console.error(e);
    paint(seq, `<div class="screen"><main class="content"><h1>Das hat nicht geklappt</h1><p class="lead">${esc(errorText(e))}</p><button class="btn" onclick="location.reload()">Neu laden</button></main></div>`);
  }
}

window.addEventListener('hashchange', render);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && me && !appEl.querySelector('form[data-dirty="1"]')) render();
});
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
sb.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') { me = null; profilesById = {}; render(); }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service Worker', e));
}
render();

// ---------------------------------------------------------------- Login
function renderLogin(seq) {
  paint(seq, `<div class="screen login"><main class="content">
    <div class="brand"><img src="./icons/icon-192.png" alt="">Betreuungsplaner</div>
    <h1>Anmelden</h1>
    <form id="loginForm" class="content" style="padding:0;gap:16px" novalidate>
      <div class="field"><label for="email">E-Mail</label><input id="email" type="email" autocomplete="username" inputmode="email" required></div>
      <div class="field"><label for="pw">Passwort</label><input id="pw" type="password" autocomplete="current-password" required></div>
      <p class="error" id="loginError" role="alert"></p>
      <button class="btn large" type="submit">Anmelden</button>
    </form>
    <p class="footnote">Den Zugang richten die Eltern ein. Nach der ersten Anmeldung bleibst du angemeldet.</p>
  </main></div>`);
  const form = appEl.querySelector('#loginForm');
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('button');
    const errEl = form.querySelector('#loginError');
    errEl.textContent = '';
    btn.disabled = true; btn.textContent = 'Einen Moment …';
    const { error } = await sb.auth.signInWithPassword({
      email: form.email.value.trim(),
      password: form.pw.value,
    });
    if (error) {
      errEl.textContent = /invalid/i.test(error.message) ? 'E-Mail oder Passwort stimmt nicht.' : errorText(error);
      btn.disabled = false; btn.textContent = 'Anmelden';
      return;
    }
    location.hash = '#/';
    render();
  });
}

function renderNoAccess(seq, email) {
  paint(seq, `<div class="screen"><main class="content">
    <h1>Noch nicht freigeschaltet</h1>
    <p class="lead">Das Konto ${esc(email)} ist angemeldet, aber noch keiner Person im Planer zugeordnet. Bitte bei den Eltern melden.</p>
    <button class="btn secondary" data-logout>Abmelden</button>
  </main></div>`);
  appEl.querySelector('[data-logout]').addEventListener('click', () => sb.auth.signOut());
}

// ---------------------------------------------------------------- Eltern: Wochenplan
async function unreadCount() {
  let since = '1970-01-01T00:00:00Z';
  try { since = localStorage.getItem(`newsSeen:${me.id}`) || since; } catch { /* egal */ }
  const { count } = await sb.from('events').select('id', { count: 'exact', head: true })
    .gt('created_at', since).or(`actor.is.null,actor.neq.${me.id}`);
  return count || 0;
}

async function renderPlan(seq, w) {
  const mon = mondayOf(w || today());
  const sun = addDays(mon, 6);
  const thisMon = mondayOf(today());
  const [{ data: slots, error }, unread] = await Promise.all([
    sb.from('slots').select('*').gte('slot_date', mon).lte('slot_date', sun).order('slot_date').order('start_time'),
    unreadCount(),
  ]);
  if (error) throw error;

  const title = mon === thisMon ? 'Diese Woche' : mon === addDays(thisMon, 7) ? 'Nächste Woche' : mon === addDays(thisMon, -7) ? 'Letzte Woche' : 'Woche';
  const open = slots.filter((s) => !s.taken_by).length;
  const taken = slots.length - open;
  const byDay = {};
  for (const s of slots) (byDay[s.slot_date] ||= []).push(s);
  const newDate = today() >= mon && today() <= sun ? today() : mon;

  const days = Object.keys(byDay).sort().map((d) => `
    <section class="day${d < today() ? ' past' : ''}">
      <h2 class="day-label" style="margin:0">${fmtLong(d)}</h2>
      ${byDay[d].map((s) => `
        <a class="card${s.taken_by ? '' : ' open'}" href="#/slot/${s.id}">
          <span class="card-top"><span class="card-time">${range(s.start_time, s.end_time)}</span>
          ${s.taken_by ? `<span class="pill is-ok">${esc(nameOf(s.taken_by))} übernimmt</span>` : '<span class="pill is-open">Offen</span>'}</span>
          <span class="card-title">${esc(s.category)}</span>
          ${s.note ? `<span class="card-note">${esc(s.note)}</span>` : ''}
        </a>`).join('')}
    </section>`).join('');

  paint(seq, `<div class="screen with-tabs"><main class="content">
    ${installHint()}
    <div class="head-row">
      <div><div class="eyebrow">Betreuungsplaner</div><h1>${title}</h1></div>
      <a class="btn-pill" href="#/neu?d=${newDate}">${ICON.plus}Slot</a>
    </div>
    <div class="weeknav">
      <a href="#/plan?w=${addDays(mon, -7)}" aria-label="Vorige Woche">${ICON.left}</a>
      <span>${weekLabel(mon)}</span>
      <a href="#/plan?w=${addDays(mon, 7)}" aria-label="Nächste Woche">${ICON.right}</a>
    </div>
    ${slots.length ? `<div class="chips"><span class="chip-stat is-open">${open} offen</span><span class="chip-stat is-ok">${taken} vergeben</span></div>${days}`
      : `<div class="empty"><strong>Noch nichts geplant</strong>Für diese Woche gibt es noch keine Slots.<a href="#/neu?d=${newDate}">Slot anlegen</a></div>`}
    ${mon !== thisMon ? `<a class="linkbtn" href="#/plan">Zur aktuellen Woche</a>` : ''}
  </main>${parentTabs('plan', unread)}</div>`);
  bindInstallHint();
}

// ---------------------------------------------------------------- Eltern: Slot anlegen / bearbeiten
async function renderSlotForm(seq, id, params) {
  let slot = null;
  if (id) {
    const { data, error } = await sb.from('slots').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) { toast('Diesen Slot gibt es nicht mehr.'); location.hash = '#/plan'; return; }
    slot = data;
  }
  const v = slot || {
    slot_date: params.get('d') || today(), start_time: '07:00', end_time: '08:30', category: CATEGORIES[0], note: '',
  };
  const back = `#/plan?w=${mondayOf(v.slot_date)}`;
  let category = v.category;
  const cats = CATEGORIES.includes(category) ? CATEGORIES : [...CATEGORIES, category];

  paint(seq, `<div class="screen with-footer"><main class="content">
    <div class="head-back"><a class="icon-link" href="${back}" aria-label="Zurück zum Wochenplan">${ICON.left}</a><h1>${slot ? 'Slot bearbeiten' : 'Neuer Slot'}</h1></div>
    <form id="slotForm" class="content" style="padding:0;gap:18px" novalidate>
      ${slot?.taken_by ? `<div class="info">${ICON.check}<span><b>${esc(nameOf(slot.taken_by))}</b> übernimmt diesen Slot und bekommt eine Nachricht, wenn du ihn änderst oder löschst.</span></div>` : ''}
      <div class="field"><label for="date">Datum</label><input id="date" type="date" value="${esc(v.slot_date)}" required></div>
      <div class="grid2">
        <div class="field"><label for="from">Von</label><input id="from" type="time" value="${esc(hm(v.start_time))}" required></div>
        <div class="field"><label for="to">Bis</label><input id="to" type="time" value="${esc(hm(v.end_time))}" required></div>
      </div>
      <div class="field"><span class="label" id="catLabel">Anlass</span>
        <div class="catchips" role="group" aria-labelledby="catLabel">
          ${cats.map((c) => `<button type="button" class="catchip" data-cat="${esc(c)}" aria-pressed="${c === category}">${esc(c)}</button>`).join('')}
        </div>
      </div>
      <div class="field"><label for="note">Hinweis für die Großeltern (optional)</label>
        <textarea id="note" rows="3" maxlength="500" placeholder="z. B. Bitte bis 8:15 Uhr in der Kita sein">${esc(v.note || '')}</textarea></div>
      ${slot ? '' : `
      <label class="toggle"><span><span class="t-main">Jede Woche wiederholen</span><br><span class="t-sub">gleicher Wochentag, gleiche Uhrzeit</span></span><input type="checkbox" id="repeat"></label>
      <div class="field" id="untilWrap" hidden><label for="until">Wiederholen bis</label><input id="until" type="date" value="${addDays(v.slot_date, 7 * 8)}"></div>
      <div class="info">${ICON.bell}<span>Die Großeltern bekommen nach dem Speichern eine Push-Nachricht.</span></div>`}
      <p class="error" id="formError" role="alert"></p>
      ${slot ? '<button type="button" class="btn danger" data-delete>Slot löschen</button>' : ''}
    </form>
  </main>
  <div class="footer-bar"><div class="inner"><button class="btn large" type="submit" form="slotForm">${slot ? 'Änderungen speichern' : 'Slot speichern'}</button></div></div>
  </div>`);

  const form = appEl.querySelector('#slotForm');
  const errEl = form.querySelector('#formError');
  form.addEventListener('input', () => { form.dataset.dirty = '1'; });
  form.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
    category = b.dataset.cat;
    form.querySelectorAll('[data-cat]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    form.dataset.dirty = '1';
  }));
  const repeat = form.querySelector('#repeat');
  repeat?.addEventListener('change', () => { form.querySelector('#untilWrap').hidden = !repeat.checked; });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    errEl.textContent = '';
    const date = form.date.value;
    const from = form.from.value;
    const to = form.to.value;
    const note = form.note.value.trim() || null;
    if (!date || !from || !to) { errEl.textContent = 'Bitte Datum und Uhrzeiten ausfüllen.'; return; }
    if (to <= from) { errEl.textContent = '„Bis“ muss nach „Von“ liegen.'; return; }
    const submitBtn = appEl.querySelector('.footer-bar .btn');
    submitBtn.disabled = true;

    let error;
    if (slot) {
      ({ error } = await sb.from('slots').update({ slot_date: date, start_time: from, end_time: to, category, note }).eq('id', slot.id));
    } else {
      const rows = [];
      if (repeat?.checked) {
        const until = form.until.value || date;
        if (until < date) { errEl.textContent = '„Wiederholen bis“ liegt vor dem Datum.'; submitBtn.disabled = false; return; }
        const series = crypto.randomUUID();
        for (let d = date; d <= until && rows.length < 60; d = addDays(d, 7)) {
          rows.push({ slot_date: d, start_time: from, end_time: to, category, note, series_id: series });
        }
      } else {
        rows.push({ slot_date: date, start_time: from, end_time: to, category, note });
      }
      ({ error } = await sb.from('slots').insert(rows));
      if (!error && rows.length > 1) toast(`${rows.length} Slots angelegt`);
    }
    if (error) { errEl.textContent = errorText(error); submitBtn.disabled = false; return; }
    if (slot || !repeat?.checked) toast('Gespeichert');
    delete form.dataset.dirty;
    location.hash = `#/plan?w=${mondayOf(date)}`;
  });

  form.querySelector('[data-delete]')?.addEventListener('click', async () => {
    if (!confirm('Diesen Slot wirklich löschen?')) return;
    let q = sb.from('slots').delete();
    if (slot.series_id && confirm('Dieser Slot gehört zu einer Serie. Auch alle folgenden Termine der Serie löschen?\n\nOK = alle folgenden, Abbrechen = nur diesen')) {
      q = q.eq('series_id', slot.series_id).gte('slot_date', slot.slot_date);
    } else {
      q = q.eq('id', slot.id);
    }
    const { error } = await q;
    if (error) { errEl.textContent = errorText(error); return; }
    toast('Gelöscht');
    location.hash = back;
  });
}

// ---------------------------------------------------------------- Eltern: Neuigkeiten
function eventView(e) {
  const when = `${fmtShort(e.slot_date)} · ${range(e.start_time, e.end_time)}`;
  const cat = esc(e.category || '');
  switch (e.kind) {
    case 'created': return { ico: 'neutral', icon: ICON.plus, text: `<b>${esc(nameOf(e.actor))}</b> hat einen Slot angelegt: ${when} – ${cat}` };
    case 'created_series': return { ico: 'neutral', icon: ICON.plus, text: `<b>${esc(nameOf(e.actor))}</b> hat ${e.count} Slots angelegt: ab ${fmtShort(e.slot_date)}, wöchentlich ${range(e.start_time, e.end_time)} – ${cat}` };
    case 'taken': return { ico: 'ok', icon: ICON.check, text: `<b>${esc(nameOf(e.actor))}</b> übernimmt ${when}` };
    case 'released': return { ico: 'open', icon: ICON.x, text: `<b>${esc(nameOf(e.affected))}</b> hat ${when} abgesagt – wieder offen`, warn: true };
    case 'updated': return { ico: 'neutral', icon: ICON.pen, text: `<b>${esc(nameOf(e.actor))}</b> hat geändert: ${when} – ${cat}` };
    case 'deleted': return { ico: 'neutral', icon: ICON.x, text: `<b>${esc(nameOf(e.actor))}</b> hat gelöscht: ${when} – ${cat}` };
    case 'open_tomorrow': return { ico: 'open', icon: ICON.clock, text: `Morgen noch offen: ${range(e.start_time, e.end_time)} – ${cat}`, warn: true };
    default: return { ico: 'neutral', icon: ICON.bell, text: esc(e.kind) };
  }
}

function timeLabel(ts) {
  const d = new Date(ts);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'gerade eben';
  if (mins < 60) return `vor ${mins} Min.`;
  if (toISO(d) === today() && mins < 360) return `vor ${Math.round(mins / 60)} Std.`;
  return `${pad(d.getHours())}:${pad(d.getMinutes())} Uhr`;
}

async function renderNews(seq) {
  const since = new Date(Date.now() - 45 * 86400000).toISOString();
  const { data: events, error } = await sb.from('events').select('*').gte('created_at', since)
    .order('created_at', { ascending: false }).limit(80);
  if (error) throw error;
  try { localStorage.setItem(`newsSeen:${me.id}`, new Date().toISOString()); } catch { /* egal */ }

  const groups = [];
  for (const e of events) {
    const day = toISO(new Date(e.created_at));
    const label = day === today() ? 'Heute' : day === addDays(today(), -1) ? 'Gestern' : fmtLong(day);
    if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, items: [] });
    groups[groups.length - 1].items.push(e);
  }

  paint(seq, `<div class="screen with-tabs"><main class="content">
    <div><div class="eyebrow">Betreuungsplaner</div><h1>Neuigkeiten</h1></div>
    <div id="pushBox"></div>
    ${groups.length ? groups.map((g) => `<h2 class="section-title" style="margin:4px 0 0">${g.label}</h2>
      ${g.items.map((e) => { const v = eventView(e); return `
        <div class="news${v.warn ? ' warn' : ''}"><span class="news-ico ${v.ico}">${v.icon}</span>
        <span><span class="news-text">${v.text}</span><div class="news-meta">${timeLabel(e.created_at)}</div></span></div>`; }).join('')}`).join('')
      : '<div class="empty"><strong>Noch keine Neuigkeiten</strong>Hier erscheint, wer welchen Slot übernommen hat.</div>'}
    <button class="linkbtn" data-logout>Abmelden (${esc(me.name)})</button>
  </main>${parentTabs('news', 0)}</div>`);
  appEl.querySelector('[data-logout]').addEventListener('click', () => sb.auth.signOut());
  await renderPushBox(seq, false);
}

// ---------------------------------------------------------------- Großeltern: Offene Slots
async function openCount() {
  const { count } = await sb.from('slots').select('id', { count: 'exact', head: true })
    .gte('slot_date', today()).is('taken_by', null);
  return count || 0;
}

async function renderOpen(seq) {
  const { data, error } = await sb.from('slots').select('*').gte('slot_date', today())
    .or(`taken_by.is.null,taken_by.eq.${me.id}`).order('slot_date').order('start_time').limit(150);
  if (error) throw error;
  const slots = data.filter((s) => !s.taken_by || justTaken.has(s.id));
  const openN = data.filter((s) => !s.taken_by).length;

  paint(seq, `<div class="screen with-tabs big"><main class="content">
    ${installHint()}
    <div><h1>Hallo ${esc(me.name)}!</h1>
    <p class="lead">${slots.length ? 'Hier wird noch Hilfe gebraucht:' : 'Gerade wird keine Hilfe gebraucht.'}</p></div>
    ${slots.length ? slots.map((s) => `
      <article class="bigcard">
        <span class="bc-day">${fmtLong(s.slot_date)}</span>
        <span class="bc-time">${range(s.start_time, s.end_time)} Uhr</span>
        <span class="bc-title">${esc(s.category)}</span>
        ${s.note ? `<span class="bc-note">${esc(s.note)}</span>` : ''}
        <div class="bc-actions">
          ${s.taken_by
            ? `<div class="taken-banner">${ICON.check}Danke, du übernimmst!</div><button class="btn secondary" data-undo="${s.id}">Doch nicht</button>`
            : `<button class="btn large" data-take="${s.id}">Übernehme ich</button>`}
        </div>
      </article>`).join('')
      : '<div class="empty"><strong>Alles abgedeckt</strong>Sobald neue Termine dazukommen, bekommst du eine Nachricht.</div>'}
    <p class="footnote">${esc(parentNames())} bekommen sofort Bescheid, wenn du einen Termin übernimmst.</p>
  </main>${grandparentTabs('open', openN)}</div>`);
  bindInstallHint();

  appEl.querySelectorAll('[data-take]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true; b.textContent = 'Einen Moment …';
    const { error: err } = await sb.rpc('take_slot', { p_id: b.dataset.take });
    if (err) { toast(errorText(err)); render(); return; }
    justTaken.add(b.dataset.take);
    render();
  }));
  appEl.querySelectorAll('[data-undo]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    const { error: err } = await sb.rpc('release_slot', { p_id: b.dataset.undo });
    if (err) { toast(errorText(err)); b.disabled = false; return; }
    justTaken.delete(b.dataset.undo);
    render();
  }));
}

// ---------------------------------------------------------------- Großeltern: Meine Termine
function icsHref(s) {
  const dt = (d, t) => `${d.replaceAll('-', '')}T${hm(t).replace(':', '')}00`;
  const icsEsc = (t) => String(t).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Betreuungsplaner//DE', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', `UID:${s.id}@betreuungsplaner`, `DTSTAMP:${stamp}`,
    `DTSTART:${dt(s.slot_date, s.start_time)}`, `DTEND:${dt(s.slot_date, s.end_time)}`,
    `SUMMARY:${icsEsc(`Betreuung: ${s.category}`)}`,
    s.note ? `DESCRIPTION:${icsEsc(s.note)}` : null,
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean);
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join('\r\n'))}`;
}

async function renderMine(seq) {
  const [{ data: slots, error }, openN] = await Promise.all([
    sb.from('slots').select('*').eq('taken_by', me.id).gte('slot_date', today()).order('slot_date').order('start_time'),
    openCount(),
  ]);
  if (error) throw error;

  paint(seq, `<div class="screen with-tabs big"><main class="content">
    <div><h1>Meine Termine</h1><p class="lead">${slots.length ? 'Das hast du übernommen:' : 'Du hast gerade keine Termine.'}</p></div>
    ${slots.map((s) => `
      <article class="bigcard mine">
        <span class="bc-day">${fmtLong(s.slot_date)}</span>
        <span class="bc-time">${range(s.start_time, s.end_time)} Uhr</span>
        <span class="bc-title">${esc(s.category)}</span>
        ${s.note ? `<span class="bc-note">${esc(s.note)}</span>` : ''}
        <div class="btn-row" style="margin-top:10px">
          <a class="btn" href="${icsHref(s)}" download="betreuung-${s.slot_date}.ics">${ICON.calAdd}In Kalender</a>
          <button class="btn secondary" data-release="${s.id}">Austragen</button>
        </div>
      </article>`).join('')}
    <div class="empty"><strong>${slots.length ? 'Sonst nichts geplant' : 'Nichts geplant'}</strong>Neue Termine findest du unter „Offen“.</div>
    <div id="pushBox"></div>
    <button class="linkbtn" data-logout>Abmelden (${esc(me.name)})</button>
  </main>${grandparentTabs('mine', openN)}</div>`);

  appEl.querySelector('[data-logout]').addEventListener('click', () => sb.auth.signOut());
  appEl.querySelectorAll('[data-release]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Diesen Termin wirklich austragen? Die Eltern bekommen Bescheid.')) return;
    b.disabled = true;
    const { error: err } = await sb.rpc('release_slot', { p_id: b.dataset.release });
    if (err) { toast(errorText(err)); b.disabled = false; return; }
    justTaken.delete(b.dataset.release);
    toast('Ausgetragen');
    render();
  }));
  await renderPushBox(seq, true);
}

// ---------------------------------------------------------------- Push-Benachrichtigungen
function urlB64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function currentSubscription() {
  if (!('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager ? reg.pushManager.getSubscription() : null;
}

async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Benachrichtigungen wurden nicht erlaubt. Das lässt sich in den Handy-Einstellungen ändern.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(VAPID_PUBLIC_KEY) });
  const j = sub.toJSON();
  const { error } = await sb.from('push_subscriptions').upsert({
    endpoint: j.endpoint, user_id: me.id, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: navigator.userAgent.slice(0, 200),
  }, { onConflict: 'endpoint' });
  if (error) throw error;
  await sb.from('profiles').update({ notify: true }).eq('id', me.id);
  me.notify = true;
}

async function disablePush() {
  const sub = await currentSubscription();
  if (sub) {
    await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe().catch(() => {});
  }
  await sb.from('profiles').update({ notify: false }).eq('id', me.id);
  me.notify = false;
}

async function renderPushBox(seq, withReminder) {
  const box = appEl.querySelector('#pushBox');
  if (!box || seq !== renderSeq) return;
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  let html = '';
  if (isIOS() && !isStandalone()) {
    html = `<div class="info warn">${ICON.bell}<span>Für Benachrichtigungen die App zuerst zum Home-Bildschirm hinzufügen (Safari → Teilen → „Zum Home-Bildschirm“) und dann von dort öffnen.</span></div>`;
  } else if (!supported) {
    html = `<div class="info warn">${ICON.bell}<span>Dieses Handy oder dieser Browser unterstützt keine Benachrichtigungen.</span></div>`;
  } else if (Notification.permission === 'denied') {
    html = `<div class="info warn">${ICON.bell}<span>Benachrichtigungen sind in den Handy-Einstellungen für diese App blockiert.</span></div>`;
  } else {
    const sub = await currentSubscription().catch(() => null);
    const on = Boolean(sub) && me.notify;
    html = `<label class="toggle"><span><span class="t-main">Benachrichtigungen</span><br><span class="t-sub">${me.role === 'parent' ? 'wenn jemand übernimmt oder absagt' : 'bei neuen und geänderten Terminen'}</span></span><input type="checkbox" id="pushToggle"${on ? ' checked' : ''}></label>`;
  }
  if (withReminder) {
    html += `<label class="toggle"><span><span class="t-main">Erinnerung am Vorabend</span><br><span class="t-sub">um 19:00 Uhr</span></span><input type="checkbox" id="remindToggle"${me.remind_evening ? ' checked' : ''}></label>`;
  }
  if (seq !== renderSeq) return;
  box.innerHTML = `<div style="display:flex;flex-direction:column;gap:12px">${html}</div>`;

  box.querySelector('#pushToggle')?.addEventListener('change', async (ev) => {
    const el = ev.target;
    el.disabled = true;
    try {
      if (el.checked) { await enablePush(); toast('Benachrichtigungen sind an'); }
      else { await disablePush(); toast('Benachrichtigungen sind aus'); }
    } catch (e) {
      el.checked = !el.checked;
      toast(errorText(e));
    }
    el.disabled = false;
  });
  box.querySelector('#remindToggle')?.addEventListener('change', async (ev) => {
    const val = ev.target.checked;
    const { error } = await sb.from('profiles').update({ remind_evening: val }).eq('id', me.id);
    if (error) { ev.target.checked = !val; toast(errorText(error)); return; }
    me.remind_evening = val;
    toast(val ? 'Erinnerung ist an' : 'Erinnerung ist aus');
  });
}
