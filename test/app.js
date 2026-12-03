'use strict';

/* =========================================================
   Vokabeltrainer – läuft komplett auf dem Gerät (offline).
   Daten: localStorage. Texterkennung: tesseract.js (lokal).
   Lernsystem: Karteikasten (Leitner) mit 5 Fächern,
   angepasst an eingetragene Testtermine.
   ========================================================= */

// Anonymer Zähler für den ersten Start (GoatCounter). Leer = ausgeschaltet.
// Zum Einschalten die GoatCounter-Kennung eintragen, z. B. 'kleine-app-werkstatt' (→ kleine-app-werkstatt.goatcounter.com).
const COUNTER_CODE = 'kleine-app-werkstatt';
// Impressum: erst ausfüllen, wenn die App über die Familie hinaus geteilt wird. null = nicht anzeigen.
// Beispiel: { name: 'Vorname Nachname', address: 'Straße Nr., PLZ Ort', email: 'kontakt@…' }
const IMPRINT = null;

// Testversion liegt unter /test/ und hat eigene, getrennte Daten
const IS_TEST = /\/test\//.test(location.pathname);
const STORE_KEY = 'vokabeltrainer.v1' + (IS_TEST ? '.test' : '');
const APP_VERSION = '03.12.2026 g'; // bei jeder Änderung anpassen (sichtbar unter „Mein Bereich“)
if (IS_TEST) document.documentElement.classList.add('is-test');
const DAY = 24 * 60 * 60 * 1000;
const INTERVALS = [0, 1, 3, 7, 14, 30]; // Tage bis zur nächsten Abfrage je Fach (0 = neu)
const BOX_NAMES = ['Neu', 'Fach 1', 'Fach 2', 'Fach 3', 'Fach 4', 'Fach 5'];
const LANGS = {
  en: { name: 'Englisch', flag: '🇬🇧', ocr: 'eng', tts: 'en-GB' },
  fr: { name: 'Französisch', flag: '🇫🇷', ocr: 'fra', tts: 'fr-FR' },
};
const FR_ACCENTS = ['é', 'è', 'ê', 'à', 'â', 'ç', 'ù', 'û', 'ô', 'î', 'ï', 'ë', 'œ', '’'];
const AVATARS = ['🦊', '🐼', '🐸', '🦁', '🐧', '🦄', '🐶', '🐱', '🐯', '🐨', '🐙', '🦖', '🐬', '🦉', '🚀'];
const PRAISE = ['Richtig! 👍', 'Super! 🎉', 'Klasse! ⭐', 'Stark! 💪', 'Genau! ✅', 'Perfekt! 🌟', 'Toll gemacht! 🙌'];

/* ---------- Speicher ---------- */
function emptyDb() {
  return {
    version: 3,
    profile: { name: '', avatar: '🦊' },
    chapters: [],
    folders: [],
    cards: [],
    days: {},
    settings: { direction: 'auto', mode: 'type', sessionSize: 20, sound: true, autoSpeak: false, dailyGoal: 20 },
    parent: { pin: '', recipients: [] },
    lastBackup: 0,
    badges: {},
    verbs: {},
    ownVerbs: [],
    stats: { scans: 0, perfect: 0 },
  };
}
let db = load();
function migrate(d) {
  const e = emptyDb();
  const out = Object.assign(e, d);
  out.profile = Object.assign(emptyDb().profile, d.profile || {});
  out.settings = Object.assign(emptyDb().settings, d.settings || {});
  out.parent = Object.assign(emptyDb().parent, d.parent || {});
  out.stats = Object.assign(emptyDb().stats, d.stats || {});
  out.badges = d.badges || {};
  out.verbs = d.verbs || {};
  out.ownVerbs = d.ownVerbs || [];
  out.folders = Array.isArray(d.folders) ? d.folders : [];
  out.chapters.forEach((c) => { if (c.testDate === undefined) c.testDate = ''; if (c.archived === undefined) c.archived = false; });
  if ((d.version || 1) < 3 && out.settings.direction === 'mixed') out.settings.direction = 'auto';
  out.version = 3;
  return out;
}
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? migrate(JSON.parse(raw)) : emptyDb();
  } catch (e) {
    console.error(e);
    return emptyDb();
  }
}
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(db));
  } catch (e) {
    toast('Speichern fehlgeschlagen – Speicher voll?');
  }
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------- Helfer ---------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const keyToTime = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const fmtDate = (t, opts = { weekday: 'short', day: '2-digit', month: '2-digit' }) => new Date(t).toLocaleDateString('de-DE', opts);
const fmtMin = (secs) => (secs < 60 ? (secs > 0 ? 'unter 1 Min.' : '0 Min.') : `${Math.round(secs / 60)} Min.`);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const chapter = (id) => db.chapters.find((c) => c.id === id);
const folder = (id) => (id ? db.folders.find((f) => f.id === id) : null);
const byName = (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' });
const chaptersIn = (fid) => db.chapters.filter((c) => (folder(c.folderId) ? c.folderId : '') === (fid || '')).sort(byName);
// Ordner-Auswahl für Dialoge; Wert "__new" legt danach einen neuen Ordner an
function folderSelect(selected) {
  return `<label class="field" style="margin-top:14px" for="fsel">📁 Ordner</label>
    <select id="fsel"><option value="">– kein Ordner –</option>${[...db.folders].sort(byName).map((f) => `<option value="${f.id}" ${f.id === selected ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}<option value="__new">+ Neuer Ordner …</option></select>`;
}
async function folderFromSelect(val) {
  if (val !== '__new') return folder(val) ? val : '';
  const f = await folderDialog();
  return f ? f.id : '';
}
async function folderDialog(f) {
  const isNew = !f;
  const res = await dialog(`<h3>${isNew ? '📁 Neuer Ordner' : '📁 Ordner bearbeiten'}</h3>
    <label class="field" for="fname">Name</label>
    <input type="text" id="fname" value="${esc(f?.name)}" placeholder="z. B. Englisch 6. Klasse" autocomplete="off" maxlength="60">
    <div class="actions" style="justify-content:space-between">
      ${isNew ? '<span></span>' : '<button class="btn danger" value="delete">Löschen</button>'}
      <span class="row"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn primary" value="ok">${isNew ? 'Anlegen' : 'Speichern'}</button></span>
    </div>`, (form) => { if (!$('#fname', form).value.trim()) { toast('Bitte gib einen Namen ein'); return false; } });
  if (res === 'ok') {
    const name = $('#fname').value.trim();
    if (isNew) { f = { id: uid(), name, created: Date.now() }; db.folders.push(f); } else f.name = name;
    save();
    return f;
  }
  if (res === 'delete') {
    const n = db.chapters.filter((c) => c.folderId === f.id).length;
    if (!(await confirmDlg('Ordner löschen?', `Der Ordner „${f.name}“ wird gelöscht. ${n ? `Die ${plural(n, 'Kapitel', 'Kapitel')} darin bleiben erhalten und stehen danach wieder direkt auf der Startseite.` : ''}`))) return null;
    db.chapters.forEach((c) => { if (c.folderId === f.id) c.folderId = ''; });
    db.folders = db.folders.filter((x) => x !== f);
    save();
    go('home');
  }
  return null;
}
async function moveChaptersDialog(f) {
  const others = db.chapters.filter((c) => c.folderId !== f.id).sort(byName);
  if (!others.length) return toast('Alle Kapitel sind schon in diesem Ordner');
  const res = await dialog(`<h3>📂 Kapitel in „${esc(f.name)}“ verschieben</h3>
    <label class="row" style="gap:12px;font-weight:900;margin:6px 0"><input type="checkbox" id="mv-all" style="width:24px;height:24px;accent-color:var(--primary)"> Alle auswählen</label>
    <div style="max-height:46vh;overflow:auto;border-top:2px solid var(--line);padding-top:6px">${others.map((c) => `<label class="row" style="gap:12px;padding:7px 0;font-weight:700"><input type="checkbox" data-mv="${c.id}" style="width:24px;height:24px;flex:none;accent-color:var(--primary)"><span class="grow">${LANGS[c.lang].flag} ${esc(c.name)}${folder(c.folderId) ? ` <span class="muted tiny">(in ${esc(folder(c.folderId).name)})</span>` : ''}</span></label>`).join('')}</div>
    <div class="actions"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn primary" value="ok">Verschieben</button></div>`);
  if (res !== 'ok') return;
  const ids = $$('[data-mv]').filter((x) => x.checked).map((x) => x.dataset.mv);
  db.chapters.forEach((c) => { if (ids.includes(c.id)) c.folderId = f.id; });
  save();
  toast(`${plural(ids.length, 'Kapitel', 'Kapitel')} verschoben`);
  render();
}
document.addEventListener('change', (e) => {
  if (e.target.id !== 'mv-all') return;
  $$('[data-mv]').forEach((x) => (x.checked = e.target.checked));
});
const cardsOf = (chId) => db.cards.filter((c) => c.chapterId === chId);
const isProblem = (c) => c.wrong >= 2 && c.wrong >= c.right / 2 && c.box <= 3;

function dayRec(k = dayKey()) {
  const def = { right: 0, wrong: 0, secs: 0, sessions: 0, ch: {}, hard: [], sent: {}, exams: [] };
  db.days[k] = Object.assign(def, db.days[k] || {});
  return db.days[k];
}
function hasActivity(k) {
  const d = db.days[k];
  if (d && d.exams && d.exams.length) return true;
  const added = db.cards.some((c) => dayKey(c.created) === k);
  return !!(d && (d.right + d.wrong > 0)) || added;
}

/* ---------- Testtermine ---------- */
function testInfo(ch) {
  if (!ch || !ch.testDate) return null;
  const day = keyToTime(ch.testDate);
  const daysLeft = Math.round((day - startOfDay()) / DAY);
  if (daysLeft < 0) return null;
  const cs = cardsOf(ch.id);
  const readyN = cs.filter((c) => c.box >= 3).length;
  const notReady = cs.length - readyN;
  const target = daysLeft > 0 ? Math.ceil(notReady / daysLeft) : notReady;
  const today = (db.days[dayKey()] || {}).ch?.[ch.id];
  const doneToday = today ? today.r + today.w : 0;
  return { day, daysLeft, ready: cs.length ? Math.round((readyN / cs.length) * 100) : 0, target, doneToday, total: cs.length };
}
function daysLabel(n) {
  if (n === 0) return 'heute';
  if (n === 1) return 'morgen';
  return `in ${n} Tagen`;
}
// Fälligkeit unter Berücksichtigung eines Tests: spätestens am Tag davor kommt jedes Wort noch einmal dran
function effectiveDue(c) {
  const t = testInfo(chapter(c.chapterId));
  if (!t || t.daysLeft < 1) return c.due;
  const cap = t.day - DAY;
  if (c.due > cap && (c.seen || 0) < cap) return cap;
  return c.due;
}
const isDue = (c) => effectiveDue(c) <= Date.now();

/* ---------- Lernlogik (Karteikasten) ---------- */
function grade(card, correct, ctx) {
  const today = startOfDay();
  const d = dayRec();
  const chs = d.ch[card.chapterId] || (d.ch[card.chapterId] = { r: 0, w: 0 });
  if (correct) {
    if (ctx.wrongBefore) {
      card.box = 1;
      card.due = today + DAY;
    } else {
      card.right++;
      d.right++;
      chs.r++;
      if (ctx.wasDue) {
        card.box = Math.min(card.box + 1, 5);
        let days = INTERVALS[card.box];
        const t = testInfo(chapter(card.chapterId));
        if (t && t.daysLeft >= 1) days = Math.min(days, Math.max(1, Math.floor(t.daysLeft / 2)));
        card.due = today + days * DAY;
      }
    }
  } else if (!ctx.wrongBefore) {
    card.wrong++;
    d.wrong++;
    chs.w++;
    card.box = 1;
    card.due = Date.now();
    card.lastWrong = Date.now();
    if (!d.hard.includes(card.id) && d.hard.length < 60) d.hard.push(card.id);
  }
  card.seen = Date.now();
  save();
}

function newCard(chapterId, foreign, german) {
  return { id: uid(), chapterId, foreign: foreign.trim(), german: german.trim(), box: 0, due: 0, right: 0, wrong: 0, created: Date.now() };
}

/* ---------- Antwort prüfen ---------- */
const ARTICLES = /^(der|die|das|ein|eine|the|a|an|le|la|les|l'|un|une|des) ?/;
function stripAccents(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe').replace(/æ/g, 'ae'); }
function normalize(s) {
  return s.toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(sth|sb|etw|jdn|jdm|qc|qn)\.?/g, ' ')
    .replace(/[.!?¡¿"„“”«»]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function variants(answer) {
  const base = answer.split(/[,;/]|\boder\b|\bor\b/).map(normalize).filter(Boolean);
  const out = new Set(base);
  out.add(normalize(answer));
  for (const v of base) {
    out.add(v.replace(/^to /, ''));
    out.add(v.replace(ARTICLES, ''));
    out.add(v.replace(/^sich /, ''));
  }
  return [...out].filter(Boolean);
}
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
function check(input, answer) {
  const given = normalize(input);
  if (!given) return 'wrong';
  const opts = variants(answer);
  const g = [given, given.replace(/^to /, ''), given.replace(ARTICLES, ''), given.replace(/^sich /, '')];
  if (g.some((x) => opts.includes(x))) return 'right';
  const ga = g.map(stripAccents);
  if (opts.some((o) => ga.includes(stripAccents(o)))) return 'accent';
  if (opts.some((o) => o.length >= 5 && g.some((x) => lev(x, o) === 1))) return 'typo';
  return 'wrong';
}

// Antwort auf Deutsch (Fremdsprache → Deutsch): Hier zählt nur die Bedeutung, nicht die Rechtschreibung.
// Groß/klein, Umlaute (ä/ae), ß/ss und kleine Tippfehler werden toleriert.
function foldGerman(s) {
  return s.replace(/ä|ae/g, 'a').replace(/ö|oe/g, 'o').replace(/ü|ue/g, 'u').replace(/ß/g, 'ss').replace(/[^a-z0-9 ]/g, '');
}
function checkMeaning(input, answer) {
  const r = check(input, answer);
  if (r === 'right') return 'right';
  const given = normalize(input);
  if (!given) return 'wrong';
  if (r !== 'wrong') return 'spelling';
  const opts = variants(answer).map(foldGerman);
  const g = [given, given.replace(ARTICLES, ''), given.replace(/^sich /, '')].map(foldGerman);
  const allowed = (len) => (len <= 5 ? 0 : len <= 8 ? 1 : 2); // kurze Wörter: keine Tippfehler (Haus ≠ Maus)
  if (opts.some((o) => g.some((x) => x === o || lev(x, o) <= allowed(o.length)))) return 'spelling';
  // Großzügig bei der Bedeutung: Ein inhaltliches Wort aus der Lösung genügt
  // (z. B. „yourself“ = „dich/dir (selbst)“ → „du selbst“, „dir“ oder „selbst“ sind richtig).
  const words = (t) => foldGerman(t.toLowerCase().replace(/[()/;,.!?…„“"]/g, ' ')).split(/\s+/).filter((w) => w && !MEANING_FILLERS.has(w));
  const want = new Set(words(answer)), have = words(input);
  if (have.some((w) => want.has(w) || [...want].some((o) => o.length >= 6 && lev(w, o) <= allowed(o.length)))) return 'spelling';
  return 'wrong';
}
// Füllwörter, die allein nicht als „Bedeutung gewusst“ zählen (bereits umlautbereinigt, siehe foldGerman)
const MEANING_FILLERS = new Set(['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einer', 'einem', 'einen', 'eines',
  'sich', 'etw', 'etwas', 'jdn', 'jdm', 'jds', 'jemand', 'jemanden', 'jemandem', 'haben', 'sein', 'werden', 'machen',
  'zu', 'zum', 'zur', 'mit', 'von', 'vor', 'fur', 'in', 'im', 'an', 'am', 'auf', 'um', 'bei', 'nach', 'aus', 'und', 'oder',
  'nicht', 'man', 'es', 'hier', 'auch', 'z', 'b', 'bzw', 'pl', 'adj', 'fam', 'inf']);

/* ---------- UI-Helfer ---------- */
const app = $('#app');
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
function dialog(html, onSubmit) {
  const dlg = $('#dialog');
  const form = $('#dialog-form');
  form.innerHTML = html;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise((resolve) => {
    dlg.onclose = () => resolve(dlg.returnValue);
    form.onsubmit = (e) => {
      const btn = e.submitter;
      if (btn && btn.value === 'ok' && onSubmit && onSubmit(form) === false) e.preventDefault();
    };
  });
}
async function confirmDlg(title, text, okLabel = 'Löschen') {
  const r = await dialog(`<h3>${esc(title)}</h3><p class="muted">${esc(text)}</p>
    <div class="actions"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn danger" value="ok">${esc(okLabel)}</button></div>`);
  return r === 'ok';
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.seg[data-pick] button');
  if (!b) return;
  $$('button', b.parentElement).forEach((x) => x.classList.toggle('on', x === b));
});
function distBar(cards) {
  const counts = [0, 0, 0, 0, 0, 0];
  cards.forEach((c) => counts[c.box]++);
  const n = cards.length || 1;
  return `<div class="dist">${counts.map((k, i) => (k ? `<span style="width:${(k / n) * 100}%;background:var(--b${i})"></span>` : '')).join('')}</div>`;
}
function legend() {
  return `<div class="legend">${BOX_NAMES.map((n, i) => `<span><i class="box-dot" style="background:var(--b${i})"></i>${n}</span>`).join('')}</div>`;
}
function progressPct(cards) {
  if (!cards.length) return 0;
  return Math.round((cards.reduce((s, c) => s + c.box, 0) / (cards.length * 5)) * 100);
}
function streak() {
  let n = 0;
  let t = Date.now();
  const learned = (k) => db.days[k] && db.days[k].right + db.days[k].wrong > 0;
  if (!learned(dayKey(t))) t -= DAY;
  while (learned(dayKey(t))) { n++; t -= DAY; }
  return n;
}
// Aussprache über die Sprachausgabe des Geräts (offline, kostenlos).
// Zweimal kurz hintereinander auf denselben Knopf = langsam vorlesen.
let lastSpoken = { text: '', at: 0 };
function voiceFor(lang) {
  const want = LANGS[lang].tts;
  const voices = speechSynthesis.getVoices();
  return voices.find((v) => v.lang === want && v.localService) || voices.find((v) => v.lang === want)
    || voices.find((v) => v.lang.startsWith(lang)) || null;
}
let speechHintShown = false;
function speak(text, lang, forceSlow, onStatus) {
  if (!('speechSynthesis' in window) || !LANGS[lang]) {
    if (onStatus) onStatus('unsupported');
    return;
  }
  const synth = window.speechSynthesis;
  const slow = forceSlow || (lastSpoken.text === text && Date.now() - lastSpoken.at < 4000);
  lastSpoken = { text, at: slow ? 0 : Date.now() };
  // iPhone/Safari: cancel() direkt vor speak() verschluckt die Ansage manchmal –
  // daher nur abbrechen, wenn wirklich gerade etwas läuft, und kurz warten.
  const busy = synth.speaking || synth.pending;
  if (busy) synth.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[()]/g, ''));
  u.lang = LANGS[lang].tts;
  let v = null;
  try { v = voiceFor(lang); if (v) u.voice = v; } catch (e) { v = null; /* Standardstimme der Sprache nutzen */ }
  u.rate = slow ? 0.55 : 0.9;
  u.volume = 1;
  let started = false;
  u.onstart = () => { started = true; if (onStatus) onStatus('started', v); };
  u.onerror = (e) => { if (onStatus) onStatus('error:' + (e.error || 'unbekannt'), v); };
  const go = () => { synth.resume(); synth.speak(u); };
  if (busy) setTimeout(go, 80); else go();
  setTimeout(() => {
    if (started) return;
    if (onStatus) onStatus('nostart', v);
    else if (!speechHintShown) { speechHintShown = true; toast('Kein Ton? Stummschalter am iPhone aus und Lautstärke hoch 🔊'); }
  }, 2500);
}
if ('speechSynthesis' in window) {
  speechSynthesis.getVoices();
  // iPhone: Sprachausgabe beim ersten Fingertipp freischalten (sonst bleibt automatisches Vorlesen stumm)
  const unlock = () => {
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) { /* egal */ }
  };
  document.addEventListener('touchend', unlock, { once: true, passive: true });
  document.addEventListener('click', unlock, { once: true });
}

// Testknopf mit Diagnose (Mein Bereich)
function speechTest(out) {
  const voices = 'speechSynthesis' in window ? speechSynthesis.getVoices() : [];
  const en = voices.filter((v) => v.lang.startsWith('en')).length;
  const fr = voices.filter((v) => v.lang.startsWith('fr')).length;
  const lines = [`Sprachausgabe vorhanden: ${'speechSynthesis' in window ? 'ja' : 'nein'}`, `Stimmen: ${voices.length} (Englisch ${en}, Französisch ${fr})`];
  out.textContent = lines.join('\n') + '\nTeste Englisch …';
  speak('Hello! This is a test.', 'en', false, (st, v) => {
    const msg = st === 'started' ? '✅ Englisch gestartet' + (v ? ` (${v.name})` : '') : st === 'nostart' ? '❌ Englisch startet nicht' : st === 'unsupported' ? '❌ nicht unterstützt' : `❌ Fehler: ${st.slice(6)}`;
    lines.push(msg);
    out.textContent = lines.join('\n') + (st === 'started' ? '\nHörst du nichts? → Stummschalter/Lautstärke prüfen.' : '');
  });
}
const speakBtn = (attrs, small) => `<button type="button" class="speak${small ? ' sm' : ''}" ${attrs} aria-label="Aussprache anhören">🔊</button>`;
let actx;
function sound(ok) {
  if (!db.settings.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = ok ? [660, 990] : [260, 200];
    notes.forEach((f, i) => {
      const t0 = actx.currentTime + i * 0.11;
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = ok ? 'sine' : 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      o.connect(g).connect(actx.destination);
      o.start(t0);
      o.stop(t0 + 0.22);
    });
  } catch (e) { /* ohne Ton weiter */ }
}
function confetti() {
  const colors = ['#ff7a45', '#ffc93c', '#13b5a3', '#3d8bff', '#ff5c8a', '#8b5cf6'];
  for (let i = 0; i < 70; i++) {
    const c = document.createElement('div');
    c.className = 'confetti';
    c.style.left = Math.random() * 100 + 'vw';
    c.style.background = pick(colors);
    c.style.animationDuration = 1.8 + Math.random() * 1.6 + 's';
    c.style.animationDelay = Math.random() * 0.5 + 's';
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 4200);
  }
}

/* ---------- Router ---------- */
let state = { view: 'home' };
function go(view, params = {}) {
  state = Object.assign({ view }, params);
  if (view !== 'learn' && 'speechSynthesis' in window) speechSynthesis.cancel();
  render();
  window.scrollTo(0, 0);
}
function render() {
  if (!db.profile.name && state.view !== 'onboarding') state = { view: 'onboarding' };
  (views[state.view] || views.home)();
}
const views = {};

/* ---------- Erster Start ---------- */
views.onboarding = () => {
  let avatar = db.profile.avatar || '🦊';
  app.innerHTML = `
    <div class="center" style="margin-top:20px"><div style="font-size:70px">📚</div><h1>Hallo! 👋</h1>
    <p class="muted">Mit dieser App lernst du deine Vokabeln – jeden Tag ein bisschen, und sie bleiben im Kopf.</p></div>
    <div class="card steps" style="margin-bottom:14px">
      <div><span>1</span>Kapitel anlegen (z. B. „Unit 3“)</div>
      <div><span>2</span>📷 Vokabelseite im Schulbuch fotografieren</div>
      <div><span>3</span>Erkannte Wörter kurz prüfen</div>
      <div><span>4</span>🚀 Jeden Tag ein paar Minuten lernen</div>
    </div>
    <div class="card stack">
      <label class="field" for="pname">Wie heißt du?</label>
      <input type="text" id="pname" autocomplete="off" placeholder="Dein Vorname" maxlength="20">
      <label class="field">Such dir ein Tier aus:</label>
      <div class="avatars">${AVATARS.map((a) => `<button type="button" data-a="${a}" class="${a === avatar ? 'on' : ''}">${a}</button>`).join('')}</div>
      <button class="btn primary big block" id="go">Los geht's!</button>
    </div>
    <div class="center" style="margin-top:22px">
      <button class="btn ghost" id="restore">Ich habe schon eine Sicherung (neues Handy)</button>
      <input type="file" id="impfile" accept="application/json,.json" class="hidden">
    </div>`;
  $$('.avatars button').forEach((b) => (b.onclick = () => { avatar = b.dataset.a; $$('.avatars button').forEach((x) => x.classList.toggle('on', x === b)); }));
  $('#go').onclick = () => {
    const n = $('#pname').value.trim();
    if (!n) { $('#pname').focus(); return toast('Bitte gib deinen Namen ein'); }
    db.profile = { name: n, avatar };
    save();
    countFirstStart();
    go('home');
  };
  $('#restore').onclick = () => $('#impfile').click();
  $('#impfile').onchange = (e) => e.target.files[0] && importFile(e.target.files[0]);
};

/* ---------- Startseite ---------- */
function greeting() {
  const h = new Date().getHours();
  return h < 11 ? 'Guten Morgen' : h < 17 ? 'Hallo' : 'Guten Abend';
}
views.home = () => {
  const due = db.cards.filter(isDue);
  const problems = db.cards.filter(isProblem);
  const s = streak();
  const today = db.days[dayKey()] ? dayRec() : { right: 0, wrong: 0, secs: 0 };
  const loose = chaptersIn('');
  const active = loose.filter((c) => !c.archived);
  const archived = loose.filter((c) => c.archived);
  const folders = [...db.folders].sort(byName);
  const tests = db.chapters.map((c) => ({ c, t: testInfo(c) })).filter((x) => x.t).sort((a, b) => a.t.daysLeft - b.t.daysLeft);

  const tile = chapterTile;
  const banners = [];
  if (db.parent.recipients.length) {
    for (const k of [dayKey(Date.now() - DAY), dayKey()]) {
      if (!hasActivity(k)) continue;
      const rec = db.days[k] || { sent: {} };
      const open = db.parent.recipients.filter((r) => !(rec.sent || {})[r.id]);
      if (!open.length) continue;
      const isToday = k === dayKey();
      banners.push(`<div class="banner green"><span class="ico">📨</span><div class="grow">
        <div><strong>${isToday ? 'Bericht von heute' : 'Bericht von gestern'}</strong></div>
        <div class="row wrap" style="margin-top:8px">${open.map((r) => `<a class="btn wa" style="min-height:46px" href="${esc(waLink(r.number, buildReport(k)))}" target="_blank" rel="noopener" data-sent="${k}|${r.id}">An ${esc(r.name)} senden</a>`).join('')}</div></div></div>`);
    }
  }
  if (db.cards.length >= 20 && Date.now() - (db.lastBackup || 0) > 30 * DAY) {
    banners.push(`<div class="banner yellow"><span class="ico">💾</span><div class="grow"><strong>Zeit für eine Sicherung</strong><div class="small muted">Damit deine Vokabeln nie verloren gehen.</div></div><button class="btn white" id="quick-backup">Sichern</button></div>`);
  }

  app.innerHTML = `
    <div class="hello">
      <div class="avatar">${esc(db.profile.avatar)}</div>
      <div class="grow"><h1>${greeting()}, ${esc(db.profile.name)}!</h1><div class="muted small">⭐ Level ${levelInfo().level}${s ? ` · 🔥 ${plural(s, 'Tag', 'Tage')} in Folge` : ''}</div></div>
      <button class="iconbtn" id="me" aria-label="Mein Bereich">⚙️</button>
    </div>
    ${db.cards.length ? `
    <div class="hero ${due.length ? '' : 'done'}">
      ${due.length ? `<div class="num">${due.length}</div><div class="lbl">${due.length === 1 ? 'Vokabel wartet' : 'Vokabeln warten'} heute auf dich</div>`
        : `<div class="num">🎉</div><div class="lbl">Alles geschafft für heute!</div>`}
      ${goalRing()}
      <div class="chips">
        ${today.right + today.wrong ? `<span class="chip">Heute: ${today.right} ✓ · ${today.wrong} ✗</span><span class="chip">⏱️ ${fmtMin(today.secs)}</span>` : ''}
        ${problems.length ? `<span class="chip">⚠️ ${problems.length} schwierige</span>` : ''}
      </div>
      ${due.length ? `<button class="btn white big block" id="learn-due">Los geht's! 🚀</button>`
        : problems.length ? `<button class="btn white block" id="learn-problems">Schwierige Wörter üben</button>` : ''}
    </div>` : `
    <div class="card center">
      <div style="font-size:54px">📷</div>
      <p><strong>Los geht's mit deinem ersten Kapitel!</strong></p>
      <p class="muted small">Leg ein Kapitel an – danach fotografierst du einfach die Vokabelseite aus deinem Schulbuch.</p>
      <button class="btn primary big block" id="new-ch-hero">+ Erstes Kapitel anlegen</button>
      <button class="btn teal-soft block" style="margin-top:12px" id="paste-ch">📥 Kapitel aus einer Nachricht einfügen</button>
    </div>`}
    ${banners.join('')}
    ${tests.length ? `<h2>📅 Deine Tests</h2><div class="tests">${tests.map(({ c, t }) => `
      <button class="test-card ${t.daysLeft <= 2 ? 'soon' : ''}" data-ch="${c.id}">
        <div class="row spread"><span class="days">${t.daysLeft === 0 ? 'Heute!' : t.daysLeft === 1 ? 'Morgen' : `${t.daysLeft} Tage`}</span><span style="font-size:24px">${LANGS[c.lang].flag}</span></div>
        <div style="font-weight:900;margin-top:4px">${esc(c.name)}</div>
        <div class="muted tiny">${fmtDate(t.day, { weekday: 'long', day: '2-digit', month: '2-digit' })} · ${t.ready} % sicher</div>
        <div class="meter"><div style="width:${t.ready}%"></div></div>
        <div class="small" style="margin-top:8px">${t.daysLeft === 0 ? 'Viel Glück! 🍀' : t.doneToday >= t.target ? '✅ Tagesziel geschafft' : `🎯 Heute noch ${t.target - t.doneToday} üben`}</div>
      </button>`).join('')}</div>` : ''}
    ${folders.length ? `<h2>📁 Ordner</h2><div class="tiles">${folders.map(folderTile).join('')}</div>` : ''}
    ${active.length ? ['en', 'fr'].map((l) => {
      const list = active.filter((c) => c.lang === l);
      return list.length ? `<h2>${LANGS[l].flag} ${LANGS[l].name}</h2><div class="tiles">${list.map(tile).join('')}</div>` : '';
    }).join('') : ''}
    ${verbTile()}
    ${db.cards.length || db.chapters.length ? `<div class="grid2" style="margin-top:22px"><button class="btn" id="new-ch">+ Neues Kapitel</button><button class="btn teal-soft" id="paste-ch">📥 Kapitel einfügen</button></div>
    <button class="btn block" id="new-folder" style="margin-top:12px">📁 Neuer Ordner</button>` : ''}
    ${archived.length ? `<details class="archive" style="margin-top:14px"><summary>📦 Abgeschlossene Kapitel (${archived.length}) ›</summary><div class="tiles">${archived.map(tile).join('')}</div>
      <p class="muted tiny" style="margin-top:8px">Die Wörter daraus kommen trotzdem ab und zu zur Wiederholung dran.</p></details>` : ''}
  `;
  $('#me').onclick = () => go('me');
  ['#new-ch', '#new-ch-hero'].forEach((id) => { const b = $(id); if (b) b.onclick = () => chapterDialog(); });
  const nf = $('#new-folder');
  if (nf) nf.onclick = async () => { const f = await folderDialog(); if (f) go('folder', { id: f.id }); };
  $$('[data-folder]').forEach((b) => (b.onclick = () => go('folder', { id: b.dataset.folder })));
  const pc = $('#paste-ch');
  if (pc) pc.onclick = () => pasteChapterDialog('');
  $$('[data-ch]').forEach((b) => (b.onclick = () => go('chapter', { id: b.dataset.ch })));
  const ld = $('#learn-due');
  if (ld) ld.onclick = () => startSession(pickDue(db.cards), 'Fällige Vokabeln');
  const vt = $('#verbs-tile');
  if (vt) vt.onclick = () => go('verbs');
  const lp = $('#learn-problems');
  if (lp) lp.onclick = () => startSession(shuffle(problems).slice(0, db.settings.sessionSize), 'Schwierige Wörter', true);
  const qb = $('#quick-backup');
  if (qb) qb.onclick = exportData;
  bindSent();
};
function chapterTile(ch) {
  const cs = cardsOf(ch.id);
  const d = cs.filter(isDue).length;
  const t = testInfo(ch);
  return `<button class="tile ${ch.lang}" data-ch="${ch.id}">
    <span class="flag">${LANGS[ch.lang].flag}</span>
    <div class="grow"><div class="row"><span class="title grow">${esc(ch.name)}</span>${d ? `<span class="badge">${d}</span>` : ''}</div>
    <div class="muted small">${plural(cs.length, 'Vokabel', 'Vokabeln')} · ${progressPct(cs)} % gelernt${t ? ` · 📅 Test ${daysLabel(t.daysLeft)}` : ''}</div>${distBar(cs)}</div>
    <span class="chev">›</span></button>`;
}
function folderTile(f) {
  const chs = db.chapters.filter((c) => c.folderId === f.id);
  const ids = new Set(chs.map((c) => c.id));
  const cs = db.cards.filter((c) => ids.has(c.chapterId));
  const d = cs.filter(isDue).length;
  const flags = [...new Set(chs.map((c) => LANGS[c.lang].flag))].join(' ');
  return `<button class="tile folder" data-folder="${f.id}">
    <span class="flag">📁</span>
    <div class="grow"><div class="row"><span class="title grow">${esc(f.name)}</span>${d ? `<span class="badge">${d}</span>` : ''}</div>
    <div class="muted small">${flags ? flags + ' · ' : ''}${plural(chs.length, 'Kapitel', 'Kapitel')} · ${plural(cs.length, 'Vokabel', 'Vokabeln')}</div>${distBar(cs)}</div>
    <span class="chev">›</span></button>`;
}

/* ---------- Ordneransicht ---------- */
views.folder = () => {
  const f = folder(state.id);
  if (!f) return go('home');
  const chs = chaptersIn(f.id);
  const active = chs.filter((c) => !c.archived), archived = chs.filter((c) => c.archived);
  const ids = new Set(chs.map((c) => c.id));
  const cs = db.cards.filter((c) => ids.has(c.chapterId));
  const due = cs.filter(isDue);
  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="back">‹</button><h1>📁 ${esc(f.name)}</h1><button class="iconbtn" id="menu" aria-label="Ordner bearbeiten">✏️</button></div>
    ${due.length ? `<button class="btn primary big block" id="f-learn" style="margin-bottom:14px">🚀 ${due.length} fällige lernen</button>` : ''}
    ${active.length ? `<div class="tiles">${active.map(chapterTile).join('')}</div>` : `<div class="card center"><div style="font-size:46px">📂</div><p><strong>Der Ordner ist noch leer.</strong></p><p class="muted small">Verschiebe vorhandene Kapitel hierher oder leg ein neues an.</p></div>`}
    <button class="btn block" id="f-move" style="margin-top:22px">📂 Kapitel hierher verschieben</button>
    <button class="btn block" id="f-merge" style="margin-top:10px">🔗 Kapitel zusammenlegen</button>
    <div class="grid2" style="margin-top:12px"><button class="btn" id="f-new">+ Neues Kapitel</button><button class="btn teal-soft" id="f-paste">📥 Kapitel einfügen</button></div>
    ${archived.length ? `<details class="archive" style="margin-top:14px"><summary>📦 Abgeschlossene Kapitel (${archived.length}) ›</summary><div class="tiles">${archived.map(chapterTile).join('')}</div></details>` : ''}`;
  $('#back').onclick = () => go('home');
  $('#menu').onclick = async () => { await folderDialog(f); if (folder(f.id)) render(); };
  $$('[data-ch]').forEach((b) => (b.onclick = () => go('chapter', { id: b.dataset.ch })));
  $('#f-move').onclick = () => moveChaptersDialog(f);
  $('#f-merge').onclick = () => mergeChaptersDialog(null, chaptersIn(f.id));
  $('#f-new').onclick = () => chapterDialog(null, f.id);
  $('#f-paste').onclick = () => pasteChapterDialog(f.id);
  const fl = $('#f-learn');
  if (fl) fl.onclick = () => startSession(pickDue(cs), f.name);
};

function bindSent() {
  $$('[data-sent]').forEach((a) => a.addEventListener('click', () => {
    const [k, rid] = a.dataset.sent.split('|');
    const d = dayRec(k);
    d.sent[rid] = Date.now();
    save();
    setTimeout(render, 800);
  }));
}

/* ---------- Kapitel anlegen / bearbeiten ---------- */
async function chapterDialog(ch, presetFolder = '') {
  const isNew = !ch;
  const lang = ch ? ch.lang : (db.chapters.length ? db.chapters[db.chapters.length - 1].lang : 'en');
  const r = dialog(`<h3>${isNew ? 'Neues Kapitel' : 'Kapitel bearbeiten'}</h3>
    ${isNew ? `<label class="field">Sprache</label>
    <div class="seg" data-pick id="langseg">${Object.entries(LANGS).map(([k, v]) => `<button type="button" data-l="${k}" class="${k === lang ? 'on' : ''}">${v.flag} ${v.name}</button>`).join('')}</div>` : ''}
    <label class="field" style="margin-top:14px" for="chname">Name</label>
    <input type="text" id="chname" value="${esc(ch?.name)}" placeholder="z. B. Unit 3 oder Unité 2" autocomplete="off" maxlength="60">
    <label class="field" style="margin-top:14px" for="chtest">📅 Vokabeltest am (freiwillig)</label>
    <input type="date" id="chtest" value="${esc(ch?.testDate)}" min="${dayKey()}">
    ${ch?.testDate ? `<button type="button" class="btn ghost" id="cleartest" style="min-height:40px;padding:0 4px">Testtermin entfernen</button>` : ''}
    ${db.folders.length || !isNew ? folderSelect(ch ? ch.folderId : presetFolder) : ''}
    ${!isNew ? `<label class="row" style="margin-top:16px;gap:12px;font-weight:800"><input type="checkbox" id="charch" ${ch.archived ? 'checked' : ''} style="width:24px;height:24px;accent-color:var(--primary)"> Kapitel ist abgeschlossen (ins Archiv)</label>
    <button type="button" class="btn teal-soft block" id="chshare" style="margin-top:14px">📄 Kapitel als Datei teilen</button>
    <button class="btn block" value="merge" style="margin-top:10px">🔗 Mit anderen Kapiteln zusammenlegen</button>` : ''}
    <div class="actions" style="justify-content:space-between">
      ${isNew ? '<span></span>' : '<button class="btn danger" value="delete">Löschen</button>'}
      <span class="row"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn primary" value="ok">${isNew ? 'Anlegen' : 'Speichern'}</button></span>
    </div>`,
  (form) => { if (!$('#chname', form).value.trim()) { toast('Bitte gib einen Namen ein'); return false; } });
  const ct = $('#cleartest');
  if (ct) ct.onclick = () => { $('#chtest').value = ''; ct.remove(); };
  const sh = $('#chshare');
  if (sh) sh.onclick = () => shareChapter(ch);
  const res = await r;
  if (res === 'ok') {
    const name = $('#chname').value.trim();
    const testDate = $('#chtest').value || '';
    const fsel = $('#fsel') ? $('#fsel').value : presetFolder;
    if (isNew) {
      const nc = { id: uid(), name, lang: $('#langseg .on').dataset.l, testDate, archived: false, created: Date.now(), folderId: await folderFromSelect(fsel) };
      db.chapters.push(nc);
      save();
      go('chapter', { id: nc.id });
    } else {
      ch.name = name;
      ch.testDate = testDate;
      ch.archived = $('#charch').checked;
      ch.folderId = await folderFromSelect(fsel);
      save();
      render();
    }
  } else if (res === 'merge') {
    mergeChaptersDialog(ch);
  } else if (res === 'delete') {
    const n = cardsOf(ch.id).length;
    if (await confirmDlg('Kapitel wirklich löschen?', `„${ch.name}“ und ${plural(n, 'Vokabel', 'Vokabeln')} werden für immer gelöscht. Tipp: Statt löschen kannst du das Kapitel auch als „abgeschlossen“ markieren.`)) {
      db.cards = db.cards.filter((c) => c.chapterId !== ch.id);
      db.chapters = db.chapters.filter((c) => c.id !== ch.id);
      save();
      go('home');
    }
  }
}

/* ---------- Kapitelansicht ---------- */
views.chapter = () => {
  const ch = chapter(state.id);
  if (!ch) return go('home');
  const cs = cardsOf(ch.id);
  const due = cs.filter(isDue);
  const probs = cs.filter(isProblem);
  const L = LANGS[ch.lang];
  const t = testInfo(ch);
  const sorted = [...cs].sort((a, b) => a.box - b.box || b.wrong - a.wrong || a.created - b.created);
  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="back">‹</button><h1>${L.flag} ${esc(ch.name)}</h1><button class="iconbtn" id="menu" aria-label="Kapitel bearbeiten">✏️</button></div>
    ${t ? `<div class="banner purple" style="margin-top:0;margin-bottom:14px"><span class="ico">📅</span><div class="grow">
        <strong>Test ${daysLabel(t.daysLeft)}</strong> <span class="muted small">(${fmtDate(t.day, { weekday: 'long', day: '2-digit', month: '2-digit' })})</span>
        <div class="meter"><div style="width:${t.ready}%"></div></div>
        <div class="small" style="margin-top:6px">${t.ready} % der Wörter sitzen sicher · ${t.daysLeft === 0 ? 'Viel Glück! 🍀' : t.doneToday >= t.target ? '✅ Tagesziel geschafft!' : `🎯 Ziel heute: ${t.target} Wörter (${t.doneToday} geschafft)`}</div>
      </div></div>` : `<button class="btn purple-soft block" id="settest" style="margin-bottom:14px">📅 Testtermin eintragen</button>`}
    ${!cs.length ? `
    <div class="card center">
      <div style="font-size:50px">📷</div>
      <h3 style="margin:4px 0 6px">Vokabeln aus dem Buch holen</h3>
      <p class="muted small">Fotografiere die Vokabelseite zu diesem Kapitel. Die App liest die Wörter, du prüfst sie kurz – fertig.</p>
      ${`<div class="tips"><div>📖 Buch flach hinlegen</div><div>☀️ Helles Licht, kein Schatten</div><div>📐 Gerade von oben fotografieren</div><div>🔍 Nah ran – nur die Vokabeln</div></div>`}
      <button class="btn teal big block" id="scan">📷 Vokabelseite fotografieren</button>
      <p class="muted small" style="margin:16px 0 8px">oder von Hand:</p>
      <div class="grid2"><button class="btn" id="add">✍️ Eintippen</button><button class="btn" id="paste">📋 Einfügen</button></div>
    </div>
    <input type="file" id="file" accept="image/*" class="hidden">` : `
    <div class="card">
      <div class="row spread"><strong>${plural(cs.length, 'Vokabel', 'Vokabeln')}</strong><span class="muted">${progressPct(cs)} % gelernt</span></div>
      ${distBar(cs)}${legend()}
      <div class="stack" style="margin-top:16px">
        <button class="btn primary big block" id="l-due" ${due.length ? '' : 'disabled'}>${due.length ? `${due.length} fällige lernen 🚀` : 'Gerade nichts fällig ✓'}</button>
        <div class="grid2">
          <button class="btn teal-soft" id="l-all" ${cs.length ? '' : 'disabled'}>Alle üben</button>
          <button class="btn" id="l-prob" ${probs.length ? '' : 'disabled'}>Schwierige${probs.length ? ` (${probs.length})` : ''}</button>
        </div>
      </div>
    </div>
    <div class="card" style="margin-top:14px">
      <div class="row spread"><strong>🎓 Prüfung</strong>${lastExam(ch) ? `<span class="muted small">Zuletzt: ${lastExam(ch)}</span>` : ''}</div>
      <p class="muted small" style="margin:6px 0 12px">Teste dich wie in der Schule – ohne Hilfe, die Auswertung kommt am Ende. Ändert nichts an deinem Karteikasten.</p>
      <div class="grid2">
        <button class="btn purple-soft" id="ex-test" ${cs.length >= 3 ? '' : 'disabled'}>✍️ Vokabeltest</button>
        <button class="btn purple-soft" id="ex-cloze" ${clozeCards(cs).length >= 3 ? '' : 'disabled'}>📝 Lückentext${clozeCards(cs).length ? ` (${clozeCards(cs).length})` : ''}</button>
      </div>
      ${clozeCards(cs).length < 3 ? `<p class="muted tiny" style="margin:10px 0 0">Für den Lückentext braucht es Beispielsätze. Stehen im Buch Beispielsätze neben den Vokabeln, übernimmt die App sie beim Fotografieren automatisch. Du kannst sie auch bei jeder Vokabel selbst eintragen (Vokabel antippen).</p>` : ''}
    </div>
    <button class="btn teal-soft block" id="ch-send" style="margin-top:14px">📤 Kapitel senden (z. B. per WhatsApp)</button>
    <h2>Weitere Vokabeln hinzufügen</h2>
    <div class="stack">
      <button class="btn teal big block" id="scan">📷 Nächste Seite fotografieren</button>
      <div class="grid2"><button class="btn" id="add">✍️ Eintippen</button><button class="btn" id="paste">📋 Einfügen</button></div>
    </div>
    <input type="file" id="file" accept="image/*" class="hidden">
    <h2>Alle Vokabeln</h2>
    ${cs.length > 8 ? `<input type="search" id="filter" placeholder="🔍 Suchen …" style="margin-bottom:12px">` : ''}
    <div class="list" id="vlist">${sorted.length ? sorted.map((c) => `
      <div class="vocab" data-card="${c.id}" data-q="${esc((c.foreign + ' ' + c.german).toLowerCase())}">
        <i class="box-dot" style="background:var(--b${c.box})" title="${BOX_NAMES[c.box]}"></i>
        <div class="grow"><div class="f">${esc(c.foreign)}</div><div class="g">${esc(c.german)}</div></div>
        ${isProblem(c) ? '<span title="Schwieriges Wort">⚠️</span>' : ''}
        ${speakBtn(`data-say="${c.id}"`, true)}
      </div>`).join('') : ''}</div>`}
  `;
  $('#back').onclick = () => (folder(ch.folderId) ? go('folder', { id: ch.folderId }) : go('home'));
  $('#menu').onclick = () => chapterDialog(ch);
  const st = $('#settest');
  if (st) st.onclick = () => chapterDialog(ch);
  if (cs.length) {
    $('#l-due').onclick = () => startSession(pickDue(cs), ch.name);
    $('#l-all').onclick = () => startSession(shuffle(cs), ch.name, true);
    $('#l-prob').onclick = () => startSession(shuffle(probs), `${ch.name} – Schwierige`, true);
    $('#ex-test').onclick = () => startExam(ch, 'test');
    $('#ch-send').onclick = () => sendChapter(ch);
    $('#ex-cloze').onclick = () => startExam(ch, 'cloze');
  }
  $('#scan').onclick = () => $('#file').click();
  $('#file').onchange = (e) => { const f = e.target.files[0]; if (f) go('crop', { id: ch.id, file: f }); };
  $('#add').onclick = () => editCard(ch);
  $('#paste').onclick = () => go('paste', { id: ch.id });
  $$('[data-card]').forEach((el) => (el.onclick = (e) => {
    const card = db.cards.find((c) => c.id === el.dataset.card);
    if (e.target.closest('[data-say]')) return speak(card.foreign, ch.lang);
    editCard(ch, card);
  }));
  const f = $('#filter');
  if (f) f.oninput = () => { const q = f.value.toLowerCase().trim(); $$('#vlist .vocab').forEach((el) => el.classList.toggle('hidden', q && !el.dataset.q.includes(q))); };
};

async function editCard(ch, card) {
  const L = LANGS[ch.lang];
  const isNew = !card;
  const r = await dialog(`<h3>${isNew ? 'Neue Vokabel' : 'Vokabel bearbeiten'}</h3>
    <label class="field" for="vf">${L.flag} ${L.name}</label>
    <div class="growwrap" data-value="${esc(card?.foreign)}"><textarea rows="1" id="vf" class="wrapfield" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next">${esc(card?.foreign)}</textarea></div>
    <label class="field" style="margin-top:12px" for="vg">🇩🇪 Deutsch</label>
    <div class="growwrap" data-value="${esc(card?.german)}"><textarea rows="1" id="vg" class="wrapfield" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">${esc(card?.german)}</textarea></div>
    <p class="muted tiny" style="margin-top:8px">Mehrere richtige Antworten mit Komma trennen, z. B. „groß, riesig“.</p>
    <details ${card?.example ? 'open' : ''} style="margin-top:6px"><summary class="small" style="font-weight:800;cursor:pointer;color:var(--purple)">📝 Beispielsatz für den Lückentext (freiwillig)</summary>
      <input type="text" id="vex" value="${esc(card?.example)}" placeholder="z. B. Can I [borrow] your pen?" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" style="margin-top:8px">
      <p class="muted tiny" style="margin-top:6px">Das Lückenwort in [eckige Klammern] setzen. Fehlen die Klammern, sucht die App das Wort selbst.</p>
      <input type="text" id="vexde" value="${esc(card?.exampleDe)}" placeholder="Übersetzung (freiwillig): Kann ich deinen Stift ausleihen?" autocomplete="off" style="margin-top:4px">
    </details>
    ${card ? `<p class="muted tiny">${BOX_NAMES[card.box]} · ${card.right}× gewusst · ${card.wrong}× nicht gewusst</p>` : ''}
    <div class="actions" style="justify-content:space-between">
      ${isNew ? '<span></span>' : '<button class="btn danger" value="delete">Löschen</button>'}
      <span class="row"><button class="btn ghost" value="cancel">${isNew ? 'Fertig' : 'Abbrechen'}</button><button class="btn primary" value="ok">${isNew ? 'Speichern' : 'Speichern'}</button></span>
    </div>`,
  (form) => { if (!$('#vf', form).value.trim() || !$('#vg', form).value.trim()) { toast('Bitte beide Felder ausfüllen'); return false; } });
  if (r === 'ok') {
    const f = $('#vf').value, g = $('#vg').value;
    const ex = $('#vex').value.trim(), exDe = $('#vexde').value.trim();
    if (isNew) { const nc = newCard(ch.id, f, g); if (ex) { nc.example = ex; nc.exampleDe = exDe; } db.cards.push(nc); toast('Gespeichert ✓ – nächste Vokabel'); }
    else { card.foreign = f.trim(); card.german = g.trim(); card.example = ex; card.exampleDe = exDe; }
    save();
    render();
    if (isNew) editCard(ch);
  } else if (r === 'delete') {
    if (!(await confirmDlg('Vokabel löschen?', `„${card.foreign}“ wird gelöscht.`))) return;
    db.cards = db.cards.filter((c) => c !== card);
    save();
    render();
  }
}

/* ---------- Text einfügen ---------- */
const IPA_CHARS = /[ɪəʊɒˈːæʃʒθðŋɔɜʌɑɛœ̃ɥʁ]/;
function isPhonetic(t) { return IPA_CHARS.test(t) || /^[[/{]/.test(t.trim()) || /[\]}]\s*$/.test(t.trim()); }
function splitText(line) {
  const l = line.replace(/\s+$/, '');
  const m = l.match(/^(.*?)\s*\[[^\]]{1,40}\]\s*(.+)$/);
  if (m && m[1].trim()) return [m[1], m[2]];
  const parts = l.split(/\t|\s+[-–—=:]\s+|\s*;\s*|\s{2,}/).map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return [parts[0], parts.slice(1).join(', ')];
  return [l.trim(), ''];
}
function cleanSide(s) {
  let t = s.replace(/\[[^\]]*\]?/g, ' ').replace(/[|_©®™•■□►▪~]/g, ' ');
  t = t.split(/\s+/).filter((w) => !IPA_CHARS.test(w) && !/\]$/.test(w)).join(' ');
  if ((t.match(/\(/g) || []).length !== (t.match(/\)/g) || []).length) t = t.replace(/[()]/g, '');
  return t.replace(/^[^\p{L}\p{N}(¿¡'’]+/u, '').replace(/[^\p{L}\p{N})!?.'’]+$/u, '').replace(/\s+/g, ' ').trim();
}

views.paste = () => {
  const ch = chapter(state.id);
  if (!ch) return go('home');
  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="back">‹</button><h1>Text einfügen</h1></div>
    <div class="card stack">
      <p class="small">Eine Vokabel pro Zeile, mit Bindestrich getrennt:</p>
      <div class="report">dog - Hund\nla maison - das Haus</div>
      <p class="muted small"><strong>📱 Tipp:</strong> In der Fotos-App lange auf den Text im Foto drücken → „Alles auswählen“ → „Kopieren“ und hier einfügen.</p>
      <textarea id="txt" placeholder="Hier einfügen …" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea>
      <button class="btn primary big block" id="go">Weiter</button>
    </div>`;
  $('#back').onclick = () => go('chapter', { id: ch.id });
  $('#go').onclick = () => {
    const rows = $('#txt').value.split(/\n/).map((l) => l.trim()).filter(Boolean).map(splitText).map(([a, b]) => [cleanSide(a), cleanSide(b)]);
    if (!rows.length) return toast('Bitte zuerst Text einfügen');
    go('review', { id: ch.id, rows });
  };
};

/* ---------- Foto scannen (Texterkennung) ---------- */
let ocrWorker = null, ocrLangs = '', ocrProgress = null;
async function getWorker(langs) {
  const key = langs.join('+');
  if (ocrWorker && ocrLangs === key) return ocrWorker;
  if (ocrWorker) { await ocrWorker.terminate(); ocrWorker = null; }
  const abs = (p) => new URL(p, location.href).href;
  ocrWorker = await Tesseract.createWorker(langs, 1, {
    workerPath: abs('vendor/tesseract/worker.min.js'),
    corePath: abs('vendor/tesseract/core'),
    langPath: abs('vendor/tesseract/lang'),
    workerBlobURL: false,
    logger: (m) => ocrProgress && ocrProgress(m),
  });
  ocrLangs = key;
  return ocrWorker;
}

// Ausschnitt (Anteile 0–1) in Pixel umrechnen; ohne Ausschnitt = ganzes Bild
function cropRect(img, crop) {
  const W = img.naturalWidth, H = img.naturalHeight;
  if (!crop) return { sx: 0, sy: 0, sw: W, sh: H };
  return { sx: Math.round(crop.x * W), sy: Math.round(crop.y * H), sw: Math.max(1, Math.round(crop.w * W)), sh: Math.max(1, Math.round(crop.h * H)) };
}
async function prepareImage(file, crop) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const { sx, sy, sw, sh } = cropRect(img, crop);
    const max = 2200;
    const scale = Math.min(2, max / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.round(sw * scale);
    c.height = Math.round(sh * scale);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height);
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      // dunkelster Farbkanal: farbige Linien (orange) und farbige Schrift heben sich so deutlich vom Papier ab
      let g = Math.min(p[i], p[i + 1], p[i + 2]);
      g = Math.max(0, Math.min(255, (g - 128) * 1.35 + 128));
      p[i] = p[i + 1] = p[i + 2] = g;
    }
    ctx.putImageData(d, 0, 0);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function linesFromResult(data) {
  const lines = [];
  for (const b of data.blocks || []) for (const par of b.paragraphs || []) for (const ln of par.lines || []) {
    const words = (ln.words || []).filter((w) => w.text && w.text.trim());
    if (words.length) lines.push({ words, conf: ln.confidence });
  }
  if (!lines.length && data.text) return data.text.split('\n').filter((t) => t.trim()).map((t) => ({ text: t }));
  return lines;
}

// Spalten im Buch anhand großer Lücken zwischen Wörtern erkennen
function columnsOf(words) {
  const heights = words.map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
  const h0 = heights[Math.floor(heights.length / 2)] || 20;
  const cols = [[words[0]]];
  for (let i = 1; i < words.length; i++) {
    if (words[i].bbox.x0 - words[i - 1].bbox.x1 > h0 * 1.2) cols.push([]);
    cols[cols.length - 1].push(words[i]);
  }
  return cols.map((c) => ({ x: c[0].bbox.x0, text: c.map((w) => w.text).join(' ') }));
}

function splitOcrLine(line) {
  if (line.text) return splitText(line.text);
  const words = line.words;
  const text = words.map((w) => w.text).join(' ');
  if (words.length >= 2) {
    const colText = columnsOf(words).map((c) => c.text);
    const cols = colText;
    if (cols.length >= 3) return [colText[0], colText[colText.length - 1], colText.slice(1, -1).join(' ')];
    if (cols.length === 2 && !isPhonetic(colText[1])) return [colText[0], colText[1]];
  }
  const m = text.match(/^(.*?)\s*[[{(][^\]})]{1,40}[\]})]\s*(.+)$/);
  if (m && m[1].trim() && /[[{]/.test(text)) return [m[1], m[2]];
  const parts = text.split(/\s+[-–—=:]\s+|\s*;\s*/).filter((s) => s.trim());
  if (parts.length >= 2) return [parts[0], parts.slice(1).join(', ')];
  return [text, ''];
}

// Erkannte Zeilen in Vokabel-Zeilen umwandeln. Bricht ein Eintrag im Buch in die
// nächste Zeile um (z. B. „der Nachbar, die / Nachbarin“), wird der Rest an die
// passende Spalte der Zeile davor angehängt.
// Buchstaben, die es in der Sprache nicht gibt (z. B. „môgen“ im Deutschen) → wahrscheinlich Lesefehler
const LETTERS = { de: 'a-zäöüß', en: 'a-z', fr: 'a-zàâæçéèêëîïôœùûüÿ' };
function oddLetters(text, lang) {
  if (!text) return false;
  const allowed = new RegExp(`^[${LETTERS[lang] || 'a-z'}]$`);
  return [...text.toLowerCase()].some((ch) => /\p{L}/u.test(ch) && !allowed.test(ch));
}

/* ---------- Tabellen-Erkennung (Schulbuch-Vokabelseiten mit Linien) ----------
   Fotos von Buchseiten sind oft schräg oder gewölbt. Statt Tesseract-Zeilen zu nutzen,
   werden die Tabellenlinien gesucht: Ihr Verlauf zeigt, welche Wörter in dieselbe Zeile gehören.
   Danach werden die Linien aus dem Bild entfernt, damit sie nicht als Text gelesen werden. */
function analyzeTable(canvas) {
  const W = canvas.width, H = canvas.height;
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, W, H);
  const px = img.data;
  const N = W * H;
  const g = new Uint8Array(N);
  for (let i = 0; i < N; i++) g[i] = px[i * 4];
  // Dunkle Pixel relativ zum örtlichen Hintergrund (ungleichmäßiges Licht)
  const IW = W + 1;
  const I = new Float64Array(IW * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) { row += g[y * W + x]; I[(y + 1) * IW + x + 1] = I[y * IW + x + 1] + row; }
  }
  const R = Math.max(12, Math.round(W / 90));
  const D = new Uint8Array(N);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - R), y1 = Math.min(H, y + R + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R + 1);
      const sum = I[y1 * IW + x1] - I[y0 * IW + x1] - I[y1 * IW + x0] + I[y0 * IW + x0];
      const mean = sum / ((y1 - y0) * (x1 - x0));
      D[y * W + x] = g[y * W + x] < mean - 18 ? 1 : 0;
    }
  }
  // Linien-Kandidaten: lange waagerechte dunkle Strecken (± 1 Pixel für schräge Linien)
  const L = Math.max(40, Math.round(W * 0.03));
  const M = new Uint8Array(N);
  const pref = new Int32Array(W + 1);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      pref[x + 1] = pref[x] + (D[i] | D[i - W] | D[i + W]);
    }
    const need = Math.floor(0.92 * L);
    let mark = -1;
    for (let x = 0; x + L <= W; x++) {
      if (pref[x + L] - pref[x] >= need) mark = x + L;
      if (x < mark) M[y * W + x] = 1;
    }
  }
  // Zusammenhängende Linien suchen (verkleinertes Raster), nur breite behalten
  const s = 4, GW = Math.ceil(W / s), GH = Math.ceil(H / s);
  const G = new Uint8Array(GW * GH);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (M[y * W + x]) G[((y / s) | 0) * GW + ((x / s) | 0)] = 1;
  const lab = new Int32Array(GW * GH);
  const comps = [];
  for (let start = 0; start < GW * GH; start++) {
    if (!G[start] || lab[start]) continue;
    const id = comps.length + 1, stack = [start], cells = [];
    lab[start] = id;
    let minx = Infinity, maxx = -1, miny = Infinity, maxy = -1;
    while (stack.length) {
      const c = stack.pop(), cx = c % GW, cy = (c / GW) | 0;
      cells.push(c);
      if (cx < minx) minx = cx; if (cx > maxx) maxx = cx; if (cy < miny) miny = cy; if (cy > maxy) maxy = cy;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const n = ny * GW + nx;
        if (G[n] && !lab[n]) { lab[n] = id; stack.push(n); }
      }
    }
    comps.push({ cells, minx, maxx, miny, maxy });
  }
  const BIN = 8; // Rasterzellen je Stützstelle
  const nb = Math.ceil(GW / BIN);
  let lines = comps.filter((c) => (c.maxx - c.minx) * s >= 0.15 * W && (c.maxy - c.miny) * s < 0.08 * H).map((c) => {
    const ys = Array.from({ length: nb }, () => []);
    for (const cell of c.cells) ys[Math.floor((cell % GW) / BIN)].push(((cell / GW) | 0) * s + s / 2);
    const med = ys.map((a) => (a.length ? a.sort((p, q) => p - q)[a.length >> 1] : null));
    const known = med.map((v, i) => [i, v]).filter(([, v]) => v !== null);
    const yAt = med.map((v, i) => {
      if (v !== null) return v;
      const left = [...known].reverse().find(([k]) => k < i), right = known.find(([k]) => k > i);
      if (left && right) return left[1] + ((right[1] - left[1]) * (i - left[0])) / (right[0] - left[0]);
      return (left || right)[1];
    });
    return { yAt, mean: yAt.reduce((a, b) => a + b, 0) / yAt.length, x0: c.minx * s, x1: (c.maxx + 1) * s };
  }).sort((a, b) => a.mean - b.mean);
  // Doppelt erfasste Linien zusammenfassen
  lines = lines.filter((l, i) => i === 0 || Math.abs(l.mean - lines[i - 1].mean) > H * 0.006);
  const lineY = (l, x) => l.yAt.at(Math.min(nb - 1, Math.max(0, Math.floor(x / (s * BIN)))));

  // Linien entfernen (dort, wo kein Buchstabe die Linie senkrecht kreuzt) → sauberes Schwarz-Weiß-Bild
  const off = Math.max(4, Math.round(W / 400));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let near = 0;
    for (let d = -3; d <= 3 && !near; d++) { const yy = y + d; if (yy >= 0 && yy < H && M[yy * W + x]) near = 1; }
    if (near) {
      const up = y - off >= 0 && D[i - off * W], dn = y + off < H && D[i + off * W];
      if (!(up && dn)) D[i] = 0;
    }
  }

  // Spalten: Lücken in der senkrechten Projektion
  const prof = new Float64Array(W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) prof[x] += D[y * W + x];
  const k = Math.max(15, Math.round(W / 85));
  const sm = new Float64Array(W);
  let acc = 0;
  for (let x = 0; x < W; x++) { acc += prof[x]; if (x >= k) acc -= prof[x - k]; sm[x - (k >> 1) < 0 ? 0 : x - (k >> 1)] = acc / k; }
  // Spaltengrenzen nur innerhalb der Tabelle suchen (Ränder außerhalb der Linien zählen nicht)
  const xs0 = lines.map((l) => l.x0).sort((a, b) => a - b), xs1 = lines.map((l) => l.x1).sort((a, b) => a - b);
  const tx0 = lines.length ? xs0[xs0.length >> 1] : 0, tx1 = lines.length ? xs1[xs1.length >> 1] : W;
  const span = Math.max(1, tx1 - tx0);
  const cands = [];
  const win = Math.round(W * 0.02), reach = Math.round(span * 0.2);
  for (let x = Math.round(tx0 + span * 0.08); x < tx1 - span * 0.08; x++) {
    let isMin = true;
    for (let d = -win; d <= win && isMin; d++) { const xx = x + d; if (xx >= 0 && xx < W && sm[xx] < sm[x]) isMin = false; }
    if (!isMin) continue;
    let pl = 0, pr = 0;
    for (let xx = Math.max(0, x - reach); xx < x; xx++) pl = Math.max(pl, sm[xx]);
    for (let xx = x + 1; xx < Math.min(W, x + reach); xx++) pr = Math.max(pr, sm[xx]);
    const depth = sm[x] / Math.max(1e-6, Math.min(pl, pr));
    if (depth < 0.35) cands.push({ x, depth });
  }
  const cuts = [];
  for (const c of cands.sort((a, b) => a.depth - b.depth)) {
    if (cuts.length < 3 && cuts.every((x) => Math.abs(x - c.x) > span * 0.12)) cuts.push(c.x);
  }
  cuts.sort((a, b) => a - b);
  if (lines.length >= 3 && cuts.length) {
    const fill = () => {
      const edgesX = [Math.max(0, tx0), ...cuts, Math.min(W, tx1)];
      return edgesX.slice(0, -1).map((xa, k) => {
        const xb = edgesX[k + 1], m = Math.round((xb - xa) * 0.08);
        let filled = 0, bands = 0;
        for (let li = 0; li < lines.length - 1; li++) {
          const ya = Math.round(lines[li].mean + 4), yb = Math.round(lines[li + 1].mean - 4);
          if (yb - ya < 6) continue;
          bands++;
          let ink = 0;
          for (let y = ya; y < yb; y += 2) for (let x = xa + m; x < xb - m; x += 2) ink += D[y * W + x];
          if (ink > ((yb - ya) * (xb - xa - 2 * m)) / 4 * 0.004) filled++;
        }
        return bands ? filled / bands : 1;
      });
    };
    for (let guard = 0; guard < 3 && cuts.length; guard++) {
      const f = fill(), mx = Math.max(...f);
      const k = f.findIndex((v, i) => i >= 1 && v < mx * 0.4);
      if (k < 1) break;
      cuts.splice(k - 1, 1); // Grenze links der Scheinspalte entfernen
    }
  }
  // Beleuchtung ausgleichen (Schatten auf der Seite): Helligkeit relativ zur Umgebung
  const gn = new Uint8Array(N);
  const Rf = R * 3;
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - Rf), y1 = Math.min(H, y + Rf + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - Rf), x1 = Math.min(W, x + Rf + 1);
      const mean = (I[y1 * IW + x1] - I[y0 * IW + x1] - I[y1 * IW + x0] + I[y0 * IW + x0]) / ((y1 - y0) * (x1 - x0));
      gn[y * W + x] = Math.min(255, Math.round((g[y * W + x] * 235) / Math.max(40, mean)));
    }
  }
  // Entzerren: jede gefundene Linie wird waagerecht gezogen (gleicht Schräglage und Wölbung aus)
  let straight = null, targets = null;
  if (lines.length >= 3) {
    targets = lines.map((l) => l.mean);
    const out = new Uint8ClampedArray(N * 4);
    const nL = lines.length;
    for (let x = 0; x < W; x++) {
      const ys = lines.map((l) => lineY(l, x));
      let k = 0;
      for (let y = 0; y < H; y++) {
        while (k < nL - 1 && y > targets[k + 1]) k++;
        let sy;
        if (y <= targets[0]) sy = y + (ys[0] - targets[0]);
        else if (y >= targets[nL - 1]) sy = y + (ys[nL - 1] - targets[nL - 1]);
        else {
          const t = (y - targets[k]) / (targets[k + 1] - targets[k]);
          sy = ys[k] + t * (ys[k + 1] - ys[k]);
        }
        const yi = Math.min(H - 1, Math.max(0, Math.round(sy)));
        const v = gn[yi * W + x], o = (y * W + x) * 4;
        out[o] = out[o + 1] = out[o + 2] = v; out[o + 3] = 255;
      }
    }
    straight = document.createElement('canvas');
    straight.width = W; straight.height = H;
    straight.getContext('2d').putImageData(new ImageData(out, W, H), 0, 0);
  }
  return { straight, targets, lines, lineY, cuts, W, H };
}

// Bereich der eigentlichen Vokabeltabelle (Anteile 0–1): die längste Folge gleichmäßig verteilter Linien
function tableRegion(tbl) {
  const ls = tbl.lines;
  if (ls.length < 4) return null;
  const gaps = ls.slice(1).map((l, i) => l.mean - ls[i].mean).sort((a, b) => a - b);
  const med = gaps[gaps.length >> 1];
  let best = [0, 0], start = 0;
  for (let i = 1; i <= ls.length; i++) {
    if (i === ls.length || ls[i].mean - ls[i - 1].mean > med * 4.2) { // höhere Abstände = Bildzeilen, z. B. ein Eimer
      if (i - 1 - start > best[1] - best[0]) best = [start, i - 1];
      start = i;
    }
  }
  const grp = ls.slice(best[0], best[1] + 1);
  if (grp.length < 5) return null;
  const y0 = Math.max(0, grp[0].mean - med * 0.6), y1 = Math.min(tbl.H, grp[grp.length - 1].mean + med * 0.6);
  const x0 = Math.max(0, Math.min(...grp.map((l) => l.x0)) - tbl.W * 0.02), x1 = Math.min(tbl.W, Math.max(...grp.map((l) => l.x1)) + tbl.W * 0.02);
  const reg = { x0: x0 / tbl.W, y0: y0 / tbl.H, w: (x1 - x0) / tbl.W, h: (y1 - y0) / tbl.H };
  return reg.w * reg.h < 0.9 ? reg : null; // nur zuschneiden, wenn es wirklich kleiner wird
}

// Alle Tabellen einer Seite (Anteile 0–1): Folgen gleichmäßig verteilter Linien, getrennt durch Kästen/Bilder
function tableGroups(tbl) {
  const ls = tbl.lines;
  if (ls.length < 3) return [];
  const gaps = ls.slice(1).map((l, i) => l.mean - ls[i].mean).sort((a, b) => a - b);
  const med = gaps[gaps.length >> 1];
  const groups = [];
  let cur = [ls[0]];
  for (let i = 1; i < ls.length; i++) {
    if (ls[i].mean - ls[i - 1].mean > med * 4.2) { groups.push(cur); cur = []; }
    cur.push(ls[i]);
  }
  groups.push(cur);
  const maxLen = Math.max(...ls.map((l) => l.x1 - l.x0));
  return groups
    .filter((g) => g.length >= 3 && g.some((l) => l.x1 - l.x0 > maxLen * 0.6))
    .map((g) => {
      const y0 = Math.max(0, g[0].mean - med * 1.1), y1 = Math.min(tbl.H, g[g.length - 1].mean + med * 1.1);
      const x0 = Math.max(0, Math.min(...g.map((l) => l.x0)) - tbl.W * 0.02), x1 = Math.min(tbl.W, Math.max(...g.map((l) => l.x1)) + tbl.W * 0.02);
      return { x0: x0 / tbl.W, y0: y0 / tbl.H, w: (x1 - x0) / tbl.W, h: (y1 - y0) / tbl.H };
    });
}

// Wörter der Texterkennung in Tabellenzeilen und -spalten einsortieren
function tableRows(data, tbl) {
  const words = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) {
    if (!w.text || !w.text.trim()) continue;
    const t = w.text.trim();
    const dots = /^(\.{2,}|…)$/.test(t); // „the … the“, „je … desto“
    const hasLetter = /\p{L}/u.test(t), twoLetters = /\p{L}{2}/u.test(t);
    const okConf = w.confidence >= 35 || (w.confidence >= 15 && /\p{L}{4}/u.test(t));
    // Unsichere Kurz-Schnipsel (z. B. „SE“, „ee“ von Linienresten) weglassen
    const crumb = (/^[A-ZÄÖÜ]{1,3}[.,;:]?$/.test(t) && w.confidence < 75) || (/^[a-zäöü]{1,2}[.,;:]?$/.test(t) && w.confidence < 55);
    const keep = dots || (hasLetter && (twoLetters || w.confidence >= 80) && okConf && !crumb);
    if (!keep) continue; // Linienreste, Bildrauschen
    words.push(w);
  }
  if (!words.length || tbl.lines.length < 3 || !tbl.cuts.length) return null;
  const src = tbl.straight;
  if (src) {
    const SW = src.width, SH = src.height, pd = src.getContext('2d').getImageData(0, 0, SW, SH).data;
    for (const w of words) {
      let d = 0, n = 0;
      const xa = Math.max(0, w.bbox.x0), xb = Math.min(SW, w.bbox.x1), ya = Math.max(0, w.bbox.y0), yb = Math.min(SH, w.bbox.y1);
      for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) { n++; if (pd[(y * SW + x) * 4] < 140) d++; }
      w.ink = n ? d / n : 0;
    }
  }
  const cells = new Map();
  for (const w of words) {
    const cx = (w.bbox.x0 + w.bbox.x1) / 2, cy = (w.bbox.y0 + w.bbox.y1) / 2;
    const row = tbl.targets ? tbl.targets.filter((t) => t < cy).length : tbl.lines.filter((l) => tbl.lineY(l, cx) < cy).length;
    const col = tbl.cuts.filter((c) => c < w.bbox.x0 + (w.bbox.x1 - w.bbox.x0) * 0.3).length;
    const key = row * 10 + col;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(w);
  }
  const cellText = (ws, asTokens) => {
    if (!ws) return asTokens ? [] : '';
    const h = ws.reduce((a, w) => a + (w.bbox.y1 - w.bbox.y0), 0) / ws.length;
    const sorted = [...ws].sort((a, b) => a.bbox.y0 - b.bbox.y0);
    const lines = [];
    for (const w of sorted) {
      const ln = lines.find((l) => Math.min(l.y1, w.bbox.y1) - Math.max(l.y0, w.bbox.y0) > 0.4 * Math.min(l.y1 - l.y0, w.bbox.y1 - w.bbox.y0));
      if (ln) { ln.ws.push(w); ln.y0 = Math.min(ln.y0, w.bbox.y0); ln.y1 = Math.max(ln.y1, w.bbox.y1); }
      else lines.push({ y0: w.bbox.y0, y1: w.bbox.y1, ws: [w] });
    }
    const ordered = lines.sort((a, b) => a.y0 - b.y0).flatMap((l) => l.ws.sort((a, b) => a.bbox.x0 - b.bbox.x0));
    return asTokens ? ordered : ordered.map((w) => w.text).join(' ');
  };
  const nCols = tbl.cuts.length + 1;
  const rowsRaw = [];
  for (let r = 0; r <= tbl.lines.length; r++) {
    const cols = [];
    let lowConf = [];
    for (let c = 0; c < nCols; c++) {
      const ws = cells.get(r * 10 + c);
      cols.push(c === 0 ? headword(cellText(ws, true)) : cellText(ws));
      if (ws) lowConf.push(...ws.filter((w) => w.confidence < 80).map((w) => cleanSide(w.text).toLowerCase()).filter((t) => t.length >= 2));
    }
    if (cols.some((t) => t.trim())) rowsRaw.push({ cols, low: lowConf });
  }
  // Welche Spalte ist Deutsch? Die mit den kürzesten Einträgen (Beispielsätze sind lang).
  let gCol = 1;
  if (nCols >= 3) {
    const avg = (c) => { const t = rowsRaw.map((r) => r.cols[c]).filter(Boolean); return t.reduce((a, x) => a + x.split(/\s+/).length, 0) / (t.length || 1); };
    let best = Infinity;
    for (let c = 1; c < nCols; c++) { const a = avg(c); if (a < best) { best = a; gCol = c; } }
  }
  return rowsRaw.map((r) => {
    const fRaw = r.cols[0];
    const mid = r.cols.filter((_, i) => i !== 0 && i !== gCol).join(' ');
    const f = cleanSide(fRaw), gg = cleanSide(r.cols[gCol] || '');
    return [f, gg, exampleFrom(mid, fRaw), { f: isUnsure(f, r.low), g: isUnsure(gg, r.low) }];
  }).filter(([a, b]) => (a + b).replace(/[^\p{L}]/gu, '').length >= 2);
}

// Stichwort aus der ersten Spalte: Lautschrift dahinter abschneiden.
// Erkennbar an Klammer/Strich/Apostroph am Anfang, Lautschrift-Zeichen – oder daran, dass das Wort
// deutlich weniger „Tinte“ hat als das fett gedruckte Stichwort davor.
function headword(tokens) {
  if (tokens.length > 1) {
    // Einzeilige Einträge strikt von links nach rechts (kleine Zeichen wie „…“ liegen sonst falsch)
    const hs = tokens.map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
    const top = Math.min(...tokens.map((w) => w.bbox.y0)), bottom = Math.max(...tokens.map((w) => w.bbox.y1));
    if (bottom - top < hs[hs.length >> 1] * 1.8) tokens = [...tokens].sort((a, b) => a.bbox.x0 - b.bbox.x0);
  }
  const keep = [];
  let maxInk = 0;
  for (const w of tokens) {
    const t = w.text;
    const ipaStart = /^[[({|'‘‚`´ˈ]/.test(t) || /[ːˈəɪʊɒæʃʒθðŋɔʌɜ:]/.test(t) || /[\]|)]$/.test(t);
    const isDots = /^(\.{2,}|…)$/.test(t);
    const thin = !isDots && keep.length && typeof w.ink === 'number' && maxInk > 0 && w.ink < maxInk * 0.62;
    if (keep.length && (ipaStart || thin)) break;
    if (!keep.length && /^\d+$/.test(t)) continue; // Zeilennummer am Rand
    keep.push(t);
    if (typeof w.ink === 'number' && !isDots) maxInk = Math.max(maxInk, w.ink);
  }
  return stripIpa(keep.join(' '));
}

// Lautschrift hinter dem Wort abschneiden: „to catch, caught [kætʃ; kɔ:t]“ → „to catch, caught“
function stripIpa(t) {
  let s = (t || '').replace(/^\s*\d+\s+/, '');
  const cut = s.search(/[[|{\]]/);
  if (cut > 0) s = s.slice(0, cut);
  return s.split(/\s+/).filter((w) => !/^['ˈ`´]/.test(w) && !/[ːˈ]/.test(w)).join(' ');
}

// Wörter, bei denen die Texterkennung unsicher war (Konfidenz < 80 %)
function lowWords(l) {
  return (l.words || []).filter((w) => typeof w.confidence === 'number' && w.confidence < 80)
    .map((w) => cleanSide(w.text).toLowerCase()).filter((t) => t.length >= 2);
}
function isUnsure(text, low) {
  if (!text) return false;
  const t = text.toLowerCase();
  return /[0-9|@#{}<>~^\\]/.test(text) || (low || []).some((w) => t.includes(w));
}

function buildRows(lines) {
  const out = [];
  for (const l of lines) {
    // Lautschrift-Spalten (z. B. „[ˈklɑːsruːm]“ unter dem Wort) zählen nicht als Inhalt
    const cols = l.words ? columnsOf(l.words).filter((c) => !isPhonetic(c.text)) : null;
    if (cols && !cols.length) continue;
    const prev = out[out.length - 1];
    if (prev && prev.colX && cols && cols[0].x > prev.colX[0] + (prev.colX[1] - prev.colX[0]) * 0.5) {
      for (const c of cols) {
        let best = 0, bd = Infinity;
        prev.colX.forEach((x, i) => { const d = Math.abs(x - c.x); if (d < bd) { bd = d; best = i; } });
        if (best === prev.colX.length - 1) prev.g = `${prev.g} ${c.text}`;
        else if (best > 0) prev.mid = `${prev.mid} ${c.text}`.trim();
      }
      prev.low.push(...lowWords(l));
      continue;
    }
    const [f, g, mid] = splitOcrLine(l);
    out.push({ f, g, mid: mid || '', colX: cols && cols.length >= 2 ? cols.map((c) => c.x) : null, low: lowWords(l) });
  }
  return out
    .map((r) => {
      const f = cleanSide(r.f), g = cleanSide(r.g);
      return [f, g, exampleFrom(r.mid, r.f), { f: isUnsure(f, r.low), g: isUnsure(g, r.low) }];
    })
    .filter(([a, b]) => (a + b).replace(/[^\p{L}]/gu, '').length >= 2);
}

// Überschriften, Seitenzahlen o. Ä. nicht vorab anhaken
function looksLikeJunk(f, g) {
  if (!f || !g) return true;
  if (/^[A-ZÄÖÜ\s.,]{1,4}$/.test(g.trim())) return true; // nur ein Kürzel in Großbuchstaben → Rauschen
  if (/\b(hundred|thousand)\b/i.test(f) && f.split(/\s+/).length >= 3) return true; // Seitenzahl in Worten
  if (/^[\d\s.,:;·\-–]+$/.test(g) || /^[\d\s.,:;·\-–]+$/.test(f)) return true;
  if (/^(unit|unité|station|volet|lesson|leçon|chapter|chapitre|module|part|teil|seite|page|words|vocabulaire|wortschatz|vokabeln)\b/i.test(f)) return true;
  if (f.split(/\s+/).length > 6 || g.split(/\s+/).length > 8) return true;
  return false;
}

// Eine Tabelle (bereits begradigt analysiert) lesen: Spalten einzeln, Lücken nachlesen, Wörter zuordnen
async function readTableRows(canvas, tbl, worker, isCancelled) {
  // Jede Spalte einzeln lesen (einfacheres Layout für die Texterkennung), Wörter danach per Linien zuordnen
  const words = [];
  const edges = [0, ...tbl.cuts, canvas.width];
  await worker.setParameters({ tessedit_pageseg_mode: '4' });
  try {
    for (let c = 0; c < edges.length - 1; c++) {
      const x0 = Math.max(0, edges[c] - 12), x1 = Math.min(canvas.width, edges[c + 1] + 12);
      const strip = document.createElement('canvas');
      strip.width = x1 - x0; strip.height = canvas.height;
      strip.getContext('2d').drawImage(tbl.straight || canvas, x0, 0, strip.width, strip.height, 0, 0, strip.width, strip.height);
      const s0 = $('#pstatus');
      if (s0) s0.textContent = `Spalte ${c + 1} von ${edges.length - 1} wird gelesen …`;
      const { data } = await worker.recognize(strip, {}, { blocks: true });
      if (isCancelled()) return null;
      for (const b of data.blocks || []) for (const pg of b.paragraphs || []) for (const ln of pg.lines || []) for (const w of ln.words || []) {
        words.push({ ...w, bbox: { x0: w.bbox.x0 + x0, x1: w.bbox.x1 + x0, y0: w.bbox.y0, y1: w.bbox.y1 } });
      }
    }
  } finally {
    await worker.setParameters({ tessedit_pageseg_mode: '6' }); // Standard von tesseract.js
  }
  // Zweiter Durchgang: leere Zellen in Zeilen, in denen sonst etwas steht, einzeln und vergrößert lesen
  if (tbl.targets) {
    const T = tbl.targets, nC = edges.length - 1;
    const rowOf = (w) => T.filter((t) => t < (w.bbox.y0 + w.bbox.y1) / 2).length;
    const colOf = (w) => tbl.cuts.filter((c) => c < w.bbox.x0 + (w.bbox.x1 - w.bbox.x0) * 0.3).length;
    const filled = new Set();
    for (const w of words) if (w.confidence >= 35 && /\p{L}{2}/u.test(w.text)) filled.add(rowOf(w) * 10 + colOf(w));
    const rowsWithText = [...new Set([...filled].map((k) => Math.floor(k / 10)))].filter((r) => r >= 1 && r < T.length);
    const todo = [];
    for (const r of rowsWithText) for (let c = 0; c < nC; c++) if (!filled.has(r * 10 + c)) todo.push([r, c]);
    const s2 = $('#pstatus');
    if (s2 && todo.length) s2.textContent = 'Lücken werden nachgelesen …';
    for (const [r, c] of todo.slice(0, 20)) {
      const y0 = Math.max(0, Math.floor(T[r - 1] - 4)), y1 = Math.min(canvas.height, Math.ceil(T[r] + 4));
      const x0 = Math.max(0, edges[c] - 8), x1 = Math.min(canvas.width, edges[c + 1] + 8);
      if (y1 - y0 < 12 || x1 - x0 < 12) continue;
      const z = 2, cell = document.createElement('canvas');
      cell.width = (x1 - x0) * z; cell.height = (y1 - y0) * z;
      const cctx = cell.getContext('2d');
      cctx.imageSmoothingQuality = 'high';
      cctx.drawImage(tbl.straight, x0, y0, x1 - x0, y1 - y0, 0, 0, cell.width, cell.height);
      const { data } = await worker.recognize(cell, {}, { blocks: true });
      if (isCancelled()) return null;
      for (const b of data.blocks || []) for (const pg of b.paragraphs || []) for (const ln of pg.lines || []) for (const w of ln.words || []) {
        const bb = { x0: x0 + w.bbox.x0 / z, x1: x0 + w.bbox.x1 / z, y0: y0 + w.bbox.y0 / z, y1: y0 + w.bbox.y1 / z };
        const cy = (bb.y0 + bb.y1) / 2;
        if (cy <= T[r - 1] || cy >= T[r]) continue; // nur Wörter, die wirklich in dieser Zeile liegen
        words.push({ ...w, bbox: bb });
      }
    }
  }
  return tableRows({ blocks: [{ paragraphs: [{ lines: [{ words }] }] }] }, tbl) || [];
}

// Mehrzeilige Anzeige langer Einträge ohne Höhenmessung (auch iPhone/Safari): Die Hülle .growwrap trägt den Text
// unsichtbar ein zweites Mal (CSS ::after) und gibt so die Höhe vor. Enter springt ins nächste Feld statt umzubrechen.
document.addEventListener('input', (e) => {
  const t = e.target;
  if (!t.classList || !t.classList.contains('wrapfield')) return;
  if (/\n/.test(t.value)) t.value = t.value.replace(/\s*\n+\s*/g, ' '); // Vokabeln bleiben einzeilig, Umbruch nur optisch
  if (t.parentElement) t.parentElement.dataset.value = t.value;
}, true);
document.addEventListener('keydown', (e) => {
  const t = e.target;
  if (e.key !== 'Enter' || !t.classList || !t.classList.contains('wrapfield')) return;
  e.preventDefault();
  const all = $$('textarea.wrapfield'), i = all.indexOf(t);
  if (all[i + 1]) all[i + 1].focus(); else t.blur();
});

/* ---------- Fotoprüfung ---------- */
// Grenzwerte aus Tests mit echten Buchfotos: Schärfe < 200 (Laplace-Varianz, 1000 px) → deutlich weniger erkannt;
// Helligkeit < 80 oder Kontrast < 18 → zu dunkel; Linien-Schräge > 5 % oder Verzerrung (Spreizung) > 8 % → zu schief.
async function photoIssues(file, crop, tbl) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const { sx, sy, sw, sh } = cropRect(img, crop);
    const issues = [];
    if (Math.max(sw, sh) < 900) issues.push('small');
    const sc = Math.min(1, 1000 / Math.max(sw, sh));
    const k = document.createElement('canvas');
    k.width = Math.max(1, Math.round(sw * sc)); k.height = Math.max(1, Math.round(sh * sc));
    k.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, k.width, k.height);
    const W = k.width, H = k.height, d = k.getContext('2d').getImageData(0, 0, W, H).data;
    const v = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) v[i] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    let s1 = 0, s2 = 0, b1 = 0, b2 = 0, n = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, lap = 4 * v[i] - v[i - 1] - v[i + 1] - v[i - W] - v[i + W];
      s1 += lap; s2 += lap * lap; b1 += v[i]; b2 += v[i] * v[i]; n++;
    }
    const sharp = s2 / n - (s1 / n) ** 2, mean = b1 / n, contrast = Math.sqrt(Math.max(0, b2 / n - mean * mean));
    const dark = mean < 80 || contrast < 18;
    if (dark) issues.push('dark');
    else if (sharp < 200) issues.push('blur'); // bei Dunkelheit sinkt die gemessene Schärfe ohnehin – dann nur „zu dunkel“
    if (tbl && tbl.lines) {
      const slopes = tbl.lines.filter((l) => l.x1 - l.x0 > tbl.W * 0.5).map((l) => (l.yAt.at(-1) - l.yAt[0]) / tbl.W);
      if (slopes.length >= 3) {
        const maxS = Math.max(...slopes.map(Math.abs)), spread = Math.max(...slopes) - Math.min(...slopes);
        if (maxS > 0.05 || spread > 0.08) issues.push('skew');
      }
    }
    return issues;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const PHOTO_TIPS_TEXT = {
  blur: ['📷 Das Foto ist unscharf oder verwackelt.', 'Handy ruhig halten und kurz warten, bis das Bild scharf ist. Tippe zum Scharfstellen auf die Seite.'],
  dark: ['🌙 Das Foto ist zu dunkel.', 'Mehr Licht – zum Beispiel ans Fenster oder unter eine Lampe. Nicht im eigenen Schatten fotografieren.'],
  skew: ['📐 Die Seite ist zu schief fotografiert.', 'Handy genau parallel über die Seite halten, nicht schräg. Buch flach drücken und nur eine Seite aufs Foto.'],
  small: ['🔍 Das Foto ist zu klein.', 'Näher rangehen, sodass die Vokabeln das ganze Bild füllen.'],
};
function showPhotoWarning(ch, issues) {
  const st = state;
  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="back">‹</button><h1>Foto prüfen</h1></div>
    <div class="card">
      <div class="center" style="font-size:46px">⚠️</div>
      <h3 class="center" style="margin:6px 0 14px">Mit diesem Foto klappt das Lesen wahrscheinlich nicht gut</h3>
      ${issues.map((k) => `<div class="banner yellow" style="margin-top:10px"><div class="grow small"><strong>${PHOTO_TIPS_TEXT[k][0]}</strong><div>${PHOTO_TIPS_TEXT[k][1]}</div></div></div>`).join('')}
      <button class="btn primary big block" id="newphoto" style="margin-top:18px">📷 Neues Foto</button>
      <button class="btn ghost block" id="anyway" style="margin-top:8px">Trotzdem lesen</button>
      <input type="file" id="pfile" accept="image/*" class="hidden">
    </div>`;
  $('#back').onclick = () => (st.prevRows ? go('review', { id: ch.id, rows: st.prevRows, pages: st.prevPages }) : go('chapter', { id: ch.id }));
  $('#newphoto').onclick = () => $('#pfile').click();
  $('#pfile').onchange = (e) => { const f = e.target.files[0]; if (f) go('crop', { id: ch.id, file: f, prevRows: st.prevRows, prevPages: st.prevPages }); };
  $('#anyway').onclick = () => { const { view, ...rest } = st; go('scan', { ...rest, force: true }); };
}

/* ---------- Foto zuschneiden ---------- */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
views.crop = () => {
  const ch = chapter(state.id);
  if (!ch) return go('home');
  const { file, prevRows, prevPages } = state;
  const url = URL.createObjectURL(file);
  let rc = { x: 0.04, y: 0.04, w: 0.92, h: 0.92 };
  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="back">‹</button><h1>Bereich wählen</h1></div>
    <p class="small muted">Zieh die Ecken so, dass <strong>nur die Vokabeln</strong> im Rahmen sind. Überschriften und Ränder weglassen.</p>
    <div class="cropbox" id="cropbox"><img src="${url}" alt="Dein Foto" draggable="false">
      <div class="cropsel" id="sel"><span class="h tl" data-h="tl"></span><span class="h tr" data-h="tr"></span><span class="h bl" data-h="bl"></span><span class="h br" data-h="br"></span></div></div>
    <div class="grid2" style="margin-top:16px"><button class="btn" id="whole">Ganzes Foto</button><button class="btn primary" id="usecrop">Ausschnitt lesen ›</button></div>`;
  const box = $('#cropbox'), sel = $('#sel');
  const draw = () => { sel.style.left = rc.x * 100 + '%'; sel.style.top = rc.y * 100 + '%'; sel.style.width = rc.w * 100 + '%'; sel.style.height = rc.h * 100 + '%'; };
  draw();
  let drag = null;
  box.addEventListener('pointerdown', (e) => {
    const h = e.target.dataset.h || (e.target === sel ? 'move' : null);
    if (!h) return;
    e.preventDefault();
    const b = box.getBoundingClientRect();
    drag = { h, sx: e.clientX, sy: e.clientY, o: { ...rc }, bw: b.width, bh: b.height };
    box.setPointerCapture(e.pointerId);
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = (e.clientX - drag.sx) / drag.bw, dy = (e.clientY - drag.sy) / drag.bh, o = drag.o, min = 0.08;
    let { x, y, w, h } = o;
    if (drag.h === 'move') { x = clamp(o.x + dx, 0, 1 - o.w); y = clamp(o.y + dy, 0, 1 - o.h); }
    else {
      if (drag.h.includes('l')) { x = clamp(o.x + dx, 0, o.x + o.w - min); w = o.w + (o.x - x); }
      if (drag.h.includes('r')) { w = clamp(o.w + dx, min, 1 - o.x); }
      if (drag.h.includes('t')) { y = clamp(o.y + dy, 0, o.y + o.h - min); h = o.h + (o.y - y); }
      if (drag.h.includes('b')) { h = clamp(o.h + dy, min, 1 - o.y); }
    }
    rc = { x, y, w, h };
    draw();
  });
  const end = () => { drag = null; };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  const leave = (to) => { URL.revokeObjectURL(url); to(); };
  $('#back').onclick = () => leave(() => (prevRows ? go('review', { id: ch.id, rows: prevRows, pages: prevPages }) : go('chapter', { id: ch.id })));
  $('#whole').onclick = () => leave(() => go('scan', { id: ch.id, file, prevRows, prevPages, crop: null }));
  $('#usecrop').onclick = () => leave(() => go('scan', { id: ch.id, file, prevRows, prevPages, crop: rc }));
};

views.scan = async () => {
  const ch = chapter(state.id);
  if (!ch) return go('home');
  const { file, prevRows, prevPages, crop } = state;
  const preview = URL.createObjectURL(file);
  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="back">‹</button><h1>Foto wird gelesen …</h1></div>
    <div class="card stack center">
      <img class="thumb" src="${preview}" alt="Ausgewähltes Foto">
      <div style="font-size:44px">🔍</div>
      <div class="bar"><div id="pbar"></div></div>
      <p class="small" id="pstatus">Bild wird vorbereitet …</p>
      <p class="muted tiny">Beim allerersten Mal dauert es etwas länger.</p>
    </div>`;
  let cancelled = false;
  $('#back').onclick = () => { cancelled = true; prevRows ? go('review', { id: ch.id, rows: prevRows, pages: prevPages }) : go('chapter', { id: ch.id }); };
  const STATUS = {
    'loading tesseract core': 'Texterkennung wird geladen …',
    'initializing tesseract': 'Texterkennung startet …',
    'loading language traineddata': 'Sprachen werden geladen …',
    'initializing api': 'Texterkennung startet …',
    'recognizing text': 'Wörter werden gelesen …',
  };
  ocrProgress = (m) => {
    if (cancelled) return;
    const s = $('#pstatus'), b = $('#pbar');
    if (s && STATUS[m.status]) s.textContent = STATUS[m.status];
    if (b && typeof m.progress === 'number') b.style.width = (m.status === 'recognizing text' ? 30 + m.progress * 70 : m.progress * 30) + '%';
  };
  try {
    const pageBlob = await compressPhoto(file, crop).catch(() => null);
    const fullCanvas = await prepareImage(file, crop);
    // Seiten mit Tabellenlinien: alle Tabellen der Seite finden und jede einzeln in voller Auflösung lesen
    let groups = [], tFull = null;
    try { tFull = analyzeTable(fullCanvas); groups = tFull ? tableGroups(tFull) : []; } catch (e) { console.warn(e); }
    // Fotoprüfung: bei unscharfen, dunklen oder sehr schiefen Fotos lieber neu fotografieren
    if (!state.force) {
      const issues = await photoIssues(file, crop, tFull).catch(() => []);
      if (cancelled) return;
      if (issues.length) { URL.revokeObjectURL(preview); return showPhotoWarning(ch, issues); }
    }
    const worker = await getWorker([LANGS[ch.lang].ocr, 'deu']);
    let rows = null;
    if (groups.length) {
      rows = [];
      const c0 = crop || { x: 0, y: 0, w: 1, h: 1 };
      for (let gi = 0; gi < groups.length; gi++) {
        const reg = groups[gi];
        const st = $('#pstatus');
        if (st) st.textContent = `Tabelle ${gi + 1} von ${groups.length} wird gelesen …`;
        const zoomed = await prepareImage(file, { x: c0.x + reg.x0 * c0.w, y: c0.y + reg.y0 * c0.h, w: reg.w * c0.w, h: reg.h * c0.h });
        let t2 = null;
        try { t2 = analyzeTable(zoomed); } catch (e) { console.warn(e); }
        if (!t2 || t2.lines.length < 2 || !t2.cuts.length) continue;
        const r = await readTableRows(zoomed, t2, worker, () => cancelled);
        if (r === null) return;
        rows.push(...r);
      }
    }
    // Zum Vergleich immer auch klassisch lesen; genommen wird das Ergebnis mit mehr vollständigen Vokabeln
    const complete = (rs) => (rs || []).filter((r) => r[0] && r[1] && !looksLikeJunk(r[0], r[1])).length;
    const s1 = $('#pstatus');
    if (s1 && groups.length) s1.textContent = 'Gegenprobe …';
    const { data } = await worker.recognize(fullCanvas, {}, { text: true, blocks: true });
    if (cancelled) return;
    const plainRows = buildRows(linesFromResult(data).filter((l) => l.text || l.conf > 35));
    if (!rows || complete(plainRows) > complete(rows)) rows = plainRows;
    URL.revokeObjectURL(preview);
    if (!rows.length) {
      toast('Keine Wörter gefunden – probier es mit mehr Licht nochmal');
      return prevRows ? go('review', { id: ch.id, rows: prevRows, pages: prevPages }) : go('chapter', { id: ch.id });
    }
    const withText = rows.filter(([a, b]) => (a || b) && !looksLikeJunk(a || 'x', b || 'x')).length;
    const completeN = rows.filter(([a, b]) => a && b && !looksLikeJunk(a, b)).length;
    const weak = withText >= 5 && completeN / withText < 0.6;
    go('review', { id: ch.id, rows: [...(prevRows || []), ...rows], pages: [...(prevPages || []), ...(pageBlob ? [pageBlob] : [])], weak });
  } catch (e) {
    console.error(e);
    if (cancelled) return;
    toast('Das hat nicht geklappt – bitte nochmal versuchen');
    go('chapter', { id: ch.id });
  } finally {
    ocrProgress = null;
  }
};

/* ---------- Erkannte Vokabeln prüfen ---------- */
views.review = () => {
  const ch = chapter(state.id);
  if (!ch) return go('home');
  const L = LANGS[ch.lang];
  const rows = state.rows.map((r) => (Array.isArray(r) ? { f: r[0], g: r[1], ex: r[2] || '', on: !looksLikeJunk(r[0], r[1]), uf: !!(r[3] && r[3].f) || oddLetters(r[0], ch.lang), ug: !!(r[3] && r[3].g) || oddLetters(r[1], 'de') } : r));
  const pages = state.pages || [];
  const pageUrls = pages.map((b) => URL.createObjectURL(b));
  const count = () => rows.filter((r) => r.on && r.f.trim() && r.g.trim()).length;
  const asArrays = () => rows.map((r) => ({ ...r }));
  const draw = () => {
    app.innerHTML = `
      <div class="topbar"><button class="iconbtn" id="back">‹</button><h1>Stimmt alles?</h1></div>
      ${state.weak ? `<div class="banner" style="margin-top:0;margin-bottom:10px;background:var(--bad-soft)"><span class="ico">📷</span><div class="grow small"><strong>Viele Zeilen wurden nicht richtig erkannt.</strong> Am besten nochmal fotografieren: Handy gerade über die Seite halten, Buch flach, gutes Licht.
        <div style="margin-top:8px"><button class="btn primary" id="rephoto" style="min-height:44px">📷 Neues Foto</button></div></div></div>
        <input type="file" id="refile" accept="image/*" class="hidden">` : ''}
      <div class="banner yellow" style="margin-top:0;margin-bottom:14px"><span class="ico">🧐</span><div class="small">Vergleiche mit deinem Foto und verbessere Fehler (z. B. fehlende ä, ö, ü). <strong>Gelbe Felder</strong> genau ansehen – dort war die Erkennung unsicher. Nur Zeilen mit Haken werden gespeichert.</div></div>
      ${pageUrls.length ? `<div class="pagestrip">${pageUrls.map((u, i) => `<img src="${u}" alt="Foto ${i + 1}" data-big="${i}">`).join('')}<span class="muted tiny">Foto antippen = groß. Es wird nach dem Speichern gelöscht.</span></div>` : ''}
      <div class="row tiny muted" style="margin:0 4px 8px 46px;font-weight:800"><span class="grow">oben: ${L.flag} ${L.name} · unten: 🇩🇪 Deutsch</span></div>
      <div id="rows">${rows.map((r, i) => `<div class="revrow ${r.on ? '' : 'off'}" data-i="${i}">
          <input type="checkbox" ${r.on ? 'checked' : ''} aria-label="Übernehmen">
          <div class="inputs">
            <div class="growwrap" data-value="${esc(r.f)}"><textarea rows="1" data-k="f" class="wrapfield ${r.on && r.uf ? 'unsure' : ''}" placeholder="${L.flag} ${L.name}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next">${esc(r.f)}</textarea></div>
            <div class="growwrap" data-value="${esc(r.g)}"><textarea rows="1" data-k="g" class="wrapfield ${r.on && r.ug ? 'unsure' : ''}" placeholder="🇩🇪 Deutsch" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next">${esc(r.g)}</textarea></div>
            ${r.ex ? `<div class="tiny muted">📝 Beispielsatz: ${esc(r.ex)} <button type="button" class="linkbtn" data-noex>entfernen</button></div>` : ''}
          </div>
          <button class="del" data-del aria-label="Zeile entfernen">✕</button>
        </div>`).join('')}</div>
      <div class="grid3" style="margin-top:14px">
        <button class="btn" id="addrow">+ Zeile</button>
        <button class="btn" id="swap">⇅ Tauschen</button>
        <button class="btn teal-soft" id="more">📷 + Foto</button>
      </div>
      <input type="file" id="file" accept="image/*" class="hidden">
      <div class="sticky-bottom"><button class="btn primary big block" id="save">${count()} Vokabeln speichern</button></div>`;
    $('#back').onclick = async () => { if (await confirmDlg('Abbrechen?', 'Die erkannten Wörter werden nicht gespeichert.', 'Ja, abbrechen')) { pageUrls.forEach((u) => URL.revokeObjectURL(u)); go('chapter', { id: ch.id }); } };
    $('#swap').onclick = () => { rows.forEach((r) => ([r.f, r.g] = [r.g, r.f])); draw(); };
    $('#addrow').onclick = () => { rows.push({ f: '', g: '', on: true }); draw(); $$('.revrow').pop().querySelector('[data-k]').focus(); };
    $('#more').onclick = () => $('#file').click();
    if ($('#rephoto')) {
      $('#rephoto').onclick = () => $('#refile').click();
      $('#refile').onchange = (e) => { const f = e.target.files[0]; if (f) { pageUrls.forEach((u) => URL.revokeObjectURL(u)); go('crop', { id: ch.id, file: f }); } };
    }
    $('#file').onchange = (e) => { const f = e.target.files[0]; if (f) go('crop', { id: ch.id, file: f, prevRows: asArrays(), prevPages: pages }); };
    $$('[data-big]').forEach((im) => (im.onclick = () => showImage(pageUrls[+im.dataset.big])));
    $$('.revrow').forEach((el) => {
      const r = rows[+el.dataset.i];
      const cb = el.querySelector('input[type=checkbox]');
      cb.onchange = () => { r.on = cb.checked; el.classList.toggle('off', !r.on); upd(); };
      el.querySelectorAll('[data-k]').forEach((inp) => (inp.oninput = () => {
        if (/\n/.test(inp.value)) inp.value = inp.value.replace(/\s*\n+\s*/g, ' '); // Vokabeln bleiben einzeilig, Umbruch nur optisch
        r[inp.dataset.k] = inp.value;
        r['u' + inp.dataset.k] = false;
        inp.classList.remove('unsure');
        if (r.f.trim() && r.g.trim() && !r.on) { r.on = true; el.classList.remove('off'); cb.checked = true; }
        upd();
      }));
      el.querySelector('[data-del]').onclick = () => { rows.splice(+el.dataset.i, 1); draw(); };
      const nx = el.querySelector('[data-noex]');
      if (nx) nx.onclick = () => { r.ex = ''; draw(); };
    });
    $('#save').onclick = () => {
      const ok = rows.filter((r) => r.on && r.f.trim() && r.g.trim());
      if (!ok.length) return toast('Keine vollständige Zeile mit Haken');
      const existing = new Set(cardsOf(ch.id).map((c) => c.foreign.toLowerCase()));
      let added = 0, dup = 0;
      ok.forEach((r) => {
        const k = r.f.trim().toLowerCase();
        if (existing.has(k)) { dup++; return; }
        const nc = newCard(ch.id, r.f, r.g);
        if (r.ex) nc.example = r.ex;
        db.cards.push(nc);
        existing.add(k);
        added++;
      });
      save();
      // Fotos werden nicht gespeichert – sie dienten nur zum Erfassen und Prüfen
      pageUrls.forEach((u) => URL.revokeObjectURL(u));
      if (pages.length) { db.stats.scans += pages.length; save(); }
      const fresh = checkBadges();
      toast(fresh.length ? `🏅 Neues Abzeichen: ${fresh.map((b) => b.name).join(', ')}` : `🎉 ${plural(added, 'Vokabel', 'Vokabeln')} gespeichert${dup ? ` (${dup} doppelt)` : ''}`);
      go('chapter', { id: ch.id });
    };
  };
  const upd = () => { $('#save').textContent = `${count()} Vokabeln speichern`; };
  draw();
};

/* ---------- Lernen ---------- */
function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function pickDue(cards) {
  const size = db.settings.sessionSize;
  const testDays = (c) => { const t = testInfo(chapter(c.chapterId)); return t ? t.daysLeft : 999; };
  const due = shuffle(cards.filter(isDue)).sort((a, b) => {
    const ta = Math.min(testDays(a), 14), tb = Math.min(testDays(b), 14);
    if (ta !== tb) return ta - tb; // Kapitel mit nahem Test zuerst
    if ((a.box === 0) !== (b.box === 0)) return a.box === 0 ? 1 : -1; // Wiederholungen vor neuen Wörtern
    return a.box - b.box;
  });
  // Ohne nahen Test höchstens 10 neue Wörter pro Runde
  let fresh = 0;
  const out = [];
  for (const c of due) {
    if (out.length >= size) break;
    if (c.box === 0 && testDays(c) > 7) { if (fresh >= 10) continue; fresh++; }
    out.push(c);
  }
  return shuffle(out);
}

let session = null;
function startSession(cards, title, practice = false) {
  if (!cards.length) return toast('Keine Vokabeln zum Lernen');
  const back = state.view === 'chapter' ? { view: 'chapter', id: state.id } : { view: 'home' };
  session = { title, practice, queue: cards.map((c) => c.id), total: cards.length, done: 0, wrongIds: new Set(), firstTryRight: 0, dirs: {}, introduced: new Set(), back, last: Date.now(), streakNow: 0, bestStreak: 0 };
  dayRec().sessions++;
  save();
  go('learn');
}

// Lernrichtung:
// "auto" (empfohlen): neue/unsichere Wörter zuerst verstehen (Fremdsprache → Deutsch),
// ab Fach 2 selbst schreiben (Deutsch → Fremdsprache) – so wie im Vokabeltest.
// Steht ein Test in ≤ 7 Tagen an, wird schon ab Fach 1 geschrieben.
// Die Richtung bleibt pro Karte in einer Runde gleich, damit ein Fehler in derselben Richtung korrigiert wird.
function direction(card) {
  if (session.dirs[card.id]) return session.dirs[card.id];
  const d = db.settings.direction;
  let r;
  if (d === 'f2g' || d === 'g2f') r = d;
  else if (d === 'mixed') r = Math.random() < 0.5 ? 'f2g' : 'g2f';
  else {
    const t = testInfo(chapter(card.chapterId));
    const testSoon = t && t.daysLeft <= 7;
    r = card.box === 0 || (card.box === 1 && !testSoon) ? 'f2g' : 'g2f';
  }
  session.dirs[card.id] = r;
  return r;
}

views.learn = () => {
  if (!session) return go('home');
  if (!session.queue.length) return go('summary');
  const card = db.cards.find((c) => c.id === session.queue[0]);
  if (!card) { session.queue.shift(); session.total--; return render(); }
  const ch = chapter(card.chapterId) || { lang: 'en' };
  const L = LANGS[ch.lang];
  if (card.box === 0 && !session.introduced.has(card.id) && !session.wrongIds.has(card.id)) return introCard(card, ch);
  const dir = direction(card);
  const question = dir === 'f2g' ? card.foreign : card.german;
  const answer = dir === 'f2g' ? card.german : card.foreign;
  const answerLang = dir === 'f2g' ? 'de' : ch.lang;
  const pct = (session.done / session.total) * 100;

  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="quit" aria-label="Beenden">✕</button><div class="progress"><div style="width:${pct}%"></div></div><span class="small" style="font-weight:900">${session.done}/${session.total}</span></div>
    ${session.streakNow >= 3 ? `<div class="center small" style="font-weight:900;color:var(--primary-dark);margin-bottom:6px">🔥 ${session.streakNow} richtig hintereinander!</div>` : ''}
    <div class="card quiz" id="qcard">
      <button type="button" class="editbtn" id="editcard" aria-label="Vokabel korrigieren">✏️</button>
      <span class="dir ${ch.lang}">${dir === 'f2g' ? `${L.flag} ${L.name} → 🇩🇪 Deutsch` : `🇩🇪 Deutsch → ${L.flag} ${L.name}`}</span>
      <div class="tiny muted" style="margin-top:6px">${dir === 'f2g' ? '📖 Was bedeutet das?' : '✍️ Schreib es selbst – achte auf die Rechtschreibung'}${session.wrongIds.has(card.id) ? ' · Nochmal probieren 💪' : ''}</div>
      <div class="word">${esc(question)}</div>
      ${dir === 'f2g' ? `${speakBtn('id="say"')}<div class="muted tiny" style="margin-top:4px">2× tippen = langsam</div>` : ''}
      <div id="area"></div>
    </div>`;
  $('#editcard').onclick = () => editCard(ch, card);
  $('#quit').onclick = async () => {
    if (session.done > 0 && !(await confirmDlg('Aufhören?', 'Was du schon gelernt hast, ist gespeichert.', 'Aufhören'))) return;
    const b = session.back;
    session = null;
    go(b.view, b);
  };
  const say = $('#say');
  if (say) {
    say.onclick = () => speak(card.foreign, ch.lang);
    if (db.settings.autoSpeak) setTimeout(() => speak(card.foreign, ch.lang), 250);
  }
  const area = $('#area');

  const finish = (correct) => {
    const now = Date.now();
    dayRec().secs += Math.min((now - session.last) / 1000, 90);
    session.last = now;
    const ctx = { wasDue: isDue(card) || card.box === 0, wrongBefore: session.wrongIds.has(card.id) };
    grade(card, correct, ctx);
    session.queue.shift();
    if (correct) {
      session.done++;
      if (!ctx.wrongBefore) session.firstTryRight++;
      session.streakNow++;
      session.bestStreak = Math.max(session.bestStreak, session.streakNow);
    } else {
      session.streakNow = 0;
      session.wrongIds.add(card.id);
      session.queue.splice(Math.min(3, session.queue.length), 0, card.id);
    }
    save();
    render();
  };

  const showResult = (kind, given) => {
    // Beim Schreiben in der Fremdsprache zählt die Rechtschreibung (wie im Test).
    const strict = dir === 'g2f';
    const correct = kind === 'right' || (!strict && kind !== 'wrong');
    const needRetype = !correct && strict;
    sound(correct);
    if (!correct) $('#qcard').classList.add('shake');
    const msg = {
      right: ['ok', pick(PRAISE)],
      spelling: ['ok', pick(PRAISE)],
      accent: strict ? ['warn', 'Fast! Achte auf die Akzente – im Test wäre das ein Fehler.'] : ['ok', 'Richtig – aber achte auf die Akzente!'],
      typo: strict ? ['warn', 'Fast! Achte auf die Schreibweise – im Test wäre das ein Fehler.'] : ['ok', 'Fast! Kleiner Tippfehler.'],
      wrong: ['bad', given ? 'Leider falsch.' : 'Kein Problem – so heißt es:'],
    }[kind];
    area.innerHTML = `
      <div class="result ${msg[0]}"><strong>${msg[1]}</strong>
        ${kind !== 'right' && kind !== 'spelling' ? `<div class="sol">${esc(answer)}</div>` : ''}
        ${kind === 'spelling' ? `<div class="small muted" style="margin-top:4px">Im Buch steht: ${esc(answer)}</div>` : ''}
        <div class="row" style="margin-top:10px;color:var(--text)">${speakBtn('id="say2"', true)}<span class="small">${dir === 'f2g' || kind === 'right' ? `<strong>${esc(card.foreign)}</strong><br>` : ''}<span class="muted tiny">Anhören & nachsprechen · 2× tippen = langsam</span></span></div>
        ${(kind === 'wrong' || (strict && kind !== 'right')) && given ? `<div class="small muted" style="margin-top:4px">Du hast geschrieben: ${esc(given)}</div>` : ''}
      </div>
      ${needRetype ? `<div class="retype"><label class="field" for="retype">✍️ Schreib es einmal richtig ab – so merkst du es dir besser:</label>
        <input type="text" id="retype" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
        ${ch.lang === 'fr' ? `<div class="accents">${FR_ACCENTS.map((a) => `<button type="button" data-a="${a}">${a}</button>`).join('')}</div>` : ''}</div>` : ''}
      <div class="stack" style="margin-top:16px">
        <button class="btn ${correct ? 'ok' : 'primary'} big block" id="next" ${needRetype ? 'disabled' : ''}>Weiter ›</button>
        ${needRetype ? `<button class="btn ghost block" id="skipretype">Überspringen</button>` : ''}
        ${kind === 'wrong' && given ? `<button class="btn ghost block" id="override">Ich hatte doch recht</button>` : ''}
        ${kind === 'typo' && !strict ? `<button class="btn ghost block" id="override-bad">Zählt als falsch</button>` : ''}
      </div>`;
    if (dir === 'g2f' || kind !== 'right') speak(card.foreign, ch.lang);
    $('#say2').onclick = () => speak(card.foreign, ch.lang);
    const next = $('#next');
    if (needRetype) {
      const rt = $('#retype');
      bindAccents(area, rt);
      setTimeout(() => rt.focus(), 60);
      rt.oninput = () => {
        const ok = check(rt.value, answer) === 'right';
        next.disabled = !ok;
        rt.classList.toggle('good', ok);
      };
      rt.onkeydown = (e) => { if (e.key === 'Enter' && !next.disabled) next.click(); };
      $('#skipretype').onclick = () => finish(correct);
    } else next.focus();
    next.onclick = () => finish(correct);
    const ov = $('#override');
    if (ov) ov.onclick = () => finish(true);
    const ob = $('#override-bad');
    if (ob) ob.onclick = () => finish(false);
  };

  if (db.settings.mode === 'type') {
    area.innerHTML = `
      <form id="aform" style="margin-top:18px">
        <input type="text" id="answer" placeholder="${answerLang === 'de' ? 'Auf Deutsch …' : `Auf ${L.name} …`}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
        ${answerLang === 'fr' ? `<div class="accents">${FR_ACCENTS.map((a) => `<button type="button" data-a="${a}">${a}</button>`).join('')}</div>` : ''}
        <div class="grid2" style="margin-top:14px">
          <button type="button" class="btn" id="dunno">🤷 Weiß nicht</button>
          <button class="btn primary" id="check">Prüfen ✓</button>
        </div>
      </form>`;
    const inp = $('#answer');
    setTimeout(() => inp.focus(), 60);
    bindAccents(area, inp);
    $('#aform').onsubmit = (e) => {
      e.preventDefault();
      if (!inp.value.trim()) return inp.focus();
      showResult(dir === 'f2g' ? checkMeaning(inp.value, answer) : check(inp.value, answer), inp.value.trim());
    };
    $('#dunno').onclick = () => showResult('wrong', '');
  } else {
    area.innerHTML = `<button class="btn primary big block" id="reveal" style="margin-top:18px">Aufdecken 👀</button>`;
    $('#reveal').onclick = () => {
      area.innerHTML = `<div class="ans">${esc(answer)}</div>
        ${dir === 'g2f' ? `<div style="margin-top:8px">${speakBtn('id="say2"')}</div>` : ''}
        <p class="muted small" style="margin-top:12px">Hast du es gewusst?</p>
        <div class="grid2"><button class="btn bad big" id="no">✗ Nein</button><button class="btn ok big" id="yes">✓ Ja</button></div>`;
      if (dir === 'g2f') { speak(card.foreign, ch.lang); $('#say2').onclick = () => speak(card.foreign, ch.lang); }
      $('#no').onclick = () => { sound(false); finish(false); };
      $('#yes').onclick = () => { sound(true); finish(true); };
    };
  }
};

function introCard(card, ch) {
  const L = LANGS[ch.lang];
  const pct = (session.done / session.total) * 100;
  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="quit" aria-label="Beenden">✕</button><div class="progress"><div style="width:${pct}%"></div></div><span class="small" style="font-weight:900">${session.done}/${session.total}</span></div>
    <div class="card quiz">
      <span class="dir ${ch.lang}">✨ Neues Wort</span>
      <div class="word">${esc(card.foreign)}</div>
      ${speakBtn('id="say"')}
      <div class="ans">${esc(card.german)}</div>
      <div class="banner yellow" style="text-align:left"><span class="ico">🗣️</span><div class="small">Hör gut zu und <strong>sprich das Wort zweimal laut nach</strong>. Gleich wirst du danach gefragt!</div></div>
      <button class="btn primary big block" id="gotit" style="margin-top:16px">Hab's mir gemerkt ›</button>
    </div>`;
  const say = () => speak(card.foreign, ch.lang);
  $('#say').onclick = say;
  setTimeout(say, 300);
  $('#quit').onclick = () => { const b = session.back; session = null; go(b.view, b); };
  $('#gotit').onclick = () => {
    session.introduced.add(card.id);
    session.queue.shift();
    // Kurz darauf (nach 2 anderen Wörtern) wird das neue Wort abgefragt
    session.queue.splice(Math.min(2, session.queue.length), 0, card.id);
    render();
  };
}

/* ---------- Tagesziel, Level, Abzeichen ---------- */
function goalRing() {
  const goal = db.settings.dailyGoal || 20;
  const t = db.days[dayKey()] || { right: 0, wrong: 0 };
  const done = t.right + t.wrong, p = Math.min(done / goal, 1), C = 163.4;
  return `<div class="goal"><svg viewBox="0 0 64 64" width="60" height="60" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="none" stroke="rgba(255,255,255,.3)" stroke-width="8"/>
    <circle cx="32" cy="32" r="26" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-dasharray="${(p * C).toFixed(1)} ${C}" transform="rotate(-90 32 32)"/>
    <text x="32" y="37" text-anchor="middle" font-size="16" font-weight="900" fill="#fff">${p >= 1 ? '✓' : done}</text></svg>
    <div><strong>${p >= 1 ? 'Tagesziel geschafft! ✅' : '🎯 Tagesziel'}</strong><div class="small">${Math.min(done, goal)} von ${goal} Wörtern heute</div></div></div>`;
}
function levelInfo() {
  const xp = db.cards.reduce((n, c) => n + (c.right || 0), 0);
  const level = 1 + Math.floor(Math.sqrt(xp / 10));
  const next = 10 * level * level;
  return { xp, level, toNext: next - xp, pct: Math.round(((xp - 10 * (level - 1) ** 2) / (next - 10 * (level - 1) ** 2)) * 100) };
}
function bestStreak() {
  const ks = Object.keys(db.days).filter((k) => db.days[k].right + db.days[k].wrong > 0).sort();
  let best = 0, run = 0, prev = null;
  for (const k of ks) {
    const t = keyToTime(k);
    run = prev !== null && Math.round((t - prev) / DAY) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
}
const BADGES = [
  { id: 'first', icon: '🌱', name: 'Erster Schritt', hint: 'Die erste Vokabel richtig', test: (s) => s.xp >= 1 },
  { id: 'scan1', icon: '📷', name: 'Fotograf', hint: 'Die erste Buchseite fotografiert', test: (s) => s.scans >= 1 },
  { id: 'goal1', icon: '🎯', name: 'Ziel erreicht', hint: 'Das Tagesziel einmal geschafft', test: (s) => s.goalDays >= 1 },
  { id: 'goal10', icon: '🏹', name: 'Zielsicher', hint: 'Das Tagesziel 10-mal geschafft', test: (s) => s.goalDays >= 10 },
  { id: 'streak3', icon: '🔥', name: 'Dranbleiber', hint: '3 Tage in Folge gelernt', test: (s) => s.streak >= 3 },
  { id: 'streak7', icon: '🚀', name: 'Wochenheld', hint: '7 Tage in Folge gelernt', test: (s) => s.streak >= 7 },
  { id: 'streak30', icon: '🏆', name: 'Monatsmeister', hint: '30 Tage in Folge gelernt', test: (s) => s.streak >= 30 },
  { id: 'words50', icon: '📚', name: 'Sammler', hint: '50 Vokabeln angelegt', test: (s) => s.cards >= 50 },
  { id: 'words200', icon: '🐛', name: 'Bücherwurm', hint: '200 Vokabeln angelegt', test: (s) => s.cards >= 200 },
  { id: 'sure25', icon: '🧠', name: 'Merkprofi', hint: '25 Wörter sitzen sicher', test: (s) => s.sure >= 25 },
  { id: 'sure100', icon: '💎', name: 'Gedächtnis-Ass', hint: '100 Wörter sitzen sicher', test: (s) => s.sure >= 100 },
  { id: 'perfect', icon: '💯', name: 'Fehlerfrei', hint: 'Eine Runde mit mind. 10 Wörtern ohne Fehler', test: (s) => s.perfect >= 1 },
  { id: 'exam1', icon: '🎓', name: 'Prüfungsstar', hint: 'Eine Prüfung mit Note 1', test: (s) => s.examOne },
  { id: 'verbs20', icon: '🔤', name: 'Verb-Profi', hint: '20 unregelmäßige Verben sitzen sicher', test: (s) => s.verbsSure >= 20 },
];
function checkBadges() {
  const goal = db.settings.dailyGoal || 20;
  const st = {
    xp: levelInfo().xp,
    scans: db.stats.scans || 0,
    perfect: db.stats.perfect || 0,
    goalDays: Object.values(db.days).filter((d) => d.right + d.wrong >= goal).length,
    streak: bestStreak(),
    cards: db.cards.length,
    sure: db.cards.filter((c) => c.box >= 4).length,
    verbsSure: Object.values(db.verbs || {}).filter((v) => v.on && v.box >= 4).length,
    examOne: db.chapters.some((c) => (c.exams || []).some((e) => gradeFor(e.score / e.total) === 1)),
  };
  const fresh = BADGES.filter((b) => !db.badges[b.id] && b.test(st));
  fresh.forEach((b) => { db.badges[b.id] = dayKey(); });
  if (fresh.length) save();
  return fresh;
}
function badgeBanner(fresh) {
  return fresh.length ? `<div class="banner yellow" style="margin-top:16px"><span class="ico">🏅</span><div class="grow"><strong>Neues Abzeichen!</strong>
    <div class="small">${fresh.map((b) => `${b.icon} ${esc(b.name)}`).join(' · ')}</div></div></div>` : '';
}
function bindAccents(root, inp) {
  $$('.accents button', root).forEach((b) => (b.onclick = () => {
    const s0 = inp.selectionStart ?? inp.value.length, e0 = inp.selectionEnd ?? s0;
    inp.value = inp.value.slice(0, s0) + b.dataset.a + inp.value.slice(e0);
    inp.focus();
    inp.setSelectionRange(s0 + 1, s0 + 1);
    inp.dispatchEvent(new Event('input'));
  }));
}

views.summary = () => {
  const s = session;
  if (!s) return go('home');
  const wrongCards = [...s.wrongIds].map((id) => db.cards.find((c) => c.id === id)).filter(Boolean);
  const pct = Math.round((s.firstTryRight / s.total) * 100);
  const [emoji, text] = pct === 100 ? ['🏆', 'Perfekt! Alles auf Anhieb gewusst!'] : pct >= 80 ? ['🎉', 'Super gemacht!'] : pct >= 50 ? ['💪', 'Gut geübt – weiter so!'] : ['🌱', 'Jedes Mal wird es besser!'];
  const moreDue = pickDue(s.back.view === 'chapter' ? cardsOf(s.back.id) : db.cards).length;
  const recips = db.parent.recipients;
  const k = dayKey();
  if (pct === 100 && s.total >= 10 && !s.perfectCounted) { s.perfectCounted = true; db.stats.perfect++; save(); }
  const fresh = s.freshBadges || (s.freshBadges = checkBadges());
  app.innerHTML = `
    <div class="hero ${pct >= 80 ? 'done' : ''} center">
      <div style="font-size:64px;position:relative;z-index:1">${emoji}</div>
      <div class="num" style="position:relative;z-index:1">${pct} %</div>
      <div class="lbl" style="position:relative;z-index:1">${text}</div>
      <div class="chips" style="justify-content:center">
        <span class="chip">${s.firstTryRight} von ${s.total} auf Anhieb</span>
        ${s.bestStreak >= 3 ? `<span class="chip">🔥 ${s.bestStreak} in Folge</span>` : ''}
      </div>
      <div style="text-align:left">${goalRing()}</div>
    </div>
    ${badgeBanner(fresh)}
    ${wrongCards.length ? `<h2>Diese Wörter üben wir morgen nochmal</h2>
      <div class="list">${wrongCards.map((c) => `<div class="vocab"><i class="box-dot" style="background:var(--b1)"></i><div class="grow"><div class="f">${esc(c.foreign)}</div><div class="g">${esc(c.german)}</div></div></div>`).join('')}</div>` : ''}
    <div class="stack" style="margin-top:22px">
      ${moreDue ? `<button class="btn primary big block" id="again">Noch eine Runde (${moreDue}) 🚀</button>` : ''}
      ${recips.map((r) => `<a class="btn wa block" href="${esc(waLink(r.number, buildReport(k)))}" target="_blank" rel="noopener" data-sent="${k}|${r.id}">📨 Bericht an ${esc(r.name)} senden</a>`).join('')}
      <button class="btn ${moreDue ? '' : 'primary big'} block" id="done">Fertig</button>
    </div>`;
  if (pct >= 80 || fresh.length) confetti();
  $('#done').onclick = () => { const b = s.back; session = null; go(b.view, b); };
  const ag = $('#again');
  if (ag) ag.onclick = () => { const b = s.back; state = Object.assign({ view: b.view }, b); startSession(pickDue(b.view === 'chapter' ? cardsOf(b.id) : db.cards), s.title); };
  $$('[data-sent]').forEach((a) => a.addEventListener('click', () => {
    const [kk, rid] = a.dataset.sent.split('|');
    dayRec(kk).sent[rid] = Date.now();
    save();
    a.textContent = '✓ Bericht geöffnet';
  }));
};

/* ---------- WhatsApp-Bericht ---------- */
function normNumber(n) {
  let d = String(n).replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '49' + d.slice(1);
  return d.replace(/\D/g, '');
}
function waLink(number, text) {
  return `https://wa.me/${normNumber(number)}?text=${encodeURIComponent(text)}`;
}
function buildReport(k) {
  const d = db.days[k] ? dayRec(k) : { right: 0, wrong: 0, secs: 0, sessions: 0, ch: {}, hard: [] };
  const name = db.profile.name || 'Kind';
  const L = [];
  L.push(`📚 Vokabel-Bericht von ${name}`);
  L.push(`${fmtDate(keyToTime(k), { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}`);
  L.push('');
  const total = d.right + d.wrong;
  if (total) {
    L.push(`⏱️ Lernzeit: ${fmtMin(d.secs)} (${plural(d.sessions || 1, 'Runde', 'Runden')})`);
    L.push(`✅ ${d.right} gewusst · ❌ ${d.wrong} nicht gewusst (${Math.round((d.right / total) * 100)} %)`);
    const chs = Object.entries(d.ch).map(([id, v]) => ({ c: chapter(id), v })).filter((x) => x.c);
    if (chs.length) {
      L.push('');
      L.push('📖 Geübt:');
      chs.forEach(({ c, v }) => L.push(`• ${LANGS[c.lang].flag} ${c.name}: ${v.r} ✓ / ${v.w} ✗`));
    }
  } else {
    L.push('Heute wurde noch nicht abgefragt.');
  }
  const added = db.cards.filter((c) => dayKey(c.created) === k);
  if (added.length) {
    L.push('');
    L.push(`➕ Neu angelegt: ${plural(added.length, 'Vokabel', 'Vokabeln')}`);
    const byCh = {};
    added.forEach((c) => (byCh[c.chapterId] = byCh[c.chapterId] || []).push(c));
    Object.entries(byCh).forEach(([id, list]) => {
      const c = chapter(id);
      if (!c) return;
      const words = list.slice(0, 12).map((x) => x.foreign).join(', ');
      L.push(`• ${LANGS[c.lang].flag} ${c.name} (${list.length}): ${words}${list.length > 12 ? ` … +${list.length - 12}` : ''}`);
    });
  }
  if (d.verbs && d.verbs.r + d.verbs.w) { L.push(''); L.push(`🔤 Unregelmäßige Verben: ${d.verbs.r} ✓ / ${d.verbs.w} ✗`); }
  if ((d.exams || []).length) {
    L.push('');
    L.push('🎓 Prüfungen:');
    d.exams.forEach((e) => { const c = chapter(e.ch); if (c) L.push(`• ${LANGS[c.lang].flag} ${c.name} – ${e.type === 'cloze' ? 'Lückentext' : 'Vokabeltest'}: ${e.score}/${e.total} (${Math.round((e.score / e.total) * 100)} %, etwa Note ${gradeFor(e.score / e.total)})`); });
  }
  const hard = (d.hard || []).map((id) => db.cards.find((c) => c.id === id)).filter(Boolean);
  if (hard.length) {
    L.push('');
    L.push('⚠️ Noch unsicher:');
    hard.slice(0, 10).forEach((c) => L.push(`• ${c.foreign} – ${c.german}`));
    if (hard.length > 10) L.push(`• … und ${hard.length - 10} weitere`);
  }
  const tests = db.chapters.map((c) => ({ c, t: testInfo(c) })).filter((x) => x.t && x.t.daysLeft <= 21).sort((a, b) => a.t.daysLeft - b.t.daysLeft);
  if (tests.length) {
    L.push('');
    L.push('📅 Anstehende Tests:');
    tests.forEach(({ c, t }) => L.push(`• ${LANGS[c.lang].flag} ${c.name}: ${fmtDate(t.day)} (${daysLabel(t.daysLeft)}) – ${t.ready} % sicher`));
  }
  const newBadges = BADGES.filter((b) => db.badges[b.id] === k);
  if (newBadges.length) { L.push(''); L.push(`🏅 Neue Abzeichen: ${newBadges.map((b) => `${b.icon} ${b.name}`).join(', ')}`); }
  if (total) { L.push(''); L.push(`🎯 Tagesziel: ${total >= (db.settings.dailyGoal || 20) ? 'geschafft ✅' : `${total} von ${db.settings.dailyGoal || 20} Wörtern`}`); }
  const s = streak();
  if (s > 1) { L.push(''); L.push(`🔥 ${s} Tage in Folge gelernt`); }
  return L.join('\n');
}

/* ---------- Mein Bereich ---------- */
views.me = () => {
  const st = db.settings;
  const total = db.cards.length;
  const learned = db.cards.filter((c) => c.box >= 4).length;
  const last14 = [];
  for (let i = 13; i >= 0; i--) { const k = dayKey(Date.now() - i * DAY); last14.push([k, db.days[k] || { right: 0, wrong: 0, secs: 0 }]); }
  const maxDay = Math.max(1, ...last14.map(([, v]) => v.right + v.wrong));
  const mins14 = Math.round(last14.reduce((s, [, v]) => s + (v.secs || 0), 0) / 60);
  const problems = db.cards.filter(isProblem).sort((a, b) => b.wrong - a.wrong).slice(0, 15);
  const seg = (key, opts) => `<div class="seg" data-set="${key}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(st[key]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  let used = 0;
  try { used = (localStorage.getItem(STORE_KEY) || '').length * 2; } catch (e) { /* egal */ }

  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="back">‹</button><h1>Mein Bereich</h1></div>
    <div class="card row" style="gap:14px">
      <div class="avatar">${esc(db.profile.avatar)}</div>
      <div class="grow"><div style="font-weight:900;font-size:20px">${esc(db.profile.name)}</div><div class="muted small">🔥 ${plural(streak(), 'Tag', 'Tage')} in Folge</div></div>
      <button class="btn" id="editprof" style="min-height:46px">Ändern</button>
    </div>
    <h2>📊 Statistik</h2>
    <div class="card">
      <div class="grid3 center">
        <div><div style="font-size:28px;font-weight:900">${total}</div><div class="muted tiny">Vokabeln</div></div>
        <div><div style="font-size:28px;font-weight:900;color:var(--ok)">${learned}</div><div class="muted tiny">sitzen sicher</div></div>
        <div><div style="font-size:28px;font-weight:900;color:var(--primary)">${mins14}</div><div class="muted tiny">Min. in 14 Tagen</div></div>
      </div>
      ${distBar(db.cards)}${legend()}
      <div style="display:flex;align-items:flex-end;gap:4px;height:90px;margin-top:18px" aria-label="Abfragen pro Tag">
        ${last14.map(([k, v]) => `<div title="${k}: ${v.right} richtig, ${v.wrong} falsch" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;height:100%">
          <div style="height:${(v.wrong / maxDay) * 80}px;background:var(--bad);border-radius:4px 4px 0 0;opacity:.85"></div>
          <div style="height:${(v.right / maxDay) * 80}px;background:var(--ok);${v.wrong ? '' : 'border-radius:4px 4px 0 0;'}"></div>
          ${v.right + v.wrong ? '' : '<div style="height:3px;background:var(--line);border-radius:2px"></div>'}</div>`).join('')}
      </div>
      <div class="row spread muted tiny" style="margin-top:6px"><span>vor 2 Wochen</span><span>heute</span></div>
    </div>
    ${problems.length ? `<h2>⚠️ Schwierige Wörter</h2><div class="list">${problems.map((c) => `<div class="vocab"><i class="box-dot" style="background:var(--b${c.box})"></i><div class="grow"><div class="f">${esc(c.foreign)}</div><div class="g">${esc(c.german)}</div></div><span class="muted small">${c.wrong}× ✗</span></div>`).join('')}</div>` : ''}
    <h2>🏅 Level & Abzeichen</h2>
    <div class="card">
      <div class="row spread"><strong>⭐ Level ${levelInfo().level}</strong><span class="muted small">noch ${levelInfo().toNext} richtige bis Level ${levelInfo().level + 1}</span></div>
      <div class="meter"><div style="width:${levelInfo().pct}%"></div></div>
      <div class="badges">${BADGES.map((b) => `<div class="badge-item ${db.badges[b.id] ? 'got' : ''}" title="${esc(b.hint)}"><div class="bi">${b.icon}</div><div class="bn">${esc(b.name)}</div><div class="bh">${esc(b.hint)}</div></div>`).join('')}</div>
    </div>
    <h2>⚙️ So möchte ich lernen</h2>
    <div class="card stack">
      <label class="field">Abfragen</label>${seg('direction', [['auto', '✨ Auto'], ['f2g', 'Fremd→DE'], ['g2f', 'DE→Fremd'], ['mixed', 'Mix']])}
      <p class="muted tiny" style="margin-top:6px">Empfohlen: <strong>Auto</strong> – neue Wörter erst verstehen, dann selbst schreiben.</p>
      <label class="field">Antworten</label>${seg('mode', [['type', '⌨️ Eintippen'], ['reveal', '👀 Aufdecken']])}
      <p class="muted tiny" style="margin-top:6px">Eintippen lernt besser (auch die Rechtschreibung). Aufdecken geht schneller.</p>
      <label class="field">Wörter pro Runde</label>${seg('sessionSize', [[10, '10'], [20, '20'], [30, '30'], [50, '50']])}
      <label class="field">Tagesziel (Wörter pro Tag)</label>${seg('dailyGoal', [[10, '10'], [20, '20'], [30, '30'], [50, '50']])}
      <label class="field">Töne</label>${seg('sound', [['true', '🔊 An'], ['false', '🔇 Aus']])}
      <label class="field">Fremdwort automatisch vorlesen</label>${seg('autoSpeak', [['true', '🗣️ Ja'], ['false', 'Nur per Knopf']])}
      <button type="button" class="btn teal-soft block" id="ttstest">🔊 Vorlesen testen</button>
      <div class="report hidden" id="ttsout"></div>
    </div>
    <h2>💾 Sicherung & Handywechsel</h2>
    <div class="card stack">
      <p class="small">Deine Vokabeln sind nur auf diesem Handy gespeichert. Mit einer Sicherung kannst du sie auf ein neues Handy mitnehmen.</p>
      <p class="muted tiny">Letzte Sicherung: ${db.lastBackup ? fmtDate(db.lastBackup, { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'noch nie'} · belegt: ${(used / 1024 / 1024).toFixed(2)} MB von ca. 5 MB</p>
      <button class="btn teal block" id="export">💾 Sicherung erstellen</button>
      <button class="btn block" id="import">📂 Sicherung oder geteiltes Kapitel laden</button>
      <input type="file" id="impfile" accept="application/json,.json" class="hidden">
      <details class="small muted"><summary style="font-weight:800;cursor:pointer">So klappt der Handywechsel</summary>
        <ol style="padding-left:20px;margin:8px 0 0">
          <li>Auf dem alten Handy „Sicherung erstellen“ → „In Dateien sichern“ (iCloud Drive) oder per AirDrop/WhatsApp an das neue Handy schicken.</li>
          <li>Auf dem neuen Handy die App öffnen und zum Home-Bildschirm hinzufügen.</li>
          <li>Beim Start „Ich habe schon eine Sicherung“ tippen und die Datei auswählen.</li>
        </ol></details>
    </div>
    <h2>👨‍👩‍👧 Für Eltern</h2>
    <div class="card"><p class="small muted">WhatsApp-Bericht einrichten (mit PIN geschützt).</p><button class="btn purple-soft block" id="parent">🔒 Elternbereich</button></div>
    ${privacySection()}
    <h2>💡 So lernst du mit der App</h2>
    <div class="card small">
      <p><strong>1. Kennenlernen:</strong> Ein neues Wort siehst du zuerst mit Übersetzung und Aussprache. Sprich es laut nach – das hilft beim Merken.</p>
      <p><strong>2. Verstehen:</strong> Danach fragt die App: Was bedeutet das Wort auf Deutsch?</p>
      <p><strong>3. Selbst schreiben:</strong> Sobald du es verstehst, schreibst du es selbst in der Fremdsprache – genau wie im Vokabeltest. Dabei zählt die Rechtschreibung.</p>
      <p><strong>Karteikasten:</strong> Jede Vokabel wandert durch 5 Fächer. Weißt du sie, rückt sie ein Fach weiter und kommt seltener dran: nach 1, 3, 7, 14 und 30 Tagen. Weißt du sie nicht, fällt sie zurück in Fach 1 und kommt gleich nochmal und am nächsten Tag wieder.</p>
      <p>Hast du einen Testtermin eingetragen, plant die App so, dass jedes Wort vor dem Test oft genug drankommt – spätestens am Tag davor nochmal alle.</p>
      <p style="margin:0">Am besten jeden Tag 10 Minuten – dann bleiben die Wörter für immer im Kopf. 🧠</p>
    </div>
    <div class="center" style="margin-top:24px"><button class="btn" id="checkupdate">🔄 Nach Updates suchen</button></div>
    <p class="muted tiny center" style="margin-top:12px">Version ${APP_VERSION}${IS_TEST ? ' (Test)' : ''} · läuft unter ${esc(location.host + location.pathname)}</p>
    <p class="muted tiny center">Texterkennung: Tesseract (Apache-2.0) · Schrift: Nunito (OFL) · alles läuft offline auf dem Gerät</p>`;
  $('#back').onclick = () => go('home');
  $('#editprof').onclick = editProfile;
  $$('[data-set]').forEach((segEl) => $$('button', segEl).forEach((b) => (b.onclick = () => {
    const key = segEl.dataset.set;
    st[key] = key === 'sessionSize' || key === 'dailyGoal' ? +b.dataset.v : (key === 'sound' || key === 'autoSpeak') ? b.dataset.v === 'true' : b.dataset.v;
    save();
    $$('button', segEl).forEach((x) => x.classList.toggle('on', x === b));
    if (key === 'sound' && st.sound) sound(true);
  })));
  $('#export').onclick = exportData;
  $('#checkupdate').onclick = forceUpdate;
  $('#ttstest').onclick = () => { const o = $('#ttsout'); o.classList.remove('hidden'); speechTest(o); };
  $('#import').onclick = () => $('#impfile').click();
  $('#impfile').onchange = (e) => e.target.files[0] && importFile(e.target.files[0]);
  $('#parent').onclick = () => askPin(() => go('parent'));
};

async function editProfile() {
  let avatar = db.profile.avatar;
  const p = dialog(`<h3>Profil</h3>
    <label class="field" for="pname">Name</label>
    <input type="text" id="pname" value="${esc(db.profile.name)}" maxlength="20" autocomplete="off">
    <label class="field" style="margin-top:14px">Tier</label>
    <div class="avatars">${AVATARS.map((a) => `<button type="button" data-a="${a}" class="${a === avatar ? 'on' : ''}">${a}</button>`).join('')}</div>
    <div class="actions"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn primary" value="ok">Speichern</button></div>`);
  $$('#dialog .avatars button').forEach((b) => (b.onclick = () => { avatar = b.dataset.a; $$('#dialog .avatars button').forEach((x) => x.classList.toggle('on', x === b)); }));
  if ((await p) === 'ok') {
    const n = $('#pname').value.trim();
    if (n) db.profile.name = n;
    db.profile.avatar = avatar;
    save();
    render();
  }
}

/* ---------- PIN & Elternbereich ---------- */
function askPin(onOk) {
  const setting = !db.parent.pin;
  let first = '';
  let entered = '';
  const dlg = $('#dialog');
  const form = $('#dialog-form');
  const draw = (title, hint) => {
    form.innerHTML = `<h3 class="center">🔒 ${title}</h3><p class="muted small center">${hint}</p>
      <div class="pindots">${[0, 1, 2, 3].map((i) => `<i class="${i < entered.length ? 'on' : ''}"></i>`).join('')}</div>
      <div class="pinpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-n="${n}">${n}</button>`).join('')}
        <button type="button" value="cancel" data-x style="font-size:16px">Abbrechen</button><button type="button" data-n="0">0</button><button type="button" data-b style="font-size:20px">⌫</button></div>`;
    $$('[data-n]', form).forEach((b) => (b.onclick = () => press(b.dataset.n)));
    $('[data-b]', form).onclick = () => { entered = entered.slice(0, -1); redraw(); };
    $('[data-x]', form).onclick = () => dlg.close('cancel');
  };
  const redraw = () => {
    if (setting) draw(first ? 'PIN wiederholen' : 'PIN festlegen', first ? 'Bitte die gleiche PIN nochmal eingeben.' : 'Lege eine 4-stellige PIN für den Elternbereich fest.');
    else draw('Elternbereich', 'Bitte PIN eingeben.');
  };
  const press = (n) => {
    if (entered.length >= 4) return;
    entered += n;
    redraw();
    if (entered.length < 4) return;
    setTimeout(() => {
      if (setting && !first) { first = entered; entered = ''; return redraw(); }
      if (setting) {
        if (entered === first) { db.parent.pin = entered; save(); dlg.close('ok'); toast('PIN gespeichert'); onOk(); }
        else { first = ''; entered = ''; toast('Die PINs waren unterschiedlich'); redraw(); }
        return;
      }
      if (entered === db.parent.pin) { dlg.close('ok'); onOk(); }
      else { entered = ''; toast('Falsche PIN'); redraw(); }
    }, 150);
  };
  form.onsubmit = (e) => e.preventDefault();
  dlg.onclose = null;
  redraw();
  dlg.showModal();
}

views.parent = () => {
  const p = db.parent;
  const report = buildReport(dayKey());
  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="back">‹</button><h1>🔒 Elternbereich</h1></div>
    <h2 style="margin-top:6px">📨 WhatsApp-Bericht</h2>
    <div class="card stack">
      <p class="small">Nach dem Lernen erscheint ein grüner Knopf „Bericht an … senden“. Ein Tipp öffnet WhatsApp mit dem fertigen Bericht – das Kind muss nur noch auf Senden tippen. Bis der Bericht abgeschickt ist, erinnert die Startseite daran (auch noch am nächsten Tag).</p>
      <div class="list" style="box-shadow:none;border:2px solid var(--line)">
        ${p.recipients.length ? p.recipients.map((r) => `<div class="item" style="cursor:default"><span style="font-size:24px">👤</span><div class="grow"><div style="font-weight:900">${esc(r.name)}</div><div class="muted small">+${esc(normNumber(r.number))}</div></div><button class="btn danger" style="min-height:42px" data-delr="${r.id}">Entfernen</button></div>`).join('')
          : '<div class="empty small">Noch keine Nummer hinterlegt.</div>'}
      </div>
      <button class="btn primary block" id="addr">+ Empfänger hinzufügen</button>
    </div>
    <h2>👀 Vorschau: Bericht von heute</h2>
    <div class="card"><div class="report">${esc(report)}</div></div>
    <h2>🔑 PIN</h2>
    <div class="card"><button class="btn block" id="chpin">PIN ändern</button></div>
    <p class="muted tiny" style="margin-top:16px">Hinweis: Die PIN ist ein Kinderschutz, keine Verschlüsselung. Alle Daten liegen nur auf diesem Gerät.</p>`;
  $('#back').onclick = () => go('me');
  $('#addr').onclick = addRecipient;
  $$('[data-delr]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmDlg('Empfänger entfernen?', 'An diese Nummer wird dann kein Bericht mehr angeboten.', 'Entfernen'))) return;
    p.recipients = p.recipients.filter((r) => r.id !== b.dataset.delr);
    save();
    render();
  }));
  $('#chpin').onclick = () => { db.parent.pin = ''; askPin(() => render()); };
};

async function addRecipient() {
  const r = await dialog(`<h3>Empfänger hinzufügen</h3>
    <label class="field" for="rname">Name (wie er im Knopf erscheint)</label>
    <input type="text" id="rname" placeholder="z. B. Papa" maxlength="20" autocomplete="off">
    <label class="field" style="margin-top:14px" for="rnum">Handynummer (WhatsApp)</label>
    <input type="tel" id="rnum" placeholder="z. B. 0171 1234567" autocomplete="off">
    <p class="muted tiny" style="margin-top:6px">Deutsche Nummern mit 0 am Anfang werden automatisch zu +49.</p>
    <div class="actions"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn primary" value="ok">Hinzufügen</button></div>`,
  (form) => {
    const n = normNumber($('#rnum', form).value);
    if (!$('#rname', form).value.trim()) { toast('Bitte einen Namen eingeben'); return false; }
    if (n.length < 9 || n.length > 15) { toast('Die Nummer sieht nicht richtig aus'); return false; }
  });
  if (r !== 'ok') return;
  db.parent.recipients.push({ id: uid(), name: $('#rname').value.trim(), number: $('#rnum').value.trim() });
  save();
  render();
}

// Ziel-Kapitel eines Codes: gleiche Kapitel-ID oder ein Kapitel, in dem diese ID schon aufgegangen ist
function packTarget(id) {
  if (!id) return null;
  return db.chapters.find((c) => c.source === id) || db.chapters.find((c) => (c.merged || []).includes(id)) || null;
}
// Zusammenlegen: Code mit "replaces" übernimmt vorhandene Kapitel samt Lernstand (Fächer, Termine, Ordner)
function mergeReplaced(pack) {
  const olds = (pack.replaces || []).map((id) => db.chapters.find((c) => c.source === id && c.lang === pack.lang)).filter(Boolean);
  if (!olds.length) return null;
  let ch = packTarget(pack.id);
  if (!ch) { ch = olds.shift(); ch.merged = [...new Set([...(ch.merged || []), ch.source])]; ch.source = pack.id; ch.name = pack.name || ch.name; }
  return mergeInto(ch, olds);
}
// Vokabeln anderer Kapitel samt Lernstand in ch umhängen; doppelte Wörter: das weiter gelernte bleibt
function mergeInto(ch, olds) {
  const keep = new Map(cardsOf(ch.id).map((c) => [c.foreign.trim().toLowerCase(), c]));
  olds.filter((o) => o !== ch).forEach((o) => {
    cardsOf(o.id).forEach((c) => {
      const k = c.foreign.trim().toLowerCase(), d = keep.get(k);
      if (d && (d.box || 0) >= (c.box || 0)) { db.cards = db.cards.filter((x) => x !== c); return; }
      if (d) db.cards = db.cards.filter((x) => x !== d);
      c.chapterId = ch.id; keep.set(k, c);
    });
    // Testtermin: der nächste anstehende gewinnt
    if (o.testDate && o.testDate >= dayKey() && (!ch.testDate || ch.testDate < dayKey() || o.testDate < ch.testDate)) ch.testDate = o.testDate;
    if (!ch.folderId && o.folderId) ch.folderId = o.folderId;
    if (!o.archived) ch.archived = false;
    ch.merged = [...new Set([...(ch.merged || []), o.source, ...(o.merged || [])])].filter(Boolean);
    db.chapters = db.chapters.filter((x) => x !== o);
  });
  return ch;
}
// Name des zusammengelegten Kapitels: „M_01 Action UK!“ + „M_01 Check-out“ → „M_01 Action UK!, Check-out“
function mergedName(chs) {
  const first = chs[0].name.trim(), pre = (first.match(/^\S+\s/) || [''])[0];
  return [first, ...chs.slice(1).map((c) => { const n = c.name.trim(); return pre && n.startsWith(pre) && n.length > pre.length ? n.slice(pre.length) : n; })].join(', ');
}
async function mergeChaptersDialog(base, pool) {
  const cand = (base ? db.chapters.filter((c) => c !== base && c.lang === base.lang) : pool).slice()
    .sort((a, b) => (base ? ((a.folderId === base.folderId ? 0 : 1) - (b.folderId === base.folderId ? 0 : 1)) : 0) || byName(a, b));
  if (!cand.length || (!base && cand.length < 2)) return toast('Es gibt kein passendes Kapitel zum Zusammenlegen');
  const preview = () => {
    const sel = cand.filter((c) => $(`[data-mg="${c.id}"]`)?.checked);
    const chs = base ? [base, ...sel] : sel;
    const langs = new Set(chs.map((c) => c.lang));
    const el = $('#mg-name'); if (!el) return;
    el.innerHTML = chs.length < 2 ? '<span class="muted">Wähle mindestens ${base ? 1 : 2} Kapitel aus.</span>'
      : langs.size > 1 ? '<span style="color:var(--red,#e11d48)">Nur Kapitel derselben Sprache lassen sich zusammenlegen.</span>'
      : `Neuer Name: <strong>${esc(mergedName(chs))}</strong> · ${plural(chs.reduce((n, c) => n + cardsOf(c.id).length, 0), 'Vokabel', 'Vokabeln')}`;
  };
  const p = dialog(`<h3>🔗 Kapitel zusammenlegen</h3>
    <p class="small" style="margin:0 0 8px">${base ? `Welche Kapitel sollen in „${esc(base.name)}“ aufgehen?` : 'Welche Kapitel sollen zu einem werden?'} Lernstand und Testtermine bleiben erhalten.</p>
    <div style="max-height:34vh;overflow:auto;outline:none;border-top:2px solid var(--line);padding-top:6px">${cand.map((c) => `<label class="row" style="gap:12px;padding:7px 0;font-weight:700"><input type="checkbox" data-mg="${c.id}" style="width:24px;height:24px;flex:none;accent-color:var(--primary)"><span class="grow">${LANGS[c.lang].flag} ${esc(c.name)} <span class="muted tiny">(${cardsOf(c.id).length})</span></span></label>`).join('')}</div>
    <p class="small" id="mg-name" style="margin:10px 0 0"></p>
    <div class="actions"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn primary" value="ok">Zusammenlegen</button></div>`,
  () => {
    const sel = cand.filter((c) => $(`[data-mg="${c.id}"]`).checked), chs = base ? [base, ...sel] : sel;
    if (chs.length < 2) { toast('Bitte Kapitel auswählen'); return false; }
    if (new Set(chs.map((c) => c.lang)).size > 1) { toast('Nur Kapitel derselben Sprache'); return false; }
  });
  $$('[data-mg]').forEach((x) => (x.onchange = preview));
  preview();
  if ((await p) !== 'ok') return;
  const sel = cand.filter((c) => $(`[data-mg="${c.id}"]`).checked);
  const chs = base ? [base, ...sel] : sel;
  const name = mergedName(chs);
  const target = mergeInto(chs[0], chs.slice(1));
  target.name = name;
  save();
  toast(`🔗 ${plural(chs.length, 'Kapitel', 'Kapitel')} zusammengelegt`);
  go('chapter', { id: target.id });
}

function importPack(pack) {
  if (!pack || !LANGS[pack.lang] || !Array.isArray(pack.cards)) throw new Error('format');
  const mergedInto = mergeReplaced(pack);
  let ch = mergedInto || packTarget(pack.id);
  let created = false;
  if (!ch) {
    ch = { id: uid(), name: pack.name || 'Neues Kapitel', lang: pack.lang, testDate: '', archived: false, created: Date.now(), source: pack.id || '' };
    db.chapters.push(ch);
    created = true;
  }
  const byForeign = new Map(cardsOf(ch.id).map((c) => [c.foreign.trim().toLowerCase(), c]));
  let added = 0, sentences = 0;
  pack.cards.forEach((row) => {
    const [f, g, ex, exDe] = Array.isArray(row) ? row : [row.foreign, row.german, row.example, row.exampleDe];
    if (!f || !g) return;
    const k = String(f).trim().toLowerCase();
    let c = byForeign.get(k);
    if (!c) {
      c = newCard(ch.id, String(f), String(g));
      db.cards.push(c);
      byForeign.set(k, c);
      added++;
    }
    if (ex && !c.example) { c.example = String(ex); c.exampleDe = exDe ? String(exDe) : ''; sentences++; }
  });
  if (pack.testDate && !ch.testDate && pack.testDate >= dayKey()) ch.testDate = pack.testDate;
  save();
  return { created, added, sentences, chapter: ch };
}

/* ---------- Prüfung (Vokabeltest & Lückentext) ----------
   Läuft parallel zum Karteikasten und verändert keine Fächer.
   Lückentexte nutzen gespeicherte Beispielsätze – keine KI zur Laufzeit. */
function parseCloze(card) {
  const ex = (card.example || '').trim();
  if (!ex) return null;
  const m = ex.match(/^(.*?)\[([^\]]+)\](.*)$/);
  if (m) return { before: m[1], gap: m[2].trim(), after: m[3] };
  // Ohne Klammern: Vokabel (ohne Artikel / "to") im Satz suchen
  const base = card.foreign.split(/[,;/]/)[0].replace(/\([^)]*\)/g, '').trim().replace(/^to /i, '');
  const cands = [base, base.replace(ARTICLES, '')].filter((x) => x.length >= 2);
  for (const c of cands) {
    const i = ex.toLowerCase().indexOf(c.toLowerCase());
    if (i >= 0) return { before: ex.slice(0, i), gap: ex.slice(i, i + c.length), after: ex.slice(i + c.length) };
  }
  return null;
}
const clozeCards = (cards) => cards.filter((c) => parseCloze(c));
function gradeFor(ratio) {
  // Üblicher Notenschlüssel (kann je nach Schule/Lehrkraft abweichen)
  const pct = ratio * 100;
  return pct >= 92 ? 1 : pct >= 81 ? 2 : pct >= 67 ? 3 : pct >= 50 ? 4 : pct >= 30 ? 5 : 6;
}
function lastExam(ch) {
  const e = (ch.exams || [])[ch.exams?.length - 1];
  if (!e) return '';
  return `${Math.round((e.score / e.total) * 100)} % · Note ${gradeFor(e.score / e.total)}`;
}

let exam = null;
function startExam(ch, type) {
  const cs = cardsOf(ch.id);
  const items = type === 'cloze'
    ? shuffle(clozeCards(cs)).map((c) => ({ id: c.id, kind: 'cloze' }))
    : shuffle(cs).map((c) => ({ id: c.id, kind: 'word' }));
  if (items.length < 3) return toast('Zu wenige Vokabeln für eine Prüfung');
  exam = { chId: ch.id, type, items, idx: 0, answers: [], start: Date.now() };
  go('exam');
}

views.exam = () => {
  if (!exam) return go('home');
  const ch = chapter(exam.chId);
  if (!ch) { exam = null; return go('home'); }
  if (exam.idx >= exam.items.length) return finishExam();
  const it = exam.items[exam.idx];
  const card = db.cards.find((c) => c.id === it.id);
  if (!card) { exam.items.splice(exam.idx, 1); return render(); }
  const L = LANGS[ch.lang];
  const cl = it.kind === 'cloze' ? parseCloze(card) : null;
  const pct = (exam.idx / exam.items.length) * 100;
  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="quit" aria-label="Prüfung abbrechen">✕</button><div class="progress"><div style="width:${pct}%;background:linear-gradient(90deg,#b794ff,var(--purple))"></div></div><span class="small" style="font-weight:900">${exam.idx + 1}/${exam.items.length}</span></div>
    <div class="card quiz">
      <span class="dir" style="background:var(--purple-soft);color:var(--purple)">🎓 ${exam.type === 'cloze' ? 'Lückentext' : 'Vokabeltest'} · ${L.flag} ${esc(ch.name)}</span>
      ${cl ? `
        <div class="cloze">${esc(cl.before)}<span class="gap">?</span>${esc(cl.after)}</div>
        <div class="muted small">Gesuchtes Wort: <strong style="color:var(--text)">${esc(card.german)}</strong></div>
        ${card.exampleDe ? `<div class="muted tiny" style="margin-top:4px">${esc(card.exampleDe)}</div>` : ''}`
      : `<div class="tiny muted" style="margin-top:10px">Wie heißt das auf ${L.name}?</div><div class="word">${esc(card.german)}</div>`}
      <form id="eform" style="margin-top:18px">
        <input type="text" id="eans" placeholder="${cl ? 'Wort für die Lücke …' : `Auf ${L.name} …`}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next">
        ${ch.lang === 'fr' ? `<div class="accents">${FR_ACCENTS.map((a) => `<button type="button" data-a="${a}">${a}</button>`).join('')}</div>` : ''}
        <div class="grid2" style="margin-top:14px">
          <button type="button" class="btn" id="skip">Weiß nicht</button>
          <button class="btn primary" style="background:var(--purple);box-shadow:0 5px 0 #6d3fd6">Weiter ›</button>
        </div>
      </form>
    </div>`;
  const inp = $('#eans');
  setTimeout(() => inp.focus(), 60);
  $$('.accents button').forEach((b) => (b.onclick = () => {
    const s0 = inp.selectionStart ?? inp.value.length, e0 = inp.selectionEnd ?? s0;
    inp.value = inp.value.slice(0, s0) + b.dataset.a + inp.value.slice(e0);
    inp.focus();
    inp.setSelectionRange(s0 + 1, s0 + 1);
  }));
  const next = (given) => {
    const expected = cl ? cl.gap : card.foreign;
    const res = given ? check(given, expected) : 'wrong';
    exam.answers.push({ id: card.id, kind: it.kind, given, expected, ok: res === 'right', near: res === 'accent' || res === 'typo' });
    exam.idx++;
    render();
  };
  $('#eform').onsubmit = (e) => { e.preventDefault(); if (!inp.value.trim()) return inp.focus(); next(inp.value.trim()); };
  $('#skip').onclick = () => next('');
  $('#quit').onclick = async () => {
    if (!(await confirmDlg('Prüfung abbrechen?', 'Die Prüfung wird nicht gewertet.', 'Abbrechen'))) return;
    const id = exam.chId;
    exam = null;
    go('chapter', { id });
  };
};

function finishExam() {
  const ch = chapter(exam.chId);
  const score = exam.answers.filter((a) => a.ok).length;
  const total = exam.answers.length;
  const rec = { date: Date.now(), type: exam.type, score, total };
  ch.exams = ch.exams || [];
  ch.exams.push(rec);
  const d = dayRec();
  d.exams.push({ ch: ch.id, type: exam.type, score, total });
  d.secs += Math.min((Date.now() - exam.start) / 1000, total * 90);
  save();
  exam.result = rec;
  go('examResult');
}

views.examResult = () => {
  if (!exam || !exam.result) return go('home');
  const ch = chapter(exam.chId);
  const { score, total } = exam.result;
  const ratio = score / total;
  const note = gradeFor(ratio);
  const wrongIds = exam.answers.filter((a) => !a.ok).map((a) => a.id);
  const recips = db.parent.recipients;
  const k = dayKey();
  app.innerHTML = `
    <div class="hero center" style="background:linear-gradient(135deg,#8b5cf6 0%,#3d8bff 100%);box-shadow:0 10px 24px rgba(110,90,240,.3)">
      <div style="font-size:56px;position:relative;z-index:1">${note <= 2 ? '🏆' : note <= 3 ? '👍' : '📚'}</div>
      <div class="num" style="position:relative;z-index:1">${score}/${total}</div>
      <div class="lbl" style="position:relative;z-index:1">${Math.round(ratio * 100)} % – das wäre etwa eine ${note}</div>
      <div class="chips" style="justify-content:center"><span class="chip">🎓 ${exam.type === 'cloze' ? 'Lückentext' : 'Vokabeltest'} · ${esc(ch.name)}</span></div>
    </div>
    ${badgeBanner(exam.freshBadges || (exam.freshBadges = checkBadges()))}
    <h2>Auswertung</h2>
    <div class="list">${exam.answers.map((a) => {
      const c = db.cards.find((x) => x.id === a.id);
      const cl = a.kind === 'cloze' && c ? parseCloze(c) : null;
      return `<div class="vocab" style="cursor:default;align-items:flex-start">
        <span style="font-size:20px">${a.ok ? '✅' : a.near ? '🟡' : '❌'}</span>
        <div class="grow">
          ${cl ? `<div class="small">${esc(cl.before)}<strong style="color:var(--ok-dark)">${esc(cl.gap)}</strong>${esc(cl.after)}</div>` : `<div class="f">${esc(a.expected)}</div><div class="g">${esc(c ? c.german : '')}</div>`}
          ${a.ok ? '' : `<div class="tiny" style="color:var(--bad-dark);margin-top:2px">Deine Antwort: ${a.given ? esc(a.given) : '—'}${a.near ? ' (fast – Rechtschreibung)' : ''}</div>`}
        </div></div>`;
    }).join('')}</div>
    <p class="muted tiny" style="margin-top:8px">Die Note ist nur eine Schätzung nach einem üblichen Notenschlüssel – in deiner Schule kann er anders sein.</p>
    <div class="stack" style="margin-top:18px">
      ${wrongIds.length ? `<button class="btn primary big block" id="practice">Fehler jetzt üben (${wrongIds.length}) 💪</button>` : ''}
      ${recips.map((r) => `<a class="btn wa block" href="${esc(waLink(r.number, buildReport(k)))}" target="_blank" rel="noopener" data-sent="${k}|${r.id}">📨 Bericht an ${esc(r.name)} senden</a>`).join('')}
      <button class="btn block" id="done">Fertig</button>
    </div>`;
  if (note <= 2) confetti();
  $('#done').onclick = () => { const id = exam.chId; exam = null; go('chapter', { id }); };
  const pr = $('#practice');
  if (pr) pr.onclick = () => {
    const cards = wrongIds.map((id) => db.cards.find((c) => c.id === id)).filter(Boolean);
    const id = exam.chId;
    exam = null;
    state = { view: 'chapter', id };
    startSession(cards, 'Prüfungsfehler', true);
  };
  $$('[data-sent]').forEach((a) => a.addEventListener('click', () => {
    const [kk, rid] = a.dataset.sent.split('|');
    dayRec(kk).sent[rid] = Date.now();
    save();
    a.textContent = '✓ Bericht geöffnet';
  }));
};

/* ---------- Kapitel per Nachricht senden / einfügen ----------
   Das Kapitel wird als kurzer Text-Code verschickt (komprimiert, Base64). Kein Server: die Nachricht geht
   z. B. per WhatsApp an das Kind, das sie kopiert und in der App einfügt. Erneutes Senden ergänzt nur neue Wörter. */
const b64url = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64url = (t) => { const s = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4)); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
async function encodeChapterCode(pack) {
  const json = JSON.stringify(pack);
  if (typeof CompressionStream === 'function') {
    try {
      const out = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
      return 'VT1:' + b64url(out);
    } catch (e) { /* ohne Komprimierung weiter */ }
  }
  return 'VT0:' + b64url(new TextEncoder().encode(json));
}
async function decodeChapterCode(text) {
  const i = text.search(/VT[01]:/);
  if (i < 0) throw new Error('nocode');
  const kind = text[i + 2], code = (text.slice(i + 4).replace(/\s+/g, '').match(/^[A-Za-z0-9_-]+/) || [''])[0];
  const bytes = unb64url(code);
  const json = kind === '1'
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
    : new TextDecoder().decode(bytes);
  const pack = JSON.parse(json);
  if (pack.type === 'vokabel-paket') {
    // Paket = mehrere Kapitel in einem Code (z. B. eine ganze Unit mit Stationen und Boxen)
    if (!Array.isArray(pack.chapters) || !pack.chapters.length) throw new Error('format');
    pack.chapters.forEach((c) => { if (!LANGS[c.lang] || !Array.isArray(c.cards)) throw new Error('format'); });
    return pack;
  }
  if (pack.type !== 'vokabel-kapitel') throw new Error('format');
  return pack;
}
function chapterPack(ch) {
  return {
    type: 'vokabel-kapitel', id: ch.source || 'k-' + ch.id, name: ch.name, lang: ch.lang,
    ...(ch.testDate && ch.testDate >= dayKey() ? { testDate: ch.testDate } : {}),
    cards: cardsOf(ch.id).map((c) => (c.example ? [c.foreign, c.german, c.example, c.exampleDe || ''] : [c.foreign, c.german])),
  };
}
async function sendChapter(ch) {
  const pack = chapterPack(ch);
  if (!pack.cards.length) return toast('Das Kapitel hat noch keine Vokabeln');
  const code = await encodeChapterCode(pack);
  const t = pack.testDate ? ` · Test am ${fmtDate(keyToTime(pack.testDate), { day: '2-digit', month: '2-digit' })}` : '';
  const text = `📚 Vokabeln: „${ch.name}“ (${LANGS[ch.lang].flag} ${plural(pack.cards.length, 'Vokabel', 'Vokabeln')}${t})\n`
    + `So geht's: Diese Nachricht lange drücken → Kopieren → im Vokabeltrainer „📥 Kapitel einfügen“ tippen.\n\n${code}`;
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('Kopiert – jetzt in WhatsApp einfügen und senden'); return; } catch (e) { /* weiter */ }
  dialog(`<h3>Kapitel senden</h3><p class="small muted">Diesen Text kopieren und per WhatsApp schicken:</p>
    <textarea readonly style="min-height:200px">${esc(text)}</textarea>
    <div class="actions"><button class="btn primary" value="ok">Fertig</button></div>`);
}
async function pasteChapterDialog(presetFolder) {
  if (typeof presetFolder !== 'string') presetFolder = state.view === 'folder' ? state.id : '';
  const p = dialog(`<h3>📥 Kapitel einfügen</h3>
    <p class="small muted">Nachricht in WhatsApp lange drücken → <strong>Kopieren</strong>. Dann hier einfügen:</p>
    <button type="button" class="btn teal block" id="pc-clip">📋 Aus der Zwischenablage einfügen</button>
    <textarea id="pc-text" placeholder="… oder hier einfügen (lange drücken → Einsetzen)" style="min-height:120px;margin-top:10px"></textarea>
    <div class="actions"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn primary" value="ok">Weiter</button></div>`,
  (form) => { if (!$('#pc-text', form).value.trim()) { toast('Bitte zuerst die Nachricht einfügen'); return false; } });
  $('#pc-clip').onclick = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) { $('#pc-text').value = t; return; } } catch (e) { /* nicht erlaubt */ }
    toast('Bitte lange ins Feld drücken und „Einsetzen“ wählen');
    $('#pc-text').focus();
  };
  if ((await p) !== 'ok') return;
  let pack;
  try { pack = await decodeChapterCode($('#pc-text').value); } catch (e) { return toast('In diesem Text ist kein Kapitel-Code – bitte die ganze Nachricht kopieren'); }
  if (pack.type === 'vokabel-paket') return importPaketDialog(pack, presetFolder);
  const exists = packTarget(pack.id);
  const ok = await dialog(`<h3>${LANGS[pack.lang].flag} ${esc(pack.name)}</h3>
    <p>${plural(pack.cards.length, 'Vokabel', 'Vokabeln')}${pack.testDate ? ` · 📅 Test am ${fmtDate(keyToTime(pack.testDate), { weekday: 'short', day: '2-digit', month: '2-digit' })}` : ''}</p>
    <p class="muted small">${exists ? 'Das Kapitel hast du schon – es werden nur neue Vokabeln ergänzt. Dein Lernstand bleibt erhalten.' : 'Das Kapitel wird neu angelegt.'}</p>
    ${!exists && db.folders.length ? folderSelect(presetFolder) : ''}
    <div class="actions"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn primary" value="ok">Übernehmen</button></div>`);
  if (ok !== 'ok') return;
  const fsel = $('#fsel') ? $('#fsel').value : presetFolder;
  const r = importPack(pack);
  if (r.created) { r.chapter.folderId = await folderFromSelect(fsel); save(); }
  toast(r.created ? `🎉 „${pack.name}“ mit ${plural(r.added, 'Vokabel', 'Vokabeln')} übernommen` : r.added ? `${plural(r.added, 'neue Vokabel', 'neue Vokabeln')} ergänzt` : 'Schon alles da ✓');
  go('chapter', { id: r.chapter.id });
}

async function importPaketDialog(pkg, presetFolder = '') {
  const total = pkg.chapters.reduce((n, c) => n + c.cards.length, 0);
  const existing = pkg.chapters.map((c) => packTarget(c.id) || (c.replaces || []).map((id) => packTarget(id)).find(Boolean)).filter(Boolean);
  const merging = pkg.chapters.some((c) => (c.replaces || []).some((id) => db.chapters.some((x) => x.source === id)));
  const known = existing.length;
  const prevFolder = (existing.find((c) => folder(c.folderId)) || {}).folderId || '';
  const ok = await dialog(`<h3>📦 ${esc(pkg.name || 'Kapitel-Paket')}</h3>
    <p>${plural(pkg.chapters.length, 'Kapitel', 'Kapitel')} · ${plural(total, 'Vokabel', 'Vokabeln')}</p>
    <ul class="small" style="margin:6px 0 0 18px;max-height:220px;overflow:auto;outline:none">${pkg.chapters.map((c) => `<li>${LANGS[c.lang].flag} ${esc(c.name)} <span class="muted">(${c.cards.length})</span></li>`).join('')}</ul>
    <p class="muted small" style="margin-top:8px">${merging ? 'Kleine Kapitel werden zusammengelegt – der Lernstand (Fächer, Testtermine, Ordner) bleibt erhalten.' : known ? 'Vorhandene Kapitel werden nur um neue Vokabeln ergänzt – der Lernstand bleibt erhalten.' : 'Die Kapitel werden neu angelegt.'}</p>
    ${known < pkg.chapters.length ? folderSelect(presetFolder || prevFolder) : ''}
    <div class="actions"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn primary" value="ok">Übernehmen</button></div>`);
  if (ok !== 'ok') return;
  const fid = $('#fsel') ? await folderFromSelect($('#fsel').value) : '';
  let created = 0, added = 0;
  pkg.chapters.forEach((c) => { const r = importPack({ ...c, type: 'vokabel-kapitel' }); if (r.created) { created++; r.chapter.folderId = fid; } added += r.added; });
  save();
  toast(added ? `🎉 ${plural(added, 'Vokabel', 'Vokabeln')} in ${plural(pkg.chapters.length, 'Kapitel', 'Kapiteln')} übernommen` : 'Schon alles da ✓');
  if (fid || prevFolder) go('folder', { id: fid || prevFolder }); else go('home');
}

/* ---------- Kapitel teilen ---------- */
async function shareChapter(ch) {
  const pack = {
    type: 'vokabel-kapitel',
    id: ch.source || 'k-' + ch.id,
    name: ch.name,
    lang: ch.lang,
    cards: cardsOf(ch.id).map((c) => (c.example ? [c.foreign, c.german, c.example, c.exampleDe || ''] : [c.foreign, c.german])),
  };
  const name = `kapitel-${ch.name.toLowerCase().replace(/[^a-z0-9äöüéèàç]+/g, '-')}.json`;
  const file = new File([JSON.stringify(pack, null, 1)], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: ch.name }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- Foto nur für die Prüfung (wird nicht gespeichert) ---------- */
async function compressPhoto(file, crop) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const { sx, sy, sw, sh } = cropRect(img, crop);
    const scale = Math.min(1, 1600 / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.round(sw * scale);
    c.height = Math.round(sh * scale);
    c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.72));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Mittlere Buchspalte als Beispielsatz übernehmen, wenn sie das Wort enthält
function exampleFrom(mid, foreign) {
  if (!mid) return '';
  const t = cleanSide(mid);
  if (t.split(/\s+/).length < 3 || isPhonetic(mid)) return '';
  const base = cleanSide(foreign || '').replace(/^to /i, '').replace(ARTICLES, '').toLowerCase();
  return base.length >= 2 && t.toLowerCase().includes(base) ? t : '';
}

function showImage(url) {
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<img src="${url}" alt="Buchseite"><div class="muted tiny" style="color:#fff;margin-top:8px">Zum Schließen tippen · mit zwei Fingern zoomen</div>`;
  o.onclick = () => o.remove();
  document.body.appendChild(o);
}


/* ---------- Sicherung ---------- */
async function exportData() {
  const json = JSON.stringify(Object.assign({ type: 'vokabeltrainer-sicherung' }, db));
  const safeName = (db.profile.name || 'kind').toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-');
  const name = `vokabeln-${safeName}-${dayKey()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Vokabel-Sicherung' });
      db.lastBackup = Date.now();
      save();
      toast('Sicherung erstellt ✓');
      render();
      return;
    }
  } catch (e) {
    if (e.name === 'AbortError') return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  db.lastBackup = Date.now();
  save();
  toast('Sicherung erstellt ✓');
  render();
}

async function importFile(file) {
  let d;
  try {
    d = JSON.parse(await file.text());
  } catch (e) {
    return toast('Diese Datei kann ich nicht lesen');
  }
  try {
    if (d.type === 'vokabel-kapitel') {
      const r = importPack(d);
      toast(`🎉 ${plural(r.added, 'Vokabel', 'Vokabeln')}${r.sentences ? ` und ${r.sentences} Beispielsätze` : ''} in „${r.chapter.name}“ geladen`);
      return go('chapter', { id: r.chapter.id });
    }
    if (!Array.isArray(d.chapters) || !Array.isArray(d.cards)) throw new Error('format');
    const fresh = !db.cards.length && !db.chapters.length;
    let mode = 'replace';
    if (!fresh) {
      mode = await dialog(`<h3>Sicherung laden</h3>
        <p>${plural(d.chapters.length, 'Kapitel', 'Kapitel')} und ${plural(d.cards.length, 'Vokabel', 'Vokabeln')}${d.profile?.name ? ` von ${esc(d.profile.name)}` : ''} gefunden.</p>
        <p class="muted small">„Ergänzen“ fügt fehlende Kapitel und Vokabeln hinzu. „Ersetzen“ überschreibt alles auf diesem Handy.</p>
        <div class="actions"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn" value="merge">Ergänzen</button><button class="btn danger" value="replace">Ersetzen</button></div>`);
    }
    if (mode === 'replace') {
      const { type, ...rest } = d;
      db = migrate(rest);
    } else if (mode === 'merge') {
      const chIds = new Set(db.chapters.map((c) => c.id));
      const cIds = new Set(db.cards.map((c) => c.id));
      d.chapters.forEach((c) => !chIds.has(c.id) && db.chapters.push(c));
      const fIds = new Set(db.folders.map((f) => f.id));
      (d.folders || []).forEach((f) => !fIds.has(f.id) && db.folders.push(f));
      d.cards.forEach((c) => !cIds.has(c.id) && db.cards.push(c));
      Object.entries(d.days || {}).forEach(([k, v]) => { if (!db.days[k]) db.days[k] = v; });
      db = migrate(db);
    } else return;
    save();
    toast('Sicherung geladen ✓');
    go('home');
  } catch (e) {
    toast('Diese Datei ist keine gültige Sicherung');
  }
}

/* ---------- Unregelmäßige Verben (Englisch) ----------
   Fertige Liste gängiger Verben (Klassen 5–8, Allgemeinwissen) + eigene Ergänzungen.
   Abgefragt werden Simple Past und Past Participle; Grundform und Deutsch sind vorgegeben.
   Mehrere richtige Formen mit „/“ (learnt/learned); bei „be“ müssen beide Formen (was/were) genannt werden. */
const IRREGULAR_VERBS = [
  ['be', 'was/were', 'been', 'sein'],
  ['become', 'became', 'become', 'werden'],
  ['begin', 'began', 'begun', 'beginnen, anfangen'],
  ['bite', 'bit', 'bitten', 'beißen'],
  ['blow', 'blew', 'blown', 'blasen, wehen'],
  ['break', 'broke', 'broken', 'brechen, kaputt machen'],
  ['bring', 'brought', 'brought', 'bringen, mitbringen'],
  ['build', 'built', 'built', 'bauen'],
  ['burn', 'burnt/burned', 'burnt/burned', 'brennen, verbrennen'],
  ['buy', 'bought', 'bought', 'kaufen'],
  ['catch', 'caught', 'caught', 'fangen'],
  ['choose', 'chose', 'chosen', 'wählen, aussuchen'],
  ['come', 'came', 'come', 'kommen'],
  ['cost', 'cost', 'cost', 'kosten'],
  ['cut', 'cut', 'cut', 'schneiden'],
  ['dig', 'dug', 'dug', 'graben'],
  ['do', 'did', 'done', 'tun, machen'],
  ['draw', 'drew', 'drawn', 'zeichnen'],
  ['dream', 'dreamt/dreamed', 'dreamt/dreamed', 'träumen'],
  ['drink', 'drank', 'drunk', 'trinken'],
  ['drive', 'drove', 'driven', 'fahren'],
  ['eat', 'ate', 'eaten', 'essen'],
  ['fall', 'fell', 'fallen', 'fallen'],
  ['feed', 'fed', 'fed', 'füttern'],
  ['feel', 'felt', 'felt', 'fühlen, sich fühlen'],
  ['fight', 'fought', 'fought', 'kämpfen'],
  ['find', 'found', 'found', 'finden'],
  ['fly', 'flew', 'flown', 'fliegen'],
  ['forget', 'forgot', 'forgotten', 'vergessen'],
  ['freeze', 'froze', 'frozen', 'frieren, gefrieren'],
  ['get', 'got', 'got', 'bekommen, holen, werden'],
  ['give', 'gave', 'given', 'geben'],
  ['go', 'went', 'gone', 'gehen, fahren'],
  ['grow', 'grew', 'grown', 'wachsen'],
  ['hang', 'hung', 'hung', 'hängen'],
  ['have', 'had', 'had', 'haben'],
  ['hear', 'heard', 'heard', 'hören'],
  ['hide', 'hid', 'hidden', 'verstecken'],
  ['hit', 'hit', 'hit', 'schlagen, treffen'],
  ['hold', 'held', 'held', 'halten'],
  ['hurt', 'hurt', 'hurt', 'verletzen, wehtun'],
  ['keep', 'kept', 'kept', 'behalten'],
  ['know', 'knew', 'known', 'wissen, kennen'],
  ['lay', 'laid', 'laid', 'legen'],
  ['lead', 'led', 'led', 'führen'],
  ['learn', 'learnt/learned', 'learnt/learned', 'lernen'],
  ['leave', 'left', 'left', 'verlassen, weggehen'],
  ['lend', 'lent', 'lent', 'leihen, verleihen'],
  ['let', 'let', 'let', 'lassen'],
  ['lie', 'lay', 'lain', 'liegen'],
  ['light', 'lit', 'lit', 'anzünden'],
  ['lose', 'lost', 'lost', 'verlieren'],
  ['make', 'made', 'made', 'machen, herstellen'],
  ['mean', 'meant', 'meant', 'bedeuten, meinen'],
  ['meet', 'met', 'met', 'treffen, kennenlernen'],
  ['pay', 'paid', 'paid', 'bezahlen'],
  ['put', 'put', 'put', 'legen, stellen'],
  ['read', 'read', 'read', 'lesen'],
  ['ride', 'rode', 'ridden', 'reiten, fahren (Rad)'],
  ['ring', 'rang', 'rung', 'klingeln, anrufen'],
  ['rise', 'rose', 'risen', 'steigen, aufgehen'],
  ['run', 'ran', 'run', 'rennen, laufen'],
  ['say', 'said', 'said', 'sagen'],
  ['see', 'saw', 'seen', 'sehen'],
  ['sell', 'sold', 'sold', 'verkaufen'],
  ['send', 'sent', 'sent', 'schicken, senden'],
  ['set', 'set', 'set', 'setzen, stellen'],
  ['shake', 'shook', 'shaken', 'schütteln'],
  ['shine', 'shone', 'shone', 'scheinen'],
  ['shoot', 'shot', 'shot', 'schießen'],
  ['show', 'showed', 'shown', 'zeigen'],
  ['shut', 'shut', 'shut', 'schließen'],
  ['sing', 'sang', 'sung', 'singen'],
  ['sink', 'sank', 'sunk', 'sinken'],
  ['sit', 'sat', 'sat', 'sitzen'],
  ['sleep', 'slept', 'slept', 'schlafen'],
  ['smell', 'smelt/smelled', 'smelt/smelled', 'riechen'],
  ['speak', 'spoke', 'spoken', 'sprechen'],
  ['spell', 'spelt/spelled', 'spelt/spelled', 'buchstabieren'],
  ['spend', 'spent', 'spent', 'ausgeben, verbringen'],
  ['stand', 'stood', 'stood', 'stehen'],
  ['steal', 'stole', 'stolen', 'stehlen'],
  ['stick', 'stuck', 'stuck', 'kleben, stecken'],
  ['swim', 'swam', 'swum', 'schwimmen'],
  ['take', 'took', 'taken', 'nehmen, bringen'],
  ['teach', 'taught', 'taught', 'unterrichten, beibringen'],
  ['tear', 'tore', 'torn', 'zerreißen'],
  ['tell', 'told', 'told', 'erzählen, sagen'],
  ['think', 'thought', 'thought', 'denken, glauben'],
  ['throw', 'threw', 'thrown', 'werfen'],
  ['understand', 'understood', 'understood', 'verstehen'],
  ['wake', 'woke', 'woken', 'aufwachen, wecken'],
  ['wear', 'wore', 'worn', 'tragen (Kleidung)'],
  ['win', 'won', 'won', 'gewinnen'],
  ['write', 'wrote', 'written', 'schreiben'],
];

function allVerbs() {
  const own = (db.ownVerbs || []).map((v) => ({ ...v, own: true }));
  const ownInf = new Set(own.map((v) => v.inf));
  return [...IRREGULAR_VERBS.filter(([inf]) => !ownInf.has(inf)).map(([inf, past, pp, de]) => ({ inf, past, pp, de, own: false })), ...own]
    .sort((a, b) => a.inf.localeCompare(b.inf));
}
function verbState(inf) {
  db.verbs = db.verbs || {};
  return db.verbs[inf] || (db.verbs[inf] = { on: false, box: 0, due: 0, right: 0, wrong: 0 });
}
const activeVerbs = () => allVerbs().filter((v) => verbState(v.inf).on);
const verbDue = (v) => verbState(v.inf).due <= Date.now();

// Antwort prüfen: bei mehreren Formen genügt eine; bei „be“ müssen „was“ und „were“ beide genannt sein
function checkVerbForm(given, correct, inf) {
  const opts = correct.toLowerCase().split('/').map((s) => s.trim());
  const parts = given.toLowerCase().replace(/[.!]/g, ' ').split(/\s*(?:\/|,|;|\bor\b|\band\b|\boder\b|\bund\b)\s*|\s+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return false;
  if (!parts.every((p) => opts.includes(p))) return false;
  return inf === 'be' ? opts.every((o) => parts.includes(o)) : true;
}

function gradeVerb(v, correct, wrongBefore) {
  const st = verbState(v.inf), today = startOfDay(), d = dayRec();
  d.verbs = d.verbs || { r: 0, w: 0 };
  if (correct) {
    if (wrongBefore) { st.box = 1; st.due = today + DAY; }
    else {
      st.right++; d.right++; d.verbs.r++;
      if (st.due <= Date.now() || st.box === 0) { st.box = Math.min(st.box + 1, 5); st.due = today + INTERVALS[st.box] * DAY; }
    }
  } else if (!wrongBefore) {
    st.wrong++; d.wrong++; d.verbs.w++;
    st.box = 1; st.due = Date.now();
  }
  st.seen = Date.now();
  save();
}

views.verbs = () => {
  const all = allVerbs();
  const act = all.filter((v) => verbState(v.inf).on);
  const due = act.filter(verbDue);
  const sure = act.filter((v) => verbState(v.inf).box >= 4).length;
  app.innerHTML = `
    <div class="topbar"><button class="iconbtn" id="back">‹</button><h1>🔤 Unregelmäßige Verben</h1></div>
    <div class="card">
      <div class="row spread"><strong>${act.length} von ${all.length} ausgewählt</strong><span class="muted small">${sure} sitzen sicher</span></div>
      ${distBar(act.map((v) => verbState(v.inf)))}${legend()}
      <div class="stack" style="margin-top:16px">
        <button class="btn primary big block" id="v-due" ${due.length ? '' : 'disabled'}>${due.length ? `${due.length} fällige üben 🚀` : act.length ? 'Gerade nichts fällig ✓' : 'Wähle zuerst unten Verben aus'}</button>
        <button class="btn teal-soft block" id="v-all" ${act.length ? '' : 'disabled'}>Alle ausgewählten üben</button>
      </div>
    </div>
    <h2>Welche Verben hattet ihr schon?</h2>
    <p class="muted small">Hake die Verben an, die ihr in der Schule schon gelernt habt. Nur angehakte werden abgefragt.</p>
    <div class="row wrap" style="margin-bottom:10px"><button class="btn" id="v-allon" style="min-height:44px">Alle anhaken</button><button class="btn" id="v-alloff" style="min-height:44px">Keine</button><button class="btn teal-soft" id="v-add" style="min-height:44px">+ Eigenes Verb</button></div>
    <input type="search" id="v-filter" placeholder="🔍 Verb suchen …" style="margin-bottom:12px">
    <div class="list" id="vlist">${all.map((v) => { const st = verbState(v.inf); return `
      <label class="vocab" data-q="${esc((v.inf + ' ' + v.past + ' ' + v.pp + ' ' + v.de).toLowerCase())}" style="cursor:pointer">
        <input type="checkbox" data-verb="${esc(v.inf)}" ${st.on ? 'checked' : ''} style="width:24px;height:24px;accent-color:var(--primary);flex:none">
        <div class="grow"><div class="f">${esc(v.inf)} – ${esc(v.past)} – ${esc(v.pp)}</div><div class="g">${esc(v.de)}${v.own ? ' · eigenes' : ''}</div></div>
        ${st.on ? `<i class="box-dot" style="background:var(--b${st.box})" title="${BOX_NAMES[st.box]}"></i>` : ''}
        ${v.own ? `<button type="button" class="iconbtn" data-delverb="${esc(v.inf)}" aria-label="Eigenes Verb löschen" style="min-width:40px;min-height:40px;box-shadow:none">🗑️</button>` : ''}
      </label>`; }).join('')}</div>`;
  $('#back').onclick = () => go('home');
  $('#v-due').onclick = () => startVerbSession(shuffle(due).slice(0, db.settings.sessionSize));
  $('#v-all').onclick = () => startVerbSession(shuffle(act).slice(0, Math.max(db.settings.sessionSize, 10)));
  $$('[data-verb]').forEach((cb) => (cb.onchange = () => { verbState(cb.dataset.verb).on = cb.checked; save(); }));
  const setAll = (on) => { all.forEach((v) => { verbState(v.inf).on = on; }); save(); render(); };
  $('#v-allon').onclick = () => setAll(true);
  $('#v-alloff').onclick = () => setAll(false);
  $('#v-add').onclick = addOwnVerb;
  $$('[data-delverb]').forEach((b) => (b.onclick = async (e) => {
    e.preventDefault();
    if (!(await confirmDlg('Eigenes Verb löschen?', `„${b.dataset.delverb}“ wird entfernt.`))) return;
    db.ownVerbs = (db.ownVerbs || []).filter((v) => v.inf !== b.dataset.delverb);
    delete db.verbs[b.dataset.delverb];
    save();
    render();
  }));
  const f = $('#v-filter');
  f.oninput = () => { const q = f.value.toLowerCase().trim(); $$('#vlist .vocab').forEach((el) => el.classList.toggle('hidden', q && !el.dataset.q.includes(q))); };
};

async function addOwnVerb() {
  const r = await dialog(`<h3>Eigenes Verb</h3>
    <label class="field" for="nv-inf">Grundform</label><input type="text" id="nv-inf" placeholder="z. B. swing" autocapitalize="off" autocorrect="off" spellcheck="false">
    <label class="field" style="margin-top:10px" for="nv-past">Simple Past</label><input type="text" id="nv-past" placeholder="z. B. swung" autocapitalize="off" autocorrect="off" spellcheck="false">
    <label class="field" style="margin-top:10px" for="nv-pp">Past Participle</label><input type="text" id="nv-pp" placeholder="z. B. swung" autocapitalize="off" autocorrect="off" spellcheck="false">
    <label class="field" style="margin-top:10px" for="nv-de">Deutsch</label><input type="text" id="nv-de" placeholder="z. B. schwingen" autocomplete="off">
    <p class="muted tiny" style="margin-top:6px">Zwei richtige Formen mit „/“ trennen, z. B. learnt/learned.</p>
    <div class="actions"><button class="btn ghost" value="cancel">Abbrechen</button><button class="btn primary" value="ok">Hinzufügen</button></div>`,
  (form) => { if (['nv-inf', 'nv-past', 'nv-pp', 'nv-de'].some((id) => !$('#' + id, form).value.trim())) { toast('Bitte alle vier Felder ausfüllen'); return false; } });
  if (r !== 'ok') return;
  const v = { inf: $('#nv-inf').value.trim().toLowerCase().replace(/^to /, ''), past: $('#nv-past').value.trim().toLowerCase(), pp: $('#nv-pp').value.trim().toLowerCase(), de: $('#nv-de').value.trim() };
  db.ownVerbs = (db.ownVerbs || []).filter((x) => x.inf !== v.inf).concat([v]);
  verbState(v.inf).on = true;
  save();
  toast('Verb hinzugefügt ✓');
  render();
}

let vsession = null;
function startVerbSession(list) {
  if (!list.length) return toast('Keine Verben zum Üben');
  vsession = { queue: list.map((v) => v.inf), total: list.length, done: 0, wrongIds: new Set(), introduced: new Set(), firstTryRight: 0, last: Date.now() };
  dayRec().sessions++;
  save();
  go('verbLearn');
}

views.verbLearn = () => {
  if (!vsession) return go('verbs');
  if (!vsession.queue.length) return go('verbSummary');
  const v = allVerbs().find((x) => x.inf === vsession.queue[0]);
  if (!v) { vsession.queue.shift(); vsession.total--; return render(); }
  const st = verbState(v.inf);
  const pct = (vsession.done / vsession.total) * 100;
  const forms = `${v.inf} – ${v.past} – ${v.pp}`;
  const sayForms = () => speak(`${v.inf}, ${v.past.replace('/', ' or ')}, ${v.pp.replace('/', ' or ')}`, 'en');
  const top = `<div class="topbar"><button class="iconbtn" id="quit" aria-label="Beenden">✕</button><div class="progress"><div style="width:${pct}%"></div></div><span class="small" style="font-weight:900">${vsession.done}/${vsession.total}</span></div>`;
  const quit = () => { $('#quit').onclick = () => { vsession = null; go('verbs'); }; };

  // Neues Verb: erst kennenlernen
  if (st.box === 0 && !vsession.introduced.has(v.inf) && !vsession.wrongIds.has(v.inf)) {
    app.innerHTML = `${top}
      <div class="card quiz">
        <span class="dir en">✨ Neues Verb</span>
        <div class="muted small" style="margin-top:12px">${esc(v.de)}</div>
        <div class="word">${esc(forms)}</div>
        ${speakBtn('id="say"')}
        <div class="banner yellow" style="text-align:left"><span class="ico">🗣️</span><div class="small">Sprich die drei Formen zweimal laut nach: <strong>${esc(forms)}</strong></div></div>
        <button class="btn primary big block" id="gotit" style="margin-top:16px">Hab's mir gemerkt ›</button>
      </div>`;
    quit();
    $('#say').onclick = sayForms;
    setTimeout(sayForms, 300);
    $('#gotit').onclick = () => { vsession.introduced.add(v.inf); vsession.queue.shift(); vsession.queue.splice(Math.min(2, vsession.queue.length), 0, v.inf); render(); };
    return;
  }

  app.innerHTML = `${top}
    <div class="card quiz" id="qcard">
      <span class="dir en">🔤 Unregelmäßiges Verb</span>
      <div class="muted small" style="margin-top:10px">${esc(v.de)}${vsession.wrongIds.has(v.inf) ? ' · Nochmal probieren 💪' : ''}</div>
      <div class="word">${esc(v.inf)}</div>
      <form id="vform" style="text-align:left">
        <label class="field" for="vpast">Simple Past</label>
        <input type="text" id="vpast" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next">
        <label class="field" for="vpp" style="margin-top:10px">Past Participle</label>
        <input type="text" id="vpp" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
        <div class="grid2" style="margin-top:14px"><button type="button" class="btn" id="vdunno">🤷 Weiß nicht</button><button class="btn primary">Prüfen ✓</button></div>
      </form>
      <div id="varea"></div>
    </div>`;
  quit();
  const ip = $('#vpast'), ipp = $('#vpp');
  setTimeout(() => ip.focus(), 60);
  ip.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ipp.focus(); } };
  const show = (gp, gpp) => {
    const okP = checkVerbForm(gp, v.past, v.inf), okPP = checkVerbForm(gpp, v.pp, v.inf);
    const correct = okP && okPP;
    sound(correct);
    if (!correct) $('#qcard').classList.add('shake');
    $('#vform').remove();
    const line = (label, given, sol, ok) => `<div style="margin-top:6px;color:var(--text)">${ok ? '✅' : '❌'} <b>${label}:</b> ${esc(sol)}${!ok && given ? ` <span class="muted small">(du: ${esc(given)})</span>` : ''}</div>`;
    $('#varea').innerHTML = `
      <div class="result ${correct ? 'ok' : 'bad'}" style="text-align:left"><strong>${correct ? pick(PRAISE) : given(gp, gpp) ? 'Nicht ganz.' : 'So heißt es:'}</strong>
        ${line('Simple Past', gp, v.past, okP)}${line('Past Participle', gpp, v.pp, okPP)}
        <div class="row" style="margin-top:10px;color:var(--text)">${speakBtn('id="say2"', true)}<span class="small"><strong>${esc(forms)}</strong></span></div>
        ${v.inf === 'be' && !correct ? '<div class="small muted" style="margin-top:6px">Tipp: Bei „be“ gehören beide Formen dazu: was/were.</div>' : ''}
      </div>
      <button class="btn ${correct ? 'ok' : 'primary'} big block" id="vnext" style="margin-top:16px">Weiter ›</button>`;
    $('#say2').onclick = sayForms;
    if (!correct) sayForms();
    $('#vnext').focus();
    $('#vnext').onclick = () => {
      const now = Date.now();
      dayRec().secs += Math.min((now - vsession.last) / 1000, 90);
      vsession.last = now;
      const wrongBefore = vsession.wrongIds.has(v.inf);
      gradeVerb(v, correct, wrongBefore);
      vsession.queue.shift();
      if (correct) { vsession.done++; if (!wrongBefore) vsession.firstTryRight++; }
      else { vsession.wrongIds.add(v.inf); vsession.queue.splice(Math.min(3, vsession.queue.length), 0, v.inf); }
      render();
    };
  };
  const given = (a, b) => (a || '').trim() || (b || '').trim();
  $('#vform').onsubmit = (e) => { e.preventDefault(); if (!ip.value.trim()) return ip.focus(); if (!ipp.value.trim()) return ipp.focus(); show(ip.value.trim(), ipp.value.trim()); };
  $('#vdunno').onclick = () => show('', '');
};

views.verbSummary = () => {
  const s = vsession;
  if (!s) return go('verbs');
  const pct = Math.round((s.firstTryRight / s.total) * 100);
  const wrong = [...s.wrongIds].map((inf) => allVerbs().find((v) => v.inf === inf)).filter(Boolean);
  const fresh = s.fresh || (s.fresh = checkBadges());
  app.innerHTML = `
    <div class="hero ${pct >= 80 ? 'done' : ''} center">
      <div style="font-size:60px;position:relative;z-index:1">${pct === 100 ? '🏆' : pct >= 80 ? '🎉' : '💪'}</div>
      <div class="num" style="position:relative;z-index:1">${pct} %</div>
      <div class="lbl" style="position:relative;z-index:1">${s.firstTryRight} von ${s.total} Verben auf Anhieb</div>
      <div style="text-align:left">${goalRing()}</div>
    </div>
    ${badgeBanner(fresh)}
    ${wrong.length ? `<h2>Diese Verben üben wir morgen nochmal</h2><div class="list">${wrong.map((v) => `<div class="vocab"><i class="box-dot" style="background:var(--b1)"></i><div class="grow"><div class="f">${esc(v.inf)} – ${esc(v.past)} – ${esc(v.pp)}</div><div class="g">${esc(v.de)}</div></div></div>`).join('')}</div>` : ''}
    <button class="btn primary big block" style="margin-top:20px" id="vdone">Fertig</button>`;
  if (pct >= 80 || fresh.length) confetti();
  $('#vdone').onclick = () => { vsession = null; go('verbs'); };
};

function verbTile() {
  const act = activeVerbs(), due = act.filter(verbDue).length;
  return `<h2>🔤 Extra</h2><div class="tiles"><button class="tile en" id="verbs-tile"><span class="flag">🔤</span>
    <div class="grow"><div class="row"><span class="title grow">Unregelmäßige Verben</span>${due ? `<span class="badge">${due}</span>` : ''}</div>
    <div class="muted small">${act.length ? `${act.length} ausgewählt · ${act.filter((v) => verbState(v.inf).box >= 4).length} sicher` : 'go – went – gone · Englisch'}</div></div><span class="chev">›</span></button></div>`;
}

// Offline-Speicher dieser App leeren und neu laden (Vokabeln bleiben erhalten – sie liegen nicht im Cache)
async function forceUpdate() {
  if (!navigator.onLine) return toast('Bitte zuerst mit dem Internet verbinden');
  toast('Suche nach Updates …');
  try {
    const scope = new URL('./', location.href).pathname;
    const regs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
    for (const r of regs) if (new URL(r.scope).pathname === scope) await r.unregister();
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith(scope) && !k.slice(scope.length).includes('/')).map((k) => caches.delete(k)));
  } catch (e) { /* trotzdem neu laden */ }
  setTimeout(() => location.reload(), 400);
}

// Beim Einrichten (Tipp auf „Los geht's!“, passiert pro Installation einmal): ein anonymes Signal „App wurde eingerichtet“.
// Bewusst OHNE Merker auf dem Gerät (nichts wird für den Zähler gespeichert oder ausgelesen), ohne Namen, ohne Cookies.
function countFirstStart() {
  if (!COUNTER_CODE) return;
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.src = `https://${COUNTER_CODE}.goatcounter.com/count?p=${encodeURIComponent(IS_TEST ? '/erster-start-test' : '/erster-start')}&r=${Math.random().toString(36).slice(2)}`;
}

function privacySection() {
  return `<h2>ℹ️ Datenschutz & Impressum</h2>
    <div class="card small">
      <details><summary style="font-weight:800;cursor:pointer">Was passiert mit meinen Daten?</summary>
        <ul style="padding-left:20px;margin:10px 0 0">
          <li><strong>Alles bleibt auf diesem Gerät:</strong> Vokabeln, Lernstand, Name und Einstellungen. Es gibt kein Konto und keinen Server.</li>
          <li><strong>Fotos</strong> werden nur auf dem Gerät gelesen und nach dem Speichern sofort verworfen.</li>
          <li><strong>Vorlesen</strong> nutzt die Sprachausgabe des Geräts.</li>
          <li><strong>Bereitstellung:</strong> Die App wird über GitHub Pages (GitHub Inc.) geladen. Dabei verarbeitet GitHub technisch notwendige Daten wie die IP-Adresse – wie bei jeder Webseite.</li>
          <li><strong>WhatsApp-Bericht, Sicherung, Kapitel teilen:</strong> nur, wenn du selbst tippst – dann an WhatsApp bzw. dorthin, wo du die Datei ablegst.</li>
          ${COUNTER_CODE ? `<li><strong>Zähler:</strong> Beim Einrichten der App wird einmal ein anonymer Seitenaufruf an GoatCounter gesendet, um zu zählen, wie oft die App eingerichtet wurde. Ohne Namen, ohne Inhalte, ohne Cookies; auf dem Gerät wird dafür nichts gespeichert.</li>` : ''}
          <li>Keine Werbung, keine Analyse-Werkzeuge, keine KI-Dienste.</li>
        </ul>
      </details>
      ${IMPRINT ? `<details style="margin-top:10px"><summary style="font-weight:800;cursor:pointer">Impressum</summary>
        <p style="margin:10px 0 0">${esc(IMPRINT.name)}<br>${esc(IMPRINT.address)}${IMPRINT.email ? `<br>${esc(IMPRINT.email)}` : ''}</p>
        <p class="muted tiny">Privates, nicht-kommerzielles Projekt.</p></details>` : ''}
    </div>`;
}

/* ---------- Start ---------- */
try { indexedDB.deleteDatabase('vokabeltrainer-fotos'); } catch (e) { /* nicht vorhanden */ }
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    reg.update().catch(() => {});
    // Beim Zurückholen der App aus dem Hintergrund nach Updates schauen
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}
