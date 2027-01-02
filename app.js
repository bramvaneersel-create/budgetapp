'use strict';
/* Jaarbudget — volledig offline. Geen enkele netwerkverbinding: alle gegevens
   blijven in de opslag van deze app op dit toestel. */
(function () {

/* ───────────── basis ───────────── */
// Profielen: elk profiel heeft zijn eigen opslag. Het hoofdprofiel blijft 'jaarbudget.v2' (bestaande gegevens).
const PROFILES = (() => { try { const p = JSON.parse(localStorage.getItem('jaarbudget.profiles')); if (Array.isArray(p) && p.length) return p; } catch (e) {} let fresh = false; try { fresh = !localStorage.getItem('jaarbudget.v2'); } catch (e) {}   // onbekend apparaat: nog niets opgeslagen → start met de setup wizard
  return [{ id: 'main', name: '', key: 'jaarbudget.v2', ...(fresh ? { wiz: true } : {}) }]; })();
const PROF = PROFILES.find(p => p.id === (localStorage.getItem('jaarbudget.profile') || 'main')) || PROFILES[0];
const KEY = PROF.key;
const saveProfiles = () => { try { localStorage.setItem('jaarbudget.profiles', JSON.stringify(PROFILES)); } catch (e) {} };
const switchProfile = id => { try { localStorage.setItem('jaarbudget.profile', id); } catch (e) {} location.reload(); };
const MON_NL = ['Jan','Feb','Mrt','Apr','Mei','Jun','Jul','Aug','Sep','Okt','Nov','Dec'];
const MON_EN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const LANG = {
  nl: { mon: MON_NL, monf: ['Januari','Februari','Maart','April','Mei','Juni','Juli','Augustus','September','Oktober','November','December'], wd: ['Zo','Ma','Di','Wo','Do','Vr','Za'], loc: 'nl-NL', dec: ',' },
  en: { mon: MON_EN, monf: ['January','February','March','April','May','June','July','August','September','October','November','December'], wd: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'], loc: 'en-IE', dec: '.' }
};
let MON, MONF, WD, nf0, nf2, DEC, LOC, LANG_CUR = 'nl';
function setLangFormats(l) {
  const L = LANG[l] || LANG.nl; LANG_CUR = LANG[l] ? l : 'nl'; MON = L.mon; MONF = L.monf; WD = L.wd; DEC = L.dec; LOC = L.loc;
  nf0 = new Intl.NumberFormat(L.loc, {style:'currency', currency:'EUR', maximumFractionDigits:0, minimumFractionDigits:0});
  nf2 = new Intl.NumberFormat(L.loc, {style:'currency', currency:'EUR', minimumFractionDigits:2, maximumFractionDigits:2});
}
setLangFormats('nl');
const INV_RE = /beleg|invest|aandel|\basn\b|etf|pensioen|crypto|trade ?republic|degiro|meesman|brand new day/i;
const isInv = l => l.type === 'overboeking' && (l.inv != null ? !!l.inv : INV_RE.test(l.name));
const LTYPES = [['inkomen','Inkomen'],['vast','Vaste lasten'],['sparen','Naar spaarrekening'],['overboeking','Overboeking']];
const eur = v => nf0.format(Math.round(v) || 0);
const eur2 = v => nf2.format(v || 0);
const eurS = v => (Math.round(v) > 0 ? '+' : '') + eur(v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sum = a => a.reduce((x, y) => x + (+y || 0), 0);
const r2 = v => Math.round(v * 100) / 100;
const z12 = () => Array(12).fill(0);
const stdev = a => { if (a.length < 2) return 0; const m = sum(a) / a.length; return Math.sqrt(sum(a.map(x => (x - m) ** 2)) / (a.length - 1)); };
const numIn = v => String(Math.round((+v || 0) * 100) / 100).replace('.', DEC);

const D = (y, m, d) => new Date(y, m, d, 12);
const iso = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
const fromIso = s => { const [a, b, c] = String(s).split('-').map(Number); return D(a, b - 1, c); };
const today = () => { const n = new Date(); return D(n.getFullYear(), n.getMonth(), n.getDate()); };
const addDays = (dt, n) => D(dt.getFullYear(), dt.getMonth(), dt.getDate() + n);
const dayDiff = (a, b) => Math.round((b - a) / 864e5);
const dShort = dt => `${dt.getDate()} ${MON[dt.getMonth()]}`;
const dLong = dt => `${WD[dt.getDay()]} ${dt.getDate()} ${MON[dt.getMonth()]}`;

/* ───────────── opslag ───────────── */
const KAS = { id: 'kas', name: 'Kasverschil', doel: 0, grens: 0, acct: 'spaar', vrij: false, sys: 'kas' };
/* ───────────── vermogen: beleggingen en andere bezittingen ─────────────
   Elke bezitting heeft een soort, een waarde begin jaar (per jaar), een verwacht rendement en eventueel
   een maandelijkse inleg (een overboeking uit je budget). Ingevoerde waarden zijn ankers; aankopen
   (zoals losse aandelen) tellen op bij de waarde. 'Nu' is altijd wat bekend is, zonder aangenomen
   rendement; alleen de prognose voor einde jaar rekent met het verwachte rendement. */
const ASSET_TYPES = [
  { id: 'rekening', nl: 'Beleggingsrekening', beleg: true, ret: 5 }, { id: 'aandelen', nl: 'Aandelen', beleg: true, ret: 7 },
  { id: 'crypto', nl: 'Crypto', beleg: true, ret: 0 }, { id: 'pensioen', nl: 'Pensioen', beleg: false, ret: 4 },
  { id: 'woning', nl: 'Woning', beleg: false, ret: 3 }, { id: 'auto', nl: 'Auto', beleg: false, ret: -15 },
  { id: 'rek', nl: 'Spaarrekening', beleg: false, ret: 0 }, { id: 'overig', nl: 'Overige bezitting', beleg: false, ret: 0 }];
const ASSET_COLORS = ['#3E5C8A', '#C2643A', '#2F8C8C', '#8C6D3E', '#B5527E', '#5E7D3A', '#6B6BB8'];
const aType = a => ASSET_TYPES.find(t => t.id === a.type) || ASSET_TYPES[ASSET_TYPES.length - 1];
const isBeleg = a => aType(a).beleg;
function defaultAssets() {
  return [{ id: 'beleg', type: 'rekening', name: 'Beleggingsrekening', line: '', ret: 5, start: {}, vals: [] },
          { id: 'aandelen', type: 'aandelen', name: 'Aandelen', line: 'none', ret: 7, start: {}, vals: [] }];
}
function defaultState() {
  return {
    version: 2,
    settings: { year: today().getFullYear(), payday: 15, startSavings: 0, interest: 2, invStart: 0, invReturn: 5, invLine: '', lang: LANG_CUR },
    assets: defaultAssets(),  // beleggingen en andere bezittingen
    startPre: true,
    budgets: {},  // budgetten van de andere jaren
    yearSet: {},  // per budgetjaar bewaard: startsaldi, rente, rendement, prognose begin jaar
    lines: [],   // inkomen / vast / sparen / overboeking, bedrag per maand
    dyme: [],    // budgetten die via Dyme worden bijgehouden: doel/grens per maand
    pots: [ { id: 'gez', name: 'Gezamenlijke rekening (extra)', doel: 0, grens: 0, acct: 'spaar', vrij: false },
            { id: 'cap', name: 'Belegging/Capex', doel: 0, grens: 0, acct: 'spaar', vrij: false }, { ...KAS } ],
    extraUit: [],  // overige uitgaven: { id, k, name, amt } (bijv. investeringen; alles wat niet in een budget past)
    extraInc: [],  // overige inkomsten: { id, k (maand 0–11), name, amt }
    moves: [], tx: [], catMap: {}, lastImport: null, demo: false
  };
}
function normalize(s) {
  const d = defaultState();
  const o = Object.assign(d, s, { settings: Object.assign(d.settings, s.settings) });
  if (!o.pots.some(p => p.sys === 'kas')) o.pots.push({ ...KAS });
  if (!Array.isArray(o.extraInc)) o.extraInc = [];
  if (!Array.isArray(o.extraUit)) o.extraUit = [];
  if (!o.yearSet || typeof o.yearSet !== 'object') o.yearSet = {};
  if (!o.budgets || typeof o.budgets !== 'object') o.budgets = {};
  const dedupe = arr => Array.isArray(arr) ? arr.filter((x, i) => arr.findIndex(y => y.id === x.id) === i) : arr;   // dubbele potten met hetzelfde id (oude importfout)
  o.pots = dedupe(o.pots); for (const b of Object.values(o.budgets)) if (b && b.pots) b.pots = dedupe(b.pots);
  // spaardoel zonder budget is geen uitgave maar een verplaatsing naar vrij spaargeld
  if (Array.isArray(o.moves)) for (const mv of o.moves) if (mv.kind === 'spaaruit' && mv.sp && !mv.tg && !mv.txId && !mv.debtX && mv.amt > 0) mv.kind = 'herv';
  // v137–139: gedeeld zonder eigen deel liet alleen het terug te ontvangen deel over; eigen deel (€ 0) terugzetten
  if (Array.isArray(o.tx)) for (const d of o.tx.filter(x => x.bud === '__deel')) {
    if (d.gid && o.tx.some(x => x.gid === d.gid && x.bud !== '__deel')) continue;
    const id = 'r' + Math.random().toString(36).slice(2, 11), gt = d.gid ? d.gt : d.amt, pk = d.pk || `${d.o ? d.o.date : d.date}|${gt}|${d.o ? d.o.desc : d.desc}|${d.memo}`;
    const own = { ...d, id, amt: 0, gid: id, pi: 0, gt, pk, fixDeel: 1 }; for (const f of ['bud', 'dn', 'dsh', 'dme', 'kLinked', 'ext']) delete own[f];
    Object.assign(d, { gid: id, pi: 1, gt, pk }); o.tx.push(own);
  }
  if (!o.startPre) { o.baseline = null; for (const v of Object.values(o.yearSet)) delete v.baseline; o.startPre = true; }   // v33: startsaldo nu vóór de januaristorting
  if (!Array.isArray(s.assets)) {  // overstap vanaf versie 22: één belegging in de instellingen
    o.assets = defaultAssets(); const b = o.assets[0], st = o.settings;
    for (const [yy, v] of Object.entries(o.yearSet)) if (+v.invStart) b.start[yy] = +v.invStart;
    if (+st.invStart) b.start[st.year] = +st.invStart;
    if (st.invLine) b.line = st.invLine; if (st.invReturn != null) b.ret = +st.invReturn;
  }
  for (const a of o.assets) { if (!a.start || typeof a.start !== 'object') a.start = {}; if (!Array.isArray(a.vals)) a.vals = []; }
  migrateOverig(o);
  return o;
}
/* 'Overig' is geen budget: wat nergens in past komt onder Overig (__uit). Een maandbudget met die naam
   wordt opgeheven en alles wat erop stond (transacties, koppelingen, regels) gaat naar Overig. */
const OVERIG_RE = /^(overig|overige|overige uitgaven|other|others|miscellaneous)$/i;
// Een uitgave hoort niet bij een opname (dat is geld dat binnenkomt). Eerder gekoppelde uitgaven → Overig, zodat ze weer meetellen.
function fixResDebits() {
  let n = 0; for (const t of S.tx || []) if (t.bud && t.bud.startsWith('res:') && t.amt > 0) { const id = t.bud.slice(4); t.bud = '__uit'; n++;
    for (const m of S.moves) if (m.id === id && m.linkTx === t.id) m.linkTx = null; }
  return n;
}
function migrateOverig(o) {
  o = o || S; if (!o) return;
  const ids = new Set();
  const strip = arr => Array.isArray(arr) ? arr.filter(d => { if (OVERIG_RE.test(String(d.name || '').trim())) { ids.add(d.id); return false; } return true; }) : arr;
  o.dyme = strip(o.dyme); for (const b of Object.values(o.budgets || {})) if (b && b.dyme) b.dyme = strip(b.dyme);
  if (!ids.size) return;
  const fix = v => ids.has(v) ? '__uit' : v;
  for (const t of o.tx || []) if (ids.has(t.bud)) t.bud = '__uit';
  for (const k of Object.keys(o.catMap || {})) o.catMap[k] = fix(o.catMap[k]);
  for (const k of Object.keys(o.rules || {})) o.rules[k] = fix(o.rules[k]);
  for (const r of Object.values(o.splitRules || {})) { for (const x of r.rows || []) x.target = fix(x.target); r.rest = fix(r.rest); }
  for (const t of (o.pending && o.pending.items) || []) { t.target = fix(t.target); for (const x of t.parts || []) x.target = fix(x.target); }
  if (o.groups) for (const id of ids) if (o.groups[id]) { o.groups.__uit = [...(o.groups.__uit || []), ...o.groups[id]]; delete o.groups[id]; }
}
function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) return normalize(JSON.parse(raw)); } catch (e) {}
  if (KEY === 'jaarbudget.v2') try { localStorage.removeItem('jaarbudget.v1'); } catch (e) {}
  return defaultState();
}
/* Saldo op een datum (berekend), zonder mutatie excl. Ingevoerde saldi zijn ankers: het kasverschil
   van elk ingevoerd saldo wordt opnieuw bepaald zodat het saldo op die datum altijd klopt. */
function balanceAt(d, excl) {
  const y = +S.settings.year, P = periods(y), pl = plan(), r = (+S.settings.interest || 0) / 100 / 12, start = +S.settings.startSavings || 0;
  let kd = periodOf(P, fromIso(d)); if (kd < 0) return start; kd = Math.min(kd, 11);
  const pa = planActual(pl, lineActuals(y, P), periodOf(P, today()));
  const act = z12();
  for (const m of S.moves) {
    if (m.id === excl || m.date > d) continue;
    const t = fromIso(m.date); if (bY(m.date) !== y) continue;
    const k = m.k != null && m.ky === y ? m.k : Math.max(0, Math.min(11, periodOf(P, t)));
    if (m.kind === 'opname') { if (!m.acc) act[k] += m.amt; }   // van een andere rekening: niet van de hoofdrekening
    else if (m.kind === 'kas') act[k] -= m.amt;
    else if (m.kind === 'koop') { if (m.src !== 'lopend') act[k] += m.amt; }
    else if (m.acc) continue;
    else if (m.kind === 'spaaruit') act[k] += m.amt;
    else { const p = S.pots.find(x => x.id === m.pot); if (p && p.acct === 'spaar') act[k] += m.amt; }
  }
  let b = start; const cur = periodOf(P, today()), FZ = (S.depFrz || {})[y] || {};   // zelfde vastgelegde stortingen als in het overzicht, anders klopt het anker niet
  for (let k = 0; k <= kd; k++) { const raw = (pa.sparenNow || pa.sparen)[k] - (pa.ext ? pa.ext[k] : 0), f = k < cur ? FZ[k] : k === cur ? FZ['n' + k] : null;
    b += (f ? f.v : raw) - act[k]; if (k < kd) b += b * r; }
  return b;
}
const saldoEntries = () => S.moves.filter(m => m.kind === 'kas' && m.saldo != null).sort((a, b) => a.date.localeCompare(b.date));
function recomputeKas() {
  const y = String(S.settings.year);
  for (const e of saldoEntries()) if (String(bY(e.date)) === y) e.amt = r2(e.saldo - balanceAt(e.date, e.id));
}
let AUTO_BUSY = false;
function save() { if (AUTO_BUSY) return; try { fixAllKy(); debtXAutoLink(); if (S.moves && S.moves.some(m => m.kind === 'kas' && m.saldo != null)) recomputeKas(); syncAutoStart(); localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Opslaan mislukt — maak een back-up'); } }
/* Wisselen van budgetjaar: de instellingen die per jaar verschillen worden apart per jaar bewaard. */
const YEAR_KEYS = ['startSavings', 'interest', 'invStart', 'invReturn', 'startAuto'];
/* Budget per jaar: het actieve jaar staat in S.lines/S.dyme/S.pots/S.extraInc, de andere jaren in S.budgets.
   Een jaar zonder eigen budget begint leeg, of met een kopie van het vorige jaar als dat in Instellingen aan staat. */
const clone = o => JSON.parse(JSON.stringify(o));
function swapBudget(from, to) {
  S.budgets = S.budgets || {};
  S.budgets[from] = clone({ lines: S.lines, dyme: S.dyme, pots: S.pots, extraInc: S.extraInc, extraUit: S.extraUit });
  let b = S.budgets[to];
  if (b) delete S.budgets[to];
  else if (S.settings.copyPrevBudget && S.budgets[to - 1]) b = { ...clone(S.budgets[to - 1]), extraInc: [], extraUit: [] };
  else b = { lines: [], dyme: [], pots: S.pots.filter(p => p.sys).map(clone), extraInc: [], extraUit: [] };
  S.lines = b.lines; S.dyme = b.dyme; S.pots = b.pots; S.extraInc = b.extraInc || []; S.extraUit = b.extraUit || [];
}
function switchYear(ny) {
  swapBudget(S.settings.year, ny);
  const st = S.settings, cur = {}; for (const k of YEAR_KEYS) cur[k] = st[k];
  if (S.baseline && S.baseline.year === st.year) cur.baseline = S.baseline;
  S.yearSet[st.year] = cur;
  const nx = S.yearSet[ny];
  if (nx) { for (const k of YEAR_KEYS) if (nx[k] != null) st[k] = nx[k]; S.baseline = nx.baseline || null; }
  else { st.startSavings = 0; st.invStart = 0; st.startAuto = !!S.yearSet[ny - 1]; S.baseline = null; }
  st.year = ny;
}
// maand 'jan' of 'dec' bij het verkeerde jaar (bijv. 25 dec als januari van het oude jaar) → juiste boekjaar
// regel: een boeking waarvan de datum in een periode van een later boekjaar valt, hoort ook in dat boekjaar
// (eerder boeken mag wel: bijv. iets van 22 dec dat bij januari van het nieuwe jaar hoort)
let _fkP = null;
function fixKy(x) {
  if (!x || x.k == null || x.ky == null || !x.date) return false;
  const P = y => { _fkP = _fkP || {}; return _fkP[y] || (_fkP[y] = periods(y)); }, k0 = x.k, y0 = x.ky;
  let by = +x.date.slice(0, 4); if (x.date < iso(P(by)[0].start)) by--; else if (x.date > iso(P(by)[11].end)) by++;   // boekjaar volgens de salarisperiodes
  if (x.ky < by) { x.ky = by; x.k = Math.max(0, Math.min(11, periodOf(P(by), fromIso(x.date)))); }
  else if (x.k === 0 && x.date >= iso(P(x.ky)[11].start)) x.ky++;
  else if (x.k === 11 && x.date <= iso(P(x.ky)[0].end)) x.ky--;
  return x.k !== k0 || x.ky !== y0;
}
function fixAllKy() {
  _fkP = null; let ch = false;
  for (const x of [...(S.tx || []), ...(S.moves || []), ...((S.pending && S.pending.items) || [])]) if (fixKy(x)) ch = true;
  const TX = new Map((S.tx || []).map(t => [t.id, t])); for (const m of S.moves || []) if (m.txId) { const t = TX.get(m.txId); if (t && t.k != null && (m.k !== t.k || m.ky !== t.ky || m.date !== t.date)) { m.k = t.k; m.ky = t.ky; m.date = t.date; ch = true; } }   // pot-mutatie volgt zijn transactie
  _fkP = null; return ch;
}
// welk boekjaar is het op een datum? (begint het jaar al in december, dan hoort eind december bij het volgende jaar)
function bookYearOf(d = today()) { return bY(iso(d)); }
// boekjaar bijwerken: lege (nieuwe) jaren krijgen het juiste jaartal, en bestaan de budgetten voor het nieuwe jaar al, dan schuift de app door
function syncBookYear(any) {
  const st = S.settings, y = +st.year, by = bookYearOf(); if (by === y) return false;
  if (by === y - 1 && (any || iso(today()) < yS(y))) { if (S.yearSet[by] || (S.budgets && S.budgets[by])) { switchYear(by); save(); return true; } return false; }   // jaarstart naar later gezet, of het nieuwe jaar is nog niet begonnen
  if (by !== y + 1) return false;
  const P = periods(y), hasTx = S.tx.some(t => t.date >= iso(P[0].start) && t.date <= iso(P[11].end)) || S.yearSet[y - 1];
  if (!hasTx && !S.yearSet[by]) {   // nog geen gegevens in dit jaar: alleen het jaartal goedzetten
    if (S.budgets && S.budgets[y]) { S.budgets[by] = S.budgets[y]; delete S.budgets[y]; }
    st.year = by; save(); return true; }
  if (S.yearSet[by] || (S.budgets && S.budgets[by])) { switchYear(by); save(); return true; }
  return false;
}
/* Startsaldo automatisch uit het vorige boekjaar: verwachte (of werkelijke) stand einde vorig jaar + storting januari.
   Rekent het vorige jaar door met de instellingen van dat jaar, zonder iets op te slaan. */
function prevYearStart() {
  const y = S.settings.year; if (!S.yearSet[y - 1]) return null;
  const st0 = S.settings, ys0 = S.yearSet, arr0 = { lines: S.lines, dyme: S.dyme, pots: S.pots, extraInc: S.extraInc, extraUit: S.extraUit }, bud0 = S.budgets || (S.budgets = {});
  const keep = JSON.stringify({ settings: st0, yearSet: ys0, baseline: S.baseline, budgets: bud0, arr: arr0 });
  const restore = () => { const o = JSON.parse(keep);   // terugzetten in dezelfde objecten, zodat bestaande verwijzingen kloppen
    for (const k of Object.keys(st0)) delete st0[k]; Object.assign(st0, o.settings); S.settings = st0;
    for (const k of Object.keys(ys0)) delete ys0[k]; Object.assign(ys0, o.yearSet); S.yearSet = ys0; S.baseline = o.baseline;
    for (const k of Object.keys(bud0)) delete bud0[k]; Object.assign(bud0, o.budgets); S.budgets = bud0;
    for (const k of ['lines', 'dyme', 'pots', 'extraInc', 'extraUit']) { arr0[k].length = 0; arr0[k].push(...o.arr[k]); S[k] = arr0[k]; } };
  AUTO_BUSY = true;
  // loopt het vorige jaar nog, dan: exact de laatste stand (ingevoerd of uit de bankkoppeling), geen verwachting
  const lk = new Set(S.settings.bankLinked || []);
  try { switchYear(y - 1); const pm = model(), open = pm.cur >= 0 && pm.cur <= 11, e = open ? pm.savingsNow : pm.eind, am = {}, pots = {}; for (const x of pm.assets || []) am[x.id] = r2(open ? x.now : x.end);
    for (const p of potsNow(pm)) if (!p.sys) pots[p.id] = r2(Math.max(0, p.amt)); for (const p of (S.savPots || []).filter(p => !p.sys && p.acc)) pots[p.id] = r2(Math.max(0, extPotAmt(pm, p)));
    restore(); const dep = plan().sparen[0] || 0; return { end: r2(e), dep: r2(dep), val: r2(e), assets: am, pots }; }
  catch (err) { restore(); return null; }
  finally { AUTO_BUSY = false; }
}
// Laatste bekende stand uit voorgaande jaren (ingevoerd saldo of beginstand) — vaste bedragen, dus geen terugkoppeling
function lastStandMain(y) {
  const t0 = `${yS(y)}`, k = S.moves.filter(m => m.kind === 'kas' && m.saldo != null && m.date < t0).sort((a, b) => a.date.localeCompare(b.date)).pop();
  if (k) return { val: r2(k.saldo), date: k.date };
  for (let x = y - 1; x >= y - 50; x--) { const ys = S.yearSet[x]; if (ys && !ys.startAuto && +ys.startSavings) return { val: r2(+ys.startSavings), date: `${x}-01-01` }; }
  return null;
}
function lastStandAsset(a, y) {
  const t0 = `${yS(y)}`; let best = null;
  for (const v of a.vals || []) if (v.date < t0 && (!best || v.date >= best.date)) best = { val: r2(+v.amt || 0), date: v.date };
  for (const k of Object.keys(a.start || {})) { const d = `${k}-01-01`; if (+k < y && a.start[k] != null && (!best || d > best.date)) best = { val: r2(+a.start[k] || 0), date: d }; }
  return best;
}
// Eindstand vorig jaar (doorgerekend met alle mutaties): beginstand van dit jaar, zolang je die niet zelf invult
let PREV = null;
const prevOk = y => PREV && PREV.y === y && !AUTO_BUSY;
const prevStand = (a, y) => prevOk(y) && PREV.assets[a.id] != null ? { val: PREV.assets[a.id], date: `${yE(y - 1)}` } : lastStandAsset(a, y);
const assetStart = (a, y) => a.start[y] != null ? +a.start[y] || 0 : (prevStand(a, y) || { val: 0 }).val;
const assetAuto = (a, y) => a.start[y] == null && !!prevStand(a, y);
const potCarry = (id, y) => prevOk(y) && PREV.pots[id] != null ? PREV.pots[id] : 0;   // spaarpot gaat mee naar het nieuwe jaar
function syncAutoStart() {
  if (AUTO_BUSY) return;
  const y = S.settings.year, p = S.yearSet[y - 1] && yearHasData(y - 1) ? prevYearStart() : null;
  PREV = p ? { y, end: p.end, assets: p.assets || {}, pots: p.pots || {} } : null;
  if (!S.settings.startAuto) return;
  if (p) S.settings.startSavings = p.end; else { const l = lastStandMain(y); if (l) S.settings.startSavings = l.val; }
}
// alleen doorrekenen als dat jaar echt gebruikt is (budget of transacties)
function yearHasData(y) { const b = (S.budgets || {})[y], ys = String(y);
  return !!(b && ((b.lines || []).length || (b.dyme || []).length)) || S.tx.some(t => String(bY(t.date)) === ys) || S.moves.some(m => String(bY(m.date)) === ys); }
// tekst bij 'beginstand overnemen'
function prevMainInfo(y) { return prevOk(y) ? { val: PREV.end, date: `${yE(y - 1)}`, calc: true } : lastStandMain(y); }
let S = load();
setLangFormats(S.settings.lang); applyTheme(); setTimeout(() => { if (fixResDebits()) { save(); render(); } }, 0);
const ui = { tab: 'dash', budMode: 'periode', sel: null, planMonth: null, chartMode: 'spaar', progMode: 'spaar' };

/* ───────────── salarisdag: 15e, of de werkdag ervoor (weekend/feestdag) ───────────── */
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
    mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  return D(y, mo - 1, da);
}
const holCache = {};
function holidays(y) {
  if (holCache[y]) return holCache[y];
  const e = easter(y), kd = D(y, 3, 27);
  const list = [['Nieuwjaarsdag', D(y, 0, 1)], ['Goede Vrijdag', addDays(e, -2)], ['Eerste paasdag', e], ['Tweede paasdag', addDays(e, 1)],
    ['Koningsdag', kd.getDay() === 0 ? D(y, 3, 26) : kd], ['Hemelvaartsdag', addDays(e, 39)], ['Eerste pinksterdag', addDays(e, 49)],
    ['Tweede pinksterdag', addDays(e, 50)], ['Eerste kerstdag', D(y, 11, 25)], ['Tweede kerstdag', D(y, 11, 26)]];
  if (y % 5 === 0) list.push(['Bevrijdingsdag', D(y, 4, 5)]);
  const map = new Map(list.map(([n, d]) => [iso(d), n]));
  return holCache[y] = map;
}
const isWorkday = dt => dt.getDay() !== 0 && dt.getDay() !== 6 && !holidays(dt.getFullYear()).has(iso(dt));
function payday(y, m) {
  const last = new Date(y, m + 1, 0).getDate();
  let dt = D(y, m, Math.min(Math.max(1, +S.settings.payday || 15), last));
  while (!isWorkday(dt)) dt = addDays(dt, -1);
  return dt;
}
// boekjaar van een datum: begint het jaar al bij het salaris in december, dan hoort eind december bij het volgende jaar
const _pdC = {};
const decPay = y => { const k = y + ':' + S.settings.payday; return _pdC[k] || (_pdC[k] = iso(payday(y, 11))); };
// jaar begint bij het salaris in januari: 1 t/m de dag vóór het januarisalaris hoort nog bij het vorige boekjaar
const janPay = y => { const k = 'j' + y + ':' + S.settings.payday; return _pdC[k] || (_pdC[k] = iso(payday(y, 0))); };
const bY = ds => { const y = +ds.slice(0, 4);
  if (S.settings.yearStart === 'dec') return ds.slice(5, 7) === '12' && ds >= decPay(y) ? y + 1 : y;
  return ds.slice(5, 7) === '01' && ds < janPay(y) ? y - 1 : y; };
const yS = y => S.settings.yearStart === 'dec' ? decPay(y - 1) : janPay(y);
const yE = y => S.settings.yearStart === 'dec' ? iso(addDays(fromIso(decPay(y)), -1)) : iso(addDays(fromIso(janPay(y + 1)), -1));
function periods(y) {
  const P = [];
  for (let m = 0; m < 12; m++) {
    // nieuw jaar begint bij het salaris in januari (standaard) of al bij het salaris in december van het jaar ervoor
    const pd = mm => mm < 0 ? payday(y - 1, 11) : mm > 11 ? payday(y + 1, mm - 12) : payday(y, mm), off = S.settings.yearStart === 'dec' ? -1 : 0;
    const s = pd(m + off), e = addDays(pd(m + 1 + off), -1);
    P.push({ k: m, start: s, end: e, days: dayDiff(s, e) + 1 });
  }
  return P;
}
function periodOf(P, dt) {
  for (const p of P) if (dt >= p.start && dt <= p.end) return p.k;
  return dt < P[0].start ? -1 : 12;
}

/* ───────────── seizoenspatroon uit voorgaande jaren ─────────────
   Per maand: uitgaven aan maandbudgetten ten opzichte van het gemiddelde van dat jaar. Jaren met minder dan
   6 maanden gegevens tellen niet mee. Meerdere jaren worden gemiddeld (nieuwer zwaarder) en afgezwakt naar 1. */
let SEASON_CACHE = null;
function seasonIdx(y) {
  const ck = `${y}|${S.tx.length}|${Object.keys(S.catMap).length}|${S.dyme.length}`;
  if (SEASON_CACHE && SEASON_CACHE.ck === ck) return SEASON_CACHE.v;
  const ids = new Set(S.dyme.map(d => d.id)), years = [], acc = z12(), wsum = z12();
  for (let yy = y - 1; yy >= y - 4; yy--) {
    const P = periods(yy), tot = z12(), ys = String(yy);
    for (const t of S.tx) { if (String(bY(t.date)) !== ys && String(bY(t.date)) !== String(yy + 1)) continue; const g = txTarget(t); if (!ids.has(g)) continue;
      const k = txK(t, P, yy); if (k >= 0 && k < 12) tot[k] += t.amt; }
    const ks = tot.map((v, k) => v > 0 ? k : -1).filter(k => k >= 0); if (ks.length < 6) continue;
    const mean = sum(ks.map(k => tot[k])) / ks.length, wt = 1 / (y - yy);
    for (const k of ks) { acc[k] += wt * tot[k] / mean; wsum[k] += wt; }
    years.push({ y: yy, n: ks.length });
  }
  let v = null;
  if (years.length) {
    let idx = acc.map((a, k) => wsum[k] ? 1 + 0.75 * (a / wsum[k] - 1) : 1).map(x => Math.min(1.6, Math.max(0.6, x)));
    const m = sum(idx) / 12; idx = idx.map(x => x / m);
    v = { idx, years };
  }
  SEASON_CACHE = { ck, v }; return v;
}
// voor voorspellingen telt een vervangpost (boven de limiet naar een ander budget geboekt) gewoon bij zijn oorspronkelijke budget
const tgId = v => v && String(v).startsWith('pot:') ? String(v).slice(4) : v;   // 'pot:ID' -> ID
const fcT = t => t.vv || tgId(txTarget(t));
const vvTx = id => { const t = id && S.tx.find(x => x.id === id); return !!(t && t.vv); };
/* ───────────── seizoenspatroon per budget ─────────────
   Per maandbudget en per jaarbudget: welk deel van de jaaruitgaven normaal in welke maand valt (bijv. vakantie in de zomer,
   cadeaus in december) en hoeveel er in een jaar meestal uitgaat. Uit voorgaande jaren met minstens 9 maanden aan transacties;
   recente jaren tellen zwaarder en bij weinig jaren wordt het patroon iets naar gelijk getrokken. */
let BSEASON_CACHE = null;
function budSeason(y) {
  const ck = `${y}|${S.tx.length}|${S.moves.length}|${S.dyme.length}|${S.pots.length}|${Object.keys(S.catMap).length}`;
  if (BSEASON_CACHE && BSEASON_CACHE.ck === ck) return BSEASON_CACHE.v;
  const nm = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const curIds = new Set([...S.dyme.map(d => d.id), ...S.pots.filter(p => p.vrij).map(p => p.id)]);
  const byName = new Map([...S.dyme, ...S.pots.filter(p => p.vrij)].map(d => [nm(d.name), d.id]));
  const acc = {};
  for (let yy = y - 1; yy >= y - 4; yy--) {
    const P = periods(yy), ys = String(yy), ys1 = String(yy + 1), b = (S.budgets || {})[yy];
    const idMap = new Map(); if (b) for (const d of [...(b.dyme || []), ...(b.pots || [])]) { const to = curIds.has(d.id) ? d.id : byName.get(nm(d.name)); if (to) idMap.set(d.id, to); }
    const toId = g => curIds.has(g) ? g : idMap.get(g), tot = {}, cov = new Set(), td = today();
    for (const t of S.tx) { const ty = String(bY(t.date)); if (ty !== ys && ty !== ys1) continue; const k = txK(t, P, yy); if (k < 0 || k > 11 || P[k].end >= td) continue; cov.add(k);   // alleen afgeronde periodes
      if (!t.vv && String(txTarget(t)).startsWith('pot:')) continue; const id = toId(fcT(t)); if (id) (tot[id] || (tot[id] = z12()))[k] += t.amt; }
    for (const mv of S.moves) { if (!mv.pot || String(bY(mv.date)) !== ys || vvTx(mv.txId)) continue; const id = toId(mv.pot); if (!id) continue;
      const k = Math.max(0, Math.min(11, periodOf(P, fromIso(mv.date)))); (tot[id] || (tot[id] = z12()))[k] += mv.amt; }
    if (cov.size < 4) continue;   // een deels ingelezen jaar telt mee voor de maanden die er zijn
    const wt = 1 / (y - yy), ks = [...cov];
    for (const [id, arr] of Object.entries(tot)) { const mb = sum(ks.map(k => Math.max(0, arr[k]))) / ks.length; if (!(mb > 0)) continue;
      const a = acc[id] || (acc[id] = { idx: z12(), wk: z12(), ann: 0, w: 0, n: 0 });
      for (const k of ks) { a.idx[k] += wt * Math.max(0, arr[k]) / mb; a.wk[k] += wt; }
      a.ann += wt * mb * 12; a.w += wt; a.n++; }
  }
  const v = {};
  for (const [id, a] of Object.entries(acc)) {
    const f = a.n / (a.n + 0.5);   // weinig jaren: iets naar gelijk trekken; maanden zonder gegevens: gemiddeld
    let idx = a.idx.map((x, k) => a.wk[k] ? Math.min(6, 1 + f * (x / a.wk[k] - 1)) : 1); const t = sum(idx);
    v[id] = { sh: idx.map(x => x / t), ann: a.ann / a.w, n: a.n, months: a.wk.filter(Boolean).length, cov: a.wk.map(Boolean), mon: a.idx.map((x, k) => a.wk[k] ? x / a.wk[k] * a.ann / a.w / 12 : null) };
  }
  BSEASON_CACHE = { ck, v }; return v;
}
/* ───────────── Slimme budgetten: seizoenspatroon uit vorige jaren ─────────────
   Wanneer geef je meer of minder uit? Na minstens 1 jaar gegevens verdeelt de app het jaarbudget naar dat patroon. */
const smartMonths = y => Math.max(0, ...Object.values(budSeason(y)).map(v => v.months || 0));
const smartOK = y => smartMonths(y) >= 12;
const smartOn = y => !!S.settings.smartBud && smartOK(y);
// maandbudgetten samen: patroon per maand (gemiddelde uitgaven per kalendermaand) en het jaarbudget daarover verdeeld
function smartMonthly(m) {
  const SS = budSeason(m.y), avg = z12(), bud = z12(), cov = Array(12).fill(false); let full = false, part = false;
  for (const d of S.dyme) { const se = SS[d.id], yr = sum(d.doel.map(v => +v || 0));
    for (let k = 0; k < 12; k++) { const flat = +d.doel[k] || 0;
      if (se && se.months >= 12) { full = true; bud[k] += yr * se.sh[k]; } else bud[k] += flat;
      if (se && se.cov[k] && se.mon[k] != null) { part = true; cov[k] = true; avg[k] += se.mon[k]; } } }
  // gemiddelde lijn kan al met een deel van een jaar (alleen de maanden die er zijn); verdelen van het budget pas na een volledig jaar
  return part || full ? { avg, bud, cov, full } : null;
}
// jaarbudget: hoeveel had je tot nu toe 'mogen' uitgeven om eind van het jaar binnen budget te blijven (naar je patroon)
function smartToDate(m, id, doel) {
  const se = budSeason(m.y)[id]; if (!se || se.months < 12 || !(doel > 0)) return null;
  const k = Math.min(Math.max(m.cur, 0), 12), f = m.cur >= 0 && m.cur <= 11 ? m.frac : 0;
  return r2(doel * (sum(se.sh.slice(0, k)) + (k < 12 ? se.sh[k] * f : 0)));
}
/* ───────────── plan ───────────── */
function plan() {
  const t = { inkomen: z12(), vast: z12(), sparen: z12(), overboeking: z12(), dd: z12(), dg: z12() };
  for (const l of S.lines) if (!l.rest) for (let k = 0; k < 12; k++) t[l.type][k] += +l.m[k] || 0;
  t.debt = {}; t.debtInc = {}; for (const d of (S.debts || []).filter(x => x.inExp)) {
    const bruto = d.kind === 'hypotheek' && d.budBruto && +d.aftrek > 0, a = z12().map((_, k) => debtPayMonth(d, +S.settings.year, k, bruto));
    if (d.flatPay !== false && d.kind === 'hypotheek') { const on = a.filter(v => v > 0.005); if (on.length) { const av = r2(sum(on) / on.length); for (let k = 0; k < 12; k++) if (a[k] > 0.005) a[k] = av; } }   // gelijk bedrag per maand: gemiddelde van het jaar
    { const fs = shareF(d.share); if (fs !== 1) for (let k = 0; k < 12; k++) a[k] = r2(a[k] * fs); }   // gedeeld: jij betaalt alleen jouw deel
    t.debt[d.id] = a;
    if (bruto) { const ded = z12().map((_, k) => debtAftrekMonth(d, +S.settings.year, k)); t.debtInc[d.id] = ded; for (let k = 0; k < 12; k++) t.inkomen[k] += ded[k]; } for (let k = 0; k < 12; k++) t[d.kind === 'uitlening' ? 'inkomen' : 'vast'][k] += a[k]; }
  t.extra = z12(); for (const e of S.extraInc) if (e.k >= 0 && e.k < 12) { t.extra[e.k] += +e.amt || 0; t.inkomen[e.k] += +e.amt || 0; }
  t.depInc = z12(); for (const e of depPayouts(+S.settings.year)) { t.depInc[e.k] += e.amt; t.inkomen[e.k] += e.amt; }   // rente-uitbetalingen van deposito's (ook meerjarig)
  if (S.tx.some(x => x.bud === '__extra')) { const y = +S.settings.year, P = periods(y);   // ontvangen overige inkomsten uit de bankimport
    for (const x of S.tx) if (x.bud === '__extra' && !x.spaar) { const k = txK(x, P, y); if (k >= 0 && k < 12) { t.extra[k] -= x.amt; t.inkomen[k] -= x.amt; } } }
  // overige uitgaven (zelf ingevoerd of uit de bankimport): gaan af van de vrije ruimte van die maand
  t.ovUit = z12(); for (const e of S.extraUit) if (e.k >= 0 && e.k < 12) t.ovUit[e.k] += +e.amt || 0;
  if (S.tx.some(x => txTarget(x) === '__uit')) { const y = +S.settings.year, P = periods(y);
    for (const x of S.tx) if (txTarget(x) === '__uit' && !x.spaar) { const k = txK(x, P, y); if (k >= 0 && k < 12) t.ovUit[k] += x.amt; } }
  for (const d of S.dyme) for (let k = 0; k < 12; k++) { t.dd[k] += +d.doel[k] || 0; t.dg[k] += +d.grens[k] || 0; }
  const vp = S.pots.filter(p => p.vrij);
  t.potDoel = sum(vp.map(p => p.doel)); t.potGrens = sum(vp.map(p => +p.grens || +p.doel));
  // Restpost (bijv. 'Vrij'): krijgt automatisch wat overblijft na vaste posten en het budget voor de vrije ruimte
  t.budgetM = t.dd.map(v => v + t.potDoel / 12);   // volledige vrije ruimte (maand- + jaarbudgetten)
  // De restpost houdt alleen geld op de lopende rekening voor wat je daar ook van betaalt;
  // jaarbudgetten die je van je spaarrekening betaalt (bijv. vakantie) gaan mee met de storting.
  const lopPot = sum(vp.filter(p => p.acct === 'lopend').map(p => p.doel)) / 12;
  t.keepM = t.dd.map(v => v + lopPot);
  t.restM = z12(); t.restLine = S.lines.find(l => l.rest && l.type === 'sparen') || null;
  if (t.restLine) for (let k = 0; k < 12; k++) { t.restM[k] = r2(t.inkomen[k] - t.vast[k] - t.sparen[k] - t.overboeking[k] - t.ovUit[k] - t.keepM[k]); t.sparen[k] += t.restM[k]; }
  t.vrij = t.inkomen.map((v, k) => v - t.vast[k] - t.sparen[k] - t.overboeking[k] - t.ovUit[k]);       // vrije ruimte per maand
  t.lopDoel = sum(vp.filter(p => p.acct === 'lopend').map(p => p.doel));
  t.jaarDoel = sum(t.dd) + t.potDoel; t.jaarGrens = sum(t.dg) + t.potGrens;
  return t;
}

function assetLines(a) {
  const own = S.lines.filter(l => (l.type === 'sparen' || l.type === 'overboeking') && l.acc === a.id), free = l => l.acc == null || l.acc === a.id;
  if (own.length) return [...own, ...(a.line && a.line !== 'none' ? S.lines.filter(l => l.id === a.line && l.acc == null) : [])];
  if (a.line === 'none') return [];
  if (a.line) { const l = S.lines.find(x => x.id === a.line); return l && free(l) ? [l] : []; }
  if (a.type !== 'rekening') return [];
  return S.lines.filter(l => l.type === 'overboeking' && free(l) && /beleg|asn|invest|etf|trade republic|degiro|meesman|brand new day/i.test(l.name));
}
function assetEvents(a, y, P) {
  const ev = [], ls = assetLines(a), ys = String(y);
  for (let k = 0; k < 12; k++) { const dep = sum(ls.map(l => +l.m[k] || 0)); if (dep) ev.push({ d: iso(P[k].start), t: 'dep', amt: dep }); }
  for (const mv of S.moves) if (mv.kind === 'koop' && mv.asset === a.id && String(bY(mv.date)) === ys) ev.push({ d: mv.date, t: 'koop', amt: mv.amt });
  for (const v of a.vals) if (String(bY(v.date)) === ys) ev.push({ d: v.date, t: 'val', amt: v.amt });
  for (const mv of S.moves) if (mv.acc === a.id && (mv.kind === 'uitgave' || mv.kind === 'spaaruit' || mv.kind === 'opname') && String(bY(mv.date)) === ys) ev.push({ d: mv.date, t: 'koop', amt: -mv.amt });
  return ev.sort((x, z) => x.d.localeCompare(z.d) || (x.t === 'val') - (z.t === 'val'));
}
const grow = (r, a, b) => Math.pow(1 + r, Math.max(0, dayDiff(fromIso(a), fromIso(b))) / 365);
// Waarde op datum d: tot en met 'vandaag' alleen bekende bedragen; daarna groei met het verwachte rendement plus geplande inleg
function assetAt(ev, start, d, td, r) {
  let v = start; const t = d <= td ? d : td;
  for (const e of ev) { if (e.d > t) break; v = e.t === 'val' ? e.amt : v + e.amt; }
  if (d <= td) return v;
  let last = td;
  for (const e of ev) { if (e.d <= td || e.d > d || e.t !== 'dep') continue; v = v * grow(r, last, e.d) + e.amt; last = e.d; }
  return v * grow(r, last, d);
}
function assetModel(y, P, T) {
  const t0 = `${yS(y)}`, t1 = `${yE(y)}`, tt = iso(T), td = tt < t0 ? t0 : tt > t1 ? t1 : tt;
  const pts = [iso(P[0].start), ...P.map(p => iso(p.end))].map(d => d > t1 ? t1 : d);
  const list = S.assets.map((a, i) => {
    const r = (+a.ret || 0) / 100, st = assetStart(a, y), ev = assetEvents(a, y, P), deps = ev.filter(e => e.t === 'dep');
    // verwachting: echte geldstromen (inleg, aan- en verkopen) met het verwachte rendement
    const flows = ev.filter(e => e.t !== 'val').map(e => ({ ...e, t: 'dep' }));
    const at = d => assetAt(ev, st, d, td, r), plan = d => assetAt(flows, st, d, t0, r);
    const now = at(td), end = at(t1), inleg = sum(deps.map(e => e.amt)), inlegNow = sum(deps.filter(e => e.d <= td).map(e => e.amt));
    const koop = sum(ev.filter(e => e.t === 'koop').map(e => e.amt)), vals = ev.filter(e => e.t === 'val' && e.d <= td);
    const kIn = sum(ev.filter(e => e.t === 'koop' && e.d <= td && e.amt > 0).map(e => e.amt)), kOut = -sum(ev.filter(e => e.t === 'koop' && e.d <= td && e.amt < 0).map(e => e.amt));
    // rendement in %: gewogen naar hoe lang het geld erin zat (Simple Dietz), zodat een verkoop het percentage niet opblaast
    const span = Math.max(1, dayDiff(fromIso(t0), fromIso(td)));
    const dietz = st + sum(ev.filter(e => e.t !== 'val' && e.d <= td).map(e => e.amt * Math.max(0, dayDiff(fromIso(e.d), fromIso(td))) / span));
    return { a, id: a.id, name: a.name, beleg: isBeleg(a), color: ASSET_COLORS[i % ASSET_COLORS.length], ret: +a.ret || 0,
      start: st, now, end, inleg, inlegNow, inlegRest: inleg - inlegNow, koop, rend: end - now - (inleg - inlegNow),
      result: vals.length ? now - st - inlegNow - koop : 0, kIn, kOut, dietz, expNow: plan(td), td, lastVal: vals.length ? vals[vals.length - 1] : null,
      path: pts.map(at), base: pts.map(plan), used: !!(st || now || end || inleg || koop || ev.length) };
  });
  const bel = list.filter(x => x.beleg && x.used), oth = list.filter(x => !x.beleg && x.used);
  const tot = (xs, f) => sum(xs.map(f)), arr = (xs, f) => pts.map((_, i) => sum(xs.map(x => f(x)[i])));
  return { assets: list, belegA: bel, otherA: oth, hasInv: bel.length > 0, invNow: tot(bel, x => x.now), invEnd: tot(bel, x => x.end),
    invStart: tot(bel, x => x.start), invInleg: tot(bel, x => x.inleg), invKoop: tot(bel, x => x.koop),
    invPath: arr(bel, x => x.path), invBase: arr(bel, x => x.base), othNow: tot(oth, x => x.now), othEnd: tot(oth, x => x.end) };
}
function aggregate(P) {
  const ids = new Set(S.dyme.map(d => d.id)), sp = P.map(() => ({})), unmapped = {};
  let first = null;
  for (const t of S.tx) {
    const k = txK(t, P, +S.settings.year); if (k < 0 || k > 11) continue;
    const id = txTarget(t); if (id === '__ignore' || id === '__kruis' || id === '__extra' || id === '__uit' || isDeelTg(id) || (id && (id.startsWith('pot:') || id.startsWith('line:') || id.startsWith('res:')))) continue;
    if (!id || !ids.has(id)) { unmapped[t.cat] = (unmapped[t.cat] || 0) + t.amt; continue; }
    sp[k][id] = (sp[k][id] || 0) + t.amt;
    if (first === null || k < first) first = k;
  }
  return { sp, first, unmapped };
}

/* ───────────── rekenmodel ───────────── */
/* ───────────── spaarpotten ─────────────
   De spaarrekening is verdeeld in potten: Beginstand (saldo begin jaar), Spaar (de rest) en zelf
   aangemaakte potten die gevuld worden door een storting (bijv. Huis). S.savPots staat in volgorde
   van prioriteit: bij opnames en uitgaven gaat het geld eerst uit de bovenste pot. */
const INV_COLOR = '#3E5C8A';
const POT_COLORS = ['#2E7D5B', '#A9A49A', '#E0A84E', '#5B8DB8', '#9A7BC2', '#D98B8B', '#62B898'];
function ensureSavPots() {
  if (!Array.isArray(S.savPots)) S.savPots = [];
  if (!S.savPots.some(p => p.sys === 'rest')) S.savPots.unshift({ id: 'rest', sys: 'rest' });
  if (!S.savPots.some(p => p.sys === 'start')) S.savPots.splice(1, 0, { id: 'start', sys: 'start' });
  if (!S.savPotsInit && S.lines.length) {
    const hl = S.lines.find(l => l.type === 'sparen' && !l.rest && /huis|aflos|hypothe|mortgage|house/i.test(l.name));
    const hp = S.pots.find(p => !p.vrij && !p.sys && /huis|aflos|hypothe|mortgage|house/i.test(p.name));
    if (hl) S.savPots.push({ id: uid(), name: hl.name, line: hl.id, post: hp ? hp.id : null });
    S.savPotsInit = true;
  }
  relinkSavPots();
}
// Koppelingen herstellen als een budget opnieuw is ingelezen (andere id's) of een koppeling ontbreekt.
function relinkSavPots() {
  const nrm = s => String(s || '').toLowerCase().replace(/[^a-z0-9à-ÿ]+/g, ' ').trim();
  const HYP = /huis|aflos|hypothe|mortgage|house|woning/i;
  const words = s => nrm(s).split(' ').filter(w => w.length >= 3);
  const like = (a, b) => { const A = words(a), B = words(b); return A.some(w => B.includes(w)) || (HYP.test(a) && HYP.test(b)); };
  const users = S.savPots.filter(p => !p.sys);
  const lines0 = S.lines.filter(l => (l.type === 'sparen' || isInv(l)) && !l.rest), posts = S.pots.filter(x => x.acct === 'spaar' && !x.vrij && !x.sys);
  for (const p of users) {
    const lines = lines0.filter(l => lineAcc(l) === (p.acc || ''));
    if (p.line && !lines0.some(l => l.id === p.line)) p.line = null;
    if (p.post && !posts.some(x => x.id === p.post)) p.post = null;
    const free = l => !users.some(o => o !== p && o.line === l.id);
    if (!p.line) { const c = lines.filter(free); const f = c.find(l => p.lineName && nrm(l.name) === nrm(p.lineName)) || c.find(l => nrm(l.name) === nrm(p.name)); if (f) p.line = f.id; }
    const ln = p.line ? S.lines.find(l => l.id === p.line) : null;
    if (!p.post) { const c = posts.filter(x => !users.some(o => o !== p && o.post === x.id)); const f = c.find(x => p.postName && nrm(x.name) === nrm(p.postName)) || (ln && c.find(x => nrm(x.name) === nrm(ln.name))) || c.find(x => like(p.name, x.name)); if (f) p.post = f.id; }
    if (ln) p.lineName = ln.name;   // het spaardoel houdt zijn eigen naam
    const ps = p.post ? S.pots.find(x => x.id === p.post) : null; if (ps) p.postName = ps.name;
  }
}
// storting van een spaarregel in maand k: werkelijk (bankimport) voor voorbije maanden, anders gepland
function lineAmt(m, l, k) {
  const plan = l.rest ? m.pl.restM[k] : (+l.m[k] || 0);
  if (k < m.cur && m.LA && m.LA.has[k]) return m.LA.act[l.id] ? m.LA.act[l.id][k] : 0;
  if (k === m.cur && m.LA) return curSpaar(l, k, m.LA, plan);
  return plan;
}
// sub-spaarrekeningen (door de gebruiker aangemaakte spaarpotten) met hun stand nu
function subAccounts(m) { return potsNow(m).filter(p => !p.sys).map(p => ({ ...p, doel: +p.doel || 0 })); }
// Overig: geen budget, wel een vaste plek onder de budgetten voor wat nergens in past
function overigHtml(m, k) {
  const L = S.tx.filter(t => txTarget(t) === '__uit' && !t.ovr && (k == null ? (() => { const x = txK(t, m.P, m.y); return x >= 0 && x < 12; })() : txK(t, m.P, m.y) === k)).sort((a, b) => b.date.localeCompare(a.date));
  const tot = sum(L.map(t => t.amt)), open = !!ui.ovOpen && L.length;
  return `<div class="card tight ov-card"><button class="list-btn grp plain" data-act="ov-toggle"${L.length ? '' : ' disabled'}><span>Overig${L.length ? ` <small class="sub">· ${L.length} ${L.length === 1 ? 'transactie' : 'transacties'}</small>` : ''}${L.length ? ` <span class="chev">${open ? '▾' : '▸'}</span>` : ''}</span><span class="r">${eur(tot)}</span></button>` +
    (open ? L.map(t => `<button class="list-btn sub-row" data-act="edit-tx" data-id="${t.id}"><span><span translate="no">${esc(t.desc || t.cat)}</span><small class="paid">${dShort(fromIso(t.date))}${userNote(t) ? ` · <span translate="no">${esc(userNote(t))}</span>` : ''}${deelNoteH(t)}</small></span><span class="r ${t.amt < 0 ? 'pos' : ''}">${t.amt < 0 ? '+' + eur2(-t.amt) : eur2(t.amt)}</span></button>`).join('') : '') + `</div>`;
}
function potName(p, y) { return p.sys === 'rest' ? 'Spaar' : p.sys === 'start' ? `Beginstand ${y}` : p.name; }
// beginstand van een spaardoel: zelf ingevuld startsaldo, anders wat er eind vorig jaar in zat
const potStart = (p, y) => p.start && p.start[y] != null ? +p.start[y] || 0 : potCarry(p.id, y);
function potsNow(m) {
  ensureSavPots();
  const upto = m.cur < 0 ? -1 : Math.min(m.cur, 11), t = iso(m.T), bal = {}, SP = S.savPots.filter(p => !p.acc);
  let carried = 0; for (const p of SP) { bal[p.id] = p.sys ? 0 : potStart(p, m.y); carried += bal[p.id]; }
  bal.start = m.start - carried;   // wat al in spaarpotten zat, hoort niet meer bij de beginstand
  const exL = extLineIds();
  for (const l of S.lines.filter(x => x.type === 'sparen' && !exL.has(x.id))) {
    let d = 0; for (let k = 0; k <= upto; k++) d += lineAmt(m, l, k);
    const p = SP.find(x => x.line === l.id); bal[p ? p.id : 'rest'] += d;
  }
  bal.rest += m.renteA || 0;
  let general = 0;
  for (const mv of S.moves) {
    if (mv.date > t || bY(mv.date) !== m.y || mv.acc) continue;
    if (mv.kind === 'herv') { if (bal[mv.sp] != null) { bal[mv.sp] -= mv.amt; bal.rest += mv.amt; } continue; }   // verplaatsing: saldo blijft gelijk
    if ((mv.kind === 'spaaruit' || mv.kind === 'uitgave') && mv.sp && bal[mv.sp] != null) { bal[mv.sp] -= mv.amt; continue; }   // uitgave uit een gekozen spaarpot
    if (mv.kind === 'opname') general += mv.amt;
    else if (mv.kind === 'kas') { if (mv.amt >= 0) bal.rest += mv.amt; else general -= mv.amt; }
    else if (mv.kind === 'koop') { if (mv.src !== 'lopend') general += mv.amt; }
    else if (mv.kind === 'spaaruit') general += mv.amt;
    else {
      const sp = S.pots.find(x => x.id === mv.pot); if (!sp || sp.acct !== 'spaar') continue;
      const tp = SP.find(x => x.post && x.post === sp.id);
      if (tp) bal[tp.id] -= mv.amt; else general += mv.amt;
    }
  }
  for (const p of SP) { if (general <= 0) break; const take = Math.min(Math.max(bal[p.id], 0), general); bal[p.id] -= take; general -= take; }
  if (general > 0) bal[SP[SP.length - 1].id] -= general;
  for (const p of SP) if (!p.sys && bal[p.id] < 0) { bal.rest += bal[p.id]; bal[p.id] = 0; }   // een spaardoel kan niet in de min: het tekort komt uit vrij spaargeld
  const users = SP.filter(p => !p.sys);
  const color = p => p.sys === 'rest' ? POT_COLORS[0] : p.sys === 'start' ? POT_COLORS[1] : POT_COLORS[2 + users.indexOf(p) % (POT_COLORS.length - 2)];
  return SP.map(p => ({ ...p, label: potName(p, m.y), amt: bal[p.id], color: color(p) }));
}
// pot op een andere rekening of belegging: wat er dit jaar via de gekoppelde post naartoe is gegaan
function extPotAmt(m, p) {
  const l = p.line && S.lines.find(x => x.id === p.line);
  const upto = m.cur < 0 ? -1 : Math.min(m.cur, 11); let d = potStart(p, m.y);
  if (l) for (let k = 0; k <= upto; k++) d += lineAmt(m, l, k);
  const t = iso(m.T); for (const mv of S.moves) if (mv.sp === p.id && mv.date <= t && String(bY(mv.date)) === String(m.y)) d -= mv.amt;
  return Math.max(0, d);   // een spaardoel kan niet in de min
}
function donut(pots, frac = 1) {
  const pos = pots.filter(p => p.amt > 0.5), tot = sum(pos.map(p => p.amt)) / Math.max(0.001, Math.min(1, frac)), r = 40, C = 2 * Math.PI * r;
  let off = 0, s = `<svg viewBox="0 0 100 100" class="donut" role="img" aria-label="Verdeling spaarrekening"><circle cx="50" cy="50" r="${r}" class="donut-bg"/>`;
  for (const p of pos) {
    const len = p.amt / tot * C, gap = pos.length > 1 ? Math.min(1.2, len / 3) : 0;
    s += `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${p.color}" stroke-width="14" stroke-dasharray="${(len - gap).toFixed(2)} ${(C - len + gap).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 50 50)"/>`;
    off += len;
  }
  return s + `</svg>`;
}

function model() {
  const y = +S.settings.year, P = periods(y), T = today(), pl = plan();
  const cur = periodOf(P, T), inYear = cur >= 0 && cur < 12;
  const LA = lineActuals(y, P), pa = planActual(pl, LA, cur);   // voorbije maanden: werkelijke stortingen uit de bankimport
  const frac = inYear ? (dayDiff(P[cur].start, T) + 1) / P[cur].days : (cur > 11 ? 1 : 0);
  const elapsed = cur < 0 ? 0 : cur > 11 ? 12 : cur + frac;
  const { sp, first, unmapped } = aggregate(P);
  const hasData = first !== null && first <= Math.min(cur, 11);

  // 1. Dyme-budgetten: gewogen gemiddelde (recent zwaarder), naar het doel getrokken bij weinig data.
  //    Met 'leer van uitgavenpatroon' wordt per maand het seizoenspatroon van voorgaande jaren toegepast (bijv. zomer minder, december meer).
  const learn = S.settings.learnSeason !== false, SN = learn ? seasonIdx(y) : null, BS = learn ? budSeason(y) : {};
  const lineF = {};
  for (const d of S.dyme) {
    const B = BS[d.id], sx = k => B ? B.sh[k] * 12 : SN ? SN.idx[k] : 1;   // eigen patroon van dit budget, anders het algemene
    const spF = vvAdj(P.map((_, k) => sp[k][d.id] || 0), d.id, { P, y });   // vervangposten tellen bij hun eigen budget
    const obs = []; if (hasData) for (let k = first; k < Math.min(cur, 12); k++) obs.push(spF[k] / sx(k));   // zonder seizoenseffect
    let L = null; for (const x of obs) L = L === null ? x : 0.35 * x + 0.65 * L;
    const n = obs.length, w = n / (n + 2), avgDoel = sum(d.doel) / 12;
    const flat = Math.max(...d.doel) <= 1.1 * Math.max(0.01, Math.min(...d.doel));   // vlak doel: seizoen erop toepassen; zelf gevarieerd doel: laten staan
    const dl = k => B ? B.ann * B.sh[k] : (+d.doel[k] || 0) * (flat ? sx(k) : 1);   // met geschiedenis: wat je die maand normaal uitgeeft, niet het budget
    lineF[d.id] = { n, w, L, f: k => n ? w * L * sx(k) + (1 - w) * dl(k) : dl(k), sd: Math.max(n >= 2 ? stdev(obs) : 0, 0.15 * avgDoel) };
  }
  const dyAct = P.map((_, k) => sum(S.dyme.map(d => sp[k][d.id] || 0)));
  const dyExp = z12(), kind = Array(12).fill(''); let sd2 = 0;
  for (let k = 0; k < 12; k++) {
    if (k < cur) { if (hasData && k >= first) { kind[k] = 'actual'; dyExp[k] = dyAct[k]; } else { kind[k] = 'assumed'; dyExp[k] = pl.dd[k]; } }
    else if (k === cur && hasData) {
      kind[k] = 'current';
      for (const d of S.dyme) { const s = sp[k][d.id] || 0, F = lineF[d.id]; dyExp[k] += Math.max(s, s + F.f(k) * (1 - frac)); sd2 += (F.sd * (1 - frac)) ** 2; }
    } else { kind[k] = 'forecast'; for (const d of S.dyme) { dyExp[k] += lineF[d.id].f(k); sd2 += lineF[d.id].sd ** 2; } }
  }

  // 2. Mutaties
  const yS0 = fromIso(yS(y)), yE0 = fromIso(yE(y)), clampK = dt => Math.max(0, Math.min(11, periodOf(P, dt)));
  const opn = z12(), opnX = z12(), spaarUitg = z12(), lopUitg = z12(), kas = z12(), koopSp = z12(), potSpent = {}, potVrijK = z12(), futSp = z12(), Tiso = iso(T);
  let firstVrijMove = null;
  for (const m of S.moves) {
    const dt = fromIso(m.date); if (dt < yS0 || dt > yE0) continue;
    const k = m.k != null && m.ky === y ? m.k : clampK(dt);
    if (m.kind === 'opname') { if (m.acc) opnX[k] += m.amt; else opn[k] += m.amt; }
    else if (m.kind === 'kas') { kas[k] += m.amt; potSpent.kas = (potSpent.kas || 0) + m.amt; }
    else if (m.kind === 'koop') (m.src === 'lopend' ? lopUitg : koopSp)[k] += m.amt;
    else if (m.kind === 'spaaruit') { if (!m.acc) { spaarUitg[k] += m.amt; if (m.date > Tiso) futSp[k] += m.amt; } else if (m.acc === 'lopend') lopUitg[k] += m.amt; }   // van een andere rekening: niet van de hoofdrekening
    else {
      const p = S.pots.find(x => x.id === m.pot); if (!p) continue;
      potSpent[p.id] = (potSpent[p.id] || 0) + m.amt;
      if (m.acc === 'lopend') lopUitg[k] += m.amt; else if (!m.acc) { (p.acct === 'lopend' ? lopUitg : spaarUitg)[k] += m.amt; if (p.acct !== 'lopend' && m.date > Tiso) futSp[k] += m.amt; }
      if (p.vrij) { potVrijK[k] += m.amt; if (firstVrijMove === null || k < firstVrijMove) firstVrijMove = k; }
    }
  }
  const lastKas = S.moves.filter(m => m.kind === 'kas' && fromIso(m.date) >= yS0 && fromIso(m.date) <= yE0).sort((a, b) => b.date.localeCompare(a.date))[0] || null;
  const kasThisPeriod = inYear && S.moves.some(m => m.kind === 'kas' && fromIso(m.date) >= P[cur].start && fromIso(m.date) <= P[cur].end);

  // 3. Jaarbudgetten. Vrije-ruimte-posten: mix van 'wat er nog in het budget zit' en 'je tempo tot nu toe'
  //    (zodra een kwart van het jaar voorbij is; daarna telt je tempo steeds zwaarder, tot 95% aan het eind). Aparte spaarposten met een budget (zoals Huis) in december.
  const wts = P.map((_, k) => k < Math.max(cur, 0) ? 0 : k === cur ? (1 - frac) : 1), totW = sum(wts), ef = elapsed / 12;
  const predLop = z12(), predSpaar = z12(), potRem = {}, vrijRem = {}, potW = {};
  if (cur <= 11) for (const p of S.pots) {
    if (p.sys === 'kas') continue;
    const spent = potSpent[p.id] || 0, budRem = Math.max(0, (+p.doel || 0) - spent);
    if (!p.vrij) { if (+p.doel > 0) potRem[p.id] = budRem; continue; }   // spaarposten tellen pas als uitgave als je ze echt boekt
    potRem[p.id] = budRem;
    const B = BS[p.id];
    if (B) {   // uitgavenpatroon: wat er normaal nog komt in de rest van het jaar, bijgesteld naar je tempo van dit jaar
      const shPast = sum(B.sh.slice(0, Math.max(cur, 0))) + (cur >= 0 ? B.sh[cur] * frac : 0), shRem = Math.max(0, 1 - shPast);
      const paceAnn = shPast >= 0.1 && spent > 0 ? spent / shPast : null, wP = paceAnn ? Math.min(0.6, shPast) : 0;
      vrijRem[p.id] = (wP * (paceAnn || 0) + (1 - wP) * B.ann) * shRem;
      potW[p.id] = P.map((_, k) => k < Math.max(cur, 0) ? 0 : k === cur ? B.sh[k] * (1 - frac) : B.sh[k]);
      continue;
    }
    const pace = ef >= 0.25 ? (spent / ef) * (1 - ef) : null;
    const wPace = Math.min(0.95, Math.max(0.5, ef));   // hoe verder in het jaar, hoe zwaarder je eigen tempo telt (eind december blijft er weinig 'restbudget' over)
    vrijRem[p.id] = pace === null ? budRem : (1 - wPace) * budRem + wPace * pace;
  }

  // 3b. Extra controle met je gemiddelde vrije uitgaven per maand (Dyme + jaarbudgetten samen).
  //     Wijkt dat gemiddelde af van de optelsom per budget, dan schuift de prognose die kant op.
  const useFrom = [first, firstVrijMove].filter(v => v !== null);
  const fu = useFrom.length ? Math.min(...useFrom) : null, avgK = [];
  if (fu !== null) for (let k = fu; k < Math.min(cur, 12); k++) avgK.push(dyAct[k] + potVrijK[k]);
  const nAvg = avgK.length, avgTot = nAvg ? sum(avgK) / nAvg : null;
  const avgDy = nAvg ? sum(avgK.map((_, i) => dyAct[fu + i])) / nAvg : null, avgPot = nAvg ? avgTot - avgDy : null;
  let bottomUp = sum(Object.values(vrijRem));
  for (let k = Math.max(cur, 0); k < 12; k++) bottomUp += dyExp[k] - (k === cur ? dyAct[k] : 0);
  const topDown = nAvg ? avgTot * totW : null, wAvg = nAvg ? 0.5 * nAvg / (nAvg + 4) : 0;
  const scale = (nAvg && bottomUp > 0 && cur <= 11) ? (wAvg * topDown + (1 - wAvg) * bottomUp) / bottomUp : 1;
  if (scale !== 1) for (let k = Math.max(cur, 0); k < 12; k++) dyExp[k] = k === cur ? dyAct[k] + (dyExp[k] - dyAct[k]) * scale : dyExp[k] * scale;
  for (const p of S.pots) if (vrijRem[p.id] && totW > 0) {
    const rem = vrijRem[p.id] * scale;
    const W = potW[p.id], tw = W ? sum(W) : 0;
    for (let k = 0; k < 12; k++) { const sh = W && tw > 0 ? W[k] / tw : wts[k] / totW; if (sh) (p.acct === 'lopend' ? predLop : predSpaar)[k] += rem * sh; }
  }

  // 4. Lopende rekening: per periode vrije ruimte − Dyme − uitgaven van lopende rekening.
  //    Overschot blijft staan als buffer; een tekort wordt van de spaarrekening opgenomen.
  const predOpn = z12(), result = z12(); let buf = 0;
  for (let k = 0; k < 12; k++) {
    const lop = k < cur ? lopUitg[k] : k === cur ? lopUitg[k] + predLop[k] : predLop[k];
    result[k] = pl.vrij[k] - dyExp[k] - lop;
    if (k < Math.max(cur, 0)) continue;
    buf += result[k] + (k === cur ? opn[k] : 0) + (k <= cur ? opnX[k] : 0);   // opname van een andere rekening komt ook op de lopende rekening
    if (buf < 0) { predOpn[k] = -buf; buf = 0; }
  }
  const ingEnd = cur > 11 ? 0 : buf;

  // 5. Spaarrekening: startsaldo is de stand op 1 januari (vóór de storting); storting op elke salarisdag, rente per maand.
  const r = (+S.settings.interest || 0) / 100 / 12, start = +S.settings.startSavings || 0;
  let bal = start, rente = 0, balA = start, renteA = 0;
  const fcPath = [start], periodStart = z12();   // saldo na elke periode; saldo op elke salarisdag (na storting)
  // stortingen die al gedaan zijn liggen vast: een latere wijziging in je budget (bijv. hypotheek) verandert je saldo van nu niet meer.
  // Alleen nieuwe transacties in die periode laten de app opnieuw rekenen.
  const FZ = S.demo ? {} : (((S.depFrz = S.depFrz || {})[y]) || (S.depFrz[y] = {})), txN = z12();
  for (const t of S.tx) { const k = txK(t, P, y); if (k >= 0 && k < 12) txN[k]++; }
  const frz = (key, k, v) => { const f = FZ[key]; if (f && f.s === txN[k]) return f.v; FZ[key] = { v: r2(v), s: txN[k] }; return v; };
  for (let k = 0; k < 12; k++) {
    let dep = pa.sparen[k] - pa.ext[k];   // ook januari: het startsaldo is de stand op 1 januari, vóór de storting
    if (k < cur) dep = frz(k, k, dep);
    const act = opn[k] + spaarUitg[k] + koopSp[k] - kas[k];
    const fut = k >= Math.max(cur, 0) ? predOpn[k] + predSpaar[k] : 0;
    periodStart[k] = bal + dep;
    bal += dep - act - fut; const i = bal * r; rente += i; bal += i; fcPath.push(bal);
    if (k < cur) { balA += dep - act; const ia = balA * r; renteA += ia; balA += ia; }
    else if (k === cur) balA += frz('n' + k, k, pa.sparenNow ? pa.sparenNow[k] - pa.ext[k] : dep) - act + futSp[k];   // geplande mutaties later deze periode tellen nog niet
  }
  const eind = bal, savingsNow = cur < 0 ? start : balA;
  // plan: geen tekorten, jaarbudgetten precies op doel
  let pb = start, prente = 0, ping = 0; const planPath = [start];
  for (let k = 0; k < 12; k++) {
    let out = 0; for (const p of S.pots) if (+p.doel > 0 && p.acct === 'spaar' && !p.sys) out += p.vrij ? p.doel / 12 : (k === 11 ? +p.doel : 0);
    pb += pl.sparen[k] - (pl.ext ? pl.ext[k] : 0) - out; const i = pb * r; prente += i; pb += i; planPath.push(pb);
    ping += pl.vrij[k] - pl.dd[k] - pl.lopDoel / 12;
  }
  const band = cur > 11 ? 0 : 1.28 * Math.sqrt(sd2);
  // Prognose begin boekjaar: wordt vastgezet bij de eerste salarisdag (relatief t.o.v. startsaldo,
  // zodat het later invullen van het exacte startsaldo de lijn netjes meeschuift)
  if (cur >= 0 && (S.lines.length || S.dyme.length) && (!S.baseline || S.baseline.year !== y)) { S.baseline = { year: y, rel: planPath.map(v => r2(v - start)) }; save(); }
  const basePath = S.baseline && S.baseline.year === y ? S.baseline.rel.map(v => v + start) : planPath;

  // 6. Vrije ruimte over het jaar
  const dyYtd = {}; for (const d of S.dyme) { let s = 0; for (let k = 0; k <= Math.min(cur, 11); k++) s += sp[k]?.[d.id] || 0; dyYtd[d.id] = s; }
  const vrijExp = sum(dyExp) + sum(S.pots.filter(p => p.vrij).map(p => (potSpent[p.id] || 0) + (vrijRem[p.id] || 0) * scale));

  const AM = assetModel(y, P, T);
  return { y, P, T, cur, inYear, frac, elapsed, pl, pa, LA, sp, first, hasData, unmapped, lineF, dyAct, dyExp, kind, opn, spaarUitg, lopUitg, kas,
    potSpent, potRem, predOpn, predLop, predSpaar, result, ingEnd, start, eind, savingsNow, rente, renteA, planEind: pb, planRente: prente,
    planIng: ping, band, dyYtd, vrijExp, vrijRem, shareNow: id => { const B = BS[id]; return B ? Math.min(1, sum(B.sh.slice(0, Math.max(0, Math.min(cur, 12)))) + (cur >= 0 && cur <= 11 ? B.sh[cur] * frac : 0)) : elapsed / 12; }, seasonOf: id => BS[id] || null, lastKas, kasThisPeriod, deposits: sum(pa.sparen) - sum(pa.ext),
    ...(() => {
      const beleg = AM.invInleg, koop = sum(S.moves.filter(x => x.kind === 'koop' && String(bY(x.date)) === String(y)).map(x => x.amt));
      return { beleg, koop, totaalGespaard: (bal - start) + beleg + koop };
    })(),
    ...AM, koopSp,
    nAvg, avgTot, avgDy, avgPot, scale, topDown, bottomUp, vrijRem, fcPath, planPath, basePath, periodStart, potVrijK };
}

function status(s, d, g) { if (s <= d + 0.005) return 'ok'; if (s <= (g || d) + 0.005) return 'warn'; return 'over'; }
const STATUS_TXT = { ok: 'op koers', warn: 'boven doel', over: 'boven grens' };

/* ───────────── weergave-onderdelen ───────────── */
function bar(spent, doel, grens, pace, st, scaleMax) {
  const max = scaleMax || Math.max(grens || doel || 1, spent, pace || 0) * 1.08;   // scaleMax: alle balken op dezelfde schaal
  const pct = v => Math.max(0, Math.min(100, v / max * 100)).toFixed(2);
  st = st || status(spent, doel, grens);
  return `<div class="bar ${st}"><div class="fill" style="width:${pct(spent)}%"></div>` +
    (doel ? `<i class="tick doel" style="left:${pct(doel)}%"></i>` : '') +
    (grens && grens > doel ? `<i class="tick grens" style="left:${pct(grens)}%"></i>` : '') +
    (pace != null ? `<i class="tick pace" style="left:${pct(pace)}%"></i>` : '') + `</div>`;
}
// onder doel: € tot doel · boven doel: € tot limiet · boven limiet: € boven limiet
function leftTxt(spent, doel, grens, noLim) {
  const lim = !noLim && grens > doel + 0.005;
  if (spent <= doel + 0.005) return [T('{} tot doel').replace('{}', eur(doel - spent)), ''];
  if (lim && spent <= grens + 0.005) return [T('{} tot limiet').replace('{}', eur(grens - spent)), 'wrn'];
  return [lim ? T('{} boven limiet').replace('{}', eur(spent - grens)) : T('{} boven doel').replace('{}', eur(spent - doel)), 'neg'];
}
function budgetRow(name, spent, doel, grens, opts = {}) {
  const st = opts.st || status(spent, doel, grens);
  return `<div class="bl"${opts.act ? ` data-act="${opts.act}" data-id="${opts.id}"${opts.kind ? ` data-kind="${opts.kind}"` : ''}` : ''}><div class="top-r"><span class="name">${esc(name)}${opts.tag ? `<span class="tag">${opts.tag}</span>` : ''}<span class="chip ${st}">${STATUS_TXT[st]}</span></span><span class="amt">${eur(spent)}</span></div>
    ${bar(spent, doel, grens, opts.pace, st, opts.max)}
    <div class="meta"><span>doel ${eur(doel)} · grens ${eur(grens)}</span>${(() => { const [tx, c] = leftTxt(spent, doel, grens, opts.noLim); return `<span class="${c}">${tx}</span>`; })()}</div></div>`;
}
const shortK = v => v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace('.', ',') + 'k' : String(Math.round(v));
function niceStep(raw) { const p = 10 ** Math.floor(Math.log10(raw || 1)); const n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }

function chart(m) {
  const W = 340, H = 176, pl = 30, pr = 4, pt = 8, pb = 20, iw = W - pl - pr, ih = H - pt - pb;
  // patroon uit vorige jaren: verwacht = jaarbudget verdeeld naar hoe je normaal per maand uitgeeft; met Slimme budgetten ook het doel per maand
  const SM = smartMonthly(m), on = SM && SM.full && smartOn(m.y);
  const exp = k => SM && SM.full && m.kind[k] === 'forecast' ? SM.bud[k] : m.dyExp[k];
  const ddK = k => on ? SM.bud[k] : m.pl.dd[k], dgK = k => on ? SM.bud[k] * (m.pl.dd[k] > 0 ? m.pl.dg[k] / m.pl.dd[k] : 1) : m.pl.dg[k];
  const max = Math.max(...m.pl.dg, ...m.pl.dd, ...m.dyExp, ...(SM ? [...SM.bud, ...SM.avg] : []), 50) * 1.1;
  const y = v => pt + ih - (v / max) * ih, bw = iw / 12, step = niceStep(max / 3);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="chart${ui.anim === 'dash' ? ' anim' : ''}" role="img" aria-label="Uitgaven maandbudgetten per maand">` +
    `<defs><pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" class="hatch-bg"/><line x1="0" y1="0" x2="0" y2="4" class="hatch-ln"/></pattern></defs>`;
  for (let v = 0; v < max; v += step) s += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${pl - 4}" y="${y(v) + 3}" class="axis" text-anchor="end">${shortK(v)}</text>`;
  for (let k = 0; k < 12; k++) {
    const x = pl + k * bw, bx = x + bw * .17, w = bw * .66, kd = m.kind[k], tot = exp(k), dd = ddK(k), dg = dgK(k);
    const h = v => Math.max(0, ih + pt - y(v));
    if (ui.sel === k) s += `<rect x="${x + 1}" y="${pt}" width="${bw - 2}" height="${ih}" rx="5" class="selbg"/>`;
    s += `<g style="--d:${k}">`;
    if (kd === 'actual') s += `<rect x="${bx}" y="${y(tot)}" width="${w}" height="${h(tot)}" rx="3" class="b-${status(tot, dd, dg)}"/>`;
    else if (kd === 'assumed') s += `<rect x="${bx}" y="${y(tot)}" width="${w}" height="${h(tot)}" rx="3" class="b-ass"/>`;
    else if (kd === 'current') {
      const a = m.dyAct[k];
      s += `<rect x="${bx}" y="${y(tot)}" width="${w}" height="${Math.max(0, y(a) - y(tot))}" rx="3" class="b-fc"/>`;
      s += `<rect x="${bx}" y="${y(a)}" width="${w}" height="${h(a)}" rx="3" class="b-${status(a, dd, dg)}"/>`;
    } else s += `<rect x="${bx + .5}" y="${y(tot)}" width="${w - 1}" height="${h(tot)}" rx="3" class="b-fc"/>`;
    s += `</g>`;
    s += `<line x1="${x + 2}" x2="${x + bw - 2}" y1="${y(dd)}" y2="${y(dd)}" class="t-doel"/>`;
    if (dg > dd) s += `<line x1="${x + 2}" x2="${x + bw - 2}" y1="${y(dg)}" y2="${y(dg)}" class="t-grens"/>`;
    s += `<text x="${x + bw / 2}" y="${H - 5}" class="mon${ui.sel === k || (ui.sel === null && k === m.cur) ? ' sel' : ''}" text-anchor="middle">${MON[k]}</text>`;
    s += `<rect x="${x}" y="0" width="${bw}" height="${H}" class="hit" data-act="chart-sel" data-k="${k}"/>`;
  }
  if (SM) {   // grijze, vloeiende lijn: wat je in vorige jaren gemiddeld per maand uitgaf (alleen maanden met gegevens)
    const pts = []; let seg = [];
    for (let k = 0; k < 12; k++) { if (SM.cov[k]) seg.push([pl + k * bw + bw / 2, y(SM.avg[k])]); else if (seg.length) { pts.push(seg); seg = []; } }
    if (seg.length) pts.push(seg);
    for (const P of pts) { if (P.length < 2) continue; let d = `M${P[0][0].toFixed(1)},${P[0][1].toFixed(1)}`;
      for (let i = 0; i < P.length - 1; i++) { const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;   // Catmull-Rom → bezier
        d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`; }
      s += `<path d="${d}" class="t-avg t-season"/>`; } }
  return s + `</svg>`;
}
const avgActual = m => { const v = []; for (let k = 0; k < 12; k++) if (m.kind[k] === 'actual') v.push(m.dyExp[k]); return v.length ? sum(v) / v.length : null; };
function chartDetail(m) {
  const k = ui.sel ?? (m.inYear ? m.cur : null); if (k === null) return '';
  const kd = m.kind[k], p = m.P[k];
  const head = `<div class="row"><b>${MONF[k]} <span class="sub">· ${dShort(p.start)} – ${dShort(p.end)}</span></b></div>`;
  if (kd === 'assumed') return `<div class="chart-detail">${head}<div class="sub">Geen transacties — aangenomen als maandbudget (${eur(m.pl.dd[k])}).</div></div>`;
  const rows = S.dyme.map(d => { const a = m.sp[k][d.id] || 0, v = kd === 'forecast' ? m.lineF[d.id].f(k) : a; return { n: d.name, v, d: +d.doel[k] || 0, g: +d.grens[k] || 0, st: status(v, +d.doel[k], +d.grens[k]) }; }).sort((a, b) => b.v - a.v);
  const tot = kd === 'current' ? m.dyAct[k] : m.dyExp[k], mx = Math.max(1, ...rows.map(r => Math.max(r.v, r.g || r.d)));
  return `<div class="chart-detail"><div class="row"><b>${MONF[k]} <span class="sub">· ${dShort(p.start)} – ${dShort(p.end)}</span></b><b>${eur(tot)}</b></div>
    <div class="fold${ui.fold && ui.fold['Per budget'] ? ' open' : ''}" data-fold='Per budget'><button class="fold-h" data-act="fold">${T('Per budget')}</button><div class="fold-b">
      <div class="bud-bars">${rows.map(r => `<div class="mb"><div class="mb-h"><span translate="no">${esc(r.n)}</span><b class="${r.st === 'over' ? 'neg' : r.st === 'warn' ? 'wrn' : ''}">${eur(r.v)}</b></div>
        <i class="mb-t"><i class="mb-f ${r.st}" style="width:${(Math.min(r.v, mx) / mx * 100).toFixed(1)}%"></i>${r.d ? `<i class="mb-d" style="left:${(r.d / mx * 100).toFixed(1)}%"></i>` : ''}</i></div>`).join('')}</div></div></div></div>`;
}

/* Verloop-grafiek. Een reeks heeft 13 punten (begin + einde van elke periode): 'path' is werkelijk tot nu en
   daarna prognose, 'base' is de prognose van begin jaar. Wisselen tussen reeksen wordt vloeiend geanimeerd. */
const CHART_MODES = [['spaar', 'Spaarrekening'], ['beleg', 'Beleggingen'], ['samen', 'Samen']];
// lijnkleur per weergave (licht / donker): spaarrekening groen, beleggingen paars, samen oranje
const CHART_COL = { spaar: ['#2E7D5B', '#62B898'], beleg: ['#7B5EA7', '#B39DDB'], samen: ['#D9822B', '#F0A55A'] };
// Weergave: 'auto' (volgt iPhone), 'light' of 'dark'
const sysDark = () => !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
const isDark = () => { const t = S.settings.theme || 'auto'; return t === 'dark' || (t === 'auto' && sysDark()); };
function applyTheme() {
  const t = S.settings.theme || 'auto', root = document.documentElement;
  if (t === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
  try { localStorage.setItem('jaarbudget.theme', t); } catch (e) {}
  for (const mt of document.querySelectorAll('meta[name=theme-color]')) { if (t === 'auto') { if (mt.dataset.media) mt.setAttribute('media', mt.dataset.media); } else { if (!mt.dataset.media) mt.dataset.media = mt.getAttribute('media') || ''; mt.removeAttribute('media'); mt.content = t === 'dark' ? '#121211' : '#F3F0E9'; } }
  if (t === 'auto') { const m = document.querySelectorAll('meta[name=theme-color]'); if (m[0]) m[0].content = '#F3F0E9'; if (m[1]) m[1].content = '#121211'; }
}
if (window.matchMedia) try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if ((S.settings.theme || 'auto') === 'auto') render(); }); } catch (e) {}
const chartCol = mode => CHART_COL[mode][isDark() ? 1 : 0];
function mixCol(a, b, f) { const h = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), x = h(a), y = h(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, '0')).join(''); }
const CHART_TITLE = { spaar: 'Verloop spaarrekening', samen: 'Verloop spaarrekening + beleggingen', beleg: 'Verloop beleggingen' };
function chartSeries(m, mode) {
  const sp = { base: m.basePath, path: m.fcPath, now: m.savingsNow };
  const bl = { base: m.invBase, path: m.invPath, now: m.invNow };
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const r = mode === 'beleg' ? bl : mode === 'samen' ? { base: add(sp.base, bl.base), path: add(sp.path, bl.path), now: sp.now + bl.now } : sp;
  return { ...r, end: r.path[12], mode };
}
function chartSvg(m, c) {
  const W = 340, H = 190, pl = 38, pr = 8, pt = 10, pb = 20, iw = W - pl - pr, ih = H - pt - pb;
  const n = m.cur < 0 ? -1 : m.cur > 11 ? 12 : m.cur;
  const nowX = m.cur < 0 ? 0 : m.cur > 11 ? 12 : m.cur + m.frac;
  const real = c.path.slice(0, Math.max(0, n) + 1).map((v, i) => [i, v]);
  if (m.inYear) real.push([nowX, c.now]);
  const fc = m.cur > 11 ? [] : [[nowX, m.inYear ? c.now : c.path[0]], ...c.path.map((v, i) => [i, v]).filter(([i]) => i > nowX)];
  const all = [...c.base, ...c.path, c.now];
  let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.12 || 500; lo -= pad; hi += pad;
  const mn0 = Math.min(...all) >= 0; if (mn0 && lo < 0) lo = 0;
  const step = niceStep((hi - lo) / 3); lo = Math.floor(lo / step) * step; if (mn0 && lo < 0) lo = 0;
  const x = i => pl + i / 12 * iw, y = v => pt + ih - (v - lo) / (hi - lo) * ih;
  const path = pts => pts.map(([i, v], j) => (j ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ');
  let s = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Verloop vermogen">`;
  for (let v = lo; v <= hi; v += step) s += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${pl - 4}" y="${y(v) + 3}" class="axis" text-anchor="end">${shortK(v)}</text>`;
  for (let k = 0; k < 12; k += 1) s += `<text x="${x(k + 0.5)}" y="${H - 5}" class="mon${k === m.cur ? ' sel' : ''}" text-anchor="middle">${MON[k][0].toUpperCase()}</text>`;
  if (m.inYear) s += `<line x1="${x(nowX)}" x2="${x(nowX)}" y1="${pt}" y2="${pt + ih}" class="today"/>`;
  s += `<path d="${path(c.base.map((v, i) => [i, v]))}" class="ln-base"/>`;
  if (fc.length > 1) s += `<path d="${path(fc)}" class="ln-fc"/>`;
  if (real.length > 1) s += `<path d="${path(real)}" class="ln-real"/>`;
  const last = real.length ? real[real.length - 1] : [0, c.path[0]];
  s += `<circle cx="${x(last[0])}" cy="${y(last[1])}" r="3.5" class="dot-real"/>`;
  s += `<circle cx="${x(12)}" cy="${y(c.end)}" r="3" class="dot-fc"/>`;
  return s + `</svg>`;
}
let chartAnim = 0;
function switchChart(mode) {
  const box = $('#vchart'); if (!box || mode === ui.chartMode) return;
  const m = model(), A = chartSeries(m, ui.chartMode), B = chartSeries(m, mode); ui.chartMode = mode;
  for (const b of document.querySelectorAll('#ch-seg button')) b.classList.toggle('on', b.dataset.mode === mode);
  const tt = $('#ch-title'); if (tt) tt.textContent = T(`${CHART_TITLE[mode]} ${m.y}`);
  const ex = $('#ch-exp'); if (ex) ex.textContent = T(`${eur(B.end)} verwacht`);
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const card = $('#ch-card'), cA = chartCol(Object.keys(CHART_COL).find(k => k === A.mode) || 'spaar'), cB = chartCol(mode);
  if (reduce) { box.innerHTML = chartSvg(m, B); if (card) card.style.setProperty('--cl', cB); return; }
  const id = ++chartAnim, t0 = performance.now(), dur = 550, mix = (a, b, f) => a + (b - a) * f;
  const frame = now => {
    if (id !== chartAnim) return;
    const p = Math.min(1, (now - t0) / dur), f = p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    const c = { base: A.base.map((v, i) => mix(v, B.base[i], f)), path: A.path.map((v, i) => mix(v, B.path[i], f)), now: mix(A.now, B.now, f) };
    c.end = c.path[12]; box.innerHTML = chartSvg(m, c); if (card) card.style.setProperty('--cl', mixCol(cA, cB, f));
    if (p < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
const ICON = {
  out: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  tag: '<svg viewBox="0 0 24 24"><path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/></svg>',
  imp: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M4 17l5-5 4 4 7-8M15 8h5v5"/></svg>',
  chk: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/></svg>'
};
function reminderHtml(m) {
  // vanaf 1 dag vóór de salarisdag: Dyme inlezen en saldo invoeren, tot beide gedaan zijn
  const nxt = m.inYear ? addDays(m.P[m.cur].end, 1) : m.cur < 0 ? m.P[0].start : null;
  let trig = null;
  if (nxt && m.T >= addDays(nxt, -1)) trig = addDays(nxt, -1);
  else if (m.inYear) trig = addDays(m.P[m.cur].start, -1);
  if (!trig) return '';
  const t = iso(trig), dymeDone = S.lastImport && S.lastImport >= t;
  const saldoDone = S.moves.some(x => x.kind === 'kas' && x.date >= t);
  if (dymeDone && saldoDone) return '';
  const when = nxt && dayDiff(m.T, nxt) === 1 ? 'Morgen salaris' : 'Salaris ontvangen';
  return `<div class="card callout"><b>${when} — maand afsluiten</b><div class="sub" style="margin-bottom:10px">Lees je bankexport in en controleer het saldo van je spaarrekening.</div>
    <div class="two-btn" style="margin:0">
      <button class="btn${dymeDone ? ' done' : ' primary'}" data-act="pick-dyme">${dymeDone ? '✓ Export ingelezen' : 'Export inlezen'}</button>
      <button class="btn${saldoDone ? ' done' : ' primary'}" data-act="sheet-saldo">${saldoDone ? '✓ Saldo ingevoerd' : 'Saldo invoeren'}</button></div></div>`;
}
function actionsHtml(withImport) {
  return `<div class="actions">
    <button class="act" data-act="sheet-opname"><span class="ic">${ICON.out}</span><b>Geld reserveren<small>van een rekening, wordt gekoppeld bij import</small></b></button>
    <button class="act" data-act="sheet-uitgave"><span class="ic">${ICON.tag}</span><b>Losse mutatie<small>uitgave of inkomst, van elke rekening</small></b></button>
    ${withImport ? '' : `<button class="act wide" data-act="sheet-koop"><span class="ic">${ICON.up}</span><b>Beleggingen beheren<small>aandelen of andere beleggingen kopen of verkopen</small></b></button>`}
    ${withImport && bankCfg().url ? `<button class="act wide" data-act="bank-fetch"><span class="ic">${ICON.imp}</span><b>${T('Ophalen bij bank')}<small>${T('transacties en saldi')}</small></b></button>` : ''}
    ${withImport ? `<button class="act wide" data-act="pick-dyme"><span class="ic">${ICON.imp}</span><b>Bankexport inlezen<small>${S.lastImport ? 'Laatst: ' + dLong(fromIso(S.lastImport)) + ' · ' + S.tx.length + ' transacties' : 'Nog niets ingelezen'}</small></b></button>` : ''}
  </div>`;
}
// zoeken in een lijst mutaties: vergrootglas rechtsboven, filtert de rijen terwijl je typt
const SRCH_SVG = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>';
const srchBtn = id => `<button class="srch-btn" data-act="srch" data-for="${id}" aria-label="Zoeken">${SRCH_SVG}</button>`;
function srchFilter(card, q) {
  const n = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  const words = n(q).trim().split(' ').filter(Boolean); let shown = 0;
  for (const r of card.querySelectorAll(':scope > .txr, :scope > .mv, :scope > .lgrp')) {
    const ok = words.every(w => n(r.textContent).includes(w)); r.style.display = ok ? '' : 'none'; if (ok) shown++;
  }
  let e = card.querySelector(':scope > .srch-none'); if (!e) { e = document.createElement('div'); e.className = 'empty srch-none'; e.textContent = T('Geen resultaten'); card.appendChild(e); }
  e.style.display = words.length && !shown ? '' : 'none';
}
function header(title, eyebrow) {
  return `<header class="top"><div><div class="eyebrow" aria-hidden="true">&nbsp;</div><h1>${esc(title)}</h1></div></header>` +
    (S.demo ? `<div class="banner"><span>Je bekijkt demogegevens.</span><button data-act="wipe">Wissen</button></div>` : '');
}
const EN = () => S.settings.lang === 'en';
const L = (nl, en) => EN() ? en : nl;
const vrijPots = () => S.pots.filter(p => p.vrij);
const spaarPosts = () => S.pots.filter(p => !p.vrij);

/* ───────────── schermen ───────────── */
// Gereserveerde opnames die na een week nog niet in je transacties staan
// Gereserveerde opname (geld van spaar naar lopend): hoeveel is al gekoppeld aan binnengekomen transacties?
const resLinked = m => r2(sum(S.tx.filter(t => t.bud === 'res:' + m.id && t.amt < 0).map(t => -t.amt)));
const resLeft = m => r2(m.amt - resLinked(m));
const resOpenList = () => S.moves.filter(m => m.kind === 'opname' && m.res && resLeft(m) > 0.5);
function resBanner() {
  return resOpenList().map(m => { const l = resLinked(m);
    return `<div class="banner"><span>Nog ${eur2(resLeft(m))} overmaken van spaar naar lopend${m.note ? ` · <span translate="no">${esc(m.note)}</span>` : ''}${l ? `<small> (${eur2(l)} van ${eur2(m.amt)} binnen)</small>` : ''}</span><button data-act="res-open" data-id="${m.id}">Bekijk</button></div>`; }).join('');
}
function resHtml() {
  const lim = iso(addDays(today(), -7));
  return S.moves.filter(m => m.kind === 'opname' && m.res && !resLinked(m) && m.date <= lim).map(m => `<div class="card callout"><b>Opname niet gevonden</b>
    <div class="sub" style="margin-bottom:10px">De opname van ${eur2(m.amt)} op ${dLong(fromIso(m.date))}${m.note ? ` (<span translate="no">${esc(m.note)}</span>)` : ''} staat na een week nog niet in je ingelezen transacties. Verwijderen of handhaven?</div>
    <div class="two-btn" style="margin:0"><button class="btn" data-act="res-del" data-id="${m.id}">Verwijderen</button><button class="btn primary" data-act="res-keep" data-id="${m.id}">Handhaven</button></div></div>`).join('');
}
/* Budget verwijderd → de transacties van dit jaar die erop stonden gaan terug naar het importscherm (Controleren),
   zodat je ze opnieuw kunt indelen. Losse uitgaven (met de hand) gaan naar Overig. Regels naar dit budget vervallen. */
// welke jaren hebben (nog) een budget met dit id
const budYears = (id, kind) => { const ys = [], has = b => b && ((kind === 'dyme' ? b.dyme : b.pots) || []).some(x => x.id === id);
  if (has({ dyme: S.dyme, pots: S.pots })) ys.push(+S.settings.year); for (const [y, b] of Object.entries(S.budgets || {})) if (has(b)) ys.push(+y); return ys.sort(); };
// eerst laten zien wat er verdwijnt, dan pas verwijderen
function delAsk(kind, id) {
  const b = kind === 'dyme' ? S.dyme.find(x => x.id === id) : S.pots.find(x => x.id === id); if (!b) return;
  const y = S.settings.year, tg = kind === 'dyme' ? id : 'pot:' + id, yOf = t => t.ky != null ? t.ky : +String(bY(t.date));
  const mine = S.tx.filter(t => txTarget(t) === tg && yOf(t) === y), bank = mine.filter(t => t.src === 'bank'), hand = mine.length - bank.length;
  const other = {}; for (const t of S.tx) if (txTarget(t) === tg && yOf(t) !== y) other[yOf(t)] = (other[yOf(t)] || 0) + 1;
  const oy = budYears(id, kind).filter(x => x !== y);
  pop(`<div class="pop-t">${T('{} verwijderen?').replace('{}', `<span translate="no">${esc(b.name)}</span>`)}</div>
    <div class="card tight del-sum">
      <div class="kv"><span>${T('Transacties {} terug naar importscherm').replace('{}', y)}</span><b>${bank.length}</b></div>
      ${hand ? `<div class="kv"><span>${T('Losse mutaties {} naar Overig').replace('{}', y)}</span><b>${hand}</b></div>` : ''}
      ${Object.keys(other).length ? Object.entries(other).map(([yy, n]) => `<div class="kv"><span>${T('Transacties {}').replace('{}', yy)}</span><b class="pos">${n} ${T('blijven')}</b></div>`).join('') : ''}
      ${oy.length ? `<div class="kv"><span>${T('Budget in {}').replace('{}', oy.join(', '))}</span><b class="pos">${T('blijft')}</b></div>` : ''}
    </div>
    <button class="btn danger" data-act="del-do" data-kind="${kind}" data-id="${id}">${T('Ja, verwijderen')}</button><button class="btn" data-act="pop-close">${T('Annuleer')}</button>`);
}
function requeueTarget(tg) {
  const y = S.settings.year, inYear = t => (t.ky != null ? t.ky : +String(bY(t.date))) === y, back = [];
  if (S.pending && S.pending.y !== y && S.pending.items.length) {   // openstaande import van een ander jaar: niet mengen
    for (const t of S.tx) if (txTarget(t) === tg && inYear(t)) { t.bud = '__uit'; txMove(t); }
    toast('Transacties staan nu onder Overig'); return 0;
  }
  for (const t of [...S.tx]) {
    if (txTarget(t) !== tg || !inYear(t)) continue;
    if (t.src !== 'bank') { t.bud = '__uit'; txMove(t); continue; }
    S.tx = S.tx.filter(x => x !== t); S.moves = S.moves.filter(m => m.txId !== t.id);
    const { bud, gid, pi, ...rest } = t;
    back.push({ ...rest, id: uid(), target: '', how: 'onzeker', why: 'budget verwijderd', grp: 'check', done: false, pred: '' });
  }
  const usedElsewhere = budYears(tgId(tg), String(tg).startsWith('pot:') ? 'pot' : 'dyme').length > 0;   // ander jaar heeft dit budget nog: koppelingen laten staan
  if (!usedElsewhere) {
  for (const [k, v] of Object.entries(S.rules || {})) if (v === tg) delete S.rules[k];
  for (const [k, v] of Object.entries(S.catMap || {})) if (v === tg) delete S.catMap[k];
  for (const [k, v] of Object.entries(S.autoRules || {})) if (v.target === tg) delete S.autoRules[k];
  }
  for (const r of Object.values(S.splitRules || {})) { for (const x of r.rows || []) if (x.target === tg) x.target = ''; if (r.rest === tg) r.rest = ''; }
  if (back.length) S.pending = { y, items: [...back, ...((S.pending && S.pending.items) || [])], dup: S.pending ? S.pending.dup || 0 : 0, skipped: S.pending ? S.pending.skipped || 0 : 0 };
  return back.length;
}
function afterDelete(n) { save(); closeSheet(); render(); if (n) toast(T(n === 1 ? '1 transactie staat weer in het importscherm' : '{} transacties staan weer in het importscherm').replace('{}', n)); }
const pendN = () => S.pending && S.pending.items ? S.pending.items.filter(t => !t.done).length : 0;
const savQHtml = () => (S.savQueue || []).length && !BIMP ? `<div class="banner"><span translate="no">${esc([...new Set(S.savQueue.map(r => r[9] === 'main' ? mainAcc() : ((S.assets.find(x => x.id === r[9]) || {}).name || '')))].filter(Boolean).join(', '))}: ${S.savQueue.length} ${T(S.savQueue.length === 1 ? 'nieuwe transactie' : 'nieuwe transacties')}</span><button data-act="sav-import">${T('Bekijken')}</button></div>` : '';
const pendingHtml = () => savQHtml() + pendingHtml0();
const pendingHtml0 = () => S.pending && S.pending.items.length && !BIMP ? `<div class="banner"><span>Nog ${pendN()} transacties te bekijken</span><button data-act="bank-resume">Verder</button></div>` : '';
function greet() {
  const hr = new Date().getHours(), nm = PROF.name || S.settings.userName || '';
  // 06–12 goedemorgen, 12–18 goedemiddag, 18–24 goedenavond, 00–06 goedenacht
  const g = hr < 6 ? L('Goedenacht', 'Good night') : hr < 12 ? L('Goedemorgen', 'Good morning') : hr < 18 ? L('Goedemiddag', 'Good afternoon') : L('Goedenavond', 'Good evening');
  return `<header class="top greet"><h1>${g}${nm ? `, <span translate="no">${esc(nm)}</span>` : ''}</h1></header>` +
    (S.demo ? `<div class="banner"><span>Je bekijkt demogegevens.</span><button data-act="wipe">Wissen</button></div>` : '');
}
function renderDash(m) {
  let h = greet() + dupBanner(m.y) + pendingHtml() + resBanner() + resHtml();
  if (!S.lines.length && !S.dyme.length) {
    return h + `<div class="card prose"><p><b>Welkom.</b> Lees je jaarbudget in, of bekijk de app eerst met demogegevens.</p>
      <button class="btn primary" data-act="pick-budget">Budget inlezen</button>
      <button class="btn" data-act="budget-template">Sjabloon downloaden</button>
      <button class="btn" data-act="demo">Demo bekijken</button></div>`;
  }
  if (m.cur <= 11) h += BLK('reminder'); h += reminderHtml(m);
  const toNext = (S.nyDone || {})[m.y] && !(S.nyDraft && S.nyDraft.y === m.y)
    ? `<div class="ny-done"><span>✓ ${T('Budgetten {} aangemaakt').replace('{}', m.y + 1)}</span><button class="link" data-act="ny-open">${T('Aanpassen')}</button></div>`
    : `<button class="btn primary" data-act="ny-open" style="margin-top:14px">${(S.nyDraft && S.nyDraft.y === m.y ? T('Verder met budgetten {}') : T('Budgetten {} maken')).replace('{}', m.y + 1)}</button>`;
  if (m.cur > 11) {   // jaar afgerond: overzicht van het hele jaar
    h += `<div class="card"><div class="lbl">${T('Boekjaar')} ${m.y}</div><div class="np-date">${T('Jaar afgerond')}</div><div class="sub">${dShort(m.P[0].start)} ${m.P[0].start.getFullYear()} – ${dShort(m.P[11].end)} ${m.P[11].end.getFullYear()}</div>${toNext}</div>`;
    return h + yearReview(m);
  }
  if (m.cur === 11) {   // laatste maand van het boekjaar
    const end = m.P[11].end, d = dayDiff(m.T, addDays(end, 1));
    h += BLK('period'); h += `<div class="card"><div class="next-period" style="padding:0;box-shadow:none;margin:0"><div><div class="lbl">${T('Boekjaar')} ${m.y}</div>
      <div class="np-date">${T('Laatste maand')}</div><div class="sub">${T('tot en met')} ${dLong(end)}</div></div>
      <div class="np-days"><b>${d}</b><span>${d === 1 ? 'dag' : 'dagen'}</span></div></div>${toNext}</div>`;
  } else {
    const nxt = m.inYear ? addDays(m.P[m.cur].end, 1) : m.cur < 0 ? m.P[0].start : periods(m.y + 1)[0].start, d = dayDiff(m.T, nxt);
    h += BLK('period'); h += `<div class="card next-period"><div><div class="lbl">${m.cur < 0 ? `Boekjaar ${m.y} begint` : 'Nieuwe periode'}</div>
      <div class="np-date">${dLong(nxt)}</div><div class="sub">${m.cur < 0 ? 'Eerste salaris' : 'Volgend salaris'}</div></div>
      <div class="np-days"><b>${d}</b><span>${d === 1 ? 'dag' : 'dagen'}</span></div></div>`;
  }
  // periode
  if (m.inYear) {
    const p = m.P[m.cur], nxt = addDays(p.end, 1), daysTo = dayDiff(m.T, nxt);
    const spent = m.dyAct[m.cur], doel = m.pl.dd[m.cur], grens = m.pl.dg[m.cur], left = doel - spent;
    h += BLK('period'); h += `<div class="card">
      <div class="period-head"><div><div class="lbl">Deze periode · maandbudgetten</div><div style="font-weight:600">${dShort(p.start)} – ${dShort(p.end)}</div></div></div>
      <div class="spent-line"><span class="mid money">${eur(spent)}</span><span class="sub">van ${eur(doel)} · grens ${eur(grens)}</span></div>
      ${bar(spent, doel, grens, doel * m.frac)}
      <div class="sub" style="margin-top:10px">${left >= 0 ? L(`Nog <b class="pos">${eur(left)}</b> tot je doel · ca. ${eur(left / Math.max(1, daysTo))} per dag`, `<b class="pos">${eur(left)}</b> left until your goal · approx. ${eur(left / Math.max(1, daysTo))} per day`)
        : spent <= grens ? `<b class="wrn">${eur(-left)}</b> boven doel · nog ${eur(grens - spent)} tot je grens` : `<b class="neg">${eur(spent - grens)}</b> boven je grens`}</div>
      ${!m.hasData ? '<div class="hint" style="margin:8px 0 0">Nog geen transacties voor deze periode</div>' : ''}</div>`;
  }
  // prognose voor de gekozen rekeningen/beleggingen + groei vermogen
  h += BLK('prog'); h += progCard(m);
  h += BLK('chart'); h += `<div class="card"><div class="row"><div class="lbl">Uitgaven maandbudgetten per maand</div><span class="sub" style="font-size:12px">tik op een maand</span></div>
    ${chart(m)}<div class="legend"><span><i class="l-act"></i>werkelijk</span><span><i class="l-fc"></i>verwacht</span><span><i class="l-doel"></i>doel</span><span><i class="l-grens"></i>grens</span>${smartMonthly(m) ? `<span><i class="l-season"></i>${T('gemiddeld vorige jaren')}</span>` : ''}</div>${chartDetail(m)}</div>`;
  return h;
}

// afgerond jaar: wat er binnenkwam, waar het heen ging, hoe de budgetten uitkwamen en hoe het vermogen groeide
function yearReview(m) {
  const pa = m.pa, inc = sum(pa.inkomen), vast = sum(pa.vast), sav = sum(pa.sparen) - sum(pa.ext || z12()), ovb = sum(pa.overboeking);
  const dyS = sum(S.dyme.map(d => m.dyYtd[d.id] || 0)), dyD = sum(S.dyme.map(d => sum(d.doel))), vp = vrijPots(), poS = sum(vp.map(p => m.potSpent[p.id] || 0)), poD = sum(vp.map(p => +p.doel || 0));
  let h = `<div class="card"><div class="lbl">${T('Jaar')} ${m.y} ${T('in cijfers')}</div>
    <div class="kv" style="margin-top:6px"><span>${T('Inkomsten')}</span><b class="pos">+${eur(inc)}</b></div>
    <div class="kv"><span>${T('Vaste lasten')}</span><b>−${eur(vast)}</b></div>
    <div class="kv"><span>${T('Maandbudgetten')}</span><b>−${eur(dyS)}</b></div>
    ${poD || poS ? `<div class="kv"><span>${T('Jaarbudgetten')}</span><b>−${eur(poS)}</b></div>` : ''}
    <div class="kv"><span>${T('Gespaard')}</span><b>${eur(sav)}</b></div>
    ${ovb ? `<div class="kv"><span>${T('Overboekingen en beleggen')}</span><b>${eur(ovb)}</b></div>` : ''}
    <div class="kv total"><span>${mainAcc()} ${T('eind')} ${m.y}</span><b>${eur(m.eind)}</b></div></div>`;
  const rows = [...S.dyme.map(d => ({ n: d.name, s: m.dyYtd[d.id] || 0, d: sum(d.doel), g: sum(d.grens), kind: 'dyme', id: d.id })), ...vp.map(p => ({ n: p.name, s: m.potSpent[p.id] || 0, d: +p.doel || 0, g: +p.grens || +p.doel || 0, kind: 'pot', id: p.id }))].sort((a, b) => (b.s - b.d) - (a.s - a.d));
  h += `<h2>${T('Budgetten')} ${m.y}</h2><div class="card"><div class="kv"><span>${T('Totaal uitgegeven')}</span><b>${eur(dyS + poS)}</b></div><div class="kv sub-kv"><span>${T('Doel')}</span><span>${eur(dyD + poD)}</span></div>
    <div class="kv sub-kv"><span>${dyS + poS <= dyD + poD ? T('Onder doel') : T('Boven doel')}</span><b class="${dyS + poS <= dyD + poD ? 'pos' : 'neg'}">${eur(Math.abs(dyD + poD - dyS - poS))}</b></div></div>
    <div class="card tight">${rows.map(r => budgetRow(r.n, r.s, r.d, r.g, { act: 'budget-detail', kind: r.kind, id: r.id })).join('')}</div>`;
  h += `<div class="card"><div class="row"><div class="lbl">${T('Uitgaven maandbudgetten per maand')}</div></div>${chart(m)}<div class="legend"><span><i class="l-act"></i>werkelijk</span><span><i class="l-doel"></i>doel</span><span><i class="l-grens"></i>grens</span>${smartMonthly(m) ? `<span><i class="l-season"></i>${T('gemiddeld vorige jaren')}</span>` : ''}</div>${chartDetail(m)}</div>`;
  return h + growCard(m);
}
function jaarBudgetsHtml(m, compact) {
  const pace = m.elapsed / 12;
  let h = `<h2>Jaarbudgetten ${m.y}</h2>`;
  const pct = Math.round(pace * 100);
  h += `<div class="card year-prog"><div class="row"><span class="lbl">Jaar verstreken</span><b>${pct}%</b></div>
    <div class="bar"><div class="fill prog" style="width:${pct}%"></div></div>
    <div class="meta"><span>${dShort(m.P[0].start)}</span><span>${m.inYear ? 'vandaag ' + dShort(m.T) : ''}</span><span>${dShort(fromIso(yE(m.y)))}</span></div>
    ${(() => {
      const doel = m.pl.jaarDoel, grens = m.pl.jaarGrens;
      const spent = sum(S.dyme.map(d => m.dyYtd[d.id] || 0)) + sum(vrijPots().map(p => m.potSpent[p.id] || 0));
      const sp = doel > 0 ? Math.round(spent / doel * 100) : 0, st = status(spent, doel * pace, grens * pace), left = doel - spent;
      return `<div class="divider" style="margin:14px 0 12px"></div>
      <div class="row"><span class="lbl">Uitgegeven van doel</span><b class="${st === 'over' ? 'neg' : st === 'warn' ? 'wrn' : ''}">${sp}%</b></div>
      <div class="bar ${st}" style="margin:8px 0 6px"><div class="fill" style="width:${Math.min(100, Math.max(0, sp))}%"></div><i class="tick pace" style="left:${pct}%"></i></div>
      <div class="meta"><span>${eur(spent)} uitgegeven</span><span>doel ${eur(doel)}</span></div>
      <div class="divider" style="margin:12px 0"></div>
      <div class="row"><span class="lbl">Nog beschikbaar</span><b class="mid ${left >= 0 ? 'pos' : 'neg'}">${eurS(left)}</b></div>
      <div class="meta" style="margin-top:4px"><span>tot je doel · tot je grens nog ${eur(grens - spent)}</span></div>`;
    })()}</div>`;
  // op schaal: alle balken tegen het grootste budget, zodat je de omvang onderling ziet
  const SM = S.settings.barScale ? Math.max(1, ...S.dyme.map(d => Math.max(sum(d.grens), sum(d.doel), m.dyYtd[d.id] || 0)), ...vrijPots().map(p => Math.max(+p.grens || 0, +p.doel || 0, m.potSpent[p.id] || 0))) * 1.08 : null;
  const items = [
    ...S.dyme.map(d => { const doel = sum(d.doel), grens = sum(d.grens), s = m.dyYtd[d.id] || 0;
      return { key: 'd:' + d.id, name: d.name, doel, html: budgetRow(d.name, s, doel, grens, { pace: sum(d.doel.slice(0, Math.max(0, Math.min(m.cur, 12)))) + (m.cur >= 0 && m.cur <= 11 ? (+d.doel[m.cur] || 0) * m.frac : 0), tag: 'maand', act: compact ? null : 'budget-detail', kind: 'dyme', id: d.id, max: SM, noLim: d.noLim }) }; }),
    ...vrijPots().map(p => ({ key: 'p:' + p.id, name: p.name, doel: +p.doel || 0, html: budgetRow(p.name, m.potSpent[p.id] || 0, +p.doel, +p.grens || +p.doel, { pace: (+p.doel) * pace, act: compact ? null : 'budget-detail', kind: 'pot', id: p.id, max: SM, noLim: p.noLim }) }))];
  const so = S.settings.sort || 'groot';
  if (so === 'naam') items.sort((a, b) => a.name.localeCompare(b.name, LOC, { sensitivity: 'base' }));
  else if (so === 'groot') items.sort((a, b) => b.doel - a.doel);
  else if (so === 'custom') { const ord = S.settings.budOrder || [], ix = k => { const i = ord.indexOf(k); return i < 0 ? 1e6 : i; }; items.sort((a, b) => ix(a.key) - ix(b.key)); }
  if (!compact) h += `<div class="sort-row"><button class="scale-btn${S.settings.barScale ? ' on' : ''}" data-act="bar-scale" aria-label="${T('Op schaal')}"><span class="sb-ic"><i></i><i></i></span></button><button class="sort-btn" data-act="sheet-sort"><span>Sorteren</span><b>${(SORT_OPTS.find(x => x[0] === so) || SORT_OPTS[0])[1]}</b><i>▾</i></button></div>`;
  // eigen volgorde: ingedrukt houden en slepen (zoals bij de maandbudgetten); de sortering heet dan Custom
  h += `<div class="card tight"${compact ? '' : ' data-reorder="budall"'}>` + items.map(i => compact ? i.html : `<div data-id="${i.key}">${i.html}</div>`).join('') + `</div>`;
  // posten zonder budget (gezamenlijke rekening, investeringen, Overig) bij elkaar; tik = wat erop geboekt is
  const subs = subAccounts(m), sp = spaarPosts().filter(p => !subs.some(x => x.post === p.id)), others = sp.filter(p => p.sys !== 'kas'), kas = sp.find(p => p.sys === 'kas');
  const inY = t => { const x = txK(t, m.P, m.y); return x >= 0 && x < 12; };
  const OVG = S.tx.filter(t => txTarget(t) === '__uit' && !t.ovr && inY(t)), ovgT = sum(OVG.map(t => t.amt));
  const OV = S.tx.filter(t => t.ovr && txTarget(t) === '__uit' && inY(t)), ovT = sum(OV.map(t => t.amt));
  const pb = (act, name, n, amt, cls = '') => `<button class="list-btn${compact ? ' plain' : ''}" ${compact ? '' : act}><span>${name}${n ? ` <small class="sub">· ${n}</small>` : ''}</span><span class="r ${cls}">${amt}</span></button>`;
  const cnt = p => S.moves.filter(mv => mv.kind === 'uitgave' && mv.pot === p.id && bY(mv.date) === m.y).length;
  h += `<div class="card tight">` + others.map(p => pb(`data-act="budget-detail" data-kind="pot" data-id="${p.id}"`, esc(p.name), cnt(p), eur(m.potSpent[p.id] || 0))).join('') +
    pb('data-act="sheet-overig"', T('Overig'), OVG.length, eur(ovgT)) + `</div>`;
  if (kas || OV.length) h += `<div class="card tight">` + (kas ? pb(`data-act="edit-pot" data-id="${kas.id}"`, esc(kas.name), 0, eurS(m.potSpent[kas.id] || 0), (m.potSpent[kas.id] || 0) >= 0 ? 'pos' : 'neg') : '') +
    (OV.length ? pb('data-act="sheet-ovr"', T('Overschrijdingen'), OV.length, '−' + eur(ovT), 'neg') : '') + `</div>`;
  if (!compact) h += deelYearHtml();
  if (!compact) h += `<button class="btn" data-act="sheet-newbud">${T('Nieuwe tracker of budget aanmaken')}</button>`;
  // spaardoelen: alle potten (hoofdspaarrekening én andere rekeningen), met de rekening klein eronder en een balk hoe vol
  const goals = [...subs.map(p => ({ ...p, accN: mainAcc() })), ...(S.savPots || []).filter(p => !p.sys && p.acc && (S.assets.find(a => a.id === p.acc) || {}).type !== 'beleg')
    .map(p => ({ ...p, amt: extPotAmt(m, p), doel: +p.doel || 0, accN: accLabel(p.acc) }))];
  h += `<h2>${T('Spaardoelen')} ${m.y}</h2><div class="card tight">` + goals.map(p => {
    const sp = p.post ? m.potSpent[p.post] || 0 : 0, pc = p.doel > 0 ? Math.min(100, Math.max(0, p.amt / p.doel * 100)) : null;
    return `<button class="list-btn sub-acc goal-row${pc !== null ? ' has-goal' : ''}${compact ? ' plain' : ''}" ${compact ? '' : `data-act="edit-savpot" data-id="${p.id}" data-back="none"`}><span>${esc(p.name)}<small class="paid" translate="no">${esc(p.accN || '')}${sp ? ` · ${eur(sp)} ${T('uitgegeven')}` : ''}</small></span><span class="r">${eur(p.amt)}${p.doel > 0 ? ` <small class="sub">/ ${eur(p.doel)}</small>` : ''}</span>${pc !== null ? `<i class="goal-line"><i style="width:${pc.toFixed(1)}%"></i></i>` : ''}</button>`; }).join('') + (compact ? '' : `<button class="list-btn add-row" data-act="edit-savpot" data-id="" data-back="none"><span>+ ${T('Spaardoel toevoegen')}</span><span class="r"></span></button>`) + `</div>`;
  return h;
}

// Bij overschrijding in een periode: hoe staat dit budget er over het hele jaar voor?
// jaar xx% = uitgegeven t/m deze periode als deel van het jaarbudget; groen als je nog binnen het budget t/m nu zit.
function yearHint(m, d, kb) {
  let sp = 0, todo = 0, yr = 0;
  for (let k = 0; k < 12; k++) { const b = +d.doel[k] || 0; yr += b; if (k <= kb) { sp += m.sp[k]?.[d.id] || 0; todo += b; } }
  if (yr <= 0) return '';
  const pct = Math.round(sp / yr * 100), ok = sp <= todo;
  return ` · <span class="yr ${ok ? 'ok' : 'warn'}">${T('jaar {}%').replace('{}', pct)}${ok ? ` · ${T('nog {} dit jaar').replace('{}', eur(yr - sp))}` : ''}</span>`;
}
// nieuw (leeg) jaar met een vorig jaar ervoor: bovenaan een groene knop om dat budget over te nemen
function dupBanner(y) {
  const pv = (S.budgets || {})[y - 1], empty = !S.lines.length && !S.dyme.length && !S.pots.some(p => !p.sys);
  if (!empty || !pv || !((pv.lines || []).length || (pv.dyme || []).length)) return '';
  return `<div class="card dup-card"><div><b>${T('Nieuw jaar')} ${y}</b><small>${T('Neem je posten en budgetten van')} ${y - 1} ${T('over, dan pas je daarna aan wat anders is.')}</small></div><button class="btn" data-act="dup-prev">${T('Vorig jaar dupliceren')}</button></div>`;
}
function renderBudget(m) {
  let h = header('Budgetten', `Boekjaar ${m.y}`) + dupBanner(m.y) + pendingHtml();
  if (!S.lines.length && !S.dyme.length) return h + `<div class="card empty">Nog geen budget. Lees er een in via Instellingen.</div>`;
  const mode = ui.budMode;
  h += `<div class="seg"><button data-act="budmode" data-mode="periode" class="${mode === 'periode' ? 'on' : ''}">Deze periode</button><button data-act="budmode" data-mode="jaar" class="${mode === 'jaar' ? 'on' : ''}">Dit jaar</button></div>`;
  const um = Object.entries(m.unmapped).filter(([, v]) => Math.abs(v) > 0.5);
  if (false && um.length) h += `<div class="banner"><span>${um.length} categorie${um.length > 1 ? 'ën' : ''} nog niet gekoppeld (${eur(sum(um.map(x => x[1])))}).</span><button data-act="sheet-catmap">Koppelen</button></div>`;

  if (mode === 'periode') {
    const k = Math.min(Math.max(m.cur, 0), 11), p = m.P[k];
    const pre = m.cur < 0, startS = pre ? m.start : m.periodStart[k], opn = pre ? 0 : m.opn[k], uit = pre ? 0 : m.spaarUitg[k];
    const ruimte = m.pl.vrij[k] - m.pl.dd[k], jb = m.lopUitg[k], besch = ruimte - jb - opn;
    const perPot = S.pots.filter(x => x.acct === 'spaar' && !x.sys).map(x => [x.name, sum(S.moves.filter(mv => mv.kind === 'uitgave' && mv.pot === x.id && fromIso(mv.date) >= p.start && fromIso(mv.date) <= p.end).map(mv => mv.amt))]).filter(x => x[1]);
    const nk = pre ? 0 : k + 1, nDate = nk < 12 ? m.P[nk].start : periods(m.y + 1)[0].start, dep = nk < 12 ? m.pl.sparen[nk] : m.pl.sparen[0];
    const saldoNu = startS - opn - uit + (pre ? 0 : m.kas[k] || 0), naStorting = saldoNu + dep;
    // Maandbudgetten deze periode: wat er nog over is (groen) of te veel is uitgegeven (rood)
    const mb = S.dyme.map(d => { const sp = m.sp[k]?.[d.id] || 0, dl = +d.doel[k] || 0, gr = +d.grens[k] || dl; return { d, sp, dl, gr }; });
    const budSaldo = sum(mb.map(x => x.dl - x.sp));
    // bovenste kaart: standaard de huidige maand; met het pijltje een andere maand (terug naar nu zodra je de pagina verlaat)
    const kb = ui.perK != null ? ui.perK : k, pb = m.P[kb];
    const mbS = kb === k ? mb : S.dyme.map(d => { const sp = m.sp[kb]?.[d.id] || 0, dl = +d.doel[kb] || 0, gr = +d.grens[kb] || dl; return { d, sp, dl, gr }; });
    const budS = sum(mbS.map(x => x.dl - x.sp));
    const tdy = today(), daysLeft = kb === k ? Math.max(1, dayDiff(tdy, pb.end) + 1) : kb > k ? dayDiff(pb.start, pb.end) + 1 : 0;
    // dagbedrag: wat je per dag nog kunt uitgeven tot het einde van de periode
    // ruimte t/m deze periode op basis van het jaar: budget t/m nu min uitgegeven t/m nu (onderbesteding eerder in het jaar telt mee)
    const ytdRest = d => { let r = 0; for (let q = 0; q <= kb; q++) if (q === kb || (m.LA && m.LA.has[q])) r += (+d.doel[q] || 0) - (m.sp[q]?.[d.id] || 0); return r; };   // alleen maanden met ingelezen transacties
    const dayRate = rest => { if (!daysLeft) return ''; if (rest <= 0) return `<span class="mb-day neg">${eur(0)} ${T('per dag')}</span>`; const v = rest / daysLeft; return `<span class="mb-day">${v < 10 ? eur2(v) : eur(v)} ${T('per dag')}</span>`; };
    h += BLK('budlist'); h += `<div class="card"><div class="row"><div class="lbl">Maandbudgetten · ${dShort(pb.start)} – ${dShort(pb.end)}</div>
      <label class="per-pick" aria-label="Andere maand"><span>${MON[kb]}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><select data-perk="1">${MONF.map((n, i) => `<option value="${i}"${i === kb ? ' selected' : ''}>${n}${i === k ? ' (nu)' : ''}</option>`).join('')}</select></label></div>
      <div class="big ${budS >= 0 ? 'pos' : 'neg'}" style="margin:6px 0 2px">${eurS(budS)}</div>
      <div class="sub" style="margin-bottom:6px">${eur(sum(mbS.map(x => x.sp)))} uitgegeven van ${eur(sum(mbS.map(x => x.dl)))}</div>
      <div class="mb-list" data-reorder="dyme">${mbS.map(x => `<button class="mb-row" data-act="line-detail" data-kind="dyme" data-id="${x.d.id}" data-k="${kb}">
        <span class="mb-top"><span class="n">${esc(x.d.name)}</span><span class="v"><b>${eur(x.sp)}</b> <small class="sub">/ ${eur(x.dl)}</small></span><span class="chev">›</span></span>
        ${bar(Math.max(0, x.sp), x.dl, x.gr)}
        <span class="mb-foot">${(() => { const [tx, c] = leftTxt(x.sp, x.dl, x.gr, x.d.noLim); return `<span class="mb-sub ${c}">${tx}${c === 'neg' ? yearHint(m, x.d, kb) : ''}</span>`; })()}${dayRate(ytdRest(x.d))}</span></button>`).join('')}</div>${deelBalHtml()}</div>`;
    h += BLK('overig'); h += overigHtml(m, kb);
    const ovK = pre ? 0 : sum(S.tx.filter(t => txTarget(t) === '__uit' && txK(t, m.P, m.y) === k).map(t => t.amt));
    // één kaart voor de gekozen rekening(en): stand nu en stand na de volgende storting (i = rekeningen kiezen)
    const pa = perAccs(), main = pa.includes(''), X = pa.filter(x => x).map(id => S.assets.find(a => a.id === id)).filter(Boolean);
    const xRows = X.map(a => { const A = m.assets.find(z => z.id === a.id) || { now: 0 };
      const dp = nk < 12 && !pre ? sum(assetEvents(a, m.y, m.P).filter(e => e.t === 'dep' && e.d >= iso(m.P[nk].start) && e.d <= iso(m.P[nk].end)).map(e => e.amt)) : 0;
      return { n: a.name, now: A.now, dep: dp }; });
    const nowTot = (main ? saldoNu : 0) + sum(xRows.map(x => x.now)), depTot = (main ? dep : 0) + sum(xRows.map(x => x.dep)), afterTot = nowTot + depTot + (main ? budSaldo - ovK : 0);
    const title = [...(main ? [mainAcc()] : []), ...X.map(a => a.name)].join(' + ');
    ui.accCardHtml = `<div class="card" style="margin-top:18px"><div class="row"><div class="lbl" translate="no">${esc(title)}</div><button class="info-btn" data-act="per-opts" aria-label="${T('Rekeningen kiezen')}">i</button></div>
      <div class="sub" style="margin-bottom:6px">${T('Deze periode')} · ${pre ? dShort(fromIso(yS(m.y))) : dShort(p.start)} – ${dShort(p.end)}</div>
      ${main ? `<div class="kv"><span>${T('Startsaldo')} ${X.length ? `<span translate="no">${esc(mainAcc())}</span> ` : ''}<small class="sub">${pre ? `(${dShort(fromIso(yS(m.y)))}, ${T('vóór storting')})` : `(${dShort(p.start)}, ${T('na storting')})`}</small></span><b>${eur(startS)}</b></div>
      ${opn ? `<div class="kv"><span>${T('Opgenomen')}</span><b class="neg">−${eur(opn)}</b></div>` : ''}
      ${uit ? `<div class="kv"><span>${T('Uitgaven vanaf deze rekening')}</span><b>−${eur(uit)}</b></div>` : ''}
      ${perPot.map(([n, v]) => `<div class="kv sub-kv"><span>${esc(n)}</span><span>${eur(v)}</span></div>`).join('')}
      ${m.kas[k] ? `<div class="kv"><span>${T('Kasverschil')}</span><b>${eurS(m.kas[k])}</b></div>` : ''}` : ''}
      ${xRows.map(x => `<div class="kv"><span translate="no">${esc(x.n)}</span><b>${eur(x.now)}</b></div>`).join('')}
      <div class="kv total"><span>${T('Saldo nu')}</span><b>${eur(nowTot)}</b></div>
      <div class="divider"></div>
      ${main ? `<div class="kv"><span>${T('Over van maandbudgetten')} <small class="sub">(${T('als uitgaven zo blijven')})</small></span><b class="${budSaldo >= 0 ? 'pos' : 'neg'}">${eurS(budSaldo)}</b></div>
      ${ovK ? `<div class="kv"><span>${T('Overig deze periode')}</span><b class="neg">−${eur(ovK)}</b></div>` : ''}` : ''}
      <div class="kv"><span>${T('Geplande storting')} ${MONF[nDate.getMonth()]} <small class="sub">(${dLong(nDate)})</small></span><b class="${depTot >= 0 ? 'pos' : 'neg'}">${eurS(depTot)}</b></div>
      <div class="kv total"><span>${T('Saldo na storting')}</span><b>${eur(afterTot)}</b></div>
      ${main ? `<p class="hint" style="margin:8px 0 0">${T('Wat je deze periode niet uitgeeft van je maandbudgetten, gaat mee naar')} <span translate="no">${esc(mainAcc())}</span>.</p>` : ''}</div>`;
  } else {
    const st = status(m.vrijExp, m.pl.jaarDoel, m.pl.jaarGrens);
    h += BLK('yprog'); h += `<div class="card"><div class="row"><div class="lbl">Prognose vrije ruimte ${m.y}</div><span class="chip ${st}">${STATUS_TXT[st]}</span></div>
      <div class="big" style="margin:6px 0 8px">${eur(m.vrijExp)}</div>
      ${(() => {   // gestreepte band: de bandbreedte van de prognose; breed aan het begin van het jaar, smaller naarmate het jaar vordert
        const done = Math.max(0, Math.min(1, ((m.cur < 0 ? 0 : Math.min(m.cur, 12)) + (m.cur >= 0 && m.cur <= 11 ? m.frac : 0)) / 12)), u = 0.03 + 0.27 * (1 - done);
        const lo = m.vrijExp * (1 - u), hi = m.vrijExp * (1 + u), mx = Math.max(m.pl.jaarGrens || m.pl.jaarDoel || 1, m.vrijExp, hi) * 1.08;
        const band = `<div class="pbar-band" style="left:${(Math.max(0, lo) / mx * 100).toFixed(1)}%;width:${((hi - Math.max(0, lo)) / mx * 100).toFixed(1)}%"></div>`;
        return bar(m.vrijExp, m.pl.jaarDoel, m.pl.jaarGrens, null, st, mx).replace(/^(\s*<div class="bar)([^"]*"[^>]*>)/, '$1 has-band$2' + band);
      })()}</div>`;
    if (m.nAvg) {
      const bud = sum(m.pl.budgetM) / 12, bdy = sum(m.pl.dd) / 12, bpot = m.pl.potDoel / 12;
      const kvA = (n, a, b) => `<div class="kv"><span>${n}</span><b class="${a > b + 0.5 ? 'neg' : ''}">${eur(a)} <small class="sub">/ ${eur(b)}</small></b></div>`;
      h += BLK('yavg'); h += `<div class="card"><div class="lbl" style="margin-bottom:4px">Gemiddeld per maand · ${m.nAvg} ${m.nAvg === 1 ? 'periode' : 'perioden'}</div>
        ${kvA('Maandbudgetten', m.avgDy, bdy)}${kvA('Jaarbudgetten', m.avgPot, bpot)}<div class="kv total"><span>Vrije uitgaven</span><b class="${m.avgTot > bud + 0.5 ? 'neg' : 'pos'}">${eur(m.avgTot)} <small class="sub">/ ${eur(bud)}</small></b></div>
        <p class="hint" style="margin:8px 0 0">Bij dit gemiddelde kom je dit jaar uit op ${eur(sum(m.dyAct.slice(0, Math.min(m.cur, 11) + 1)) + sum(S.pots.filter(p => p.vrij).map(p => m.potSpent[p.id] || 0)) + m.topDown)}. De prognose weegt dit ${m.scale > 1.005 ? 'mee en ligt daardoor hoger' : m.scale < 0.995 ? 'mee en ligt daardoor lager' : 'mee'}.</p></div>`;
    }
    h += BLK('ylist'); h += jaarBudgetsHtml(m, false);
  }

  if (mode === 'jaar') return h + BLK('yana') + anaCompactAll() + BLK('ymv') + mvListHtml(m) + BLK('ykruis') + kruisBalHtml(m);   // Dit jaar: geen maandplan, wel het jaaroverzicht van inkomsten, uitgaven en sparen
  // Maandplan
  const pm = ui.planMonth ?? Math.min(Math.max(m.cur, 0), 11), pl = m.pl, pt = m.pa;   // pt: plan met werkelijke bedragen in voorbije maanden
  const LA = m.LA, past = pm < m.cur && LA.has[pm];
  const lAct = {}; for (const l of S.lines) if (LA.act[l.id] && (LA.act[l.id][pm] || past)) lAct[l.id] = LA.act[l.id][pm];
  const planOf = l => l.rest ? pl.restM[pm] : +l.m[pm] || 0;
  const isCur = pm === m.cur;
  const amtOf = l => past ? (lAct[l.id] || 0) : isCur && l.type === 'sparen' ? curSpaar(l, pm, LA, planOf(l)) : planOf(l);   // voorbije maand: werkelijk; deze maand: storting min opnames
  // hoofdcategorieën zijn altijd in- en uit te klappen
  const gOpen = key => !(ui.grpClosed && ui.grpClosed[key]);
  const gHead = (key, label, amt) => `<button class="list-btn plain grp ex-toggle g-fold" data-act="grp-fold" data-g="${key}"><span>${label} <span class="chev">${gOpen(key) ? '▾' : '▸'}</span></span><span class="r">${amt}</span></button>`;
  const CHK = `<span class="paid-chk" aria-label="${T('betaald')}">✓</span>`;
  const paid = l => {
    const plan = planOf(l), a = lAct[l.id];
    if (past) return a == null || !a ? (plan ? `<small class="paid diff">geen betaling gevonden · gepland ${eur(plan)}</small>` : '') : Math.abs(a - plan) <= Math.max(1, plan * 0.01) ? CHK : `<small class="paid diff">werkelijk · gepland ${eur(plan)}</small>`;
    const wd = isCur && l.type === 'sparen' && LA.wd[l.id] ? LA.wd[l.id][pm] : 0;
    if (wd) return `<small class="paid diff">gepland ${eur(plan)} · ${eur(wd)} weer opgenomen</small>`;
    if (a == null) return ''; const ok = Math.abs(a - plan) <= Math.max(1, plan * 0.01);
    return ok ? CHK : `<small class="paid diff">${l.type === 'inkomen' ? 'ontvangen' : 'betaald'} ${eur(a)} · gepland ${eur(plan)}</small>`; };
  // twee maanden op rij hetzelfde bedrag betaald dat afwijkt van het plan: groen 'reload'-icoon om het plan aan te passen ('Nee' = niet meer vragen voor dit bedrag)
  const near = (a, b) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.01);
  const drift = l => { if (l.rest || m.cur < 1 || m.cur > 11) return null; const A = LA.act[l.id] || [], ks = [m.cur, m.cur - 1, m.cur - 2].filter(k => k >= 0 && A[k] != null && A[k] !== 0).slice(0, 2);
    if (ks.length < 2 || ks[0] - ks[1] !== 1) return null; const nyL = ks[0] >= 11 ? driftNextLine(l) : null; if (ks[0] >= 11 && !nyL) return null; const [a1, a0] = [A[ks[0]], A[ks[1]]], p1 = +l.m[ks[0]] || 0, p0 = +l.m[ks[1]] || 0;
    if (near(a1, p1) || near(a0, p0) || !near(a1, a0)) return null; const no = (S.settings.driftNo || {})[l.id]; if (no != null && near(a1, +no)) return null; const nxt = nyL ? +nyL.m[0] || 0 : +l.m[ks[0] + 1] || 0; if (near(nxt, a1)) return null; return { from: nxt, to: r2(a1), k: ks[0] }; };
  const driftBtn = l => { const d = drift(l); return d ? `<span class="drift-btn" data-act="drift-ask" data-id="${l.id}" data-from="${d.from}" data-to="${d.to}" data-k="${d.k}" role="button" aria-label="${T('Bedrag aanpassen')}">${DRIFT_SVG}</span>` : ''; };
  const rows0 = (t, sign, f = () => true) => `<div data-reorder="lines">` + S.lines.filter(l => l.type === t && f(l)).map(l => `<button class="list-btn sub-row" data-act="line-detail" data-kind="line" data-id="${l.id}" data-k="${pm}"><span>${esc(l.name)}${l.rest ? '<span class="tag">rest</span>' : ''}${paid(l)}</span><span class="r${amtOf(l) < 0 ? ' neg' : ''}">${driftBtn(l)}${sign}${eur(amtOf(l))}</span></button>`).join('') + `</div>`;
  // posten in een groep (bijv. Netflix onder Streamingdiensten) komen onder een eigen kopje binnen hun soort
  const catRows = (ls, key, sub, rowF) => { const cs = catsFor(ls[0] ? ls[0].type : 'vast').filter(c => ls.some(l => l.cat === c)), free = ls.filter(l => !l.cat || !cs.includes(l.cat));
    let h = free.length ? `<div data-reorder="lines">${free.map(l => rowF(l)).join('')}</div>` : '';
    for (const c of cs) { const xs = ls.filter(l => l.cat === c), k = 'c-' + key + c, open = !accClosed[k];
      h += `<button class="list-btn sub-row acc-grp ex-toggle${sub ? ' sub2' : ''}" data-act="acc-toggle" data-acc="${esc(k)}"><span translate="no">${esc(c)} <span class="chev">${open ? '▾' : '▸'}</span></span><span class="r">${eur(sum(xs.map(amtOf)))}</span></button>`;
      if (open) h += `<div data-reorder="lines">${xs.map(l => row1(l, true)).join('')}</div>`; }
    return h; };
  const rows = (t, sign, f = () => true) => t === 'inkomen' ? rows0(t, sign, f) : catRows(S.lines.filter(l => l.type === t && f(l)), t, false, l => row1(l));
  const accClosed = ui.accClosed || (ui.accClosed = {});
  const row1 = (l, sub) => `<button class="list-btn sub-row${sub ? ' sub2' : ''}" data-act="line-detail" data-kind="line" data-id="${l.id}" data-k="${pm}"><span>${esc(l.name)}${l.rest ? '<span class="tag">rest</span>' : ''}${paid(l)}</span><span class="r${amtOf(l) < 0 ? ' neg' : ''}">${driftBtn(l)}${eur(amtOf(l))}</span></button>`;
  const accGrp = (label, ls, totOverride) => { if (!ls.length) return '';
    const tot = totOverride != null ? totOverride : sum(ls.map(amtOf)), by = new Map();
    for (const l of ls) { const a = lineAcc(l); if (!by.has(a)) by.set(a, []); by.get(a).push(l); }
    let h = gHead('a-' + label, label, `−${eur(tot)}`); if (!gOpen('a-' + label)) return h;
    for (const [a, xs] of by) {
      if (xs.length < 2 && !potsOf(a).length) { h += catRows(xs, 'a' + (a || 'main'), false, l => row1(l)); continue; }
      const key = a || 'main', open = !accClosed[key];
      h += `<button class="list-btn sub-row acc-grp ex-toggle" data-act="acc-toggle" data-acc="${key}"><span translate="no">${esc(accLabel(a))} <span class="chev">${open ? '▾' : '▸'}</span></span><span class="r">${eur(sum(xs.map(amtOf)))}</span></button>`;
      if (open) h += catRows(xs, 'a' + key, true, l => row1(l, true));
    }
    return h; };
  const grp = (t, label, f = () => true) => { const ls = S.lines.filter(l => l.type === t && f(l)); if (!ls.length) return '';
    const tot = t === 'overboeking' ? sum(ls.map(amtOf)) : t === 'vast' ? sum(ls.map(amtOf)) : pt[t][pm];
    return gHead('t-' + t + label, label, `−${eur(tot)}`) + (gOpen('t-' + t + label) ? rows(t, '', f) : ''); };
  const invTot = sum(S.lines.filter(isInv).map(amtOf)), overExp = pt.overboeking[pm] - invTot;
  const debtList = inc => (S.debts || []).filter(d => d.inExp && (d.kind === 'uitlening') === inc && pl.debt[d.id] && pl.debt[d.id][pm]);
  const debtRows = inc => debtList(inc).map(d => { const a = m.LA && m.LA.debt && m.LA.debt[d.id] ? m.LA.debt[d.id][pm] : 0, plan = pl.debt[d.id][pm], gross = d.kind === 'hypotheek' ? debtPayMonth(d, +S.settings.year, pm, true) : plan, near = v => Math.abs(a - v) <= Math.max(1, v * 0.01), ok = a && (near(plan) || near(gross));   // bank schrijft bruto af
    return `<button class="list-btn sub-row" data-act="debt-edit" data-id="${d.id}"><span translate="no">${esc(d.name)}${ok ? CHK : a ? `<small class="paid diff">${T(inc ? 'ontvangen' : 'betaald')} ${eur(a)} · gepland ${eur(plan)}</small>` : ''}</span><span class="r">${eur(plan)}</span></button>`; }).join('');
  // extra aflossingen in deze maand (ook geplande); betaald van een spaarrekening, dus ze tellen niet mee in het maandtotaal
  const xRows = () => { const td = iso(today()), out = [];
    for (const d of S.debts || []) if (d.kind !== 'uitlening') for (const e of d.extra || []) { if (!(+e.amt > 0) || !e.date || bY(e.date) !== m.y || Math.max(0, Math.min(11, periodOf(m.P, fromIso(e.date)))) !== pm) continue;
      const fut = e.date > td; out.push(`<button class="list-btn sub-row${fut ? ' planned' : ''}" data-act="debtx-edit" data-d="${d.id}" data-id="${e.id}"><span>${T('Extra aflossing')}<small class="paid">${fut ? T('gepland') + ' · ' : ''}${dShort(fromIso(e.date))}</small></span><span class="r">${eur(xOwn(d, e))}</span></button>`); }
    return out; };
  const debtGrp = () => { const L = debtList(false), X = xRows(); if (!L.length && !X.length) return '';
    return gHead('debt', T('Hypotheek en leningen'), `−${eur(sum(L.map(d => pl.debt[d.id][pm])))}`) + (gOpen('debt') ? (L.length ? debtRows(false) : '') + X.join('') : ''); };
  const ex = S.extraInc.filter(e => e.k === pm);
  // inkomsten per categorie (bijv. Inkomsten uit werk, Dividend); posten zonder categorie bovenaan
  const incHtml = () => { const L = S.lines.filter(l => l.type === 'inkomen'), cats = (S.incCats || []).filter(c => L.some(l => l.cat === c));
    const free = l => !l.cat || !cats.includes(l.cat);
    let h = L.some(free) ? rows('inkomen', '', free) : '';   // geen lege lijst bovenaan (gaf een losse lijn)
    for (const c of cats) { const xs = L.filter(l => l.cat === c), key = 'ic-' + c;
      h += gHead(key, `<span translate="no">${esc(c)}</span>`, eur(sum(xs.map(amtOf)))) + (gOpen(key) ? rows('inkomen', '', l => l.cat === c) : ''); }
    const U = debtList(true); if (U.length) h += gHead('debt-in', T('Uitgeleende leningen'), eur(sum(U.map(d => pl.debt[d.id][pm])))) + (gOpen('debt-in') ? debtRows(true) : '');
    return h; };
  // maand- en jaarbudgetten die je van je lopende rekening betaalt: krijgen ook een plek, zodat inkomsten = uitgaven
  const keep = pl.keepM[pm], ddM = pl.dd[pm], potM = r2(keep - ddM);
  const spM = past || isCur ? sum(S.dyme.map(d => m.sp[pm]?.[d.id] || 0)) : null;
  const budRow = gHead('bud', 'Budgetten', `−${eur(keep)}`) +
    (gOpen('bud') ? `<div class="list-btn plain sub-row"><span>Maandbudgetten</span><span class="r">${eur(ddM)}</span></div>${potM > 0.5 ? `<div class="list-btn plain sub-row"><span>Jaarbudgetten (deel per maand)</span><span class="r">${eur(potM)}</span></div>` : ''}` : '');
  const uitTot = pt.vast[pm] + overExp + pl.ovUit[pm] + keep, savTot = pt.sparen[pm] + invTot;
  const exU = S.extraUit.filter(e => e.k === pm), txU = S.tx.filter(x => txTarget(x) === '__uit' && txK(x, m.P, m.y) === pm);
  // automatisch: uitgaven van spaarposten (bijv. Belegging/Capex) en gekochte beleggingen in deze maand
  const autoU = S.moves.filter(x => { if (!(x.kind === 'koop' || (x.kind === 'uitgave' && S.pots.some(p => p.id === x.pot && !p.vrij && !p.sys)))) return false;
    const dt = fromIso(x.date); if (bY(x.date) !== m.y) return false; const k = x.k != null && x.ky === m.y ? x.k : periodOf(m.P, dt); return Math.max(0, Math.min(11, k)) === pm; });
  const autoTot = sum(autoU.map(x => x.amt));
  const autoRow = x => { const p = S.pots.find(c => c.id === x.pot), a = S.assets.find(c => c.id === x.asset), lop = x.kind === 'koop' && x.src === 'lopend';
    return `<button class="list-btn sub-row" ${x.kind === 'koop' ? `data-act="edit-koop" data-id="${x.id}"` : x.txId ? `data-act="edit-tx" data-id="${x.txId}"` : x.kind === 'uitgave' ? `data-act="edit-move" data-id="${x.id}"` : `data-act="del-move" data-id="${x.id}"`}><span><span translate="no">${esc(x.kind === 'koop' ? `${x.amt < 0 ? 'Verkocht' : 'Gekocht'}: ${a?.name || ''}` : (x.note || p?.name || ''))}</span><small class="paid src">${dShort(fromIso(x.date))} · ${x.kind === 'koop' ? 'Beleggingen' : esc(p?.name || '')} · ${lop ? 'van lopende rekening' : 'van spaarrekening'}</small></span><span class="r">${eur2(x.amt)}</span></button>`; };
  const ovUitHtml = `<button class="list-btn grp ex-toggle" data-act="uit-toggle"><span>Overige uitgaven <span class="chev">${ui.uitOpen ? '▾' : '▸'}</span>${autoTot ? `<small class="paid">+ ${eur(autoTot)} van spaarrekening (telt hier niet mee)</small>` : ''}</span><span class="r">−${eur(pl.ovUit[pm])}</span></button>` + (!ui.uitOpen ? '' :
    autoU.sort((a, b) => a.date.localeCompare(b.date)).map(autoRow).join('') +
    exU.map(e => `<button class="list-btn sub-row" data-act="edit-extra" data-kind="uit" data-id="${e.id}"><span>${esc(e.name)}</span><span class="r">${eur(e.amt)}</span></button>`).join('') +
    txU.map(x => `<button class="list-btn sub-row" data-act="edit-tx" data-id="${x.id}"><span><span translate="no">${esc(x.desc)}</span><small class="paid">${dShort(fromIso(x.date))}${userNote(x) ? ` · <span translate="no">“${esc(userNote(x))}”</span>` : ''}${deelNoteH(x)}</small></span><span class="r">${eur2(x.amt)}</span></button>`).join('') +
    `<button class="list-btn sub-row add-row" data-act="edit-extra" data-kind="uit" data-id=""><span>+ Overige uitgaven toevoegen</span><span class="r"></span></button>`);
  const onder = pt.vrij[pm] - pl.dd[pm] - pl.lopDoel / 12;
  h += BLK('plan'); h += `<h2>Maandplan</h2><div id="plan-swipe"><div class="month-chips">${MON.map((n, i) => `<button data-act="plan-month" data-k="${i}" class="${i === pm ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="section-head in"><span class="ana-btn">Inkomsten ${MONF[pm]}</span><span class="sh-tag">${past ? ' <small class="tag">werkelijk</small>' : ''}</span><b>+${eur(pt.inkomen[pm])}</b></div>
    <div class="card tight">${incHtml()}${(S.debts || []).filter(d => pl.debtInc && pl.debtInc[d.id] && pl.debtInc[d.id][pm]).map(d => `<button class="list-btn sub-row" data-act="debt-edit" data-id="${d.id}"><span>${T('Hypotheekrente')}<small class="paid" translate="no">${T('renteaftrek')} · ${esc(d.name)}</small></span><span class="r">${eur(pl.debtInc[d.id][pm])}</span></button>`).join('')}
      ${depPayouts(m.y).filter(e => e.k === pm).map(e => `<button class="list-btn sub-row" data-act="dep-open" data-id="${e.dep.id}"><span>${T('Rente')} <span translate="no">${esc(e.dep.name)}</span><small class="paid">${T('deposito')} · ${dShort(fromIso(e.date))}</small></span><span class="r">${eur(e.amt)}</span></button>`).join('')}
      <button class="list-btn grp ex-toggle" data-act="extra-toggle"><span>Overige inkomsten <span class="chev">${ui.extraOpen ? '▾' : '▸'}</span></span><span class="r">${eur(pl.extra[pm])}</span></button>
      ${!ui.extraOpen ? '' : ex.map(e => `<button class="list-btn sub-row" data-act="edit-extra" data-id="${e.id}"><span>${esc(e.name)}</span><span class="r">${eur(e.amt)}</span></button>`).join('')}
      ${!ui.extraOpen ? '' : S.tx.filter(x => x.bud === '__extra' && txK(x, m.P, m.y) === pm).map(x => `<button class="list-btn sub-row" data-act="edit-tx" data-id="${x.id}"><span><span translate="no">${esc(x.desc)}</span><small class="paid">${dShort(fromIso(x.date))}${userNote(x) ? ` · <span translate="no">“${esc(userNote(x))}”</span>` : ''}</small></span><span class="r">${eur2(-x.amt)}</span></button>`).join('')}
      ${ui.extraOpen ? `<button class="list-btn sub-row add-row" data-act="edit-extra" data-id=""><span>+ Overige inkomsten toevoegen</span><span class="r"></span></button>` : ''}</div>
    <div class="section-head out"><span class="ana-btn">Uitgaven ${MONF[pm]}</span><span class="sh-tag">${past ? ' <small class="tag">werkelijk</small>' : ''}</span><b>−${eur(uitTot)}</b></div>
    <div class="card tight">${grp('vast', 'Vaste lasten')}${debtGrp()}${grp('overboeking', 'Overboekingen', l => !isInv(l))}${budRow}${ovUitHtml}</div>
    <div class="section-head sav"><span class="ana-btn">Sparen en investeren ${MONF[pm]}</span><span class="sh-tag">${past ? ' <small class="tag">werkelijk</small>' : ''}</span><b>${eur(savTot)}</b></div>
    <div class="card tight">${accGrp(T('Naar spaarrekening'), S.lines.filter(l => l.type === 'sparen'), pt.sparen[pm])}${accGrp(T('Beleggen'), S.lines.filter(isInv))}</div></div>
    <p class="hint">Tik op een post voor de transacties en om de bedragen aan te passen.</p>
    <button class="btn" data-act="edit-line" data-id="">Post toevoegen</button>
    <button class="btn" data-act="month-tx" data-k="${pm}">Alle mutaties ${MONF[pm]} bekijken</button>${BLK('acc')}${ui.accCardHtml || ''}`;
  return h;
}

function renderSpaar(m) {
  let h = header('Vermogen', `Boekjaar ${m.y}`);
  const k0 = Math.min(Math.max(m.cur, 0), 11), lastPay = m.P[k0].start, any = m.hasInv || m.otherA.length;
  const subs = subAccounts(m), subTot = sum(subs.map(p => p.amt));
  const subKv = subs.length ? subs.map(p => `<div class="kv sub-kv"><span>${esc(p.name)}</span><span>${eur(p.amt)}</span></div>`).join('') + `<div class="kv sub-kv"><span>Overig</span><span>${eur(m.savingsNow - subTot)}</span></div>` : '';
  const DN = (S.debts || []).filter(d => d.inNet !== false), sgn = v => `${v < -0.5 ? '−' : ''}${eur(Math.abs(v))}`;
  const H = DN.filter(d => d.kind === 'hypotheek'), Lo = DN.filter(d => d.kind !== 'hypotheek');
  const house = sum(H.map(d => (+d.house || 0) * shareF(d.share))), hyp = H.map(d => ({ d, b: debtCalc(d, today()).bal * shareF(d.share) }));
  const loans = Lo.map(d => ({ d, b: debtSign(d) * debtCalc(d, today()).bal * shareF(d.share) }));
  // gedeelde rekeningen: jouw deel
  const fM = accF('main'), mainOwn = m.savingsNow * fM, rekOwn = x => x.now * accF(x.id), rekEx = m.otherA.filter(x => x.a.type === 'rek');
  const ownTag = () => '';   // bedragen zijn al jouw deel; geen extra label
  const debtKv = (H.length ? `<div class="kv"><span>${T('Woning')}</span><b class="${house - sum(hyp.map(x => x.b)) < -0.5 ? 'neg' : ''}">${sgn(house - sum(hyp.map(x => x.b)))}</b></div>` +
      (house ? `<div class="kv sub-kv"><span>${T('Waarde woning')}</span><span>${eur(house)}</span></div>` : '') +
      hyp.map(x => `<div class="kv sub-kv"><span translate="no">${esc(x.d.name)}</span><span class="neg">−${eur(x.b)}</span></div>`).join('') : '') +
    (loans.length ? `<div class="kv"><span>${T('Leningen')}</span><b class="${sum(loans.map(x => x.b)) < -0.5 ? 'neg' : ''}">${sgn(sum(loans.map(x => x.b)))}</b></div>` +
      (loans.length > 1 ? loans.map(x => `<div class="kv sub-kv"><span translate="no">${esc(x.d.name)}</span><span class="${x.b < 0 ? 'neg' : ''}">${sgn(x.b)}</span></div>`).join('') : '') : '') +
    ((S.deposits || []).length ? `<div class="kv"><span>${T("Deposito's")}</span><b>${eur(depsNow())}</b></div>` + (S.deposits.length > 1 ? S.deposits.map(d => `<div class="kv sub-kv"><span translate="no">${esc(d.name)}</span><span>${eur(depCalc(d).now)}</span></div>`).join('') : '') : '');
  const vHead = `<div class="card"><div class="lbl">${any || DN.length || depsNow() ? 'Totaal vermogen' : 'Huidige stand'}</div>
    <div class="big" style="margin:6px 0 4px">${eur(ownWealthNow(m))}</div>`;
  const vList = `${(() => { const ex = m.otherA.filter(x => x.a.type === 'rek');
      const pb = S.settings.payBal && S.settings.dailyBank ? S.settings.payBal : null, td = iso(today());
      // groen puntje: vandaag via de bank opgehaald (live)
      const live = on => on ? `<i class="live-dot" title="${T('Live')}"></i>` : '';
      const mainLive = S.moves.some(x => x.kind === 'kas' && x.note === 'bank' && x.date === td), extLive = x => (S.settings.bankLinked || []).includes(x.id) && (x.a.vals || []).some(v => v.date === td);
      return `<div class="kv" style="margin-top:8px"><span>${T('Rekeningen')}</span><b>${eur(mainOwn + sum(ex.map(rekOwn)) + payBalNow())}</b></div>${pb ? `<div class="kv sub-kv"><span translate="no">${esc(S.settings.dailyNick || S.settings.dailyBank)}${live(pb.d === td)}${ownTag('pay')}</span><span>${eur(payBalNow())}</span></div>` : ''}<div class="kv sub-kv"><span translate="no">${esc(mainAcc())}${live(mainLive)}${ownTag('main')}</span><span>${eur(mainOwn)}</span></div>` + ex.map(x => `<div class="kv sub-kv"><span translate="no">${esc(x.name)}${live(extLive(x))}${ownTag(x.id)}</span><span>${eur(rekOwn(x))}</span></div>`).join('');
})()}
    ${m.hasInv ? `<div class="kv"><span>Beleggingen</span><b>${eur(m.invNow)}</b></div>` +
      (m.belegA.length > 1 ? m.belegA.map(x => `<div class="kv sub-kv"><span>${esc(x.name)}</span><span>${eur(x.now)}</span></div>`).join('') : '') : ''}
    ${m.otherA.filter(x => x.a.type !== 'rek').map(x => `<div class="kv"><span>${esc(x.name)}</span><b>${eur(x.now)}</b></div>`).join('')}${debtKv}
    <div class="sub" style="margin-top:6px">${m.cur < 0 ? 'Startsaldo boekjaar' : `${esc(mainAcc())} ${T("per salarisdag")} ${dLong(lastPay)}: ${eur(m.periodStart[k0])}`}${m.lastKas ? ` · laatst ingevoerd ${dShort(fromIso(m.lastKas.date))}` : ''}</div>
`;
  h += BLK('donut'); h += vHead;   // eerst de verdeling (cirkel), daaronder de standen
  const pots = any || DN.length || payBalNow() ? [{ id: 'spaar', label: m.otherA.some(x => x.a.type === 'rek') || payBalNow() ? T('Rekeningen') : mainAcc(), amt: mainOwn + sum(rekEx.map(rekOwn)) + payBalNow(), color: POT_COLORS[0] }] : potsNow(m); {   // alleen hoofdcategorieën: alle beleggingen samen, alle overige bezittingen samen
    const bel = sum(m.belegA.map(x => x.now)), oth = m.otherA.filter(x => x.a.type !== 'rek'), bez = sum(oth.map(x => x.now));
    if (m.belegA.length && Math.abs(bel) > 0.5) pots.push({ id: 'beleg', label: T('Beleggingen'), amt: bel, color: INV_COLOR });
    if (oth.length && Math.abs(bez) > 0.5) pots.push({ id: 'bezit', label: T('Bezittingen'), amt: bez, color: '#8C6D3E' }); }
  // woning (overwaarde: waarde min hypotheek) en uitgeleend geld horen ook in de verdeling
  // woning en hypotheek vormen samen één bedrag: positief (overwaarde) of negatief (onderwaarde)
  const wNet = house - sum(hyp.map(x => x.b));
  if (H.length && wNet > 0.5) pots.push({ id: 'woning', label: T('Woning'), amt: wNet, color: '#B8875A' });
  const dep = depsNow(); if (dep > 0.5) pots.push({ id: 'deposito', label: T("Deposito's"), amt: dep, color: '#4F8FA8' });
  const lent = sum(loans.filter(x => x.b > 0).map(x => x.b)); if (lent > 0.5) pots.push({ id: 'uitgeleend', label: T('Uitgeleend'), amt: lent, color: '#8C7AB8' });
  // tik op de cirkel: wisselen tussen positief (bezit) en negatief (schulden); de grootste van de twee vult de cirkel, de ander naar verhouding
  const bezit = sum(pots.map(p => Math.max(0, p.amt))), DCOL = ['#C0533D', '#D9822B', '#A8456E', '#B86B4B', '#8E3B2F'];
  const negPots = [...(H.length && wNet < -0.5 ? [{ id: 'woning', label: T('Woning'), amt: -wNet, color: '#8E5A3A' }] : []),
    ...DN.filter(d => d.kind !== 'uitlening' && d.kind !== 'hypotheek').map((d, i) => ({ id: 'd' + d.id, label: d.name, amt: debtCalc(d, today()).bal * shareF(d.share), color: DCOL[i % DCOL.length] }))].filter(p => p.amt > 0.5);
  const neg = !!ui.wealthNeg && negPots.length > 0;
  const dTot = sum(negPots.map(p => p.amt)), view = neg ? negPots : pots, frac = neg ? (bezit > 0 ? Math.min(1, dTot / bezit) : 1) : (dTot > bezit && dTot > 0 ? bezit / dTot : 1);   // de grootste van de twee is de volle cirkel
  const shown = [...view].sort((a, b) => b.amt - a.amt), tot = neg ? Math.max(bezit, dTot) : sum(pots.map(p => Math.max(0, p.amt)));
  h += `<div class="row"><div class="lbl">${any ? (negPots.length ? `<span class="pn-tag${neg ? ' neg' : ''}">${neg ? T('Negatief') : T('Positief')}</span>` : '') : 'Verdeling spaarpotten'}</div><button class="info-btn" data-act="sheet-pots" aria-label="Spaarpotten en prioriteit">i</button></div>
    <div class="pots"><div class="donut-wrap${ui.anim === 'spaar' ? ' anim' : ''}${ui.wiggle ? ' wiggle' : ''}"${negPots.length ? ` data-act="donut-flip" role="button" aria-label="${T('Wissel tussen bezit en schulden')}"` : ''}>${donut(view, frac)}</div>
    <div class="pot-legend">${shown.map(p => `<div class="pl"><i style="background:${p.color}"></i><span class="n" translate="no" data-act="pl-name">${esc(p.label)}</span><b class="${neg || p.amt < -0.5 ? 'neg' : ''}">${neg ? '−' : ''}${eur(p.amt)}</b><small>${tot > 0 && p.amt > 0 ? Math.round(p.amt / tot * 100) + '%' : ''}</small></div>`).join('')}</div></div>
    <div class="divider" style="margin:16px 0 4px"></div>${vList}
    <button class="btn primary" data-act="sheet-koop" style="margin-top:16px">${T('Aan- en verkoop aandelen')}</button>
    <button class="btn primary" data-act="sheet-assetval">${T('Waarde invoeren')}</button></div>`;
  h += BLK('debts'); h += debtsHtml() + BLK('deps') + depositsHtml();   // schulden en deposito's direct onder de verdeling
  // grafiek met keuze: spaarrekening, samen of beleggingen
  const cm = m.hasInv ? ui.chartMode : 'spaar', cs = chartSeries(m, cm);
  h += BLK('chart'); h += `<div class="card" id="ch-card" style="--cl:${chartCol(cm)}"><div class="row"><div class="lbl" id="ch-title">${CHART_TITLE[cm]} ${m.y}</div><span class="sub" style="font-size:12px" id="ch-exp">${eur(cs.end)} verwacht</span></div>
    ${m.hasInv ? `<div class="seg seg-sm" id="ch-seg">${CHART_MODES.map(([k, l]) => `<button data-act="chart-mode" data-mode="${k}" class="${k === cm ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
    <div id="vchart">${chartSvg(m, cs)}</div>
    <div class="legend"><span><i class="l-base"></i>prognose begin jaar</span><span><i class="l-real"></i>werkelijk</span><span><i class="l-fcl"></i>prognose</span></div></div>`;
  h += BLK('wf'); h += wealthForecastCard(m);
  return h;
}
// lijst met alle eigen mutaties van het jaar (staat bij Budgetten · Dit jaar)
function mvListHtml(m) {
  let h = '';
  const mv = S.moves.filter(x => bY(x.date) === m.y).sort((a, b) => b.date.localeCompare(a.date));
  h += `<h2 class="h-srch"><span>Mutaties ${m.y}</span>${mv.length ? srchBtn('mv-list') : ''}</h2><div class="card tight" id="mv-list">` + (mv.length ? mv.map(x => {
    const p = S.pots.find(c => c.id === x.pot);
    const ass = x.kind === 'koop' ? S.assets.find(a => a.id === x.asset) : null;
    if (x.kind === 'herv') { const pn = ((S.savPots || []).find(q => q.id === x.sp) || {}).name || T('spaardoel');
      return `<div class="mv herv" data-act="del-move" data-id="${x.id}"><span class="dot">⇄</span><span class="t"><b translate="no">${x.amt < 0 ? `${T('vrij')} → ${esc(pn)}` : `${esc(pn)} → ${T('vrij')}`}</b><span>${dLong(fromIso(x.date))} · ${T(x.amt < 0 ? 'naar spaardoel, saldo blijft gelijk' : 'uit spaardoel, saldo blijft gelijk')}${x.acc ? ' · ' + esc(accLabel(x.acc)) : ''}${x.note ? ' · ' + esc(x.note) : ''}</span></span><span class="a">⇄ ${eur2(Math.abs(x.amt))}</span></div>`; }
    const title = x.kind === 'koop' ? `${x.amt < 0 ? 'Verkocht' : 'Gekocht'}: ${ass?.name || ''}` : x.kind === 'opname' ? (x.acc ? `Opname van ${accLabel(x.acc)}` : 'Opname naar lopende rekening') : x.kind === 'kas' ? (x.saldo != null ? 'Saldo ingevoerd' : 'Kasverschil') : x.kind === 'spaaruit' ? (x.tg ? targetName(x.tg) : x.note || T('Uitgave')) : (p?.name || 'Uitgave');
    let sub = x.kind === 'opname' && x.res ? (resLeft(x) > 0.5 ? `nog ${eur2(resLeft(x))} over te maken` : 'binnen op lopende rekening') : x.kind === 'koop' && x.amt < 0 ? (x.src === 'lopend' ? 'naar lopende rekening' : 'naar spaarrekening') : x.kind === 'koop' ? (x.src === 'lopend' ? 'van lopende rekening' : 'van spaarrekening') : x.kind === 'kas' ? (x.saldo != null ? eur2(x.saldo) + ' · kasverschil' : 'kasverschil') : x.kind === 'uitgave' && p?.acct === 'lopend' ? 'van lopende rekening' : x.kind === 'spaaruit' ? (x.amt < 0 ? 'naar spaarrekening' : 'van spaarrekening') : '';
    const amt = x.kind === 'kas' ? (x.amt >= 0 ? '+' : '−') + eur2(Math.abs(x.amt)) : x.amt < 0 ? '+' + eur2(-x.amt) : '−' + eur2(x.amt);
    const where = [x.acc ? accLabel(x.acc) : '', x.sp ? ((S.savPots || []).find(q => q.id === x.sp) || {}).name || '' : ''].filter(Boolean).join(' · ');
    if (where) sub = (sub ? sub + ' · ' : '') + where;
    return `<div class="mv" ${x.kind === 'opname' && x.res ? `data-act="res-open" data-id="${x.id}"` : x.kind === 'koop' ? `data-act="edit-koop" data-id="${x.id}"` : x.linkTx ? `data-act="edit-tx" data-id="${x.linkTx}"` : x.txId ? `data-act="edit-tx" data-id="${x.txId}"` : x.kind === 'uitgave' ? `data-act="edit-move" data-id="${x.id}"` : `data-act="del-move" data-id="${x.id}"`}><span class="dot ${x.kind === 'opname' ? 'o' : x.kind === 'kas' ? 'k' : x.kind === 'koop' ? 'b' : 'u'}">${x.kind === 'opname' ? '↑' : x.kind === 'kas' ? '=' : x.kind === 'koop' ? '↗' : esc(((x.kind === 'spaaruit' ? targetName(x.tg) : p?.name) || '?')[0])}</span>
      <span class="t"><b>${esc(title)}</b><span>${dLong(fromIso(x.date))}${sub ? ' · ' + sub : ''}${x.note ? ' · ' + esc(x.note) : ''}</span></span><span class="a">${amt}</span></div>`;
  }).join('') : `<div class="empty">Nog geen mutaties</div>`) + `</div>`;
  return h;
}

function renderInstel(m) {
  const st = S.settings;
  let h = header('Instellingen', 'Track One');
  const row = (act, label, sub = '', r = '', extra = '') => `<button class="list-btn" data-act="${act}"${extra}><span>${label}${sub ? `<small class="paid">${sub}</small>` : ''}</span><span class="r">${r}</span></button>`;
  { const nm = PROF.name || st.userName || '', since = st.created ? fromIso(st.created) : null;
    h += `<button class="card me-card" data-act="me-menu">${avatarHtml(nm)}<span class="me-txt"><b translate="no">${esc(nm || T('Jouw naam'))}</b>
      ${since ? `<small>${T('Sinds')} ${MONF[since.getMonth()].toLowerCase()} ${since.getFullYear()}</small>` : ''}<small>${T('Betaalrekening')}: <span translate="no">${esc(st.dailyBank || '—')}</span></small></span><span class="chev">›</span></button>`; }
  h += `<div class="card year-sw"><button class="ys-btn" data-act="year-step" data-d="-1" aria-label="Vorig jaar">‹</button>
    <div class="ys-mid"><span class="lbl">Budgetjaar</span><b translate="no">${st.year}</b></div>
    <button class="ys-btn" data-act="year-step" data-d="1" aria-label="Volgend jaar">›</button></div>`;
  h += `<div class="card tight set-key">${row('sheet-rekeningen', T('Rekeningen'), T('betaal- en spaarrekeningen, bankkoppeling'), (st.dailyBank ? 1 : 0) + 1 + extAccs().length)}
    ${row('sheet-wealth', T('Beleggingen en bezittingen'), T('beleggingen, woning, deposito’s'), S.assets.filter(a => a.type !== 'rek').length + (S.debts || []).filter(d => d.kind === 'hypotheek').length + (S.deposits || []).length)}</div>`;
  h += `<h2>${T('Slimme functies')}</h2><div class="card tight">${row('sheet-smartall', T('Slimme budgetten'), '', smartOn(+st.year) ? T('aan') : T('uit'))}${row('sheet-smart', T('Nieuw jaar en prognose'))}</div>`;
  h += `<h2>${T('Handmatig boeken')}</h2><div class="card tight">
    ${row('sheet-opname', T('Geld reserveren'), T('van een rekening, wordt gekoppeld bij import'))}
    ${row('sheet-uitgave', T('Losse mutatie'), T('uitgave of inkomst, van elke rekening'))}</div>`;
  h += `<h2>Budget</h2><div class="card tight">
    ${row('pick-budget', `Budget ${st.year} inlezen (CSV/Excel)`)}
    ${row('budget-template', 'Sjabloon downloaden')}
    ${row('budget-export', 'Huidig budget exporteren')}
    ${row('rebase', 'Prognose begin jaar opnieuw vastzetten')}
    ${row('new-year', 'Nieuw boekjaar starten', '', st.year + 1)}</div>`;
  h += `<h2>Transacties</h2><div class="card tight">
    ${row('pick-dyme', 'Bankexport inlezen', '', S.tx.length)}
    ${bankCfg().url ? row('bank-fetch', T('Nu ophalen bij bank'), T('nieuwe transacties en saldi')) : ''}
    ${S.pending && S.pending.items.length ? row('bank-resume', 'Import afmaken', '', pendN()) : ''}
    ${row('sheet-kruis', 'Kruisposten (eigen rekeningen)', '', (S.kruis || []).length)}
    ${row('sheet-rules', 'Regels voor indelen', '', Object.keys(S.rules || {}).length)}
    ${row('sheet-auto', 'Automatisch doorvoeren', '', Object.keys(S.autoRules || {}).length)}
    <button class="list-btn danger" data-act="clear-tx"><span>Transacties wissen</span><span class="r"></span></button></div>`;
  h += `<h2>${T('Technische aanpassingen')}</h2><div class="card tight">
    ${row('sheet-salary', T('Salaris'), T('salarisdag en begin van het jaar'), `${T('dag')} ${st.payday}`)}
    ${row('sheet-bank', T('Server bankkoppelingen'), '', bankCfg().url ? T('aan') : T('uit'))}
    ${row('sheet-layout', T("Structuur pagina's aanpassen"))}</div>`;
  const THEMES = { auto: 'Zoals iPhone', light: 'Licht', dark: 'Donker' };
  h += `<h2>${T('Algemeen')}</h2><div class="card tight">
    ${row('sheet-lang', T('Taal'), '', `<span translate="no">${st.lang === 'en' ? 'English' : 'Nederlands'}</span>`)}
    ${row('sheet-theme', T('Weergave'), '', T(THEMES[st.theme || 'auto']))}
    ${row('tour-start', T('Rondleiding'), T('uitleg van de app, stap voor stap'), '', ' id="tour-btn"')}</div>`;
  h += `<h2>Back-up</h2><div class="card tight">
    ${row('backup', 'Back-up maken')}
    ${row('pick-backup', 'Back-up terugzetten')}</div>
    <p class="hint">Je gegevens staan alleen in deze app op dit toestel. Verwijder je de app van je beginscherm, dan zijn ze weg — maak dus af en toe een back-up (bijvoorbeeld naar iCloud Drive).</p>`;
  h += `<h2>Gegevens</h2><div class="card tight">
    ${row('demo', 'Demogegevens laden')}
    <button class="list-btn danger" data-act="wipe"><span>Alles wissen</span><span class="r"></span></button></div>`;
  h += `<h2>Privacy</h2><div class="card prose"><p>Deze app maakt <b>geen internetverbinding</b>, behalve met je eigen server voor de bankkoppeling als je die instelt. Er is geen account.</p>
    <button class="btn" data-act="info-prognose">Hoe werkt de prognose?</button></div>`;
  return h;
}
// profielfoto of beginletter
const avatarHtml = (nm, big) => { const b = big ? ' av-big" id="av-prev' : ''; return S.settings.avatar ? `<span class="me-av has-img${b}"><img src="${S.settings.avatar}" alt=""></span>` : `<span class="me-av${b}">${esc((nm || '?').slice(0, 1).toUpperCase())}</span>`; };
function sheetSalary() {
  const st = S.settings, P = periods(+st.year);
  openSheet(T('Salaris'), `<label class="fld"><span>Salaris op dag</span><input type="number" inputmode="numeric" min="1" max="28" data-set="payday" value="${st.payday}"></label>
    <p class="hint">Valt de salarisdag in het weekend of op een feestdag, dan geldt de werkdag ervoor.</p>
    <label class="fld"><span>${T('Nieuw jaar begint')}</span><select data-set="yearStart"><option value="dec"${st.yearStart === 'dec' ? ' selected' : ''}>${T('Bij het salaris in december')}</option><option value="jan"${st.yearStart !== 'dec' ? ' selected' : ''}>${T('Bij het salaris in januari')}</option></select></label>
    <p class="hint">${T('Krijg je eind december al het salaris voor januari, kies dan december: je nieuwe jaar begint dan op die salarisdag.')}</p>
    <div class="card tight"><div class="list-btn plain grp"><span>Salarisdagen ${st.year}</span><span class="r"></span></div><div class="paydays">${paydaysHtml(P)}</div></div>`, { kind: 'salary' });
}
const paydaysHtml = P => P.map(p => `<span class="${p.start.getDate() !== +S.settings.payday ? 'moved' : ''}">${dLong(p.start)}</span>`).join('');
function sheetSmartAll() {
  const st = S.settings, ok = smartOK(+st.year), mo = smartMonths(+st.year);
  openSheet(T('Slimme budgetten'), `<div class="card tight"><div class="list-btn plain smart-row${ok ? '' : ' off'}"><span>${T('Slimme budgetten')}<small class="paid">${ok ? T('budget per maand naar je uitgavenpatroon') : T('Kan pas na 1 jaar aan gegevens (nu {} maanden)').replace('{}', mo)}</small></span>
      <label class="switch"><input type="checkbox" id="smart-bud"${smartOn(+st.year) ? ' checked' : ''}${ok ? '' : ' disabled'}><i></i></label></div></div>
    <p class="hint">${T('Je geeft niet elke maand evenveel uit. De app kijkt in je vorige jaren in welke maanden je meer of minder uitgeeft, en verdeelt je jaarbudget daarnaar.')}</p>`, { kind: 'smartall' });
}
function sheetTheme() {
  const st = S.settings, THEMES = [['auto', 'Zoals iPhone'], ['light', 'Licht'], ['dark', 'Donker']];
  openSheet(T('Weergave'), `<div class="card tight">${THEMES.map(([v, n]) => `<button class="list-btn" data-act="theme" data-v="${v}"><span>${T(n)}</span><span class="r tick">${(st.theme || 'auto') === v ? '✓' : ''}</span></button>`).join('')}</div>`, { kind: 'theme' });
}
function sheetProfiles() {
  openSheet(T('Profiel wisselen'), `<div class="card tight">${PROFILES.map(p => `<button class="list-btn" data-act="prof-open" data-id="${p.id}"><span translate="no">${esc(p.name || (p.id === 'main' ? T('Hoofdprofiel') : T('Nieuw profiel')))}${p.id === 'main' ? `<small class="paid">${T('je bestaande gegevens')}</small>` : ''}</span><span class="r">${p.id === PROF.id ? '✓' : ''}</span></button>`).join('')}
    <button class="list-btn add-row" data-act="prof-new"><span>+ ${T('Nieuw profiel')}<small class="paid">${T('start de setup wizard, je huidige profiel blijft bewaard')}</small></span><span class="r"></span></button></div>`, { kind: 'profiles' });
}

/* ───────────── vertaling ─────────────
   De app is in het Nederlands geschreven; in het Engels vertaalt deze laag de teksten op het scherm
   met de woordenlijst in i18n.js. {} in een sleutel staat voor een variabel deel (bedrag, datum, naam). */
const TR_EXACT = new Map(), TR_PAT = [];
for (const [nl, en] of (window.I18N_EN || [])) {
  if (!nl.includes('{}')) { TR_EXACT.set(nl, en); continue; }
  const re = new RegExp('^' + nl.split('{}').map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]+?)') + '$');
  TR_PAT.push([re, en, nl.replace(/\{\}/g, '').length]);
}
TR_PAT.sort((a, b) => b[2] - a[2]);
function T(s, depth = 0) {
  if (!EN() || s == null) return s;
  const str = String(s), t = str.trim(); if (!t || depth > 3) return str;
  let r = TR_EXACT.get(t);
  if (r === undefined) for (const [re, en] of TR_PAT) { const mm = t.match(re); if (mm) { let i = 1; r = en.replace(/\{\}/g, () => T(mm[i++], depth + 1)); break; } }
  return r === undefined ? str : str.replace(t, r);
}
// 'spaarrekening' heet nu 'rekening' (je kunt meerdere rekeningen hebben); 'een spaarrekening' (soort rekening) blijft staan.
// De naam van een specifieke rekening (bijv. Trade Republic) komt alleen waar de code die rekening zelf noemt.
const SR_RE = /(\b(?:een|a)\s+)?\b(spaarrekening|savings account)(?!en|s)\b/gi;
function accSub(v) {
  if (!v || !/spaarrekening|savings account/i.test(v)) return v;
  return v.replace(SR_RE, (all, art, w) => art ? all : (/^s/.test(w) ? (/account/i.test(w) ? 'account' : 'rekening') : (/account/i.test(w) ? 'Account' : 'Rekening')));
}
// uitlegteksten (hoe de app rekent of werkt) worden niet getoond; waarschuwingen, bevestigingen en tellingen wel
const HIDE_HINTS = ['Wat je deze periode niet uitgeeft', 'Tik op een post voor de transacties', 'Valt de salarisdag in het weekend', 'Tik op − om er een inkomst', 'Het ingevoerde saldo is leidend',
  'Een groep telt transacties', 'De kaart telt de gekozen rekeningen', 'Spaarposten (zoals extra aflossen)', 'De prognose telt de gekozen', 'Je budgetten van', 'De limiet is het budget plus',
  'Uitgaven boven de limiet die je zonder', 'Kies een rekening om de naam', 'Hier gaat de rest van je budget heen', 'De (verwachte) eindstand', 'Het laatst ingevoerde saldo', 'Startsaldo en rente worden per budgetjaar',
  'Alles hier verschijnt in de cirkel', 'Losse aan- en verkopen', 'De ingevoerde waarde is leidend', 'Dit bedrag rekent de app', 'Kasverschil ontstaat vanzelf', 'Met een doel telt het resterende bedrag',
  'Telt mee als', 'Volgorde = prioriteit', 'Elke transactie komt in de maand', 'Heb je voor anderen betaald', 'Komt het bedrag binnen, dan herkent', 'Al uit je budget gehaald', 'Posten uit je maandplan krijgen dan',
  'Kruisposten tellen nergens mee', 'Overboekingen tussen je eigen rekeningen', 'Tip: in het importscherm', 'Regels gaan voor alles', 'Met een bijgewerkte regel', 'Vergelijken met', 'De melding verdwijnt zodra',
  'Leeg laten zet de oorspronkelijke', 'Transacties waarvan naam, omschrijving', 'Komen naam, omschrijving en bedrag', 'De laatste uitgaven worden zo gesplitst', 'De rekening waarvan je de transacties inleest',
  'Het geld blijft op je rekening', 'Komt als storting in je maandplan', 'De schuld en je maandlast worden', 'Weet je alleen de huidige schuld', 'Er is nog geen saldo van vóór', 'Het hoofdprofiel bevat',
  'Dit is het profiel dat nu open staat', 'Elke transactie komt'];
let HIDE_RE = null;
function trDom(root) {
  if (!root) return; const en = EN(), acc = null;
  if (!HIDE_RE) { const esc2 = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); HIDE_RE = new RegExp('^\\s*(' + [...HIDE_HINTS, ...HIDE_HINTS.map(h => T(h))].map(esc2).join('|') + ')'); }
  root.querySelectorAll('p.hint').forEach(p => { if (HIDE_RE.test(p.textContent)) p.remove(); });
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && n.parentElement.closest('[translate="no"],.keep-sr') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; let n; while ((n = w.nextNode())) nodes.push(n);
  for (const x of nodes) { const v = accSub(en ? T(x.nodeValue) : x.nodeValue, acc); if (v !== x.nodeValue) x.nodeValue = v; }
  root.querySelectorAll('[placeholder],[aria-label],optgroup[label]').forEach(e => { if (e.closest('.keep-sr')) return; for (const a of ['placeholder', 'aria-label', 'label']) { const v = e.getAttribute(a); if (v) { const t = accSub(en ? T(v) : v, acc); if (t !== v) e.setAttribute(a, t); } } });
}
// structuur van de pagina's: kaarten in een eigen volgorde (Instellingen → Structuur pagina's aanpassen)
const BLK = k => `<!--blk:${k}-->`;
const LAYOUT = {
  dash: [['reminder', 'Melding nieuw jaar'], ['period', 'Periode / boekjaar'], ['prog', 'Prognose rekening'], ['chart', 'Uitgaven per maand']],
  budget: [['budlist', 'Maandbudgetten'], ['overig', 'Overig'], ['plan', 'Maandplan'], ['acc', 'Rekening deze periode']],
  budjaar: [['yprog', 'Prognose vrije ruimte'], ['yavg', 'Gemiddeld per maand'], ['ylist', 'Jaarbudgetten'], ['yana', 'Jaaroverzicht'], ['ymv', 'Mutaties'], ['ykruis', 'Kruisposten']],
  spaar: [['donut', 'Vermogen (cirkel)'], ['debts', 'Hypotheek en leningen'], ['deps', "Deposito's"], ['chart', 'Verloop rekening'], ['wf', 'Prognose vermogen']]
};
function applyLayout(tab, html) {
  const ord = ((S.settings.layout || {})[tab]) || [], parts = html.split(/<!--blk:(\w+)-->/); if (parts.length < 3) return html;
  const head = parts[0], blocks = []; for (let i = 1; i < parts.length; i += 2) { const k = parts[i], last = blocks[blocks.length - 1]; if (last && last.k === k) last.h += parts[i + 1]; else blocks.push({ k, h: parts[i + 1] }); }
  if (!ord.length) return head + blocks.map(b => b.h).join('');
  const pos = k => { const i = ord.indexOf(k); return i < 0 ? 999 : i; }, idx = new Map(blocks.map((b, i) => [b, i]));
  return head + [...blocks].sort((a, b) => pos(a.k) - pos(b.k) || idx.get(a) - idx.get(b)).map(b => b.h).join('');
}
function layoutOrder(tab) { const ord = ((S.settings.layout || {})[tab]) || [], keys = LAYOUT[tab].map(x => x[0]); return [...ord.filter(k => keys.includes(k)), ...keys.filter(k => !ord.includes(k))]; }
function sheetLayout() {
  const sec = (tab, title) => `<div class="lbl" style="margin:16px 0 6px">${T(title)}</div><div class="card tight">${layoutOrder(tab).map((k, i, a) => { const nm = LAYOUT[tab].find(x => x[0] === k)[1];
    return `<div class="list-btn plain lay-row"><span>${T(nm)}</span><span class="r lay-btns"><button data-act="lay-mv" data-t="${tab}" data-k="${k}" data-d="-1"${i ? '' : ' disabled'} aria-label="Omhoog">↑</button><button data-act="lay-mv" data-t="${tab}" data-k="${k}" data-d="1"${i < a.length - 1 ? '' : ' disabled'} aria-label="Omlaag">↓</button></span></div>`; }).join('')}</div>`;
  openSheet(T("Structuur pagina's aanpassen"), `${sec('dash', 'Overzicht')}${sec('budget', 'Budgetten · deze periode')}${sec('budjaar', 'Budgetten · dit jaar')}${sec('spaar', 'Vermogen')}
    <button class="btn" data-act="lay-reset" style="margin-top:16px">${T('Standaardvolgorde')}</button>`, { kind: 'layout' });
}
function render() {
  const m = model();
  document.documentElement.lang = S.settings.lang || 'nl';
  if (WIZ && WIZ.cf) setTimeout(wizRefresh, 380);
  $('#main').innerHTML = applyLayout(ui.tab === 'budget' ? (ui.budMode === 'jaar' ? 'budjaar' : 'budget') : ui.tab, ui.tab === 'budget' ? renderBudget(m) : ui.tab === 'spaar' ? renderSpaar(m) : ui.tab === 'instel' ? renderInstel(m) : renderDash(m)); fmtAmts($('#main'));
  { const bs = $$('#tabbar button'), gi = bs.findIndex(b => b.dataset.tab === ui.tab), g = $('#tab-glass'); if (g && gi >= 0 && !TABDRAG) g.style.setProperty('--gi', gi); }
  $$('#tabbar button').forEach(b => { b.classList.toggle('on', b.dataset.tab === ui.tab); const sp = $('span', b); if (sp) { sp.dataset.nl = sp.dataset.nl || sp.textContent; sp.textContent = T(sp.dataset.nl); } });
  trDom($('#main'));
  // maandbalk: gekozen maand altijd in beeld
  const on = $('.month-chips .on'); if (on) { const bar = on.parentElement; bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2; }
}
// voorbij december (of vóór januari) doorvegen: pijl verschijnt, ring loopt in 1 s vol, blijf je vasthouden dan ga je naar het volgende (of vorige) jaar
(() => {
  let st = null, el = null; const TH = 70;
  const mk = () => { if (el) return el; el = document.createElement('div'); el.className = 'yr-pull'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<svg viewBox="0 0 48 48"><circle class="trk" cx="24" cy="24" r="20"/><circle class="prog" cx="24" cy="24" r="20"/><path class="arr" d="M18 24h12M25 18l6 6-6 6"/></svg><span></span>`; document.body.appendChild(el); return el; };
  const body = () => $$('#plan-swipe > *:not(.month-chips)');
  const shift = v => { for (const b of body()) { b.style.transition = v ? 'none' : 'transform .3s cubic-bezier(.2,.9,.3,1.2)'; b.style.transform = v ? `translateX(${v}px)` : ''; } };
  const hide = () => { if (st && st.timer) clearTimeout(st.timer); if (el) el.className = 'yr-pull'; shift(0); };
  document.addEventListener('touchstart', e => {
    st = null; const t = e.target.closest && e.target.closest('#plan-swipe'); if (!t || e.target.closest('.month-chips')) return;
    const pm = ui.planMonth ?? Math.min(Math.max(model().cur, 0), 11); if (pm !== 11 && pm !== 0) return;
    st = { x0: e.touches[0].clientX, y0: e.touches[0].clientY, pm, dir: 0, armed: false, timer: null };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!st) return; const dx = e.touches[0].clientX - st.x0, dy = e.touches[0].clientY - st.y0;
    const dir = dx < 0 && st.pm === 11 ? 1 : dx > 0 && st.pm === 0 ? -1 : 0;
    if (!dir || Math.abs(dx) < Math.abs(dy) * 1.2) { if (st.dir) { hide(); st.dir = 0; st.armed = false; } return; }
    const p = mk(); st.dir = dir; p.querySelector('span').textContent = S.settings.year + dir;
    shift(Math.sign(dx) * Math.min(84, Math.abs(dx) * 0.7));   // de tabel schuift mee met weerstand; de pijl staat ernaast
    p.className = `yr-pull show ${dir > 0 ? 'r' : 'l'}`; p.style.setProperty('--p', Math.min(1, Math.abs(dx) / TH));
    if (Math.abs(dx) >= TH && !st.armed) {
      st.armed = true; void p.offsetWidth; p.classList.add('arm'); try { navigator.vibrate && navigator.vibrate(8); } catch (er) {}
      st.timer = setTimeout(() => { if (!st || !st.armed) return; const ny = S.settings.year + st.dir; st = null; hide();
        if (ny < 2000 || ny > 2100) return; switchYear(ny); ui.planMonth = dir > 0 ? 0 : 11; save(); render(); toast(`Boekjaar ${ny}`); try { navigator.vibrate && navigator.vibrate(15); } catch (er) {} }, 1000);
    } else if (Math.abs(dx) < TH && st.armed) { st.armed = false; clearTimeout(st.timer); p.classList.remove('arm'); }
    else if (st.armed) p.classList.add('arm');
  }, { passive: true });
  const end = () => { if (st) { hide(); st = null; } };
  document.addEventListener('touchend', end, { passive: true }); document.addEventListener('touchcancel', end, { passive: true });
})();
// vegen over het maandplan: naar de vorige of volgende maand
(() => { let x0 = null, y0 = 0;
  document.addEventListener('touchstart', e => { const t = e.target.closest && e.target.closest('#plan-swipe'); if (!t || e.target.closest('.month-chips')) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const cur = ui.planMonth ?? Math.min(Math.max(model().cur, 0), 11), nk = Math.max(0, Math.min(11, cur + (dx < 0 ? 1 : -1)));
    if (nk === cur) return; ui.planMonth = nk; const y = window.scrollY; render(); window.scrollTo(0, y);
    const ps = $('#plan-swipe'); if (ps) { ps.classList.remove('swipe-l', 'swipe-r'); void ps.offsetWidth; ps.classList.add(dx < 0 ? 'swipe-l' : 'swipe-r'); } }, { passive: true });
})();

/* ───────────── sheets ───────────── */
// terug-knop: een pop-up die vanuit een andere pop-up opent, onthoudt die vorige; 'Terug' opent hem opnieuw (met verse gegevens)
const SHEET_NOBACK = new Set(['close-sheet', 'sheet-back']);
function openSheet(title, body, opts = {}) {
  const cur = $('#sheet-root .sheet'), la = ui.lastAct, isBack = la && la.act === 'sheet-back';
  if (!cur && !isBack) ui.sheetStack = [];
  else if (la && !SHEET_NOBACK.has(la.act) && cur.dataset.open && !(opts.kind && cur.dataset.kind === opts.kind) && la.act !== cur.dataset.openAct && la.ds && !la.ds.noback) {
    const prev = JSON.parse(cur.dataset.open); if (la.act !== prev.act || JSON.stringify(la.ds) !== JSON.stringify(prev.ds)) (ui.sheetStack = ui.sheetStack || []).push(prev); }
  const ex = opts.kind && $(`#sheet-root .sheet[data-kind="${opts.kind}"]`);
  if (ex) { const h3 = $('#sheet-root .sheet-head h3'); if (h3) h3.textContent = title; $('#sheet-body').innerHTML = body; trDom($('#sheet-root')); fmtAmts($('#sheet-root')); return; }
  const back = (ui.sheetStack || []).length && (cur || isBack);
  $('#sheet-root').innerHTML = `<div class="backdrop" data-act="close-sheet"></div><div class="sheet" role="dialog" aria-label="${esc(title)}" data-kind="${opts.kind || ''}"><div class="grab"></div>
    <div class="sheet-head">${back ? `<button class="sheet-back" data-act="sheet-back" aria-label="${T('Terug')}">‹ ${T('Terug')}</button>` : ''}<h3>${esc(title)}</h3><button data-act="close-sheet">${opts.closeLabel || 'Sluit'}</button></div><div id="sheet-body">${body}</div></div>`;
  if (la && !SHEET_NOBACK.has(la.act)) $('#sheet-root .sheet').dataset.open = JSON.stringify(la);
  if (isBack && ui.backOpen) $('#sheet-root .sheet').dataset.open = JSON.stringify(ui.backOpen);
  trDom($('#sheet-root')); fmtAmts($('#sheet-root'));
  const f = $('#sheet-root [autofocus]'); if (f) setTimeout(() => f.focus(), 250);
}
/* Bedragvelden: tijdens het typen meteen '€' en scheidingstekens voor duizendtallen (1.234,50 of 1,234.50).
   Velden voor rente, rendement, looptijd en percentages blijven gewoon getallen. */
const NO_EUR = new Set(['db-rate', 'db-years', 'a-ret', 'db-aftrek', 'dp-rate', 'dp-years', 'dp-fc', 'main-sh-v', 'pay-sh-v', 'ast-sh-v', 'dbt-sh-v']);
const isAmtField = el => el && el.tagName === 'INPUT' && el.getAttribute('inputmode') === 'decimal' && !NO_EUR.has(el.id) && el.dataset.set !== 'interest' && !el.classList.contains('no-eur');
function fmtAmt(el) {
  const dec = DEC, th = dec === ',' ? '.' : ',', v = el.value; if (!v.trim()) return;
  const neg = /^\s*(€\s*)?-/.test(v), raw = v.replace(dec === ',' ? /[^0-9,]/g : /[^0-9.]/g, '');
  const i = raw.indexOf(dec), ip = (i < 0 ? raw : raw.slice(0, i)).replace(/^0+(?=\d)/, ''), dp = i < 0 ? null : raw.slice(i + 1).replace(/\D/g, '').slice(0, 2);
  if (!ip && dp == null) { el.value = ''; return; }
  el.value = `€ ${neg ? '-' : ''}${(ip || '0').replace(/\B(?=(\d{3})+(?!\d))/g, th)}${dp != null ? dec + dp : ''}`;
}
function fmtAmts(root) { if (root) root.querySelectorAll('input[inputmode="decimal"]').forEach(el => { if (isAmtField(el)) fmtAmt(el); }); }
document.addEventListener('input', e => { const el = e.target; if (!isAmtField(el)) return; fmtAmt(el); try { el.setSelectionRange(el.value.length, el.value.length); } catch (er) {} }, true);
function closeSheet() { $('#sheet-root').innerHTML = ''; ui.detail = null; ui.sheetStack = []; }
// Overzicht naar beneden trekken: nieuwe transacties en saldi ophalen bij alle banken
(() => { let y0 = null, dy = 0, el = null; const TH = 70;
  const ind = () => el || (el = Object.assign(document.createElement('div'), { id: 'ptr' }), document.body.appendChild(el), el);
  const set = (h, txt, spin) => { const e = ind(); e.style.height = h + 'px'; e.style.opacity = h > 8 ? '1' : '0'; e.innerHTML = `<span class="${spin ? 'ptr-spin' : ''}">${spin ? '' : '↓'}</span>${txt}`; e.classList.toggle('ready', !spin && h >= TH); };
  document.addEventListener('touchstart', e => { y0 = null; if (ui.tab !== 'dash' || window.scrollY > 0 || $('#sheet-root .sheet') || !bankCfg().url || BK.busy || e.touches.length !== 1) return; y0 = e.touches[0].clientY; dy = 0; }, { passive: true });
  document.addEventListener('touchmove', e => { if (y0 == null) return; dy = e.touches[0].clientY - y0; if (dy <= 0 || window.scrollY > 0) { set(0, ''); return; }
    const h = Math.min(110, dy * 0.5); set(h, h >= TH ? T('Loslaten om op te halen') : T('Trek om te verversen')); }, { passive: true });
  document.addEventListener('touchend', async () => { if (y0 == null) return; y0 = null; const h = Math.min(110, dy * 0.5); dy = 0;
    if (h < TH) { set(0, ''); return; }
    set(48, T('Ophalen…'), true); try { await bankFetch(false); } finally { set(0, ''); } });
})();
// pop-up naar beneden vegen om te sluiten (alleen als de pop-up bovenaan staat)
(() => { const root = $('#sheet-root'); if (!root) return; let sh = null, y0 = 0, x0 = 0, t0 = 0, dy = 0, drag = false;
  root.addEventListener('touchstart', e => { const s = e.target.closest('.sheet'); sh = null; if (!s || e.touches.length !== 1 || e.target.closest('input,textarea,select,.switch')) return;
    if (s.scrollTop > 0 && !e.target.closest('.grab,.sheet-head')) return; sh = s; y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = Date.now(); dy = 0; drag = false; }, { passive: true });
  root.addEventListener('touchmove', e => { if (!sh) return; dy = e.touches[0].clientY - y0;
    if (!drag) { const dx = Math.abs(e.touches[0].clientX - x0); if (dy < 14 || dx > dy) { if (dy < -4 || dx > 10) sh = null; return; } drag = true; sh.style.transition = 'none'; }   // pas slepen na 14px recht naar beneden: een tik met een trillende vinger blijft een tik
    e.preventDefault(); sh.style.transform = `translateY(${Math.max(0, dy)}px)`; const bd = root.querySelector('.backdrop'); if (bd) bd.style.opacity = String(Math.max(0, 1 - dy / 400)); }, { passive: false });
  root.addEventListener('touchend', () => { if (!sh || !drag) { sh = null; return; } const s = sh, v = dy / Math.max(1, Date.now() - t0); sh = null;
    s.style.transition = 'transform .22s ease-out';
    if (dy > 120 || (dy > 50 && v > 0.6)) { s.style.transform = 'translateY(100%)'; setTimeout(closeSheet, 200); }
    else { s.style.transform = ''; const bd = root.querySelector('.backdrop'); if (bd) bd.style.opacity = ''; } });
})();
// pagina vastzetten zolang er een pop-up open is (iOS scrolt anders de pagina eronder mee)
(() => { const root = $('#sheet-root'); if (!root) return; let y = null; const b = document.body;
  const lock = () => { if (y != null) return; y = window.scrollY; Object.assign(b.style, { position: 'fixed', top: -y + 'px', left: '0', right: '0', width: '100%' }); };
  const unlock = () => { if (y == null) return; const yy = y; y = null; Object.assign(b.style, { position: '', top: '', left: '', right: '', width: '' }); window.scrollTo(0, yy); };
  new MutationObserver(() => root.querySelector('.sheet') ? lock() : unlock()).observe(root, { childList: true });
  root.addEventListener('touchmove', e => { if (!e.target.closest('.sheet')) e.preventDefault(); }, { passive: false });
})();

let movePot = null;
function potHint(p) { return p ? (p.acct === 'lopend' ? 'Betaald van je lopende rekening' : 'Gaat van je spaarrekening af') + (p.vrij ? ' · telt mee in je vrije ruimte' : '') : ''; }
function uitgTargets(sel) {
  const o = (v, txt) => `<option value="${v}"${sel === v ? ' selected' : ''}>${esc(txt)}</option>`, pots = S.pots.filter(p => !p.sys), vast = S.lines.filter(l => l.type === 'vast');
  return o('__none', `— ${T('geen budget, alleen de rekening')} —`) +
    `<optgroup label="${T('Maandbudgetten')}">${S.dyme.map(d => o(d.id, d.name)).join('')}</optgroup>` +
    (pots.length ? `<optgroup label="${T('Jaarbudgetten')}">${pots.map(p => o('pot:' + p.id, p.name)).join('')}</optgroup>` : '') +
    (vast.length ? `<optgroup label="${T('Vaste lasten')}">${vast.map(l => o('line:' + l.id, l.name)).join('')}</optgroup>` : '') + o('__uit', 'Overig') +
    `<optgroup label="${T('Inkomsten')}">${o('__extra', 'Overige inkomsten')}</optgroup>`;
}
const moveAccOpts = sel => [['lopend', S.settings.dailyBank || T('Lopende rekening')], ['', mainAcc()], ...extAccs().map(a => [a.id, a.name])].map(([v, n]) => `<option value="${v}"${sel === v ? ' selected' : ''}>${esc(n)}</option>`).join('');
function mutHint() { const a = $('#f-macc') ? val('#f-macc') : '', tg = $('#f-tg') ? val('#f-tg') : '';
  const from = a === 'lopend' ? T('je lopende rekening') : accLabel(a);
  return tg === '__none' ? `${T('Gaat direct van')} ${from} ${T('af · telt in geen budget')}` : `${T('Van')} ${from} · ${T('telt in het gekozen budget')}`; }
function mutRefresh() { const h = $('#pot-hint'); if (h) h.textContent = mutHint(); const a = val('#f-macc'), w = $('#f-sp-w');
  if (w) { w.hidden = a === 'lopend' || !potsOf(a).length; if (!w.hidden) $('#f-sp').innerHTML = movePotOpts(a, ''); } }
function uitgHint(tg) { return tg.startsWith('acc:') ? 'Gaat direct van deze rekening af · telt in geen budget' : tg === '__extra' ? 'Komt bij je spaarrekening · telt als overige inkomsten' : tg.startsWith('pot:') ? potHint(S.pots.find(p => 'pot:' + p.id === tg)) : 'Gaat van je spaarrekening af · telt mee in dit budget'; }
const movePotOpts = (acc, sp) => `<option value="">— ${T('geen (vrij)')} —</option>` + potsOf(acc).map(p => `<option value="${p.id}"${sp === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
function sheetMove(kind, potId) {
  const pots = S.pots.filter(p => !p.sys);
  if (kind === 'uitgave') { movePot = potId || (pots.some(p => p.id === movePot) ? movePot : pots[0]?.id); }
  const p = S.pots.find(x => x.id === movePot), m = model();
  const pre = kind === 'uitgave' && potId && p && !p.vrij && m.potRem[p.id] ? numIn(m.potRem[p.id]) : '';
  openSheet(kind === 'opname' ? 'Geld reserveren' : 'Losse mutatie', `
    <p class="hint">${kind === 'opname' ? 'Je haalt geld van een rekening naar je lopende rekening. Dit is een reservering: hij telt meteen mee in de berekening, en bij het inlezen van je bankexport koppelt de app hem aan de echte overboeking.' : 'Een uitgave die niet via je bankexport binnenkomt, zoals een aankoop vanaf je spaarrekening. Kies op welk budget hij telt.'}</p>
    ${kind === 'opname' && extAccs().length ? `<label class="fld"><span>${T('Rekening')}</span><select id="f-oacc"><option value="">${esc(mainAcc())}</option>${extAccs().map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>` : ''}
    ${kind === 'uitgave' ? `<label class="fld"><span>${T('Rekening')}</span><select id="f-macc">${moveAccOpts('')}</select></label>
    <label class="fld"><span>Budget</span><select id="f-tg">${uitgTargets(potId ? 'pot:' + potId : 'pot:' + movePot)}</select></label><p class="hint" id="pot-hint"></p>` : ''}
    ${kind === 'uitgave' ? `<label class="fld" id="f-sp-w" hidden><span>${T('Spaarpot')}</span><select id="f-sp"></select></label>` : ''}
    ${kind === 'uitgave' ? `<div class="amt-row"><button class="amt-sign" id="f-sign" data-act="amt-sign" aria-label="Uitgave of inkomst">−</button><label class="fld"><span id="f-amt-l">${T('Uitgave')}</span><input id="f-amt" class="amount" inputmode="decimal" placeholder="€ 0" value="${pre}" autofocus></label></div>
    <p class="hint" style="margin-top:-6px">${T('Tik op − om er een inkomst van te maken: die komt dan bij je spaarrekening.')}</p>` : `<label class="fld"><span>Bedrag</span><input id="f-amt" class="amount" inputmode="decimal" placeholder="€ 0" value="${pre}" autofocus></label>`}
    <label class="fld"><span>Datum</span><input id="f-date" type="date" value="${iso(today())}"></label>
    <label class="fld"><span>Notitie</span><input id="f-note" placeholder="optioneel" maxlength="80"></label>
    <button class="btn primary" data-act="save-move" data-kind="${kind}">Opslaan</button>`);
  if (kind === 'uitgave') mutRefresh();
}
function sheetSaldo(id, acc) {
  const e = id ? S.moves.find(x => x.id === id) : null, y = +S.settings.year, ext = extAccs();
  const t = iso(today()), d = e ? e.date : (bY(t) === y ? t : (t < yS(y) ? yS(y) : yE(y)));
  const accSel = !e && ext.length ? `<label class="fld"><span>${T('Rekening')}</span><select id="f-acc"><option value="">${esc(mainAcc())}</option>${ext.map(a => `<option value="${a.id}"${acc === a.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>` : '';
  const xa = acc && ext.find(a => a.id === acc);
  if (xa) {   // extra rekening: het ingevoerde saldo is leidend (net als bij een belegging)
    const mx = t < `${yE(y)}` ? t : `${yE(y)}`;
    return openSheet(T('Saldo rekening'), `${accSel}
      <label class="fld"><span>Datum</span><input id="f-sdate" type="date" value="${d}" min="${yS(y)}" max="${mx}"></label>
      <label class="fld"><span>Werkelijk saldo</span><input id="f-saldo" class="amount" inputmode="decimal" placeholder="€ 0" autofocus></label>
      <p class="hint">${T('Het ingevoerde saldo is leidend; stortingen daarna tellen erbij op.')}</p>
      <button class="btn primary" data-act="save-saldo-ext" data-acc="${xa.id}">Opslaan</button>`);
  }
  openSheet(e ? 'Saldo wijzigen' : 'Saldo rekening', `${accSel}
    <p class="hint">Vul het saldo in dat je in ${esc(mainAcc())} ziet op de gekozen datum. Het verschil met het berekende saldo wordt geboekt als <b>Kasverschil</b>, en de prognose rekent vanaf het echte saldo verder.</p>
    <label class="fld"><span>Datum</span><input id="f-sdate" type="date" value="${d}" min="${yS(y)}" max="${t < `${yE(y)}` ? t : `${yE(y)}`}"></label>
    <div class="card tight"><div class="kv"><span>Berekend saldo op deze datum</span><b id="calc-bal"></b></div></div>
    <label class="fld"><span>Werkelijk saldo</span><input id="f-saldo" class="amount" inputmode="decimal" placeholder="€ 0" value="${e ? numIn(e.saldo) : ''}" ${e ? '' : 'autofocus'}></label>
    <p class="hint" id="kas-preview"></p>
    <button class="btn primary" data-act="save-saldo" data-id="${e ? e.id : ''}">Opslaan</button>
    ${e ? `<button class="btn danger" data-act="del-saldo" data-id="${e.id}">Verwijderen</button>` : ''}`);
  updateSaldoPreview();
}
function saldoTaken(d, excl) { return S.moves.some(m => m.kind === 'kas' && m.saldo != null && m.date === d && m.id !== excl); }
function updateSaldoPreview() {
  const di = $('#f-sdate'); if (!di) return;
  const btn = $('[data-act="save-saldo"]'), excl = btn ? btn.dataset.id : '', d = di.value, p = $('#kas-preview'), cb = $('#calc-bal');
  if (!d) { if (cb) cb.textContent = '—'; return; }
  const calc = balanceAt(d, excl), v = parseNum(val('#f-saldo')), taken = saldoTaken(d, excl);
  if (cb) cb.textContent = eur2(calc);
  if (btn) btn.disabled = taken;
  if (p) { p.classList.toggle('wrn', taken); p.textContent = T(taken ? 'Op deze datum is al een saldo ingevoerd. Wijzig of verwijder dat via Instellingen → Ingevoerde saldi.' : isNaN(v) ? '' : `Kasverschil: ${eurS(v - calc)}`); }
}
function sheetSaldi() {
  const list = saldoEntries().reverse();
  openSheet('Ingevoerde saldi', (list.length ? `<div class="card tight">` + list.map(e => `<button class="list-btn" data-act="edit-saldo" data-id="${e.id}">
      <span>${dLong(fromIso(e.date))}<small class="sub" style="display:block;font-size:13px">kasverschil ${eurS(e.amt)}</small></span><span class="r">${eur2(e.saldo)}</span></button>`).join('') + `</div>`
    : `<div class="empty">Nog geen saldi ingevoerd.</div>`) + `<button class="btn primary" data-act="sheet-saldo">Saldo invoeren</button>`);
}

/* Details van een jaarbudget: uitgaven per maand en de losse transacties (zoals in de bankexport). */
/* Details van een post: per maand en de losse transacties. kind = dyme | pot | line; k = periode (of null = heel jaar). */
/* Groepen binnen een budget: alleen administratie (optellen/ordenen), er kan niet op geboekt worden.
   S.groups[budget] = [{id,name}], S.grpOf['tx:id'|'mv:id'] = groepId ('' = bewust geen groep),
   S.grpName[budget|naam] = groepId (zelfde naam komt vanzelf in dezelfde groep). */
// groepen (categorieën) van posten: per soort post een eigen lijst; inkomsten houden hun bestaande lijst
const catsFor = t => t === 'inkomen' ? (S.incCats = S.incCats || []) : ((S.lineCats = S.lineCats || {})[t] = (S.lineCats[t] || []));
const catOpts = (t, cur) => `<option value="">— ${T('geen')} —</option>${catsFor(t).map(c => `<option value="${esc(c)}"${cur === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}<option value="__new">+ ${T('Nieuwe groep')}</option>`;
const budKey = (kind, id) => kind === 'line' ? 'line:' + id : kind === 'pot' ? 'pot:' + id : id;
const grpNm = n => String(n || '').toLowerCase().replace(/\s+/g, ' ').trim();
function groupsOf(bk) { return (S.groups && S.groups[bk]) || []; }
function grpFor(bk, key, name) {
  const gs = groupsOf(bk); if (!gs.length || !key) return null;
  const ok = g => g && gs.some(x => x.id === g) ? g : null;
  if (S.grpOf && key in S.grpOf) return ok(S.grpOf[key]);
  return ok(S.grpName && S.grpName[bk + '|' + grpNm(name)]);
}
function setGrp(bk, key, name, gid) {
  S.grpOf = S.grpOf || {}; S.grpName = S.grpName || {};
  const nk = bk + '|' + grpNm(name), prev = grpFor(bk, key, name);
  S.grpOf[key] = gid || '';
  if (gid) S.grpName[nk] = gid; else if (prev && S.grpName[nk] === prev) delete S.grpName[nk];
}
function grpSelect(bk, key, name) {
  const gs = groupsOf(bk); if (!gs.length) return '';
  const cur = grpFor(bk, key, name) || '';
  return `<label class="fld"><span>Groep</span><select id="grp-sel" data-gbk="${esc(bk)}">${[['', 'Geen groep'], ...gs.map(g => [g.id, g.name])].map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
}
function grpSave(key, name) { const el = $('#grp-sel'); if (el) setGrp(el.dataset.gbk, key, name, el.value); }
function sheetGroup(bk, gid) {
  const d = ui.detail; if (!d) return;
  const m = model(), b = d.kind === 'dyme' ? S.dyme.find(x => x.id === d.id) : d.kind === 'line' ? S.lines.find(l => l.id === d.id) : S.pots.find(p => p.id === d.id); if (!b) return;
  const g = gid ? groupsOf(bk).find(x => x.id === gid) : null; if (gid && !g) return reopenDetail();
  const items = detailItems(d.kind, d.id, b, m.P, m.y).filter(t => t.tid || t.mid).sort((a, c) => c.date.localeCompare(a.date));
  const keyOf = t => t.tid ? 'tx:' + t.tid : 'mv:' + t.mid;
  const inG = items.filter(t => g && grpFor(bk, keyOf(t), t.name) === g.id);
  ui.grpEd = { bk, gid: g ? g.id : null };
  let h = g ? `<div class="card"><div class="lbl">Totaal ${m.y}</div><div class="big" style="margin:6px 0 2px">${eur2(sum(inG.map(t => t.amt)))}</div><div class="sub">${inG.length} ${inG.length === 1 ? 'transactie' : 'transacties'}</div></div>` : '';
  h += `<label class="fld"><span>Naam van de groep</span><input id="grp-name" value="${esc(g ? g.name : '')}" maxlength="40" placeholder="bijv. Albert Heijn"></label>
    <p class="hint">Een groep telt transacties binnen ${esc(b.name)} bij elkaar op. Je boekt nog steeds op het budget; de groep is alleen om te ordenen.</p>`;
  h += `<h2 class="h-srch"><span>Transacties in deze groep</span>${items.length ? srchBtn('grp-list') : ''}</h2><div class="card tight" id="grp-list">` + (items.length ? items.map(t => {
    const cg = grpFor(bk, keyOf(t), t.name), other = cg && (!g || cg !== g.id) ? groupsOf(bk).find(x => x.id === cg) : null;
    return `<label class="txr grp-pick"><input type="checkbox" data-key="${keyOf(t)}" data-name="${esc(t.name)}"${g && cg === g.id ? ' checked' : ''}><span class="t"><b translate="no">${esc(t.name)}</b><span>${dShort(fromIso(t.date))}${other ? ` · <span translate="no">${esc(other.name)}</span>` : ''}</span></span><span class="a">${eur2(t.amt)}</span></label>`; }).join('')
    : '<div class="empty">Nog geen transacties in dit budget</div>') + `</div>`;
  h += `<button class="btn primary" data-act="grp-save">Opslaan</button>
    ${g ? `<button class="btn danger" data-act="grp-del">Groep verwijderen</button>` : ''}
    <button class="btn" data-act="grp-back">Terug</button>`;
  openSheet(g ? g.name : 'Nieuwe groep', h, { kind: 'group' });
}
function detailItems(kind, id, b, P, y) {
  const list = [];
  if (kind === 'pot') for (const mv of S.moves) {
    if (mv.kind !== 'uitgave' || mv.pot !== id) continue;
    const dt = fromIso(mv.date); if (bY(mv.date) !== y) continue;
    const k = mv.k != null && mv.ky === y ? mv.k : Math.max(0, Math.min(11, periodOf(P, dt)));
    const t = mv.txId && S.tx.find(x => x.id === mv.txId), dp = t && deelPart(t);
    if (dp && dp !== t) {   // gedeelde uitgave: volle bedrag, met daaronder de (verwachte) teruggave gekoppeld
      list.push({ k, date: mv.date, name: mv.note || b.name, sub: t.src === 'bank' ? (userNote(t) ? `“${userNote(t)}”` : '') : '', amt: r2(mv.amt + dp.amt), tid: t.id });
      for (const r of S.tx.filter(x => x.bud === 'deel:' + dp.id)) list.push({ k, date: r.date, name: r.desc || r.cat, sub: '', amt: r.amt, tid: r.id, par: 'tx:' + t.id });
      const left = deelLeft(dp); if (left > 0.005) list.push({ k, date: mv.date, name: T('Inkomende teruggave verwacht'), sub: '', amt: -left, tid: t.id, key: 'dexp:' + t.id, par: 'tx:' + t.id, exp: true });
      continue;
    }
    list.push({ k, date: mv.date, name: mv.note || b.name, sub: '', amt: mv.amt, mid: mv.txId ? null : mv.id, tid: mv.txId });
  } else {
    const tg = kind === 'line' ? 'line:' + id : id, inc = kind === 'line' && b.type === 'inkomen';
    for (const t of S.tx) {
      if (txTarget(t) !== tg) continue;
      const k = txK(t, P, y); if (k < 0 || k > 11) continue;
      const dp = !inc && deelPart(t);
      if (dp && dp !== t) {   // gedeelde uitgave: volle bedrag, met daaronder de (verwachte) teruggave gekoppeld
        list.push({ k, date: t.date, name: t.desc || t.cat, sub: t.src === 'bank' ? (userNote(t) ? `“${userNote(t)}”` : '') : t.cat, amt: r2(t.amt + dp.amt), tid: t.id });
        for (const r of S.tx.filter(x => x.bud === 'deel:' + dp.id)) list.push({ k, date: r.date, name: r.desc || r.cat, sub: '', amt: r.amt, tid: r.id, par: 'tx:' + t.id });
        const left = deelLeft(dp); if (left > 0.005) list.push({ k, date: t.date, name: T('Inkomende teruggave verwacht'), sub: '', amt: -left, tid: t.id, key: 'dexp:' + t.id, par: 'tx:' + t.id, exp: true });
        continue;
      }
      list.push({ k, date: t.date, name: t.desc || t.cat, sub: [t.src === 'bank' ? (userNote(t) ? `“${userNote(t)}”` : '') : t.cat, deelNote(t)].filter(Boolean).join(' · '), amt: inc ? -t.amt : t.amt, tid: t.id });
    }
  }
  return list;
}
// bovenaan een spaar-/beleggingspost: stand van de rekening of belegging, en hoe ver de gekoppelde spaarpot is
/* ── Info per soort: belegging, spaarrekening en spaarpot hebben elk hun eigen kaart.
   Dezelfde rekening/belegging/pot laat overal precies dezelfde kaart zien. ── */
const atX = (arr, x) => { const i = Math.max(0, Math.min(11, Math.floor(x))), f = Math.max(0, Math.min(1, x - i)); return arr[i] + (arr[i + 1] - arr[i]) * f; };
const nowXof = m => m.cur < 0 ? 0 : m.cur > 11 ? 12 : m.cur + m.frac;
const pm2 = v => `${v < -0.5 ? '−' : v > 0.5 ? '+' : ''}${eur(Math.abs(v))}`;
const legend3 = (a, b, c) => `<div class="legend"><span><i class="l-base"></i>${a}</span><span><i class="l-real"></i>${b}</span><span><i class="l-fcl"></i>${c}</span></div>`;
function chartCard(m, c, col, title, sub, baseLbl) {
  return `<div class="card acc-chart" style="--cl:${col}"><div class="row"><div class="lbl">${title}</div><span class="sub" style="font-size:12px">${sub}</span></div>${chartSvg(m, c)}${legend3(baseLbl || T('verwacht begin jaar'), T('werkelijk'), T('prognose'))}</div>`;
}
// belegging / aandeel / fonds: waarde, rendement, verwachting
function invInfo(m, A) {
  const c = { base: A.base, path: A.path, now: A.now, end: A.end }, diff = A.now - A.expNow;   // zelfde moment in het jaar
  const inleg = A.inlegNow + A.kIn, pct = A.dietz > 0 ? A.result / A.dietz * 100 : 0;
  const mv = [...S.moves.filter(x => x.kind === 'koop' && x.asset === A.id && String(bY(x.date)) === String(m.y)).map(x => ({ d: x.date, t: x.amt < 0 ? T('Verkocht') : T('Gekocht'), a: x.amt, id: x.id, tx: x.kTx })),
    ...(A.a.vals || []).filter(v => String(bY(v.date)) === String(m.y)).map(v => ({ d: v.date, t: T('Waarde ingevoerd'), a: v.amt, val: true }))].sort((p, q) => q.d.localeCompare(p.d)).slice(0, 8);
  return `<div class="card"><div class="lbl" translate="no">${esc(A.name)}</div><div class="big" style="margin:6px 0 2px">${eur(A.now)}</div>
    <div class="sub">${A.lastVal ? `${T('laatst ingevoerd')} ${dShort(fromIso(A.lastVal.d))}` : T('nog geen waarde ingevoerd')}</div>
    <div class="divider" style="margin:12px 0 4px"></div>
    <div class="kv"><span>${T('Waarde begin')} ${m.y}</span><span>${eur(A.start)}</span></div>
    <div class="kv"><span>${T('Gepland in te leggen')} ${m.y}</span><b>${eur(A.inleg)}</b></div>
    <div class="kv sub-kv"><span>${T('Ingelegd')} ${m.y}</span><span>${eur(inleg)}</span></div>
    ${A.inlegRest > 0.5 ? `<div class="kv sub-kv"><span>${T('Nog in te leggen')}</span><span>${eur(A.inlegRest)}</span></div>` : ''}
    ${A.kOut ? `<div class="kv"><span>${T('Opgenomen')} ${m.y}</span><span>${eur(A.kOut)}</span></div>` : ''}
    <div class="kv"><span>${T('Rendement')} ${m.y}</span><b class="${A.result < -0.5 ? 'neg' : 'pos'}">${pm2(A.result)} <small>(${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(1).replace('.', DEC)}%)</small></b></div>
    ${m.cur >= 0 ? `<div class="kv"><span>${T('Ten opzichte van verwachting')}<small class="paid">${T('per')} ${dShort(fromIso(A.td))}</small></span><b class="${diff < -0.5 ? 'neg' : 'pos'}">${pm2(diff)}</b></div>` : ''}
    <div class="kv"><span>${T('Prognose eind')} ${m.y}</span><b>${eur(A.end)}</b></div>
    <div class="sub" style="margin-top:2px">${T('bij')} ${String(A.ret).replace('.', DEC)}% ${T('verwacht rendement per jaar')}</div></div>
    ${chartCard(m, c, INV_COLOR, `${T('Waarde')} ${m.y}`, `${eur(A.end)} ${T('verwacht')}`, `${T('verwacht')} (${String(A.ret).replace('.', DEC)}%)`)}
    ${accTxBtn(A.id)}
    ${mv.length ? `<h2>${T('Mutaties')}</h2><div class="card tight">${mv.map(x => x.id ? `<button class="list-btn" data-act="edit-koop" data-id="${x.id}"><span>${x.t}<small class="paid">${dShort(fromIso(x.d))}${x.tx ? ` · ${T('gekoppeld')}` : ''}</small></span><span class="r">${eur2(Math.abs(x.a))}</span></button>` : `<div class="list-btn plain"><span>${x.t}<small class="paid">${dShort(fromIso(x.d))}</small></span><span class="r">${eur(x.a)}</span></div>`).join('')}</div>` : ''}`;
}
// spaarrekening (hoofd of extra): saldo, rente, stortingen, prognose
// hoofdrekening: wat er tot nu toe gestort is, en wat er dit jaar in totaal verwacht wordt (werkelijk tot nu + gepland)
function mainDepNow(m) { let d = 0; const n = Math.min(Math.max(m.cur, -1), 11); for (let k = 0; k <= n; k++) d += (m.pa.sparenNow || m.pa.sparen)[k] - m.pa.ext[k]; return d; }
function mainExpTot(m) { return sum(m.pa.sparen.map((v, k) => k === Math.max(m.cur, 0) && m.pa.sparenNow && k <= 11 ? Math.max(v, m.pa.sparenNow[k]) : v)) - sum(m.pa.ext); }
// prognose per rekening/belegging: stand nu, nog in te leggen, nog verwacht uit te geven, rente/rendement, eindstand
function accForecast(m, acc) {
  if (acc === '') {
    const from = Math.max(m.cur, 0), uit = m.cur > 11 ? 0 : sum(m.predOpn.slice(from)) + sum(m.predSpaar.slice(from));
    const nogIn = Math.max(0, mainExpTot(m) - mainDepNow(m));
    return { id: '', name: mainAcc(), start: m.start, now: m.savingsNow, nogIn, nogUit: uit, end: m.eind, ret: m.eind - m.savingsNow - nogIn + uit };
  }
  const A = m.assets.find(x => x.id === acc); if (!A) return null;
  return { id: acc, name: A.name, start: A.start, now: A.now, nogIn: A.inlegRest, nogUit: 0, end: A.end, ret: A.end - A.now - A.inlegRest, beleg: A.beleg };
}
const perAccs = () => { const ok = new Set(['', ...extAccs().map(a => a.id)]), L = (S.settings.perAcc || ['']).filter(x => ok.has(x)); return L.length ? L : ['']; };
function sheetPerOpts() {
  const sel = new Set(perAccs()), L = [['', mainAcc()], ...extAccs().map(a => [a.id, a.name])];
  openSheet(T('Welke rekeningen?'), `<div class="card tight">${L.map(([v, n]) => `<label class="prog-opt"><input type="checkbox" class="per-acc" value="${v}"${sel.has(v) ? ' checked' : ''}><span translate="no">${esc(n)}<small class="paid">${T('Rekening')}</small></span></label>`).join('')}</div>
    <p class="hint">${T('De kaart telt de gekozen rekeningen op. Wat over is van je maandbudgetten gaat naar')} <span translate="no">${esc(mainAcc())}</span>.</p>`, { kind: 'peropts' });
}
const progAccs = () => { const ok = new Set(['', ...S.assets.map(a => a.id)]), L = (S.settings.progAcc || ['']).filter(x => ok.has(x)); return L.length ? L : ['']; };
function progCard(m) {
  const F = progAccs().map(a => accForecast(m, a)).filter(Boolean), tot = k => sum(F.map(f => f[k]));
  const one = F.length === 1, main = F.some(f => f.id === ''), y = m.y;
  return `<div class="card">
    <div class="row"><div class="lbl" translate="no">${one ? `${T('Prognose')} ${esc(F[0].name)} ${T('eind')} ${y}` : `${T('Prognose eind')} ${y} · ${F.length} ${T('rekeningen')}`}</div><button class="info-btn" data-act="prog-opts" aria-label="Opties">i</button></div>
    <div class="big" style="margin:6px 0 2px">${eur(tot('end'))}</div>
    <div class="sub">${main && m.band > 1 ? `${T('Waarschijnlijk tussen')} ${eur(tot('end') - m.band)} ${T('en')} ${eur(tot('end') + m.band)}` : T('Op basis van je budget')}</div>
    <div class="fold${ui.fold && ui.fold['Berekening'] ? ' open' : ''}" data-fold='Berekening'><button class="fold-h" data-act="fold">${T('Berekening')}</button><div class="fold-b">
    <div class="kv"><span>${T('Huidige stand')}</span><b>${eur(tot('now'))}</b></div>
    <div class="kv"><span>${T('Nog in te leggen')}</span><b class="pos">+${eur(tot('nogIn'))}</b></div>
    ${main ? `<div class="kv" data-act="uit-breakdown"><span>${T('Nog verwacht uit te geven')} <span class="chev" style="color:var(--faint)">›</span><small class="paid">${T('op basis van je budgetten en uitgaven dit jaar')}</small></span><b class="neg">−${eur(tot('nogUit'))}</b></div>` : ''}
    <div class="kv"><span>${F.some(f => f.beleg) ? T('Verwacht rente en rendement') : T('Verwachte rente')}</span><b>${pm2(tot('ret'))}</b></div>
    <div class="kv total"><span>${T('Verwachte stand eind')} ${y}</span><b>${eur(tot('end'))}</b></div></div></div></div>`;
}
// Prognose vermogen eind jaar, in woorden: eerst wat erbij komt, dan wat eraf gaat, en het verschil met nu.
// Alleen wat meetelt in je vermogen (leningen met 'meetellen' aan).
function wealthForecastCard(m) {
  const F = ['', ...m.assets.filter(x => x.used).map(x => x.id)].map(a => accForecast(m, a)).filter(Boolean).map(f => { const fs = accF(f.id === '' ? 'main' : f.id); if (fs === 1) return f;
    return { ...f, now: f.now * fs, nogIn: f.nogIn * fs, nogUit: (f.nogUit || 0) * fs, ret: f.ret * fs, end: f.end * fs, start: f.start * fs }; });
  const kindOf = f => f.id === '' ? 'rek' : (S.assets.find(a => a.id === f.id) || {}).type === 'rek' ? 'rek' : f.beleg ? 'beleg' : 'oth';
  const endD = m.P[11].end, at = endD < today() ? today() : endD, DN = (S.debts || []).filter(d => d.inNet !== false);
  const debts = DN.map(d => { const fs = shareF(d.share), now = debtCalc(d, today()).bal * fs, end = debtCalc(d, at).bal * fs; return { d, own: d.kind === 'uitlening', delta: now - end, now, end }; });
  const deps = (S.deposits || []).map(d => ({ d, delta: depCalc(d, at).now - depCalc(d).now }));
  const nowTot = ownWealthNow(m);
  const plus = [], min = [], add = (L, label, v, sub, parts) => { if (Math.abs(v) >= 0.5) L.push({ label, v: Math.abs(v), sub, parts: (parts || []).filter(p => Math.abs(p[1]) >= 0.5) }); };
  const main = F.find(f => f.id === ''), rek = F.filter(f => f.id !== '' && kindOf(f) === 'rek'), bel = F.filter(f => kindOf(f) === 'beleg'), oth = F.filter(f => kindOf(f) === 'oth');
  const R0 = [main, ...rek].filter(Boolean), B0 = [...bel, ...oth], per = (L, k) => L.map(f => [f.name, f[k]]);
  // geplande extra aflossingen: gaan van je rekening naar je hypotheek (niet onder rente/overig)
  const td = iso(today()), xUp = [];
  for (const mv of S.moves) { if (!mv.debtX || mv.kind !== 'spaaruit' || mv.acc === 'lopend' || mv.date <= td || bY(mv.date) !== m.y) continue;
    const f = F.find(x => x.id === (mv.acc || '')); if (!f) continue; const v = mv.amt * accF(f.id === '' ? 'main' : f.id);
    f.ret += v; f.nogUit = (f.nogUit || 0) + v; xUp.push([mv.note || T('Extra aflossing'), v]); }
  add(plus, T('Nog storten op je rekeningen'), sum(R0.map(f => f.nogIn)), '', per(R0, 'nogIn'));
  add(plus, T('Nog inleggen in beleggingen'), sum(B0.map(f => f.nogIn)), '', per(B0, 'nogIn'));
  const rente = sum(R0.map(f => f.ret)); add(rente >= 0 ? plus : min, T('Rente op je rekeningen'), rente, `${String(S.settings.interest).replace('.', DEC)}% ${T('per jaar')}`, per(R0, 'ret'));
  const rend = sum(B0.map(f => f.ret)); add(rend >= 0 ? plus : min, rend >= 0 ? T('Verwacht rendement beleggingen') : T('Verwacht koersverlies'), rend, '', B0.map(f => [`${f.name} · ${String((S.assets.find(a => a.id === f.id) || {}).ret ?? '').replace('.', DEC)}%`, f.ret]));
  const af = debts.filter(x => !x.own && x.delta > 0); add(plus, T('Aflossing op leningen en hypotheek'), sum(af.map(x => x.delta)), '', af.map(x => [x.d.name, x.delta]));
  add(plus, T('Rente op deposito’s'), sum(deps.map(x => x.delta)), '', deps.map(x => [x.d.name, x.delta]));
  // nog uit te geven: per jaarbudget en aanvullen van de lopende rekening
  const from = Math.max(m.cur, 0), up = [];
  for (const p of S.pots.filter(x => x.acct === 'spaar' && !x.sys && x.vrij)) { const v = (m.vrijRem[p.id] || 0) * (m.scale || 1); if (v >= 0.5) up.push([p.name, v]); }
  const opn = m.cur > 11 ? 0 : sum(m.predOpn.slice(from)); if (opn >= 0.5) up.push([T('Aanvullen lopende rekening'), opn]);
  up.push(...xUp);
  const uitT = sum(F.map(f => f.nogUit || 0)); if (uitT - sum(up.map(x => x[1])) >= 0.5) up.push([T('Overig'), uitT - sum(up.map(x => x[1]))]);
  add(min, T('Nog verwacht uit te geven van je rekeningen'), uitT, '', up);
  const opb = debts.filter(x => !x.own && x.delta < 0); add(min, T('Rente die bij je leningen bijkomt'), sum(opb.map(x => x.delta)), T('leningen die je nog niet aflost'), opb.map(x => [x.d.name, -x.delta]));
  const end = nowTot + sum(plus.map(x => x.v)) - sum(min.map(x => x.v)), diff = end - nowTot;
  // elke regel: tik voor de onderbouwing (standaard ingeklapt)
  const row = (x, sign, i) => { const k = 'wf' + (sign > 0 ? 'p' : 'm') + i, open = ui.fold && ui.fold[k], cls = sign > 0 ? 'pos' : 'neg';
    return `<div class="fold wf-fold${open ? ' open' : ''}" data-fold="${k}"><button class="kv wf-row fold-row" data-act="fold"><span>${esc(x.label)}<i class="wf-chev">›</i>${x.sub ? `<small class="paid">${esc(x.sub)}</small>` : ''}</span><b class="${cls}">${sign > 0 ? '+' : '−'}${eur(x.v)}</b></button>
      <div class="fold-b">${x.parts.length ? x.parts.map(p => `<div class="kv sub-kv"><span translate="no">${esc(p[0])}</span><span>${p[1] >= 0 === sign > 0 ? '' : '−'}${eur(Math.abs(p[1]))}</span></div>`).join('') : `<div class="kv sub-kv"><span>${T('Geen onderverdeling')}</span><span></span></div>`}</div></div>`; };
  const accRows = [...(payBalNow() ? [[S.settings.dailyNick || S.settings.dailyBank, payBalNow(), payBalNow()]] : []), ...F.map(f => [f.name, f.now, f.end]), ...(H => H)([])];
  const kNow = 'wfnow', kEnd = 'wfend';
  return `<div class="card wf"><div class="lbl">${T('Prognose vermogen eind')} ${m.y}</div>
    <div class="big" style="margin:6px 0 2px">${eur(end)}</div>
    <div class="sub ${diff >= 0 ? 'pos' : 'neg'}" style="font-weight:600">${diff >= 0 ? '▲' : '▼'} ${diff >= 0 ? '+' : '−'}${eur(Math.abs(diff))} ${T('t.o.v. nu')}${nowTot > 0 ? ` (${diff >= 0 ? '+' : '−'}${Math.abs(diff / nowTot * 100).toFixed(1).replace('.', DEC)}%)` : ''}</div>
    <div class="fold wf-fold${ui.fold && ui.fold[kNow] ? ' open' : ''}" data-fold="${kNow}" style="margin-top:14px"><button class="kv fold-row" data-act="fold"><span>${T('Vermogen nu')}<i class="wf-chev">›</i></span><b>${eur(nowTot)}</b></button>
      <div class="fold-b">${accRows.map(r => `<div class="kv sub-kv"><span translate="no">${esc(r[0])}</span><span>${eur(r[1])}</span></div>`).join('')}${depsNow() ? `<div class="kv sub-kv"><span>${T("Deposito's")}</span><span>${eur(depsNow())}</span></div>` : ''}${DN.length ? `<div class="kv sub-kv"><span>${T('Woning en leningen')}</span><span>${debtsNet() < 0 ? '−' : ''}${eur(Math.abs(debtsNet()))}</span></div>` : ''}</div></div>
    ${plus.length ? `<div class="wf-h pos">${T('Erbij tot eind')} ${m.y}</div>${plus.map((x, i) => row(x, 1, i)).join('')}` : ''}
    ${min.length ? `<div class="wf-h neg">${T('Eraf tot eind')} ${m.y}</div>${min.map((x, i) => row(x, -1, i)).join('')}` : ''}
    <div class="fold wf-fold${ui.fold && ui.fold[kEnd] ? ' open' : ''}" data-fold="${kEnd}"><button class="kv total fold-row" data-act="fold"><span>${T('Verwacht vermogen eind')} ${m.y}<i class="wf-chev">›</i></span><b>${eur(end)}</b></button>
      <div class="fold-b">${F.map(f => { const g = f.end - f.now; return `<div class="kv sub-kv"><span translate="no">${esc(f.name)}<small class="paid">${eur(f.now)} → ${eur(f.end)}</small></span><span class="${g < -0.5 ? 'neg' : g > 0.5 ? 'pos' : ''}">${g >= 0 ? '+' : '−'}${eur(Math.abs(g))}</span></div>`; }).join('')}</div></div>
    ${DN.length < (S.debts || []).length ? `<p class="hint" style="margin:8px 0 0">${T('Leningen die niet meetellen in je vermogen zijn niet meegerekend.')}</p>` : ''}</div>`;
}
function growCard(m) {
  const F = ['', ...S.assets.filter(a => m.assets.some(x => x.id === a.id && x.used)).map(a => a.id)].map(a => accForecast(m, a)).filter(Boolean);
  const pct = !!ui.growPct, g = f => f.end - f.start, fmt = (v, base) => pct ? (base > 0 ? `${v >= 0 ? '+' : '−'}${Math.abs(v / base * 100).toFixed(1).replace('.', DEC)}%` : '—') : pm2(v);
  const G = sum(F.map(g)), B = sum(F.map(f => f.start));
  return `<div class="card"><div class="row"><div class="lbl">${T('Verwachte groei vermogen')} ${m.y}</div><span class="sub" style="font-size:12px">${T('tik voor')} ${pct ? '€' : '%'}</span></div>
    <div class="kv" style="margin-top:6px" data-act="grow-pct"><span><b>${T('Totaal')}</b><small class="paid">${eur(B)} → ${eur(B + G)}</small></span><b class="${G < -0.5 ? 'neg' : G > 0.5 ? 'pos' : ''}">${fmt(G, B)}</b></div>
    ${F.sort((a, b) => g(b) - g(a)).map(f => `<div class="kv sub-kv"><span translate="no">${esc(f.name)}</span><b class="${g(f) < -0.5 ? 'neg' : g(f) > 0.5 ? 'pos' : ''}" data-act="grow-pct">${fmt(g(f), f.start)}</b></div>`).join('')}</div>`;
}
// waar komt 'nog verwacht uit te geven' vandaan: per jaarbudget/spaarpost + opnames voor de lopende rekening
function sheetUitBreakdown() {
  const m = model(), from = Math.max(m.cur, 0), rows = [];
  for (const p of S.pots.filter(x => x.acct === 'spaar' && !x.sys)) {
    if (!p.vrij) continue; const v = (m.vrijRem[p.id] || 0) * (m.scale || 1); if (v < 0.5) continue;
    rows.push([p.name, v, p.vrij ? `${T('nog over van')} ${eur(+p.doel || 0)} · ${T('verwacht op je tempo')}` : `${T('rest van doel')} ${eur(+p.doel)} · ${T('verwacht in december')}`, p.id]);
  }
  const opn = m.cur > 11 ? 0 : sum(m.predOpn.slice(from));
  if (opn > 0.5) rows.push([T('Aanvullen lopende rekening'), opn, T('verwacht tekort op je lopende rekening (maandbudgetten en uitgaven)'), null]);
  openSheet(T('Nog verwacht uit te geven'), `<div class="card tight">${rows.sort((a, b) => b[1] - a[1]).map(([n, v, sub, id]) => `<${id ? `button class="list-btn" data-act="budget-detail" data-kind="pot" data-id="${id}"` : 'div class="list-btn plain"'}><span translate="no">${esc(n)}<small class="paid">${sub}</small></span><span class="r neg">−${eur(v)}</span></${id ? 'button' : 'div'}>`).join('') || `<div class="empty">${T('Niets meer verwacht')}</div>`}
    <div class="kv total" style="padding:12px 16px"><span>${T('Totaal')}</span><b class="neg">−${eur(sum(rows.map(r => r[1])))}</b></div></div>
    <p class="hint">${T('Spaarposten (zoals extra aflossen) tellen hier niet mee. Die tellen pas als uitgave als je ze boekt.')}</p>`);
}
function sheetProgOpts() {
  const sel = new Set(progAccs()), L = [['', mainAcc(), T('Rekening')], ...extAccs().map(a => [a.id, a.name, T('Rekening')]), ...belegAccs().map(a => [a.id, a.name, T('Belegging')])];
  openSheet(T('Wat wil je zien?'), `<div class="card tight">${L.map(([v, n, t]) => `<label class="prog-opt"><input type="checkbox" class="prog-acc" value="${v}"${sel.has(v) ? ' checked' : ''}><span translate="no">${esc(n)}<small class="paid">${t}</small></span></label>`).join('')}</div>
    <p class="hint">${T('De prognose telt de gekozen rekeningen en beleggingen op.')}</p>
    <button class="btn" data-act="info-prognose">${T('Hoe wordt dit berekend?')}</button>`, { kind: 'progopts' });
}
/* ── Alle transacties van één rekening of belegging, met zoeken, filteren en sorteren ── */
function accTxEntries(acc, y) {
  const ys = String(y), E = [], A = acc ? S.assets.find(a => a.id === acc) : null, beleg = A && isBeleg(A);
  const L = new Set(S.lines.filter(l => (l.type === 'sparen' || isInv(l)) && lineAcc(l) === acc).map(l => 'line:' + l.id));
  for (const t of S.tx) { const tg = txTarget(t); if (String(bY(t.date)) === ys && L.has(tg) && t.amt) E.push({ d: t.date, title: targetName(tg), sub: `${T(t.amt > 0 ? 'Storting' : 'Terug naar lopende rekening')} · ${t.desc || ''}`, amt: t.amt, act: `data-act="edit-tx" data-id="${t.id}"` }); }
  for (const x of S.moves) {
    if (String(bY(x.date)) !== ys) continue;
    const act = x.kind === 'koop' ? `data-act="edit-koop" data-id="${x.id}"` : x.kind === 'opname' && x.res ? `data-act="res-open" data-id="${x.id}"` : x.txId ? `data-act="edit-tx" data-id="${x.txId}"` : x.kind === 'uitgave' ? `data-act="edit-move" data-id="${x.id}"` : `data-act="del-move" data-id="${x.id}"`;
    const pot = x.sp ? ((S.savPots || []).find(q => q.id === x.sp) || {}).name : '';
    if (x.kind === 'koop') {
      if (beleg && x.asset === acc) E.push({ d: x.date, title: x.amt < 0 ? T('Verkocht') : T('Gekocht'), sub: x.note || '', amt: x.amt, act });
      else if (acc === '' && x.src !== 'lopend') E.push({ d: x.date, title: `${x.amt < 0 ? T('Verkocht') : T('Gekocht')}: ${accLabel(x.asset)}`, sub: x.note || '', amt: -x.amt, act });
      continue;
    }
    if ((x.acc || '') !== acc || beleg) continue;
    if (x.kind === 'kas') { if (acc === '') E.push({ d: x.date, title: x.saldo != null ? T('Saldo ingevoerd') : T('Kasverschil'), sub: x.saldo != null ? eur2(x.saldo) : '', amt: x.amt, act, info: x.saldo != null }); continue; }
    if (x.kind === 'herv') { E.push({ d: x.date, title: T('Uit spaardoel') + ' ' + (pot || ''), sub: T('naar vrij spaargeld · {} · saldo blijft gelijk').replace('{}', eur2(x.amt)), amt: 0, info: true, act }); continue; }
    if (x.kind === 'opname') { E.push({ d: x.date, title: T('Opname naar lopende rekening'), sub: x.note || '', amt: -x.amt, act }); continue; }
    if (x.kind === 'spaaruit') { E.push({ d: x.date, title: x.tg ? targetName(x.tg) : x.note || T('Uitgave'), sub: [x.note, pot].filter(Boolean).join(' · '), amt: -x.amt, act }); continue; }
    if (x.kind === 'uitgave') { const p = S.pots.find(c => c.id === x.pot); if (!x.acc && (!p || p.acct !== 'spaar')) continue;
      E.push({ d: x.date, title: p ? p.name : T('Uitgave'), sub: [x.note, pot].filter(Boolean).join(' · '), amt: -x.amt, act }); }
  }
  if (A) for (const v of A.vals || []) if (String(bY(v.date)) === ys) E.push({ d: v.date, title: T(beleg ? 'Waarde ingevoerd' : 'Saldo ingevoerd'), sub: eur2(v.amt), amt: 0, info: true, act: `data-act="edit-asset" data-id="${A.id}"` });
  return E;
}
function sheetAccTx(acc) {
  const st = ui.atx && ui.atx.acc === acc ? ui.atx : (ui.atx = { acc, f: 'all', so: 'new' }), y = S.settings.year;
  let E = accTxEntries(acc, y);
  if (st.f === 'in') E = E.filter(e => e.amt > 0.004); else if (st.f === 'out') E = E.filter(e => e.amt < -0.004);
  E.sort(st.so === 'old' ? (a, b) => a.d.localeCompare(b.d) : st.so === 'amt' ? (a, b) => Math.abs(b.amt) - Math.abs(a.amt) : (a, b) => b.d.localeCompare(a.d));
  const tin = sum(E.filter(e => !e.info && e.amt > 0).map(e => e.amt)), tout = -sum(E.filter(e => !e.info && e.amt < 0).map(e => e.amt));
  const SO = [['new', T('Nieuwste eerst')], ['old', T('Oudste eerst')], ['amt', T('Grootste bedrag')]];
  openSheet(`${accLabel(acc)} · ${y}`, `<div class="seg seg-sm">${[['all', T('Alles')], ['in', T('Erbij')], ['out', T('Eraf')]].map(([v, n]) => `<button data-act="atx-f" data-v="${v}" class="${st.f === v ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="sort-row"><button class="sort-btn" data-act="atx-sort"><span>${T('Sorteren')}</span><b>${(SO.find(x => x[0] === st.so) || SO[0])[1]}</b><i>▾</i></button></div>
    <div class="card"><div class="kv"><span>${T('Erbij')}</span><b class="pos">+${eur2(tin)}</b></div><div class="kv"><span>${T('Eraf')}</span><b class="neg">−${eur2(tout)}</b></div></div>
    <h2 class="h-srch"><span>${T('Transacties')} (${E.length})</span>${E.length ? srchBtn('atx-list') : ''}</h2>
    <div class="card tight" id="atx-list">${E.length ? E.map(e => `<div class="mv" ${e.act}><span class="dot ${e.info ? 'k' : e.amt > 0 ? 'u' : 'o'}">${e.info ? '=' : e.amt > 0 ? '↓' : '↑'}</span><span class="t"><b>${esc(e.title)}</b><span>${dLong(fromIso(e.d))}${e.sub ? ' · ' + esc(e.sub) : ''}</span></span><span class="a">${e.info ? '' : (e.amt > 0 ? '+' : '−') + eur2(Math.abs(e.amt))}</span></div>`).join('') : `<div class="empty">${T('Nog geen transacties')}</div>`}</div>`, { kind: 'acctx' });
}
const accTxBtn = acc => `<button class="btn" data-act="acc-tx" data-acc="${acc}" style="margin:4px 0 14px">${T('Toon transacties')}</button>`;
function savInfo(m, acc, mid = '') {
  let c, name, now, dep, rente, ret, plan = 0, col = chartCol('spaar');
  if (acc === '') {
    const n = Math.min(Math.max(m.cur, -1), 11); dep = 0; for (let k = 0; k <= n; k++) dep += (m.pa.sparenNow || m.pa.sparen)[k] - m.pa.ext[k];
    plan = sum(m.pl.sparen) - sum(m.pl.ext || z12());
    var expTot = sum(m.pa.sparen.map((v, k) => k === Math.max(m.cur, 0) && m.pa.sparenNow && k <= 11 ? Math.max(v, m.pa.sparenNow[k]) : v)) - sum(m.pa.ext);   // werkelijk tot nu + gepland voor de rest
    c = { base: m.basePath, path: m.fcPath, now: m.savingsNow, end: m.fcPath[12] }; name = mainAcc(); now = m.savingsNow; rente = m.renteA || 0; ret = +S.settings.interest || 0;
  } else {
    const A = m.assets.find(x => x.id === acc); if (!A) return '';
    c = { base: A.base, path: A.path, now: A.now, end: A.end }; name = A.name; now = A.now; dep = A.inlegNow; plan = A.inleg; rente = A.now - A.start - A.inlegNow; ret = A.ret;
  }
  const diff = acc === '' ? now - atX(c.base, nowXof(m)) : now - ((m.assets.find(x => x.id === acc) || {}).expNow ?? now);
  return `<div class="card"><div class="lbl" translate="no">${esc(name)}</div><div class="big" style="margin:6px 0 4px">${eur(now)}</div>
    <div class="divider" style="margin:12px 0 4px"></div>
    <div class="kv"><span>${T('Gepland in te leggen')} ${m.y}</span><b>${eur(plan)}</b></div>
    <div class="kv sub-kv"><span>${T('Gestort')} ${m.y}</span><span>${eur(dep)}</span></div>
    ${(acc === '' ? expTot : plan) - dep > 0.5 ? `<div class="kv sub-kv"><span>${T('Nog in te leggen')}</span><span>${eur((acc === '' ? expTot : plan) - dep)}</span></div>` : ''}
    <div class="kv"><span>${acc === '' ? T('Rente') : T('Rente en overig')} ${m.y}</span><span>${pm2(rente)}</span></div>
    ${m.cur >= 0 ? `<div class="kv"><span>${T('Ten opzichte van prognose begin jaar')}<small class="paid">${T('per')} ${dShort(m.T > fromIso(`${yE(m.y)}`) ? fromIso(`${yE(m.y)}`) : m.T)}</small></span><b class="${diff < -0.5 ? 'neg' : 'pos'}">${pm2(diff)}</b></div>` : ''}
    <div class="kv"><span>${T('Prognose eind')} ${m.y}</span><b>${eur(c.end)}</b></div>
    <div class="sub" style="margin-top:2px">${T('rente')} ${String(ret).replace('.', DEC)}% ${T('per jaar')}</div></div>
    ${chartCard(m, c, col, `${T('Saldo')} ${m.y}`, `${eur(c.end)} ${T('verwacht')}`)}${mid}${accTxBtn(acc)}`;
}
// spaarpot: hoe ver ben je, vulling door het jaar
function potInfo(m, pot) {
  const acc = pot.acc || '', l = pot.line && S.lines.find(x => x.id === pot.line);
  const now = acc ? extPotAmt(m, pot) : ((potsNow(m).find(p => p.id === pot.id) || {}).amt || 0), doel = +pot.doel || 0;
  let h = `<div class="card"><div class="lbl" translate="no">${T('Spaarpot')} · ${esc(pot.name)}</div><div class="big" style="margin:6px 0 4px">${eur(now)}</div>` +
    (doel ? `${bar(Math.max(0, now), doel, doel)}<div class="sub" style="margin-top:6px">${Math.round(Math.max(0, now) / doel * 100)}% ${T('van')} ${eur(doel)} · ${now >= doel ? T('doel bereikt') : `${T('nog')} ${eur(doel - now)}`}</div>` : '') +
    `<div class="sub" style="margin-top:6px" translate="no">${T('op')} ${esc(accLabel(acc))}</div>`;
  if (!l) return h + `</div>`;
  const plan = k => l.rest ? m.pl.restM[k] : +l.m[k] || 0, base = [0], path = [0];
  for (let k = 0; k < 12; k++) { base.push(base[k] + plan(k)); path.push(path[k] + lineAmt(m, l, k)); }
  const off = now - atX(path, nowXof(m)); for (let k = 0; k <= 12; k++) if (k > nowXof(m)) path[k] += off;   // opnames uit de pot
  const end = path[12], left = doel ? doel - end : 0;
  h += `<div class="divider" style="margin:12px 0 4px"></div><div class="kv"><span>${T('Per maand')}</span><span>${eur(plan(Math.min(Math.max(m.cur, 0), 11)))}</span></div>
    <div class="kv"><span>${T('Verwacht eind')} ${m.y}</span><b>${eur(end)}</b></div>` +
    (doel ? `<div class="kv"><span>${left > 0.5 ? T('Doel nog niet gehaald') : T('Doel gehaald')}</span><span>${left > 0.5 ? `${T('nog')} ${eur(left)}` : '✓'}</span></div>` : '') + `</div>`;
  return h + chartCard(m, { base, path, now, end }, POT_COLORS[2], `${T('Vulling')} ${m.y}`, `${eur(end)} ${T('verwacht')}`);
}
function accInfo(m, acc, mid = '') { const A = acc ? m.assets.find(x => x.id === acc) : null; return A && A.beleg ? invInfo(m, A) + mid : savInfo(m, acc, mid); }
function accCard(m, l) {
  const acc = lineAcc(l), pot = (S.savPots || []).find(p => !p.sys && p.line === l.id);
  const open = `<button class="btn" style="margin:-4px 0 14px" ${acc ? `data-act="edit-asset" data-id="${acc}"` : 'data-act="sheet-accounts"'}>${T(acc && (S.assets.find(a => a.id === acc) || {}).type !== 'rek' ? 'Belegging openen' : 'Rekening openen')}</button>`;
  return (pot ? potInfo(m, pot) : accInfo(m, acc)) + open;
}
/* uitgaven aan een budget in een eerder jaar tussen twee datums (zelfde budget-id, of hetzelfde budget op naam) */
function histSpend(id, name, yy, from, to) {
  const nm = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''), bd = (S.budgets || {})[yy], ids = new Set([id]);
  if (bd) for (const d of [...(bd.dyme || []), ...(bd.pots || [])]) if (nm(d.name) === nm(name)) ids.add(d.id);
  let v = 0, n = 0;
  for (const t of S.tx) if (t.date >= from && t.date <= to && (t.vv || !String(txTarget(t)).startsWith('pot:')) && ids.has(fcT(t))) { v += t.amt; n++; }
  for (const mv of S.moves) if (mv.pot && ids.has(mv.pot) && mv.date >= from && mv.date <= to && !vvTx(mv.txId)) { v += mv.amt; n++; }
  return n ? r2(v) : null;
}
/* kleine kaart in een budget: verwacht totaal dit jaar (uitgegeven + wat er nog komt) tegen het budget, en ontwikkelingen.
   Wat er nog komt: je tempo per dag dit jaar, samen met wat je in dezelfde periode van vorige jaren uitgaf (vorig jaar telt het zwaarst). */
function budInsight(m, kind, id, b, per, spent, doel) {
  const P = m.P, y = m.y, td = m.inYear ? m.T : m.cur > 11 ? P[11].end : P[0].start, k0 = per.findIndex(v => v);
  if (k0 < 0) return '';
  const start = P[k0].start, days = Math.max(1, dayDiff(start, td) + 1), perDay = Math.max(0, spent) / days;
  const remDays = m.cur > 11 ? 0 : Math.max(0, dayDiff(td, P[11].end));
  const sh = (d, n) => { const x = new Date(d); x.setFullYear(x.getFullYear() - n); return iso(x); };
  // vorige jaren: rest van het jaar en dezelfde periode tot nu
  const H = []; for (let n = 1; n <= 3; n++) { const rest = histSpend(id, b.name, y - n, sh(D(td.getFullYear(), td.getMonth(), td.getDate() + 1), n), sh(P[11].end, n));
    const ytd = histSpend(id, b.name, y - n, sh(start, n), sh(td, n)), full = histSpend(id, b.name, y - n, sh(P[0].start, n), sh(P[11].end, n));
    if (full != null) H.push({ n, rest: Math.max(0, rest || 0), ytd, full, w: n === 1 ? 3 : n === 2 ? 1.5 : 1 }); }
  const wsum = sum(H.map(h => h.w)), histRem = H.length ? sum(H.map(h => h.w * h.rest)) / wsum : null;
  const paceRem = perDay * remDays, wH = H.length ? 0.6 : 0;
  const rem = remDays ? r2(wH * (histRem || 0) + (1 - wH) * paceRem) : 0;
  const how = H.length ? T('je tempo per dag en {}').replace('{}', H.length > 1 ? `${y - H.length}–${y - 1}` : `${y - 1}`) : T('je tempo per dag');
  const tot = spent + rem, diff = doel - tot, mx = Math.max(doel, tot, 1);
  // ontwikkelingen en vergelijkingen
  const pc = (a, c) => c > 0 ? Math.round((a - c) / c * 100) : null;
  const chip = (lbl, p, sub) => p == null ? '' : `<div><b class="${p > 0 ? 'neg' : p < 0 ? 'pos' : ''}">${p > 0 ? '▲' : p < 0 ? '▼' : '='} ${Math.abs(p)}%</b><span>${lbl}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const p1 = H[0];
  const lastK = Math.min(Math.max(m.cur, 0), 12) - 1, l3 = lastK >= k0 + 5 ? sum(per.slice(lastK - 2, lastK + 1)) : null, p3 = l3 != null ? sum(per.slice(lastK - 5, lastK - 2)) : null;
  const stats = [
    p1 && p1.ytd != null ? chip(T('t.o.v. {} tot nu').replace('{}', y - 1), pc(spent, p1.ytd), `${eur(spent)} vs ${eur(p1.ytd)}`) : '',
    p1 ? chip(T('jaar t.o.v. {}').replace('{}', y - 1), pc(tot, p1.full), `${eur(tot)} vs ${eur(p1.full)}`) : '',
    (() => { const q = Math.floor((lastK + 1) / 3) - 1; if (q < 1 || q * 3 - 3 < k0) return ''; const a = sum(per.slice(q * 3, q * 3 + 3)), c = sum(per.slice(q * 3 - 3, q * 3));   // laatste afgeronde kwartaal tegen het vorige
      return chip(T('Kwartaal {}').replace('{}', q + 1), pc(a, c), `${eur(a)} vs ${eur(c)}`); })(),
    lastK >= k0 + 1 ? chip(T('{} t.o.v. {}').replace('{}', MON[lastK]).replace('{}', MON[lastK - 1]), pc(per[lastK], per[lastK - 1]), `${eur(per[lastK])} vs ${eur(per[lastK - 1])}`) : ''
  ].filter(Boolean);
  return `<div class="card ins">
    <div class="row"><span class="lbl">${remDays ? T('Verwacht totaal {}').replace('{}', y) : T('Totaal {}').replace('{}', y)}</span><b>${eur(tot)}</b></div>
    <div class="ins-bar"><i class="s" style="width:${(Math.max(0, spent) / mx * 100).toFixed(1)}%"></i><i class="e" style="width:${(rem / mx * 100).toFixed(1)}%"></i>${doel ? `<em style="left:${(doel / mx * 100).toFixed(1)}%"></em>` : ''}</div>
    <div class="ins-leg"><span><i class="s"></i>${T('uitgegeven')} ${eur(spent)}</span>${remDays ? `<span><i class="e"></i>${T('nog verwacht')} ${eur(rem)}</span>` : ''}</div>
    ${(() => { if (!smartOn(y) || remDays === 0) return ''; const rec = smartToDate(m, id, doel); if (rec == null) return '';
      const pct = rec > 0 ? Math.round((spent - rec) / rec * 100) : 0;
      return `<div class="ins-smart"><i style="left:${(rec / mx * 100).toFixed(1)}%"></i></div><div class="ins-smart-t">${T('Aangeraden uitgaven')}: ${eur(rec)} · <span class="${pct > 0 ? 'neg' : 'pos'}">${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}% ${T('op schema')}</span></div>`; })()}
    ${doel ? `<div class="ins-res ${diff >= 0 ? 'pos' : 'neg'}">${diff >= 0 ? T('{} onder budget').replace('{}', eur(diff)) : T('{} boven budget').replace('{}', eur(-diff))}</div>` : ''}
    ${stats.length ? `<div class="ins-stats${stats.length === 4 ? ' four' : ''}">${stats.join('')}</div>` : ''}
  </div>`;
}
/* ───────────── budgetten voor volgend jaar maken ─────────────
   Stap 1: elk budget met budget, uitgegeven en verwacht dit jaar. Basis kiezen (verwacht of budget) en per budget met − / + in stappen van 1% bijsturen.
   Stap 2: limieten gelijk aan het budget of zelf instellen. Opslaan zet alles in het budget van volgend jaar en gaat daarheen. */
// vervangposten terugzetten naar hun oorspronkelijke budget (alleen voor voorspellingen)
function vvAdj(per, id, m) {
  for (const t of S.tx) { if (!t.vv || (t.vv !== id && tgId(txTarget(t)) !== id)) continue; const k = txK(t, m.P, m.y); if (k < 0 || k > 11) continue;
    if (t.vv === id) per[k] += t.amt; if (tgId(txTarget(t)) === id) per[k] -= t.amt; }
  return per;
}
function budExpect(m, kind, id, b) {
  const all = detailItems(kind, id, b, m.P, m.y), per = z12(); for (const t of all) if (t.k >= 0 && t.k < 12) per[t.k] += t.amt;
  vvAdj(per, id, m);
  const spent = r2(sum(per)), P = m.P, td = m.inYear ? m.T : m.cur > 11 ? P[11].end : P[0].start, k0 = per.findIndex(v => v);
  if (k0 < 0 || m.cur > 11) return { spent, exp: spent };
  const days = Math.max(1, dayDiff(P[k0].start, td) + 1), remDays = Math.max(0, dayDiff(td, P[11].end)), perDay = Math.max(0, spent) / days;
  const sh = (d, n) => { const x = new Date(d); x.setFullYear(x.getFullYear() - n); return iso(x); };
  const H = []; for (let n = 1; n <= 3; n++) { const full = histSpend(id, b.name, m.y - n, sh(P[0].start, n), sh(P[11].end, n)); if (full == null) continue;
    H.push({ rest: Math.max(0, histSpend(id, b.name, m.y - n, sh(D(td.getFullYear(), td.getMonth(), td.getDate() + 1), n), sh(P[11].end, n)) || 0), w: n === 1 ? 3 : n === 2 ? 1.5 : 1 }); }
  const histRem = H.length ? sum(H.map(h => h.w * h.rest)) / sum(H.map(h => h.w)) : 0, wH = H.length ? 0.6 : 0;
  return { spent, exp: r2(spent + wH * histRem + (1 - wH) * perDay * remDays) };
}
function nyRows() {
  const m = model(), st = ui.ny;
  if (!st.rows) st.rows = [...S.dyme.map(d => ({ id: d.id, kind: 'dyme', name: d.name, bud: r2(sum(d.doel)), grens: r2(sum(d.grens)), ...budExpect(m, 'dyme', d.id, d) })),
    ...vrijPots().map(p => ({ id: p.id, kind: 'pot', name: p.name, bud: +p.doel || 0, grens: +p.grens || +p.doel || 0, ...budExpect(m, 'pot', p.id, p) }))];
  return [...st.rows, ...st.add];
}
const nyBase = r => r.isNew ? r.base : ui.ny.base === 'act' ? r.exp : r.bud;
const nyNew = r => Math.round(nyBase(r) * (1 + (ui.ny.pct[r.id] || 0) / 100));
// limiet = budget + een percentage (standaard 15%)
const nyLimP = r => { const L = ui.ny.limp || (ui.ny.limp = {}); if (L[r.id] == null) L[r.id] = 15; return L[r.id]; };
// limiet: in %-stand budget + %, in €-stand een eigen bedrag; 0% (of leeg) = geen limiet
const nyLim = r => { const st = ui.ny; if (st.limMode === 'eur') { const v = (st.lime || {})[r.id]; return v != null ? v : nyLimP(r) > 0 ? Math.round(nyNew(r) * (1 + nyLimP(r) / 100)) : 0; }
  return nyLimP(r) > 0 ? Math.round(nyNew(r) * (1 + nyLimP(r) / 100)) : 0; };
const nyLimRow = r => { const lv = nyLim(r), eurM = ui.ny.limMode === 'eur';
  return `<div class="ny-row" id="nyl-${r.id}"><div class="ny-l"><b translate="no">${esc(r.name)}</b><small>${T('doel')} ${eur(nyNew(r))}</small></div>
  <div class="ny-r">${eurM ? `<input class="ny-li" data-id="${r.id}" inputmode="decimal" value="${lv || ''}" placeholder="${T('geen')}">` : `<b class="ny-v">${lv ? eur(lv) : `<span class="muted">${T('geen limiet')}</span>`}</b>
    <div class="ny-ctl"><button data-act="ny-limp" data-id="${r.id}" data-d="-5">−</button><span>+${nyLimP(r)}%</span><button data-act="ny-limp" data-id="${r.id}" data-d="5">+</button></div>`}</div></div>`; };
function nyRowHtml(r) {
  const p = ui.ny.pct[r.id] || 0;
  return `<div class="ny-row" id="ny-${r.id}"><div class="ny-l"><b translate="no">${esc(r.name)}</b>${r.kind === 'dyme' ? `<span class="tag">${T('maand')}</span>` : ''}
    <small>${r.isNew ? T('nieuw') + ' · ' : `${T('budget')} ${eur(r.bud)} · `}${eur(nyNew(r) / 12)} ${T('per maand')}</small></div>
    <div class="ny-r"><div class="ny-ctl"><button data-act="ny-pct" data-id="${r.id}" data-d="-1">−</button><span class="${p > 0 ? 'neg' : p < 0 ? 'pos' : ''}">${p > 0 ? '+' : ''}${p}%</span><button data-act="ny-pct" data-id="${r.id}" data-d="1">+</button></div><b class="ny-v">${eur(nyNew(r))}</b></div></div>`;
}
const m_exp = r => `${T('verwacht')} ${eur(r.exp)}`;
function sheetNewYear(step = 1) {
  const y = S.settings.year, ny = y + 1, st = ui.ny, R = nyRows();
  const tot = sum(R.map(nyNew)), totB = sum(R.filter(r => !r.isNew).map(nyBase));   // nieuwe budgetten bestonden dit jaar niet
  if (step === 1) openSheet(T('Budgetten {} maken').replace('{}', ny), `
    <p class="hint">${T('Je budgetten van {y} met wat je dit jaar naar verwachting uitgeeft. Kies de basis en stuur per budget bij met − en +.').replace('{y}', y)}</p>
    <div class="seg"><button data-act="ny-base" data-v="act" class="${st.base === 'act' ? 'on' : ''}">${T('Verwacht')}</button><button data-act="ny-base" data-v="bud" class="${st.base === 'bud' ? 'on' : ''}">${T('Budgetten')}</button></div>
    <div class="card tight" id="ny-list">${R.map(nyRowHtml).join('')}</div>
    <button class="btn" data-act="ny-addpop">+ ${T('Budget toevoegen')}</button>
    <div class="ny-foot"><div class="card ny-sum"><div class="row"><span class="lbl">${T('Totaal {}').replace('{}', ny)}</span><b id="ny-tot">${eur(tot)}</b></div><div id="ny-diff">${nyDiff(tot, totB, y)}</div></div>
    <button class="btn primary" data-act="ny-step" data-s="2">${T('Volgende')}</button></div>`, { kind: 'ny1' });
  else openSheet(T('Limieten {}').replace('{}', ny), `
    <p class="intro">${T('De limiet is je doel plus wat ruimte. Kom je er na een import boven, dan kies je: het deel erboven op een ander budget boeken (vervangpost) of registreren als overschrijding. 0% betekent geen limiet.')}</p>
    <div class="card tight nyl-card"><div class="nyl-head"><span class="lbl">${T('Limiet')}</span><button class="lim-mode" data-act="ny-limmode" aria-label="€ / %">${st.limMode === 'eur' ? '€' : '%'}</button></div><div id="nyl-list">${R.map(nyLimRow).join('')}</div></div>
    <div class="ny-foot"><button class="btn primary" data-act="ny-save">${T('Budgetten {} opslaan').replace('{}', ny)}</button>
    <button class="btn" data-act="ny-step" data-s="1">${T('Terug')}</button></div>`, { kind: 'ny2' });
}
function nyLimRead() { const st = ui.ny; if (st.limMode !== 'eur') return; st.lime = st.lime || {}; for (const i of $$('.ny-li')) { const v = i.value.trim() ? parseNum(i.value) : 0; st.lime[i.dataset.id] = v > 0 ? Math.round(v) : 0; } }
function nyDiff(tot, base, y) {
  const d = tot - base, p = base > 0 ? Math.round(d / base * 100) : 0;
  return `<span class="${d > 0.5 ? 'neg' : d < -0.5 ? 'pos' : ''}">${d > 0.5 ? '▲' : d < -0.5 ? '▼' : '='} ${Math.abs(p)}% · ${eur(Math.abs(d))} ${d > 0.5 ? T('meer dan {}') : d < -0.5 ? T('minder dan {}') : T('gelijk aan {}')}</span>`.replace('{}', y);
}
// kleine vraag- of invulkaart die van onder over het scherm komt
function pop(html) { const o = document.createElement('div'); o.id = 'pop-ov'; o.className = 'pop-ov'; o.dataset.act = 'pop-close';
  o.innerHTML = `<div class="pop-card">${html}</div>`; trDom(o); fmtAmts(o); const old = $('#pop-ov'); if (old) old.remove(); $('#sheet-root').appendChild(o); }
const popClose = () => { const o = $('#pop-ov'); if (o) o.remove(); };
const nyDraftSave = () => { const d = { ...ui.ny }; delete d.rows; S.nyDraft = { ...d, y: S.settings.year }; save(); };
function nyApply() {
  const y = S.settings.year, ny = y + 1, R = nyRows(), nm = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const w1 = x => String(x || '').toLowerCase().split(/[^a-zà-ÿ0-9]+/).find(w => w.length >= 4) || '';   // 'Kleding' ~ 'Kleding en accessoires'
  const sim = (a, b) => { const A = nm(a), B = nm(b); return !!A && !!B && (A.includes(B) || B.includes(A) || (w1(a) && w1(a) === w1(b))); };
  S.budgets = S.budgets || {};
  const tb = S.budgets[ny] || (S.budgets[ny] = { ...clone({ lines: S.lines, dyme: S.dyme, pots: S.pots }), extraInc: [], extraUit: [] });
  for (const r of R) {
    const lim = nyLim(r), v = nyNew(r), g = lim > 0 ? Math.max(v, lim) : v, noLim = !(lim > 0);
    if (r.kind === 'dyme') {
      const src = S.dyme.find(x => x.id === r.id); let d = tb.dyme.find(x => x.id === r.id) || tb.dyme.find(x => nm(x.name) === nm(r.name)) || tb.dyme.find(x => sim(x.name, r.name));
      if (!d) { d = src ? clone(src) : { id: uid(), name: r.name, cats: [] }; tb.dyme.push(d); }
      const pat = src && sum(src.doel) > 0 ? src.doel.map(x => (+x || 0) / sum(src.doel)) : Array(12).fill(1 / 12);   // je eigen verdeling over de maanden blijft
      d.doel = pat.map(x => r2(v * x)); d.grens = pat.map(x => r2(g * x)); if (noLim) d.noLim = true; else delete d.noLim;
    } else {
      const src = S.pots.find(x => x.id === r.id); let p = tb.pots.find(x => x.id === r.id) || tb.pots.find(x => nm(x.name) === nm(r.name)) || tb.pots.find(x => sim(x.name, r.name));
      if (!p) { p = src ? clone(src) : { id: uid(), name: r.name, acct: 'lopend', vrij: true }; tb.pots.push(p); }
      p.doel = v; p.grens = g; if (noLim) p.noLim = true; else delete p.noLim;
    }
  }
  switchYear(ny);
}
/* staande staven per maand met doel-streepje en een trendlijn: het gemiddelde van vorige jaren in dezelfde maand
   (vorig jaar telt zwaarder). Zonder vorige jaren: je gemiddelde per maand dit jaar. Tik op een staaf voor die maand. */
function monthBars(m, kind, id, b, per, doelK, grensK, inc) {
  const P = m.P, y = m.y, sh = (d, n) => { const x = new Date(d); x.setFullYear(x.getFullYear() - n); return iso(x); };
  // trendlijn: per maand het gewogen gemiddelde van alle vorige jaren met gegevens in die maand (vorig jaar telt het zwaarst)
  const hist = z12(), hw = z12(), yrs = new Set(), td = today();
  for (let n = 1; n <= 10; n++) {
    for (let q = 0; q < 12; q++) { const a = sh(P[q].start, n), e = sh(P[q].end, n); if (fromIso(e) >= td || !S.tx.some(t => t.date >= a && t.date <= e)) continue;   // alleen maanden waar je toen al gegevens had
      const w = 3 / n; hist[q] += w * Math.max(0, histSpend(id, b.name, y - n, a, e) || 0); hw[q] += w; yrs.add(y - n); } }
  const years = yrs.size, ys = [...yrs].sort();
  const trend = years ? hist.map((v, q) => hw[q] ? v / hw[q] : null) : null;
  const mx = Math.max(1, ...per, ...P.map((_, q) => doelK(q)), ...(trend || []).filter(v => v != null)) * 1.1;
  const W = 340, H = 150, top = 8, bh = H - top - 18, cw = W / 12, bw = cw * 0.56, Y = v => top + bh - Math.max(0, v) / mx * bh;
  let g = '';
  for (let q = 0; q < 12; q++) {
    const v = per[q], d = doelK(q), x = q * cw + (cw - bw) / 2, st = d && !inc ? status(v, d, grensK(q)) : 'ok', fut = q > m.cur;
    g += `<g data-act="detail-scope" data-k="${q}" class="mb${fut ? ' fut' : ''}"><rect x="${q * cw}" y="0" width="${cw}" height="${H}" fill="transparent"/>` +
      (v > 0 ? `<rect class="mb-${st}" x="${x.toFixed(1)}" y="${Y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(top + bh - Y(v)).toFixed(1)}" rx="3"/>` : '') +
      (d ? `<line class="mb-doel" x1="${(x - 2).toFixed(1)}" x2="${(x + bw + 2).toFixed(1)}" y1="${Y(d).toFixed(1)}" y2="${Y(d).toFixed(1)}"/>` : '') +
      `<text x="${(q * cw + cw / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle">${MON[q].slice(0, 1)}</text></g>`;
  }
  if (trend) { let d = '', on = false; trend.forEach((v, q) => { if (v == null) { on = false; return; } d += `${on ? 'L' : 'M'}${(q * cw + cw / 2).toFixed(1)},${Y(v).toFixed(1)}`; on = true; });
    if (d) g += `<path class="mb-trend" d="${d}"/>`; }
  return `<div class="card"><svg class="mbars" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${g}</svg>
    <div class="legend"><span><i class="l-act"></i>${inc ? T('ontvangen') : T('uitgegeven')}</span>${P.some((_, q) => doelK(q) > 0) ? `<span><i class="l-doel"></i>${T('doel')}</span>` : ''}${trend ? `<span><i class="l-trend"></i>${T('trend')}</span>` : ''}</div></div>`;
}
// een deel van een transactie naar een ander budget (bijv. boven de limiet): de transactie wordt gesplitst
function txPartTo(t, part, target, extra = {}) {
  const old = t.gid ? S.tx.filter(x => x.gid === t.gid) : [t], base = old.find(x => x.id === (t.gid || t.id)) || old[0];
  const gt = t.gid ? base.gt : base.amt, sign = Math.sign(gt) || 1, pk = base.pk || bankDupKey({ ...base, amt: gt });
  part = Math.min(part, Math.abs(t.amt)); if (!(part > 0.004)) return 0;
  const gid = base.id, nx = { ...t, id: uid(), amt: r2(sign * part), bud: target, ...extra };
  for (const f of ['dn', 'dsh', 'dme', 'kLinked', 'ext', 'lg']) delete nx[f];
  t.amt = r2(t.amt - sign * part);
  S.moves = S.moves.filter(m => !old.some(o => o.id === m.txId));
  if (!t.gid) Object.assign(t, { gid, pi: 0, gt, pk });
  Object.assign(nx, { gid, pi: old.length, gt, pk }); S.tx.push(nx);
  for (const x of S.tx.filter(x => x.gid === gid)) txMove(x);
  return part;
}
/* ───────────── limieten na import ─────────────
   Brengt een nieuwe uitgave een budget boven zijn limiet, dan vraagt de app (van onder) wat er met het deel erboven gebeurt:
   een vervangpost op een ander budget, of een overschrijding (uitgave zonder budget, apart en in rood). */
const budLimit = (kind, id, k) => { if (kind === 'dyme') { const d = S.dyme.find(x => x.id === id); return d ? (d.noLim ? Infinity : +d.grens[k] || +d.doel[k] || 0) : 0; } const p = S.pots.find(x => x.id === id); return p ? (p.noLim ? Infinity : +p.grens || +p.doel || 0) : 0; };
const budActual = (m, kind, id, k) => kind === 'dyme' ? sum(S.tx.filter(t => txTarget(t) === id && txK(t, m.P, m.y) === k).map(t => t.amt)) : (m.potSpent[id] || 0);
function limitCheck(ids) {
  const m = model(), G = new Map();
  for (const t of S.tx) { if (!ids.has(t.id) || !(t.amt > 0) || t.vv) continue; const g = tgId(txTarget(t)), d = S.dyme.find(x => x.id === g), p = !d && S.pots.find(x => x.id === g && x.vrij); if (!d && !p) continue;
    const k = txK(t, m.P, m.y); if (k < 0 || k > 11) continue; const key = d ? `${g}|${k}` : g;
    if (!G.has(key)) G.set(key, { kind: d ? 'dyme' : 'pot', id: g, k: d ? k : null, kk: k, name: (d || p).name, tids: [] }); G.get(key).tids.push(t.id); }
  ui.lq = [];
  for (const it of G.values()) { const over = r2(Math.min(budActual(m, it.kind, it.id, it.k) - budLimit(it.kind, it.id, it.k), sum(it.tids.map(i => S.tx.find(t => t.id === i).amt)))); if (over > 0.5) ui.lq.push({ ...it, over }); }
  limitNext();
}
function limitNext() {
  const it = (ui.lq || [])[0]; if (!it) return popClose();
  const m = model(), room = (kind, id) => r2(budLimit(kind, id, kind === 'dyme' ? it.kk : null) - budActual(m, kind, id, kind === 'dyme' ? it.kk : null));
  const opts = [...S.dyme.filter(d => d.id !== it.id).map(d => ['dyme', d]), ...vrijPots().filter(p => p.id !== it.id).map(p => ['pot', p])].map(([kd, b]) => [kd === 'pot' ? 'pot:' + b.id : b.id, b.name, room(kd, b.id)]).sort((a, b) => b[2] - a[2]);
  const names = it.tids.map(i => S.tx.find(t => t.id === i)).filter(Boolean).map(t => esc(t.desc || t.cat)).slice(0, 3).join(', ');
  pop(`<div class="pop-t"><span translate="no">${esc(it.name)}</span>: ${T('{} boven je limiet').replace('{}', eur2(it.over))}</div><p class="hint" translate="no">${names}</p>
    <label class="fld"><span>${T('Alternatief budget')}</span><select id="lq-to">${opts.map(([v, n, r]) => `<option value="${v}">${esc(n)} · ${r > 0 ? T('nog {}').replace('{}', eur(r)) : T('vol')}</option>`).join('')}</select></label>
    <button class="btn primary" data-act="lq-vv">${T('Vervangpost aanmaken')}</button>
    <button class="btn danger" data-act="lq-ovr">${T('Overschrijding registreren')}</button>
    <button class="btn" data-act="lq-skip">${T('Later beslissen')}</button>${ui.lq.length > 1 ? `<p class="hint" style="text-align:center">${T('Nog {} budgetten boven de limiet').replace('{}', ui.lq.length - 1)}</p>` : ''}`);
}
function lqApply(target, extra) {
  const it = ui.lq.shift(); let left = it.over;
  const L = it.tids.map(i => S.tx.find(t => t.id === i)).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));   // de nieuwste eerst
  for (const t of L) { if (left < 0.005) break; left -= txPartTo(t, Math.min(left, t.amt), target, { vv: it.id, ...extra }); }
  save(); render(); limitNext();
}
function sheetOverig() {
  const m = model(), L = S.tx.filter(t => txTarget(t) === '__uit' && !t.ovr && (() => { const x = txK(t, m.P, m.y); return x >= 0 && x < 12; })()).sort((a, b) => b.date.localeCompare(a.date));
  openSheet(T('Overig'), `<div class="card"><div class="lbl">${T('Totaal {}').replace('{}', m.y)}</div><div class="big" style="margin:6px 0 0">${eur(sum(L.map(t => t.amt)))}</div></div>
    <div class="card tight">${L.map(t => `<div class="txr" data-act="edit-tx" data-id="${t.id}"><span class="t"><b translate="no">${esc(t.desc || t.cat)}</b><small>${dShort(fromIso(t.date))}${userNote(t) ? ` · <span translate="no">${esc(userNote(t))}</span>` : ''}</small></span><span class="a${t.amt < 0 ? ' pos' : ''}">${t.amt < 0 ? '+' + eur2(-t.amt) : eur2(t.amt)}</span><span class="chev">›</span></div>`).join('') || `<div class="empty">${T('Niets geboekt')}</div>`}</div>`, { kind: 'overig' });
}
function sheetOvr() {
  const m = model(), L = S.tx.filter(t => t.ovr && txTarget(t) === '__uit' && (() => { const x = txK(t, m.P, m.y); return x >= 0 && x < 12; })()).sort((a, b) => b.date.localeCompare(a.date));
  openSheet(T('Overschrijdingen'), `<p class="hint">${T('Uitgaven boven de limiet die je zonder budget hebt geregistreerd. Voor voorspellingen tellen ze bij hun eigen budget.')}</p>
    <div class="card tight">${L.map(t => `<div class="txr" data-act="edit-tx" data-id="${t.id}"><span class="t"><b translate="no">${esc(t.desc || t.cat)}</b><small>${dShort(fromIso(t.date))} · <span translate="no">${esc(targetName(t.vv))}</span></small></span><span class="a neg">−${eur2(t.amt)}</span><span class="chev">›</span></div>`).join('') || `<div class="empty">${T('Geen overschrijdingen')}</div>`}</div>`, { kind: 'ovr' });
}
function vvMove(kind, id, k, amt, target, extra = {}) {
  const m = model(), b = kind === 'dyme' ? S.dyme.find(d => d.id === id) : S.pots.find(p => p.id === id); if (!b) return 0;
  const L = detailItems(kind, id, b, m.P, m.y).filter(t => t.tid && (k == null || t.k === k) && t.amt > 0).sort((a, c) => c.date.localeCompare(a.date));   // laatste uitgaven eerst
  let left = amt;
  for (const it of L) { if (left < 0.005) break; const t = S.tx.find(x => x.id === it.tid); if (!t || t.vv) continue; left -= txPartTo(t, Math.min(left, t.amt), target, { vv: id, ...extra }); }
  return r2(amt - left);
}
function sheetBudgetDetail(kind, id, k = null) {
  const m = model(), P = m.P, y = m.y;
  const b = kind === 'dyme' ? S.dyme.find(d => d.id === id) : kind === 'line' ? S.lines.find(l => l.id === id) : S.pots.find(p => p.id === id); if (!b) return;
  ui.detail = { kind, id, k };
  const doelK = q => kind === 'dyme' ? (+b.doel[q] || 0) : kind === 'line' ? (b.rest ? m.pl.restM[q] : +b.m[q] || 0) : (+b.doel || 0) / 12;
  const grensK = q => kind === 'dyme' ? (+b.grens[q] || doelK(q)) : kind === 'pot' ? ((+b.grens || +b.doel || 0) / 12) : doelK(q);   // limiet
  const all = detailItems(kind, id, b, P, y), per = z12(); for (const t of all) per[t.k] += t.amt;
  const list = (k == null ? all : all.filter(t => t.k === k)).sort((a, c) => c.date.localeCompare(a.date));
  const inc = kind === 'line' && b.type === 'inkomen', verb = inc ? 'Ontvangen' : kind === 'line' ? 'Betaald' : 'Uitgegeven';
  const kk = k == null ? Math.min(Math.max(m.cur, 0), 11) : k;
  let h = `<div class="seg seg-sm"><button data-act="detail-scope" data-k="${kk}" class="${k != null ? 'on' : ''}">${MONF[kk]}</button><button data-act="detail-scope" data-k="" class="${k == null ? 'on' : ''}">Heel ${y}</button></div>`;
  if (kind === 'line' && (b.type === 'sparen' || isInv(b))) h += accCard(m, b);
  if (k == null) {
    const tot = sum(per), jaarDoel = sum(P.map((_, q) => doelK(q)));
    const last = Math.max(Math.min(m.cur, 11), ...per.map((v, q) => v ? q : -1));
    const used = Math.max(1, Math.min(last, Math.min(m.cur, 11)) + 1);
    const mx = Math.max(1, ...per, ...P.map((_, q) => doelK(q)));
    h += `<div class="card"><div class="lbl">${verb} ${y}</div><div class="big" style="margin:6px 0 4px">${eur(tot)}</div>
      ${jaarDoel && !inc && kind !== 'line' ? bar(Math.max(0, tot), jaarDoel, sum(P.map((_, q) => grensK(q)))) : ''}
      <div class="sub"${jaarDoel && !inc && kind !== 'line' ? ' style="margin-top:6px"' : ''}>${jaarDoel ? `van ${eur(jaarDoel)} ${kind === 'line' ? 'gepland' : 'doel'} · ` : ''}gemiddeld ${eur(tot / used)} per maand</div></div>`;
    if ((kind === 'dyme' || (kind === 'pot' && b.vrij)) && !inc) { const pf = vvAdj(per.slice(), id, m); h += budInsight(m, kind, id, b, pf, r2(sum(pf)), jaarDoel); }
    h += `<h2>Per maand</h2>` + (last < 0 ? `<div class="card tight"><div class="empty">Nog geen maanden in ${y}</div></div>` : monthBars(m, kind, id, b, per, doelK, grensK, inc));
  } else {
    const v = per[k], d = doelK(k), p = P[k];
    h += `<div class="card"><div class="lbl">${verb} · ${dShort(p.start)} – ${dShort(p.end)}</div><div class="big" style="margin:6px 0 4px">${eur(v)}</div>
      ${d ? `${bar(Math.max(0, v), d, grensK(k))}<div class="sub" style="margin-top:6px">${kind === 'line' ? 'gepland' : 'doel'} ${eur(d)} · ${inc ? (v >= d - 0.5 ? 'ontvangen' : `nog ${eur(d - v)} te ontvangen`) : leftTxt(v, d, grensK(k), b.noLim)[0]}</div>` : ''}</div>`;
  }
  // gekoppelde terugbetalingen direct onder de uitgave, iets ingesprongen met een link-icoon
  const keyOf = t => t.key ? t.key : t.tid ? 'tx:' + t.tid : t.mid ? 'mv:' + t.mid : null;
  const byKey = new Map(list.map(t => [keyOf(t), t])), kids = new Map();
  for (const t of list) { const lg = t.par || linkOf(keyOf(t)); if (lg && lg !== keyOf(t) && byKey.has(lg)) { if (!kids.has(lg)) kids.set(lg, []); kids.get(lg).push(t); } }
  const isKid = t => { const lg = t.par || linkOf(keyOf(t)); return lg && lg !== keyOf(t) && byKey.has(lg); };
  const bk = budKey(kind, id), gs = groupsOf(bk), gOf = t => grpFor(bk, keyOf(t), t.name);
  if (gs.length) {
    const tot = new Map(gs.map(g => [g.id, [0, 0]])); let none = [0, 0];
    for (const t of list) { const g = gOf(t), r = g ? tot.get(g) : none; r[0] += t.amt; r[1]++; }
    h += `<h2 class="h-srch"><span>Groepen</span><button class="link" data-act="grp-new">+ Groep</button></h2><div class="card tight">` +
      gs.map(g => { const [a, n] = tot.get(g.id); return `<button class="list-btn" data-act="grp-open" data-id="${g.id}"><span>${esc(g.name)}<small class="sub"> · ${n}</small></span><span class="r">${eur2(a)}</span></button>`; }).join('') +
      (none[1] ? `<div class="kv grp-none"><span>Zonder groep<small class="sub"> · ${none[1]}</small></span><span>${eur2(none[0])}</span></div>` : '') + `</div>`;
  }
  const gName = t => { const g = gOf(t); return g ? ` · <span class="grp-tag" translate="no">${esc(gs.find(x => x.id === g).name)}</span>` : ''; };
  const row = (t, cls = '') => `<div class="txr${cls}"${t.tid ? ` data-act="edit-tx" data-id="${t.tid}"` : t.mid ? ` data-act="edit-move" data-id="${t.mid}"` : ''}>${cls ? `<span class="lnk">${LINK_SVG}</span>` : ''}<span class="t"><b translate="no">${esc(t.name)}</b><span>${dShort(fromIso(t.date))}${t.sub && t.sub !== t.name ? ` · <span translate="no">${esc(t.sub)}</span>` : ''}${gName(t)}</span></span><span class="a ${t.amt < 0 ? 'pos' : ''}">${t.amt < 0 ? '+' + eur2(-t.amt) : eur2(t.amt)}</span><span class="chev">›</span></div>`;
  const rows = list.filter(t => !isKid(t)).map(t => { const ks = (kids.get(keyOf(t)) || []).sort((a, c) => (a.exp ? 1 : 0) - (c.exp ? 1 : 0) || a.date.localeCompare(c.date));
    return ks.length ? `<div class="lgrp">${row(t)}${ks.map(k => row(k, ' linked' + (k.exp ? ' exp' : ''))).join('')}<div class="lnet">netto ${eur2(t.amt + sum(ks.map(k => k.amt)))}</div></div>` : row(t); });
  // boven de limiet: het deel erboven zelf op een ander budget boeken (vervangpost)
  if (kind === 'dyme' || (kind === 'pot' && b.vrij)) {
    const over = b.noLim ? 0 : kind === 'dyme' ? (k != null ? per[k] - grensK(k) : 0) : (k == null ? sum(per) - (+b.grens || +b.doel || 0) : 0);
    if (over > 0.5) h += `<div class="card over-card"><div><b>${T('{} boven je limiet').replace('{}', eur2(over))}</b><span>${T('Boek dat deel op een ander budget.')}</span></div>
      <button class="btn small" data-act="vv-pick" data-kind="${kind}" data-id="${id}" data-k="${k == null ? '' : k}" data-amt="${r2(over)}">${T('Verplaatsen')}</button></div>`;
    const vv = list.map(t => [t, t.tid && S.tx.find(x => x.id === t.tid)]).filter(([, x]) => x && x.vv);
    if (vv.length) h += `<h2>${T('Vervangposten')}</h2><div class="card tight">` + vv.map(([t, x]) => `<div class="txr" data-act="edit-tx" data-id="${x.id}"><span class="t"><b translate="no">${esc(t.name)}</b><small>${dShort(fromIso(t.date))} · ${T('uit')} <span translate="no">${esc(targetName(x.vv))}</span></small></span><span class="a">+${eur2(t.amt)}</span><span class="chev">›</span></div>`).join('') + `</div>`;
  }
  h += `<h2 class="h-srch"><span>Transacties (${list.length})</span>${list.length ? srchBtn('bd-list') : ''}</h2><div class="card tight" id="bd-list">` + (list.length ? rows.join('')
    : `<div class="empty">${kind === 'pot' ? 'Nog geen uitgaven geboekt.' : 'Nog geen transacties — lees een bankexport in.'}</div>`) + `</div>`;
  if (kind === 'line' && b.type === 'sparen') h += `<button class="list-btn rest-toggle${b.rest ? ' on' : ''}" data-act="set-rest" data-id="${b.id}"><span>${T('Restbedrag gaat naar deze post')}<small class="paid">${b.rest ? T('Wat er elke maand overblijft, gaat hierheen') : T('Kan maar voor één post; een andere post verliest dan het label Rest')}</small></span><span class="sw${b.rest ? ' on' : ''}"><i></i></span></button>`;
  if (!gs.length && all.length) h += `<button class="btn" data-act="grp-new">Groep toevoegen</button>`;
  h += `<button class="btn" data-act="${kind === 'dyme' ? 'edit-dyme' : kind === 'line' ? 'edit-line' : 'edit-pot'}" data-id="${id}">${kind === 'line' ? 'Post aanpassen' : 'Budget aanpassen'}</button>`;
  openSheet(b.name, h, { kind: 'detail' });
}
// december: het aangepaste bedrag gaat naar dezelfde post in de budgetten van volgend jaar (als die al bestaan)
function driftNextLine(l) { const B = S.budgets && S.budgets[+S.settings.year + 1]; if (!B || !B.lines) return null; return B.lines.find(x => x.id === l.id) || B.lines.find(x => normTxt(x.name) === normTxt(l.name)) || null; }
const EYE_OFF_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/></svg>';
const DRIFT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
const LINK_SVG = '<svg class="ic-link" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4l-1.1 1.1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.1-1.1"/></svg>';
/* Uitgave en terugbetaling aan elkaar koppelen (binnen hetzelfde budget). Sleutel: 'tx:<id>' of 'mv:<id>'; de uitgave is de kop. */
function linkObj(key) { if (!key) return null; const [k, id] = [key.slice(0, 2), key.slice(3)]; return k === 'tx' ? S.tx.find(x => x.id === id) : S.moves.find(x => x.id === id); }
function linkOf(key) { const o = linkObj(key); return o ? o.lg || null : null; }
function itemTarget(key) { const o = linkObj(key); if (!o) return null; return key.startsWith('tx:') ? txTarget(o) : o.kind === 'uitgave' ? 'pot:' + o.pot : null; }
function sheetLinkPick(key) {
  const o = linkObj(key), tg = itemTarget(key); if (!o || !tg) return;
  const kind = tg.startsWith('pot:') ? 'pot' : tg.startsWith('line:') ? 'line' : 'dyme', id = tg.replace(/^(pot|line):/, '');
  const b = kind === 'dyme' ? S.dyme.find(d => d.id === id) : kind === 'line' ? S.lines.find(l => l.id === id) : S.pots.find(p => p.id === id); if (!b) return;
  const y = S.settings.year, items = detailItems(kind, id, b, periods(y), y), me = items.find(t => (t.tid ? 'tx:' + t.tid : 'mv:' + t.mid) === key);
  const sign = me ? Math.sign(me.amt) : Math.sign(o.amt);
  const myAmt = Math.abs(me ? me.amt : o.amt), same = t => Math.abs(Math.abs(t.amt) - myAmt) < 0.005;
  // exact hetzelfde bedrag bovenaan, uitgelicht; daarna de rest op datum
  const cands = items.filter(t => Math.sign(t.amt) === -sign && (t.tid ? 'tx:' + t.tid : 'mv:' + t.mid) !== key).sort((a, c) => (same(c) - same(a)) || c.date.localeCompare(a.date));
  openSheet(sign < 0 ? 'Koppelen aan uitgave' : 'Koppelen aan terugbetaling', `<p class="hint">${sign < 0 ? 'Kies de uitgave die met deze inkomsten (deels) is terugbetaald.' : 'Kies de terugbetaling die bij deze uitgave hoort.'}</p>
    <div class="card tight">${cands.length ? cands.map((t, i) => { const ck = t.tid ? 'tx:' + t.tid : 'mv:' + t.mid; return `${same(t) && (i === 0) ? '<div class="lp-head">Zelfde bedrag</div>' : ''}${!same(t) && i > 0 && same(cands[i - 1]) ? '<div class="lp-head muted">Overige</div>' : ''}<div class="txr${same(t) ? ' lp-same' : ''}" data-act="link-do" data-a="${key}" data-b="${ck}"><span class="t"><b translate="no">${esc(t.name)}</b><span>${dShort(fromIso(t.date))}</span></span><span class="a ${t.amt < 0 ? 'pos' : ''}">${t.amt < 0 ? '+' + eur2(-t.amt) : eur2(t.amt)}</span><span class="chev">›</span></div>`; }).join('')
      : `<div class="empty">${sign < 0 ? 'Geen uitgaven in dit budget om aan te koppelen.' : 'Geen terugbetalingen in dit budget om aan te koppelen.'}</div>`}</div>`, { kind: 'linkpick' });
}
function linkBtn(key) {
  const o = linkObj(key); if (!o || !itemTarget(key)) return '';
  const linked = o.lg || S.tx.some(x => x.lg === key) || S.moves.some(x => x.lg === key);
  return `<button class="btn btn-ic" data-act="link-pick" data-k="${key}">${LINK_SVG}<span>${o.amt < 0 ? 'Koppelen aan uitgave' : 'Koppelen aan terugbetaling'}</span></button>` +
    (linked ? `<button class="btn" data-act="link-del" data-k="${key}">Koppeling verwijderen</button>` : '');
}
function reopenDetail() { const d = ui.detail; if (!d) return closeSheet(); if (d.kind === 'month') return sheetMonthTx(d.k); sheetBudgetDetail(d.kind, d.id, d.k); }
/* Alle boekingen van één maand: banktransacties en eigen mutaties, te sorteren en aan te passen */
const MT_SORT = [['new', 'Nieuwste eerst'], ['old', 'Oudste eerst'], ['hi', 'Hoogste bedrag'], ['lo', 'Laagste bedrag'], ['name', 'Naam'], ['bud', 'Budget']];
function sheetMonthTx(k) {
  const y = S.settings.year, P = periods(y), srt = ui.mtSort || 'new'; ui.detail = { kind: 'month', k };
  const items = [];
  for (const t of S.tx) { if (String(bY(t.date)) !== String(y) && String(bY(t.date)) !== String(y + 1)) continue; if (txK(t, P, y) !== k) continue;
    if (t.bud === '__deel' && deelOwn(t) !== t) continue; const dp = deelPart(t);
    const g = txTarget(t); items.push({ date: t.date, name: t.desc || t.cat, bud: g ? targetName(g) : (t.cat || '—'), note: [userNote(t), deelNote(t)].filter(Boolean).join(' · '), amt: dp && dp !== t ? r2(t.amt + dp.amt) : t.amt, act: `data-act="edit-tx" data-id="${t.id}"` }); }
  for (const m of S.moves) { if (m.txId || m.kind === 'herv' || m.kind === 'kas' && m.saldo != null && !m.amt) continue; const dt = fromIso(m.date);
    const mk = m.k != null && m.ky === y ? m.k : periodOf(P, dt); if (mk !== k || bY(iso(dt)) !== y) continue;
    const p = S.pots.find(x => x.id === m.pot), a = S.assets.find(x => x.id === m.asset);
    const name = m.kind === 'opname' ? 'Opname van spaarrekening' : m.kind === 'kas' ? 'Kasverschil' : m.kind === 'koop' ? `${m.amt < 0 ? 'Verkocht' : 'Gekocht'}: ${a?.name || ''}` : (m.note || p?.name || 'Uitgave');
    items.push({ date: m.date, name, bud: m.kind === 'uitgave' ? (p?.name || '') : m.kind === 'koop' ? 'Beleggingen' : 'Spaarrekening', note: m.kind === 'uitgave' ? '' : m.note || '', amt: m.kind === 'kas' ? -m.amt : m.amt, own: true,
      act: m.kind === 'uitgave' ? `data-act="edit-move" data-id="${m.id}"` : `data-act="del-move" data-id="${m.id}"` }); }
  const cmp = { new: (a, b) => b.date.localeCompare(a.date), old: (a, b) => a.date.localeCompare(b.date), hi: (a, b) => Math.abs(b.amt) - Math.abs(a.amt), lo: (a, b) => Math.abs(a.amt) - Math.abs(b.amt),
    name: (a, b) => a.name.localeCompare(b.name, 'nl'), bud: (a, b) => a.bud.localeCompare(b.bud, 'nl') || b.date.localeCompare(a.date) }[srt];
  items.sort(cmp);
  const uit = sum(items.filter(t => t.amt > 0).map(t => t.amt)), inn = sum(items.filter(t => t.amt < 0).map(t => -t.amt));
  openSheet(`Mutaties ${MONF[k]}`, `<div class="card"><div class="kv"><span>${items.length} boekingen · ${dShort(P[k].start)} – ${dShort(P[k].end)}</span><b></b></div>
    <div class="kv"><span>Af</span><b>−${eur2(uit)}</b></div><div class="kv"><span>Bij</span><b class="pos">+${eur2(inn)}</b></div></div>
    <label class="fld"><span>Sorteren</span><select id="mt-sort">${MT_SORT.map(([v, l]) => `<option value="${v}"${v === srt ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    ${items.length ? `<h2 class="h-srch"><span>Boekingen</span>${srchBtn('mt-list')}</h2>` : ''}<div class="card tight" id="mt-list">${items.length ? items.map(t => `<div class="txr" ${t.act}><span class="t"><b translate="no">${esc(t.name)}</b><span>${dShort(fromIso(t.date))} · <span translate="no">${esc(T(t.bud))}</span>${t.note ? ` · <span translate="no">“${esc(t.note)}”</span>` : ''}</span></span><span class="a ${t.amt < 0 ? 'pos' : ''}">${t.amt < 0 ? '+' + eur2(-t.amt) : '−' + eur2(t.amt)}</span><span class="chev">›</span></div>`).join('')
      : '<div class="empty">Nog geen boekingen in deze maand</div>'}</div>`, { kind: 'monthtx' });
}

async function sheetRekeningen(reload) {
  if (bankCfg().url && (reload || !BK.accounts)) await bankLoad();
  const m = model(), ext = m.assets.filter(x => x.a.type === 'rek'), L = bankLinks(), st = S.settings;
  const ok = k => { const a = L[k] && (BK.accounts || []).find(x => x.uid === L[k]); return !a ? '' : a.expired ? ` <span class="neg bk-tick">${T('verlopen')}</span>` : ' <span class="pos bk-tick">✓</span>'; };
  const sub = bank => bank ? `<small class="paid" translate="no">${esc(bank)}</small>` : '';
  openSheet('Rekeningen', `
    ${st.dailyBank ? `<h2>${T('Betaalrekeningen')}</h2><div class="card tight">
      <button class="list-btn" data-act="sheet-payacc"><span translate="no">${esc(st.dailyNick || st.dailyBank)}${ok('pay')}${sub(bankOf(st.dailyBank) || st.dailyBank)}</span><span class="r"></span></button></div>` : ''}
    <h2>${T('Spaarrekeningen')}</h2><div class="card tight">
    <button class="list-btn" data-act="sheet-accounts"><span translate="no">${esc(mainAcc())}${ok('main')}${sub(st.accBank || bankOf(mainAcc()))}</span><span class="r">${eur(m.savingsNow)}</span></button>
    ${ext.map(x => `<button class="list-btn" data-act="edit-asset" data-id="${x.id}"><span translate="no">${esc(x.name)}${ok(x.id)}${sub(x.a.bank || bankOf(x.name))}</span><span class="r">${eur(x.now)}</span></button>`).join('')}</div>
    <button class="btn primary" data-act="add-rek">+ Rekening toevoegen</button>${bankCfg().url ? `<button class="btn" data-act="bank-fetch">${T('Nu ophalen bij bank')}</button>` : ''}`, { kind: 'rekeningen' });
}
function sheetPayAcc() {
  const st = S.settings;
  const bal = S.settings.payBal ? payBalNow() : null;
  openSheet(st.dailyNick || st.dailyBank, `${bankBar('pay')}
    ${bal != null ? `<div class="card"><div class="lbl">${T('Saldo nu')}</div><div class="big">${eur(bal)}</div></div>` : ''}
    <div class="fold acc-edit${ui.fold && ui.fold['acc-pay'] ? ' open' : ''}" data-fold="acc-pay"><button class="btn fold-btn" data-act="fold">${T('Aanpassen')}</button><div class="fold-b">
    <div class="card tight"><div class="list-btn plain"><span>${T('Bank')}</span><span class="r" translate="no">${esc(bankOf(st.dailyBank) || st.dailyBank)}</span></div></div>
    <label class="fld"><span>${T('Eigen naam')}</span><input id="pay-nick" maxlength="40" value="${esc(st.dailyNick || '')}" placeholder="${esc(st.dailyBank)}"></label>
    ${shareField('pay', st.payShare)}${bankOptField('pay')}</div></div>`, { kind: 'payacc' });
}
/* Hoofdrekening wisselen: de gekozen extra spaarrekening wordt de hoofdrekening (waar de rest van je budget heen gaat),
   de oude hoofdrekening wordt een extra rekening. Naam, beginstanden, rente, ingevoerde saldi, stortingen, spaardoelen en mutaties wisselen mee. */
function swapMain(id) {
  const A = S.assets.find(a => a.id === id && a.type === 'rek'); if (!A) return false;
  const st = S.settings, y = st.year;
  { const cur = {}; for (const k of YEAR_KEYS) cur[k] = st[k]; S.yearSet[y] = { ...(S.yearSet[y] || {}), ...cur }; }
  const mn = mainAcc(), mb = st.accBank; st.accName = A.name; A.name = mn; st.accBank = A.bank || ''; A.bank = mb || '';
  // stortingen (alle jaren): wie hoort bij welke rekening
  const others = extAccs().filter(a => a !== A);
  const allLines = [S.lines, ...Object.values(S.budgets || {}).map(b => (b && b.lines) || [])].flat().filter(l => l.type === 'sparen' && !l.rest);
  const own = new Map(allLines.map(l => [l, l.acc === A.id || (l.acc == null && A.line && A.line !== 'none' && l.id === A.line) ? 'A'
    : (l.acc === '' || (l.acc == null && !others.some(a => a.line === l.id))) ? 'M' : null]));
  for (const [l, o] of own) if (o === 'A') l.acc = ''; else if (o === 'M') l.acc = A.id;
  A.line = 'none';
  // spaardoelen
  for (const p of S.savPots || []) { if (p.sys) continue; if (p.acc === A.id) delete p.acc; else if (!p.acc) p.acc = A.id; }
  // losse mutaties en verplaatsingen
  for (const mv of S.moves) { if (mv.txId || !['uitgave', 'spaaruit', 'herv'].includes(mv.kind)) continue; if (mv.acc === A.id) delete mv.acc; else if (!mv.acc) mv.acc = A.id; }
  // transacties betaald van een spaarrekening
  for (const t of S.tx) { let ch = false; if (t.acc === A.id) { delete t.acc; t.spaar = true; ch = true; } else if (t.spaar && !t.acc) { t.acc = A.id; ch = true; } if (ch) txMove(t); }
  // ingevoerde saldi
  const mainVals = saldoEntries().map(e => ({ id: uid(), date: e.date, amt: e.saldo })), aVals = (A.vals || []).slice();
  S.moves = S.moves.filter(m => !(m.kind === 'kas' && m.saldo != null));
  for (const v of aVals) S.moves.push({ id: uid(), kind: 'kas', date: v.date, saldo: v.amt, amt: 0, note: '' });
  A.vals = mainVals;
  // beginstanden per jaar en rente
  const yrs = new Set([...Object.keys(S.yearSet || {}), ...Object.keys(A.start || {})]), aStart = { ...(A.start || {}) }; A.start = {};
  for (const ys of yrs) { const ms = S.yearSet[ys] || (S.yearSet[ys] = {});
    const m0 = ms.startAuto || ms.startSavings == null ? null : +ms.startSavings, a0 = aStart[ys] != null ? +aStart[ys] : null;
    if (m0 != null) A.start[ys] = m0;
    ms.startSavings = a0 != null ? a0 : 0; ms.startAuto = a0 == null; }
  const rA = +A.ret || 0; A.ret = +st.interest || 0; for (const ys of Object.keys(S.yearSet)) S.yearSet[ys].interest = rA;
  for (const k of YEAR_KEYS) if (S.yearSet[y][k] != null) st[k] = S.yearSet[y][k];
  // gekozen rekeningen in kaarten
  const sw = L => L && L.map(x => x === '' ? A.id : x === A.id ? '' : x);
  st.perAcc = sw(st.perAcc); st.progAcc = sw(st.progAcc);
  recomputeKas(); return true;
}
function sheetAccounts() {
  const st = S.settings, y = st.year, pv = prevMainInfo(y);
  const m = model(), subs = subAccounts(m), subT = sum(subs.map(p => p.amt));
  const subHtml = `<div class="lbl" style="margin:4px 0 8px">${T('Spaardoelen op deze rekening')}</div><div class="card tight sa-card">` +
    subs.map(p => { const pc = p.doel > 0 ? Math.min(100, Math.max(0, p.amt / p.doel * 100)) : null;
      return `<div class="list-btn sub-acc${pc !== null ? ' has-goal' : ''}"><span class="sa-main" data-act="edit-savpot" data-id="${p.id}" data-back="acc" translate="no">${esc(p.name)}${p.doel > 0 ? `<small class="paid">${Math.round(pc)}% ${T('van {}').replace('{}', eur(p.doel))}</small>` : ''}</span><span class="r">${eur(p.amt)}<button class="sa-del" data-act="del-savpot" data-id="${p.id}" data-back="acc" aria-label="Verwijderen">×</button></span>${pc !== null ? `<i class="goal-line"><i style="width:${pc.toFixed(1)}%"></i></i>` : ''}</div>`; }).join('') +
    `<div class="list-btn plain"><span>${T('Vrij beschikbaar')}</span><span class="r">${eur(m.savingsNow - subT)}</span></div>` +
    `<button class="list-btn add-row" data-act="edit-savpot" data-id="" data-back="acc"><span>+ ${T('Spaardoel toevoegen')}</span><span class="r"></span></button></div>`;
  const ex = extAccs();
  openSheet(mainAcc(), `${bankBar('main')}
    ${savInfo(m, '', subHtml)}
    <div class="fold acc-edit${ui.fold && ui.fold['acc-main'] ? ' open' : ''}" data-fold="acc-main"><button class="btn fold-btn" data-act="fold">${T('Aanpassen')}</button><div class="fold-b">
    ${ex.length ? `<label class="fld"><span>${T('Hoofdrekening')}</span><select id="acc-main"><option value="" selected>${esc(mainAcc())}</option>${ex.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>
    <p class="hint" style="margin-top:-8px">${T('Hier gaat de rest van je budget heen. Je andere rekeningen staan bij Vermogen.')}</p>` : ''}
    <div class="card tight" style="margin-top:16px"><div class="list-btn plain"><span>${T('Bank')}</span><span class="r" translate="no">${esc(st.accBank || bankOf(mainAcc()) || '—')}</span></div></div>
    <label class="fld"><span>${T('Eigen naam')}</span><input id="acc-name" value="${esc(mainAcc())}" maxlength="40"></label>
    ${shareField('main', st.accShare)}${bankOptField('main')}
    <label class="fld"><span>Saldo 1 Januari ${y} (vóór storting)</span><input inputmode="decimal" data-set="startSavings" value="${numIn(st.startSavings)}"${st.startAuto ? ' disabled' : ''}></label>
    <label class="chk"><input type="checkbox" id="auto-start"${!st.startAuto ? ' checked' : ''}${pv ? '' : ' disabled'}> <span>${T('Saldo handmatig invoeren')}</span></label>
    ${st.startAuto ? `<p class="hint" style="margin-top:-8px">${(S.settings.bankLinked || []).includes('main') ? T('Uit de bankkoppeling') : pv && pv.calc ? `${T('Eindstand')} ${y - 1}` : T('Laatste stand')}${pv ? `: ${eur(pv.val)}` : ''}</p>` : ''}
    <label class="fld"><span>Rente (% per jaar)</span><input inputmode="decimal" data-set="interest" value="${numIn(st.interest)}"></label>
    <div class="card tight"><button class="list-btn" data-act="sheet-saldi"><span>Ingevoerde saldi</span><span class="r">${saldoEntries().length}</span></button></div>
    <p class="hint">Startsaldo en rente worden per budgetjaar bewaard.</p></div></div>`, { kind: 'accounts' });
}
/* Beleggingen en andere bezittingen beheren */
function sheetWealth() {
  const m = model(), row = x => `<button class="list-btn" data-act="edit-asset" data-id="${x.id}"><span>${esc(x.name)}<small class="sub keep-sr" style="display:block;font-size:13px">${aType(x.a).nl}${x.inleg ? ' · inleg ' + eur(x.inleg / 12) + ' p/m' : ''}</small></span><span class="r">${eur(x.now)}</span></button>`;
  const bel = m.assets.filter(x => x.beleg), oth = m.assets.filter(x => !x.beleg && x.a.type !== 'rek');   // rekeningen staan onder Instellingen → Rekeningen
  openSheet('Beleggingen en bezittingen', `<div class="lbl" style="margin:4px 0 8px">Beleggingen</div><div class="card tight">${bel.map(row).join('') || '<div class="empty">Nog geen beleggingen</div>'}</div>
    <div class="lbl" style="margin:18px 0 8px">Andere bezittingen</div><div class="card tight">${(S.debts || []).filter(d => d.kind === 'hypotheek').map(d => `<button class="list-btn" data-act="debt-edit" data-id="${d.id}"><span>${T('Woning')}<small class="sub" style="display:block;font-size:13px">${T('Waarde uit hypotheek')} · ${esc(d.name)}</small></span><span class="r">${+d.house ? eur(+d.house) : '—'}</span></button>`).join('')}${oth.map(row).join('') || ((S.debts || []).some(d => d.kind === 'hypotheek') ? '' : '<div class="empty">Nog geen andere bezittingen</div>')}</div>
    ${(S.deposits || []).length ? `<div class="lbl" style="margin:18px 0 8px">${T("Deposito's")}</div><div class="card tight">${S.deposits.map(d => `<button class="list-btn" data-act="dep-open" data-id="${d.id}"><span translate="no">${esc(d.name)}</span><span class="r">${eur(depCalc(d).now)}</span></button>`).join('')}</div>` : ''}
    <button class="btn primary" data-act="edit-asset" data-id="">+ Toevoegen</button>
    <button class="btn" data-act="dep-edit" data-id="">+ ${T('Deposito toevoegen')}</button>
    <p class="hint">Alles hier verschijnt in de cirkel onder Vermogen. Beleggingen tellen ook mee in de grafiek en de prognose voor beleggingen. Spaarrekeningen beheer je onder Instellingen → Rekeningen.</p>`, { kind: 'wealth' });
}
function sheetAsset(id, preset) {
  if (!id) aspspRefresh();
  const a = S.assets.find(x => x.id === id), y = S.settings.year, t = a ? a.type : preset || 'aandelen', isRek = t === 'rek', cand = S.lines.filter(l => l.type === 'overboeking' || (l.type === 'sparen' && !l.rest));
  const typeOpt = g => ASSET_TYPES.filter(x => x.beleg === g && (isRek ? x.id === 'rek' : x.id !== 'rek')).map(x => `<option value="${x.id}"${x.id === t ? ' selected' : ''}>${x.nl}</option>`).join('');
  const lv = a ? a.line : 'none', lo = (v, txt) => `<option value="${v}"${lv === v ? ' selected' : ''}>${esc(txt)}</option>`;
  const vals = a ? [...a.vals].sort((p, q) => q.date.localeCompare(p.date)) : [];
  const potsBlk = a && isRek ? (() => { const m = model(), ps = potsOf(a.id);
      return `<div class="lbl" style="margin:16px 0 8px">${T('Spaarpotten')}</div><div class="card tight">${ps.map(p => `<button class="list-btn" data-act="edit-savpot" data-id="${p.id}" data-back="asset" data-acc="${a.id}"><span>${esc(p.name)}</span><span class="r">${eur(extPotAmt(m, p))}</span></button>`).join('')}<button class="list-btn add-row" data-act="edit-savpot" data-id="" data-back="asset" data-acc="${a.id}"><span>+ ${T('Spaarpot toevoegen')}</span><span class="r"></span></button></div>`; })() : '';
  openSheet(a ? a.name : isRek ? 'Rekening toevoegen' : 'Belegging of bezitting toevoegen', `${a && isRek ? bankBar(a.id) : ''}${a && (isRek || isBeleg(a)) ? accInfo(model(), a.id, potsBlk) : ''}
    ${a && isRek ? `<div class="fold acc-edit${ui.fold && ui.fold['acc-' + a.id] ? ' open' : ''}" data-fold="acc-${a.id}"><button class="btn fold-btn" data-act="fold">${T('Aanpassen')}</button><div class="fold-b">` : ''}
    ${isRek ? (a ? `<div class="card tight"><div class="list-btn plain"><span>${T('Bank')}</span><span class="r" translate="no">${esc(a.bank || bankOf(a.name) || '—')}</span></div></div>`
      : `<label class="fld"><span>${T('Bank')}</span><input id="a-bank" list="bank-dl" autocomplete="off" placeholder="${T('Typ de naam van je bank')}"><datalist id="bank-dl">${bankNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist></label><p class="hint" id="a-bank-h" style="margin-top:-6px"></p>`) : ''}
    ${isRek ? `<input type="hidden" id="a-type" value="rek">` : `<label class="fld"><span>Soort</span><select id="a-type"><optgroup label="${T('Beleggingen')}">${typeOpt(true)}</optgroup><optgroup label="${T('Andere bezittingen')}">${typeOpt(false)}</optgroup></select></label>`}
    <label class="fld"><span>${isRek ? T('Eigen naam') : 'Naam'}</span><input id="a-name" value="${esc(a ? a.name : '')}" placeholder="${isRek ? 'bijv. Vakantiepot' : 'bijv. Aandelen of Woning'}"></label>
    ${isRek ? shareField('ast', a && a.share) + (a ? bankOptField(a.id) : '') : ''}
    <div class="fld-row"><label class="fld"><span>${isRek ? `Saldo begin ${y}` : `Waarde begin ${y}`}</span><input id="a-start" inputmode="decimal" value="${a ? numIn(assetStart(a, y)) : ''}" placeholder="€ 0"${a && assetAuto(a, y) ? ' disabled' : ''}></label>
    <label class="fld"><span>${isRek ? 'Rente (% per jaar)' : 'Verwacht rendement (% per jaar)'}</span><input id="a-ret" inputmode="decimal" value="${a ? numIn(a.ret) : ''}" placeholder="${String(aType({ type: t }).ret).replace('.', DEC)}"></label></div>
    ${a && prevStand(a, y) ? (ls => `<label class="chk" style="margin:-4px 0 12px"><input type="checkbox" id="a-auto" data-prev="${ls.val}"${isRek ? ' data-inv="1"' : ''}${(isRek ? !assetAuto(a, y) : assetAuto(a, y)) ? ' checked' : ''}> <span>${isRek ? T('Saldo handmatig invoeren') : `Laatste stand overnemen: ${eur(ls.val)} (${dShort(fromIso(ls.date))} ${String(bY(ls.date))})`}</span></label>`)(lastStandAsset(a, y)) : ''}
    <label class="fld"><span>${isRek ? 'Storting via (post onder Sparen)' : 'Vaste inleg via'}</span><select id="a-line">${lo('none', T(isRek ? 'Geen vaste storting' : 'Geen vaste inleg'))}${a && (a.line ?? '') === '' ? lo('', 'Automatisch (overboeking met ‘beleg’ of ‘ASN’ in de naam)') : ''}${cand.map(l => lo(l.id, `${T(isRek ? 'Periodieke storting' : 'Periodieke inleg')}: ${l.name}`)).join('')}<option value="new">${T(isRek ? 'Periodieke storting…' : 'Periodieke inleg…')}</option></select></label>
    ${isRek ? '' : `<p class="hint">Losse aan- en verkopen (zoals aandelen) boek je met ‘Aan- en verkoop aandelen’ onder Vermogen. Een negatief rendement kan ook, bijvoorbeeld voor een auto.</p>`}
    ${a && isRek ? `<button class="btn primary" data-act="save-asset" data-id="${a.id}">Opslaan</button><button class="btn danger" data-act="del-asset" data-id="${a.id}">Verwijderen</button></div></div>` : ''}
    ${a ? `<div class="lbl" style="margin:16px 0 8px">Ingevoerde waarden ${y}</div><div class="card tight">${vals.filter(v => String(bY(v.date)) === String(y)).map(v => `<div class="list-btn plain"><span>${dLong(fromIso(v.date))}</span><span class="r">${eur2(v.amt)} <button class="link danger-link" data-act="del-assetval" data-id="${a.id}" data-vid="${v.id}">Wis</button></span></div>`).join('') || '<div class="empty">Nog geen waarden ingevoerd</div>'}</div>
      <button class="btn" data-act="sheet-assetval" data-id="${a.id}">Waarde invoeren</button>` : ''}
    ${a && isRek ? '' : `<button class="btn primary" data-act="save-asset" data-id="${a ? a.id : ''}">Opslaan</button>
    ${a ? `<button class="btn danger" data-act="del-asset" data-id="${a.id}">Verwijderen</button>` : ''}`}`, { kind: 'asset' });
}
function sheetAssetVal(id) {
  const y = S.settings.year, t = today(), mx = iso(t) > yE(y) ? yE(y) : iso(t), list = S.assets.filter(a => a.type !== 'rek' || a.id === id);
  if (!list.length) return toast('Voeg eerst een belegging toe');
  const sel = id || (list.find(a => isBeleg(a)) || list[0]).id;
  openSheet('Waarde invoeren', `<label class="fld"><span>Belegging of bezitting</span><select id="v-asset">${list.map(a => `<option value="${a.id}"${a.id === sel ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
    <label class="fld"><span>Datum</span><input type="date" id="v-date" value="${mx}" min="${yS(y)}" max="${mx}"></label>
    <label class="fld"><span>Waarde op die datum</span><input id="v-amt" inputmode="decimal" placeholder="€ 0" autofocus></label>
    <p class="hint">De ingevoerde waarde is leidend: inleg en aankopen daarna tellen erbij op. Het verschil met wat je hebt ingelegd zie je als koersresultaat.</p>
    <button class="btn primary" data-act="save-assetval">Opslaan</button>`, { kind: 'assetval' });
}
function koopTxOpts(amt, sell, cur) {
  const y = String(S.settings.year), v = Math.abs(+amt || 0);
  const L = S.tx.filter(t => String(bY(t.date)) === y && (sell ? t.amt < 0 : t.amt > 0) && (t.id === cur || !S.moves.some(m => m.kTx === t.id)))
    .sort((a, b) => v ? Math.abs(Math.abs(a.amt) - v) - Math.abs(Math.abs(b.amt) - v) || b.date.localeCompare(a.date) : b.date.localeCompare(a.date)).slice(0, 40);
  return `<option value="">— ${T('geen')} —</option>` + L.map(t => `<option value="${t.id}" data-amt="${Math.abs(t.amt)}" data-date="${t.date}"${t.id === cur ? ' selected' : ''}>${dShort(fromIso(t.date))} · ${esc((t.desc || '').slice(0, 26))} · ${eur2(Math.abs(t.amt))}</option>`).join('');
}
function sheetKoop(id, keepMode) {
  const y = S.settings.year, t = today(), mx = iso(t) > yE(y) ? yE(y) : iso(t), list = S.assets.filter(isBeleg);
  if (!list.length) return toast('Voeg eerst een belegging toe');
  const mv = id ? S.moves.find(x => x.id === id && x.kind === 'koop') : null;
  if (mv && !keepMode) ui.koopSell = mv.amt < 0;
  const sel = mv ? mv.asset : (list.find(a => a.type === 'aandelen') || list[0]).id;
  const sell = ui.koopSell === true;
  ui.koopId = mv ? mv.id : null;
  openSheet(mv ? (sell ? T('Verkoop') : T('Aankoop')) : T('Aan- en verkoop aandelen'), `<div class="seg koop-seg"><button data-act="koop-mode" data-v="0" class="${sell ? '' : 'on'}">${T('Gekocht')}</button><button data-act="koop-mode" data-v="1" class="${sell ? 'on' : ''}">${T('Verkocht')}</button></div>
    <label class="fld"><span>Belegging</span><select id="k-asset">${list.map(a => `<option value="${a.id}"${a.id === sel ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
    <label class="fld"><span>${sell ? 'Opbrengst' : 'Bedrag'}</span><input id="k-amt" inputmode="decimal" placeholder="€ 0" autofocus></label>
    <div class="fld-row"><label class="fld"><span>Datum</span><input type="date" id="k-date" value="${mx}" min="${yS(y)}" max="${mx}"></label>
    <label class="fld"><span>${sell ? 'Bijgeschreven op' : 'Betaald van'}</span><select id="k-src"><option value="spaar">${esc(mainAcc())}</option><option value="lopend">Lopende rekening</option></select></label></div>
    <label class="fld"><span>Notitie</span><input id="k-note" placeholder="bijv. 10 aandelen ASML" value="${mv ? esc(mv.note || '') : ''}"></label>
    <label class="fld"><span>${T('Gekoppelde transactie')}</span><select id="k-tx">${koopTxOpts(mv ? mv.amt : 0, sell, mv ? mv.kTx : '')}</select></label>
    <p class="hint" style="margin-top:-6px">${T('Koppel de bijschrijving of afschrijving op je bankrekening. Die telt dan niet meer mee in je budgetten.')}</p>
    <p class="hint">${sell ? 'De opbrengst komt bij de gekozen rekening en gaat van de waarde van de belegging af. Klopt de waarde daarna niet precies, vul dan de actuele waarde in via ‘Waarde belegging’.' : 'Voor aankopen naast je vaste maandelijkse inleg. Het bedrag gaat van de gekozen rekening af en komt bij de waarde van de belegging.'}</p>
    <button class="btn primary" data-act="save-koop">Opslaan</button>
    ${mv ? `<button class="btn danger" data-act="del-move-do" data-id="${mv.id}">Verwijderen</button>` : ''}`, { kind: 'koop' });
  if (mv) { $('#k-amt').value = String(Math.abs(mv.amt)).replace('.', DEC); $('#k-date').value = mv.date; $('#k-src').value = mv.src || 'spaar'; }
}

function rangeTool(g, label) {
  const from = Math.min(Math.max(ui.planMonth ?? model().cur, 0), 11);
  const opt = sel => MON.map((n, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${n}</option>`).join('');
  return `<div class="range-tool"><span class="lbl">${label}</span><div class="rt-row">
    <input inputmode="decimal" id="rt-amt-${g}" placeholder="€ bedrag"><select id="rt-from-${g}">${opt(from)}</select><span>t/m</span><select id="rt-to-${g}">${opt(11)}</select>
    <button class="pill-btn" data-act="range-apply" data-grid="${g}">Zet</button></div></div>`;
}
function monthGrid(prefix, vals) {
  return `<div class="month-grid">${MON.map((n, i) => `<label><span>${n}</span><input inputmode="decimal" data-grid="${prefix}" data-k="${i}" value="${numIn(vals[i])}"></label>`).join('')}</div>`;
}
function lineAccRefresh() {
  const ty = val('#l-type'), inv = ty === 'overboeking' && val('#l-inv') === '1', show = ty === 'sparen' || inv;
  $('#l-acc-w').hidden = !show; $('#l-pot-w').hidden = ty !== 'sparen';   // geen spaarpotten binnen een belegging
  if (show) { const a = $('#l-acc'), keep = a.value; a.innerHTML = accOpts(inv, keep); $('#l-pot').innerHTML = potOpts(a.value, '', val('#l-rest') === '1'); }
  lineNameHint();
}
// lege naam bij een spaar-/beleggingspost: naam van de gekozen spaarpot of rekening (staat lichtgrijs in het veld)
function lineNameAuto() {
  const ty = val('#l-type'), inv = ty === 'overboeking' && val('#l-inv') === '1';
  if (ty !== 'sparen' && !inv) return '';
  const pv = ty === 'sparen' && $('#l-pot') ? val('#l-pot') : '', p = pv && pv !== 'new' ? S.savPots.find(x => x.id === pv) : null;
  if (p) return p.name;
  const acc = $('#l-acc') ? val('#l-acc') : ''; return inv && !acc ? '' : accLabel(acc);
}
function lineNameHint() { const f = $('#l-name'); if (f) f.placeholder = lineNameAuto(); }
function accOpts(inv, cur) {
  const L = inv ? belegAccs().map(a => [a.id, a.name]) : [['', mainAcc()], ...extAccs().map(a => [a.id, a.name])];
  if (inv && !L.length) return `<option value="">—</option>`;
  return L.map(([v, n]) => `<option value="${v}"${cur === v ? ' selected' : ''}>${esc(n)}</option>`).join('');
}
function potOpts(acc, cur, rest) {
  return `<option value="">${esc(T(rest ? 'Geen (vrij te besteden)' : 'Geen spaarpot'))}</option>` + potsOf(acc).map(p => `<option value="${p.id}"${cur === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('') + `<option value="new">+ ${esc(T('Nieuwe spaarpot'))}</option>`;
}
function sheetLine(id) {
  const l = S.lines.find(x => x.id === id) || { id: '', type: 'vast', name: '', m: z12() };
  openSheet(id ? l.name : 'Nieuwe post', `
    <label class="fld"><span>Naam</span><input id="l-name" value="${esc(l.name)}" maxlength="60"></label>
    <label class="fld"><span>Soort</span><select id="l-type">${LTYPES.map(([v, t]) => `<option value="${v}"${l.type === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="fld" id="l-cat-w"><span>${T('Groep')}</span><select id="l-cat">${catOpts(l.type, l.cat)}</select></label>
    <label class="fld" id="l-catnew-w" hidden><span>${T('Naam groep')}</span><input id="l-catnew" maxlength="40" placeholder="${T('bijv. Streamingdiensten')}"></label>
    <label class="fld" id="l-inv-w"${l.type === 'overboeking' ? '' : ' hidden'}><span>Overboeking hoort bij</span><select id="l-inv"><option value="0"${l.id && !isInv(l) ? ' selected' : ''}>Uitgaven</option><option value="1"${l.id && isInv(l) ? ' selected' : ''}>Sparen en investeren</option></select></label>
    ${(() => { const inv = l.type === 'overboeking' && (l.id ? isInv(l) : false), show = l.type === 'sparen' || inv, acc = l.id ? lineAcc(l) : '';
      const pot = (S.savPots || []).find(p => !p.sys && p.line === l.id && l.id);
      return `<label class="fld" id="l-acc-w"${show ? '' : ' hidden'}><span>Naar rekening</span><select id="l-acc">${accOpts(inv, acc)}</select></label>
      <label class="fld" id="l-pot-w"${l.type === 'sparen' ? '' : ' hidden'}><span>Spaarpot</span><select id="l-pot">${potOpts(acc, pot ? pot.id : '', l.rest)}</select></label>`; })()}
    <label class="fld"><span>Bedrag</span><select id="l-rest"><option value="0"${!l.rest ? ' selected' : ''}>Vaste bedragen per maand</option><option value="1"${l.rest ? ' selected' : ''}>Restpost: wat overblijft (alleen bij sparen)</option></select></label>
    ${l.rest ? `<p class="hint">Dit bedrag rekent de app elke maand zelf uit: inkomen − vaste lasten − overboekingen − overig sparen − maandbudgetten − jaarbudgetten van je lopende rekening. Jaarbudgetten die je van je spaarrekening betaalt (zoals vakantie) gaan mee met deze storting. Pas je een budget aan, dan verandert deze storting mee.</p>
    <div class="month-grid">${MON.map((n, i) => `<label><span>${n}</span><input disabled value="${numIn(plan().restM[i])}"></label>`).join('')}</div>` : `
    ${rangeTool('m', 'Bedrag voor meerdere maanden')}
    <div class="row" style="margin:12px 4px 8px"><span class="lbl">Bedrag per maand</span><span class="sub" style="font-size:13px">jaar <b id="grid-total-m">${eur(sum(l.m))}</b></span></div>
    ${monthGrid('m', l.m)}`}
    <button class="btn primary" data-act="save-line" data-id="${l.id}">Opslaan</button>
    ${id ? `<button class="btn danger" data-act="del-line" data-id="${l.id}">Verwijderen</button>` : ''}`);
  lineNameHint();
}
function sheetDyme(id) {
  const d = S.dyme.find(x => x.id === id) || { id: '', name: '', doel: z12(), grens: z12() };
  const cats = Object.entries(S.catMap).filter(([, v]) => v === d.id).map(([c]) => c);
  openSheet(id ? d.name : 'Nieuw maandbudget', `
    <label class="fld"><span>Naam</span><input id="d-name" value="${esc(d.name)}" maxlength="60"></label>
    <div class="fld-row"><label class="fld"><span>Doel per jaar</span><input id="d-doel-j" inputmode="decimal" value="${numIn(sum(d.doel))}"></label>
    <label class="fld"><span>Grens per jaar</span><input id="d-grens-j" inputmode="decimal" value="${numIn(sum(d.grens))}"></label></div>
    <button class="btn" data-act="dyme-spread">Gelijk over 12 maanden verdelen</button>
    <div style="height:12px"></div>
    ${rangeTool('doel', 'Doel voor meerdere maanden')}${rangeTool('grens', 'Grens voor meerdere maanden')}
    <div class="row" style="margin:12px 4px 8px"><span class="lbl">Doel per maand</span><span class="sub" style="font-size:13px">jaar <b id="grid-total-doel">${eur(sum(d.doel))}</b></span></div>${monthGrid('doel', d.doel)}
    <div class="row" style="margin:12px 4px 8px"><span class="lbl">Grens per maand</span><span class="sub" style="font-size:13px">jaar <b id="grid-total-grens">${eur(sum(d.grens))}</b></span></div>${monthGrid('grens', d.grens)}
    <p class="hint">Categorieën: ${cats.length ? cats.map(esc).join(', ') : 'nog geen'}.</p>
    <button class="btn primary" data-act="save-dyme" data-id="${d.id}">Opslaan</button>
    ${id ? `<button class="btn" data-act="bud-conv" data-id="${d.id}">${T('Omzetten naar jaarbudget')}</button><button class="btn danger" data-act="del-dyme" data-id="${d.id}">Verwijderen</button>` : ''}`);
}
/* maandbudget <-> jaarbudget: hetzelfde id, dus alle transacties en regels blijven gekoppeld */
function budConvert(id) {
  const d = S.dyme.find(x => x.id === id), p = S.pots.find(x => x.id === id);
  if (d) { S.dyme = S.dyme.filter(x => x !== d); S.pots.push({ id, name: d.name, doel: r2(sum(d.doel)), grens: r2(sum(d.grens)) || r2(sum(d.doel)), acct: 'lopend', vrij: true, ...(d.noLim ? { noLim: true } : {}) }); }
  else if (p) { S.pots = S.pots.filter(x => x !== p); const f = v => Array(12).fill(r2((+v || 0) / 12));
    S.dyme.push({ id, name: p.name, doel: f(p.doel), grens: f(+p.grens || +p.doel), cats: [], ...(p.noLim ? { noLim: true } : {}) }); }
  else return false;
  const from = d ? id : 'pot:' + id, to = d ? 'pot:' + id : id, y = +S.settings.year, yOf = t => t.ky != null ? t.ky : +String(bY(t.date));
  for (const t of S.tx) if (txTarget(t) === from) { if (yOf(t) === y) { t.bud = to; txMove(t); } else if (t.bud === undefined) t.bud = from; }   // alleen dit jaar; andere jaren houden hun eigen budget (ook als de categoriekoppeling straks wijzigt)
  for (const [c, v] of Object.entries(S.catMap)) if (v === from) S.catMap[c] = to;
  for (const [k, v] of Object.entries(S.rules || {})) if (v === from) S.rules[k] = to;
  for (const L of Object.values(S.sigRules || {})) for (const r of L) if (r.target === from) r.target = to;
  for (const r of Object.values(S.autoRules || {})) if (r.target === from) r.target = to;
  return d ? 'pot' : 'dyme';
}
function sheetPot(id) {
  const p = S.pots.find(x => x.id === id) || { id: '', name: '', doel: 0, grens: 0, acct: 'lopend', vrij: true };
  const kas = p.sys === 'kas';
  openSheet(id ? p.name : 'Nieuw jaarbudget', `
    <label class="fld"><span>Naam</span><input id="p-name" value="${esc(p.name)}" maxlength="40"${kas ? ' disabled' : ''}></label>
    ${kas ? `<p class="hint">Kasverschil ontstaat vanzelf wanneer je het echte saldo van je spaarrekening invoert.</p>` : `
    ${p.track ? '' : `<div class="fld-row"><label class="fld"><span>Doel per jaar</span><input id="p-doel" inputmode="decimal" value="${+p.doel ? numIn(p.doel) : ''}"></label>
    <label class="fld"><span>Grens per jaar</span><input id="p-grens" inputmode="decimal" value="${+p.grens ? numIn(p.grens) : ''}"></label></div>`}
    ${!p.id ? '' : `<label class="fld"><span>Betaald van</span><select id="p-acct"><option value="spaar"${p.acct === 'spaar' ? ' selected' : ''}>Spaarrekening</option><option value="lopend"${p.acct === 'lopend' ? ' selected' : ''}>Lopende rekening</option></select></label>
    `}
    <p class="hint">${p.track ? T('Een tracker telt alleen wat je erop boekt. Er staat geen bedrag in je planning of prognose.') : `Met een doel telt het resterende bedrag mee in de prognose: verspreid over het jaar bij de vrije ruimte, in December bij een aparte spaarpost (zoals Huis). Laat leeg om alleen bij te houden.`}</p>
    <button class="btn primary" data-act="save-pot" data-id="${p.id}">Opslaan</button>
    ${id && p.vrij && !p.track ? `<button class="btn" data-act="bud-conv" data-id="${p.id}">${T('Omzetten naar maandbudget')}</button>` : ''}
    ${id ? `<button class="btn danger" data-act="del-pot" data-id="${p.id}">Verwijderen</button>` : ''}`}`);
}

function sheetExtra(id, kind) {
  const uit = kind === 'uit', L = uit ? S.extraUit : S.extraInc;
  const e = L.find(x => x.id === id) || { id: '', k: ui.planMonth ?? Math.min(Math.max(model().cur, 0), 11), name: '', amt: '' };
  const ttl = uit ? 'Overige uitgaven' : 'Overige inkomsten';
  openSheet(id ? ttl : ttl + ' toevoegen', `
    <label class="fld"><span>Omschrijving</span><input id="e-name" value="${esc(e.name)}" placeholder="${uit ? 'bijv. investering of reparatie' : 'bijv. teruggave belasting'}" maxlength="60"></label>
    <div class="fld-row"><label class="fld"><span>Maand</span><select id="e-k">${MONF.map((n, i) => `<option value="${i}"${i === e.k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="fld"><span>Bedrag (netto)</span><input id="e-amt" inputmode="decimal" value="${e.amt === '' ? '' : numIn(e.amt)}" placeholder="€ 0"></label></div>
    <p class="hint">${uit ? 'Telt mee als uitgave in die maand en gaat af van wat er naar je spaarrekening gaat.' : 'Telt mee als inkomen in die maand. Via de restpost gaat het automatisch naar je spaarrekening.'}</p>
    <button class="btn primary" data-act="save-extra" data-kind="${uit ? 'uit' : ''}" data-id="${e.id}">Opslaan</button>
    ${id ? `<button class="btn danger" data-act="del-extra" data-kind="${uit ? 'uit' : ''}" data-id="${e.id}">Verwijderen</button>` : ''}`);
}
const CALC_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>';
// maandkiezer als pop-up over het formulier
function mpClose() { const o = $('#mp-ov'); if (o) o.remove(); }
function mpOpen(yr) {
  const c = $('#sp-calc'); if (!c) return; const y0 = +c.dataset.y, k0 = +c.dataset.k0, sel = val('#sp-by'); mpClose();
  const o = document.createElement('div'); o.id = 'mp-ov'; o.className = 'mp-ov'; o.dataset.act = 'mp-close';
  o.innerHTML = `<div class="mp-card"><div class="mp-t">${T('Maand spaardoel compleet:')}</div>
    <div class="mp-nav"><button data-act="mp-year" data-y="${yr - 1}"${yr <= y0 ? ' disabled' : ''}>‹</button><b>${yr}</b><button data-act="mp-year" data-y="${yr + 1}">›</button></div>
    <div class="mp-grid">${MON.map((n, i) => { const v = `${yr}-${String(i + 1).padStart(2, '0')}`, off = yr < y0 || (yr === y0 && i < k0);
      return `<button data-act="mp-pick" data-v="${v}"${off ? ' disabled' : ''}${v === sel ? ' class="on"' : ''}>${n}</button>`; }).join('')}</div>
    ${sel ? `<button class="mp-clear" data-act="mp-clear">${T('Geen einddatum')}</button>` : ''}</div>`;
  trDom(o); $('#sheet-root').appendChild(o);
}
// rekenhulp: (doel − wat er al in zit) verdeeld over de maanden tot de gekozen maand
function spCalc() {
  const c = $('#sp-calc'), by = val('#sp-by'); if (!c) return; const h = { set textContent(v) { if (v) toast(v); } };
  const doel = parseNum(val('#sp-doel')) || 0, has = +c.dataset.has || 0, y = +c.dataset.y, k0 = +c.dataset.k0;
  if (!by) return; if (!(doel > 0)) { h.textContent = T('Vul eerst een doelbedrag in.'); return; }
  const n = (+by.slice(0, 4) - y) * 12 + (+by.slice(5) - 1) - k0 + 1; if (n < 1) { h.textContent = T('Kies een maand in de toekomst.'); return; }
  const v = Math.ceil(Math.max(0, doel - has) / n);
  const i = $('#sp-mnd'); i.value = String(v); if (typeof fmtAmt === 'function') fmtAmt(i);
  const mh = $('#sp-mnd-h'); if (mh) mh.textContent = T('Elke maand tot en met {}, daarna niets meer.').replace('{}', MONF[+by.slice(5) - 1] + ' ' + by.slice(0, 4));
}
function sheetSavPot(id) {
  const p = S.savPots.find(x => x.id === id) || { id: '', name: '', line: null, post: null };
  const lines = S.lines.filter(l => (l.type === 'sparen' || isInv(l)) && !l.rest), posts = S.pots.filter(x => x.acct === 'spaar' && !x.vrij && !x.sys);
  openSheet(id ? p.name : 'Nieuw spaardoel', `${id ? potInfo(model(), p) : ''}
    <label class="fld"><span>Naam</span><input id="sp-name" value="${esc(p.name)}" maxlength="40" placeholder="bijv. Huis"></label>
    <label class="fld"><span>Op rekening</span><select id="sp-acc">${[['', mainAcc()], ...extAccs().map(a => [a.id, a.name])].map(([v, n]) => `<option value="${v}"${(p.acc != null ? p.acc : (ui.potAcc || '')) === v ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
    ${(() => { const y = +S.settings.year, ln = p.line && S.lines.find(l => l.id === p.line), m = model(), k0 = Math.max(0, Math.min(11, m.cur < 0 ? 0 : m.cur));
      const mnd = ln ? (ln.m || [])[k0] || 0 : 0, has = id ? (p.acc ? extPotAmt(m, p) : ((potsNow(m).find(x => x.id === p.id) || {}).amt || 0)) : 0;
      return `<div class="fld-row"><label class="fld"><span>${T('Maandelijks')}</span><div class="calc-in"><input id="sp-mnd" inputmode="decimal" data-was="${mnd}" value="${mnd ? String(mnd).replace('.', DEC) : ''}" placeholder="€ 0"><button type="button" class="calc-btn" data-act="sp-calc" aria-label="${T('Maand spaardoel compleet:')}">${CALC_SVG}</button></div></label>
      <label class="fld"><span>${T('Doelbedrag')}</span><input id="sp-doel" inputmode="decimal" value="${+p.doel ? String(p.doel).replace('.', DEC) : ''}" placeholder="€ 0"></label></div>
      <div id="sp-calc" hidden data-has="${has}" data-k0="${k0}" data-y="${y}"></div><input type="hidden" id="sp-by" value="${p.by || ''}">
      <p class="hint" style="margin-top:-4px" id="sp-mnd-h">${p.by ? T('Elke maand tot en met {}, daarna niets meer.').replace('{}', MONF[+p.by.slice(5) - 1] + ' ' + p.by.slice(0, 4)) : T('Komt als storting in je maandplan, vanaf') + ' ' + MONF[k0] + ' ' + y + '.'}</p>`; })()}
    <button class="btn primary" data-act="save-savpot" data-id="${p.id}">Opslaan</button>
    ${id ? `<button class="btn" data-act="pot-saldo" data-id="${p.id}">${T('Saldo spaardoel wijzigen')}</button>` : ''}
    ${id ? `<button class="btn danger" data-act="del-savpot" data-id="${p.id}">Verwijderen</button>` : ''}`);
}
function sheetPots() {
  ensureSavPots(); const y = +S.settings.year;
  openSheet('Spaardoelen', `<div class="card tight">` + S.savPots.map((p, i) => `<div class="pot-row">
      <span class="prio">${i + 1}</span>
      <button class="pot-name" ${p.sys ? '' : `data-act="edit-savpot" data-id="${p.id}"`}><span>${esc(potName(p, y))}</span>${p.sys ? '' : '<span class="chev">›</span>'}</button>
      <button class="mv-btn" data-act="pot-up" data-id="${p.id}" ${i === 0 ? 'disabled' : ''} aria-label="Omhoog">▲</button>
      <button class="mv-btn" data-act="pot-down" data-id="${p.id}" ${i === S.savPots.length - 1 ? 'disabled' : ''} aria-label="Omlaag">▼</button></div>`).join('') +
    `<button class="list-btn add-row" data-act="edit-savpot" data-id=""><span>+ ${T('Spaardoel toevoegen')}</span><span class="r"></span></button></div>
    <p class="hint">Volgorde = prioriteit. Neemt het saldo af door een opname of uitgave, dan gaat het geld eerst uit pot 1, daarna uit pot 2, enzovoort. Uitgaven die bij een spaardoel horen gaan altijd uit dat spaardoel.</p>`, { kind: 'pots' });
}
const SORT_OPTS = [['groot', 'Omvang'], ['naam', 'A–Z'], ['soort', 'Soort'], ['custom', 'Custom']];
function dymeCats() { const c = {}; for (const t of S.tx) { c[t.cat] = c[t.cat] || { n: 0, amt: 0, sup: t.sup }; c[t.cat].n++; c[t.cat].amt += t.amt; } return c; }
function mapOptions(sel) {
  return `<option value=""${!sel ? ' selected' : ''}>— Kies —</option><option value="__ignore"${sel === '__ignore' ? ' selected' : ''}>Negeren</option>` +
    S.dyme.map(d => `<option value="${d.id}"${sel === d.id ? ' selected' : ''}>${esc(d.name)}</option>`).join('');
}
function sheetCatmap() {
  const cats = Object.entries(dymeCats()).sort((a, b) => b[1].amt - a[1].amt);
  openSheet('Categorieën koppelen', `<p class="hint">Koppel elke categorie aan een maandbudget. Kies ‘Negeren’ voor inkomsten, overboekingen of uitgaven die je in de app als jaarbudget bijhoudt (zoals vakantie).</p>` +
    (cats.length ? cats.map(([c, v]) => `<div class="map-row"><span class="c">${esc(c)}<small>${v.sup && v.sup !== c ? esc(v.sup) + ' · ' : ''}${v.n}× · ${eur(v.amt)}</small></span><select data-map="${esc(c)}">${mapOptions(S.catMap[c])}</select></div>`).join('')
      : '<div class="empty">Nog geen transacties ingelezen.</div>') +
    `<button class="btn primary" data-act="save-catmap">Opslaan</button>`, { closeLabel: 'Annuleer' });
}
function sheetInfo() {
  openSheet('Hoe werkt de prognose?', `<div class="prose">
    <p><b>1. Maandbudgetten.</b> Per budget kijkt de app naar je uitgaven in de afgelopen perioden; recente maanden tellen zwaarder. Met weinig data wordt de voorspelling naar je doel getrokken, met meer data vertrouwt de app op je eigen patroon. In de lopende periode telt wat je al uitgaf plus de verwachting tot je volgende salaris.</p>
    <p><b>2. Jaarbudgetten.</b> Voor bijv. vakantie of Vinci kijkt de app half naar wat er nog in het budget zit en half naar je tempo tot nu toe (zodra een kwart van het jaar voorbij is). Aparte spaarposten met een budget (zoals Huis) verwacht de app in december.</p>
    <p><b>3. Gemiddelde als controle.</b> Daarnaast berekent de app je gemiddelde vrije uitgaven per maand (maandbudgetten en jaarbudgetten samen) en trekt dat door naar het einde van het jaar. Wijkt dat af van de optelsom per budget, dan schuift de prognose die kant op — hoe meer maanden data, hoe zwaarder (tot maximaal de helft).</p>
    <p><b>4. Lopende rekening.</b> Per periode: vrije ruimte − maandbudgetten − jaarbudgetten die je van je lopende rekening betaalt. Een overschot blijft op je lopende rekening staan en vangt latere tekorten op. Wordt het saldo negatief, dan rekent de app met een opname van je spaarrekening.</p>
    <p><b>5. Spaarrekening einde jaar</b> = startsaldo + stortingen + rente − opnames − uitgaven van de spaarrekening ± kasverschil (gedaan en verwacht).</p>
    <p><b>6. Saldo invoeren.</b> Na elk salaris kun je het echte saldo invoeren; het verschil wordt Kasverschil en de prognose rekent vanaf het echte saldo verder.</p>
    <p><b>Bandbreedte.</b> Op basis van hoe sterk je uitgaven aan maandbudgetten schommelen (ca. 80% zekerheid).</p></div>`);
}
function confirmSheet(title, text, act, id) {
  openSheet(title, `<p class="hint" style="font-size:15px">${esc(text)}</p><button class="btn danger" data-act="${act}"${id ? ` data-id="${id}"` : ''}>Bevestigen</button><button class="btn" data-act="close-sheet">Annuleren</button>`);
}

/* ───────────── bestanden lezen ───────────── */
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/).find(l => l.trim()) || '';
  const cnt = c => first.split(c).length - 1;
  const d = [';', ',', '\t'].reduce((a, c) => cnt(c) > cnt(a) ? c : a, ';');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === d) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
}
async function readXlsx(buf, wantTx) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), dec = new TextDecoder();
  let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Geen geldig Excel-bestand');
  const n = dv.getUint16(e + 10, true); let off = dv.getUint32(e + 16, true); const files = {};
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const meth = dv.getUint16(off + 10, true), csz = dv.getUint32(off + 20, true), nl = dv.getUint16(off + 28, true),
      xl = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lo = dv.getUint32(off + 42, true);
    files[dec.decode(u8.subarray(off + 46, off + 46 + nl))] = { meth, csz, lo };
    off += 46 + nl + xl + cl;
  }
  const get = async name => {
    const f = files[name]; if (!f) return null;
    const st = f.lo + 30 + dv.getUint16(f.lo + 26, true) + dv.getUint16(f.lo + 28, true);
    const data = u8.subarray(st, st + f.csz);
    if (f.meth === 0) return dec.decode(data);
    return dec.decode(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  };
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const tags = (el, t) => [...el.getElementsByTagNameNS('*', t)];
  const ss = []; const sst = await get('xl/sharedStrings.xml');
  if (sst) for (const si of tags(xml(sst), 'si')) ss.push(tags(si, 't').map(x => x.textContent).join(''));
  const sheets = Object.keys(files).filter(k => /^xl\/worksheets\/[^/]+\.xml$/.test(k)).sort((a, b) => (parseInt(a.replace(/\D/g, '')) || 0) - (parseInt(b.replace(/\D/g, '')) || 0));
  if (!sheets.length) throw new Error('Geen werkblad gevonden');
  let best = null;
  for (const sh of sheets) {
    const rows = await sheetRows(sh), hdr = (rows[0] || []).map(x => String(x).toLowerCase());
    if (!best) best = rows;
    if (hdr.some(h => /datum|date/.test(h)) && hdr.some(h => /bedrag|amount/.test(h))) { if (wantTx) return rows; }
    if (!wantTx && hdr.some(h => /soort|type/.test(h))) return rows;
  }
  return best;
  async function sheetRows(sheet) {
  const rows = [];
  for (const r of tags(xml(await get(sheet)), 'row')) {
    const row = [];
    for (const c of tags(r, 'c')) {
      const mm = (c.getAttribute('r') || '').match(/^[A-Z]+/); let col = -1;
      if (mm) { col = 0; for (const ch of mm[0]) col = col * 26 + ch.charCodeAt(0) - 64; col--; }
      const t = c.getAttribute('t'), ve = tags(c, 'v')[0]; let v;
      if (t === 's') v = ss[+(ve?.textContent)] ?? '';
      else if (t === 'inlineStr') v = tags(c, 't').map(x => x.textContent).join('');
      else if (t === 'str' || t === 'e' || t === 'b') v = ve?.textContent ?? '';
      else v = ve ? Number(ve.textContent) : '';
      row[col >= 0 ? col : row.length] = v;
    }
    for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
    rows.push(row);
  }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
  }
}
async function readTable(file, wantTx) {
  const buf = await file.arrayBuffer(), u8 = new Uint8Array(buf);
  if (u8[0] === 0x50 && u8[1] === 0x4b) return readXlsx(buf, wantTx);
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('�')) text = new TextDecoder('windows-1252').decode(buf);
  return parseCSV(text);
}
function parseNum(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').trim().replace(/[€\s ]/g, '').replace(/^EUR/i, '').replace(/EUR$/i, '');
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > -1 && ld > -1) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (lc > -1) s = (s.match(/,/g).length > 1 || (LANG_CUR === 'en' && /^[-+]?\d{1,3},\d{3}$/.test(s))) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (ld > -1 && ((s.match(/\./g).length > 1) || /^[-+]?\d{1,3}\.\d{3}$/.test(s))) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return isNaN(n) ? NaN : (neg ? -Math.abs(n) : n);
}
const MONNL = { jan: 0, feb: 1, mrt: 2, maa: 2, mar: 2, apr: 3, mei: 4, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, okt: 9, oct: 9, nov: 10, dec: 11 };
function mkDate(y, m, d) { if (m < 0 || m > 11 || d < 1 || d > 31) return null; const dt = D(y, m, d); return dt.getMonth() === m ? dt : null; }
function parseDate(v) {
  if (typeof v === 'number' && v > 20000 && v < 80000) { const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5); return D(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()); }
  const s = String(v ?? '').trim(); let m;
  if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) return mkDate(+m[1], +m[2] - 1, +m[3]);
  if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/))) { let y = +m[3]; if (y < 100) y += 2000; return mkDate(y, +m[2] - 1, +m[1]); }
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) return mkDate(+m[1], +m[2] - 1, +m[3]);
  if ((m = s.match(/^(\d{1,2})\s+([a-z]{3})[a-z.]*\s+(\d{4})/i))) { const mo = MONNL[m[2].toLowerCase()]; if (mo != null) return mkDate(+m[3], mo, +m[1]); }
  return null;
}
const guessCol = (hdr, re) => hdr.findIndex(h => re.test(String(h).toLowerCase().trim()));

/* Dyme-import */
let IMP = null;
async function onDymeFile(file) {
  try {
    const rows = await readTable(file, true);
    if (rows.length < 2) return toast('Bestand is leeg');
    const hdr = rows[0].map(x => String(x));
    if (isBankHdr(hdr)) return onBankRows(rows);
    if (guessCol(hdr, /^soort|^type$/) >= 0 && guessCol(hdr, /categor|naam/) >= 0) return onBudgetFile(file);   // budgetsjabloon via de importknop
    return toast('Dit bestand is geen bankexport. Download bij ING je af- en bijschrijvingen als CSV.');
    IMP = { rows, hdr, sign: 'neg', map: {
      date: Math.max(0, guessCol(hdr, /datum|date/)), amt: guessCol(hdr, /^bedrag|^amount|waarde|value/), cat: guessCol(hdr, /^categor|^category/) >= 0 ? guessCol(hdr, /^categor|^category/) : guessCol(hdr, /categor/),
      sup: guessCol(hdr, /super|hoofd/),
      desc: guessCol(hdr, /tegenpartij naam|^naam|^name|merchant/) >= 0 ? guessCol(hdr, /tegenpartij naam|^naam|^name|merchant/) : guessCol(hdr, /omschrijving|beschrijving|description|tegenpartij|titel|title/) } };
    if (IMP.map.amt < 0) IMP.map.amt = Math.min(1, hdr.length - 1);
    sheetDymeMap();
  } catch (err) { toast('Kon bestand niet lezen: ' + err.message); }
}

/* ───────────── bankexport (ING) met slimme indeling ─────────────
   Alles gebeurt op het toestel. Volgorde van indelen:
   1. jouw regels (per tegenrekening of winkelnaam, geleerd van je eigen keuzes)
   2. eigen rekeningen en sparen/beleggen → niet meetellen
   3. leren van eerdere transacties (naïeve Bayes op de woorden in de naam)
   4. herkende winkels en diensten (woordenlijst, Dyme-categorieën)
   5. soort betaling (geldautomaat, betaalverzoek, incasso)
   Wat dan nog onduidelijk is, vraagt de app aan jou — en dat onthoudt hij voor de volgende keer. */
const KW = [
  ['Uitgesloten overboekingen', /oranje spaar|spaarrekening|^sparen|eigen rekening/],
  ['Sparen', /trade republic|bunq.*spaar|raisin|lightyear sav/],
  ['Beleggen', /\basn\b.*beleg|beleggen|degiro|meesman|brand new day|saxo|bux\b|peaks|lightyear|etoro|binck/],
  ['Betaalverzoek', /tikkie|betaalverzoek|payment request/],
  ['Restaurants', /restaurant|brasserie|eetcafe|eetcaf|bistro|pizzeria|pizza|sushi|ramen|wok\b|tapas|thuisbezorgd|uber ?eats|deliveroo|takeaway|dominos|domino's|new york pizza|burger|mcdonald|kfc|five guys|febo|kebab|shoarma|steakhouse|grill|trattoria|osteria|poke|dim sum/],
  ['Lunch & koffie', /koffie|coffee|espresso|starbucks|bagels|lunch|bakkerij|bakery|cafe |café|anne&max|anne & max|coffeecompany|douwe egberts cafe|broodjes|kiosk|ah to go|smullers|la place|julia's|bagel/],
  ['Bars & clubs', /\bbar\b|bar |kroeg|proeflokaal|biercafe|club|lounge|cocktail|tap room|taproom|brouwerij|pub\b/],
  ['Alcohol & tabak', /gall ?& ?gall|slijterij|mitra|drankenhandel|tabak|primera|sigaren|vape/],
  ['Boodschappen', /albert heijn|\bah\b|jumbo|lidl|aldi|plus supermarkt|\bplus\b|dirk|dekamarkt|\bcoop\b|spar\b|vomar|hoogvliet|picnic|crisp|ekoplaza|marqt|nettorama|poiesz|boni|jan linders|flink|getir|zapp|amazing oriental|toko|slager|groenteboer|kaas|markt/],
  ['Kleding & accessoires', /zara|h&m|\bhm\b|hennes|uniqlo|\bcos\b|weekday|primark|zalando|about you|c&a|we fashion|only |jack ?& ?jones|nike|adidas|foot ?locker|scotch|suitsupply|arket|mango|massimo dutti|pull&bear|bershka|vans|asos|snipes|omoda|van haren|schoenen|sacha|the sting|costes|g-star|levi|tommy|guess|wehkamp|vinted|sissy-boy|essentiel|shoes/],
  ['Sport', /basic.?fit|sportcity|trainmore|anytime fitness|fit for free|decathlon|padel|tennis|golf|squash|sportschool|gym|yoga|crossfit|zwembad|klimhal|boulder|strava|runner|hardloop|intersport|sport ?2000|bever|anwb winkel/],
  ['Evenementen & uitjes', /pathe|pathé|vue |kinepolis|filmhuis|bioscoop|museum|ticketmaster|eventim|paylogic|ticketswap|tickets|theater|concert|festival|efteling|dierentuin|zoo|escape|bowling|kart|attractie|madurodam|rijksmuseum/],
  ['Hobby\'s', /steam|playstation|nintendo|xbox|game|intertoys|hobby|action\b.*hobby|boekhandel|bruna|ako |waterstones|lego|fotograf|muziek|guitar|gitaar|bol.com.*boek/],
  ['Elektronica', /coolblue|mediamarkt|media markt|apple store|apple\.com(?!\/bill)|bcc|alternate|megekko|samsung|dyson/],
  ['Cadeau\'s', /cadeau|kado|gift|bloem|fleurop|bloemist|rituals|hallmark|douglas|ici paris/],
  ['Winkelen - overig', /hema|action|kruidvat|etos|bol\.com|bol com|amazon|ikea|blokker|xenos|flying tiger|søstrene|sostrene|casa|wibra|zeeman|big bazar|primera|gamma|praxis|karwei|hornbach|welkoop|aliexpress|temu|shein/],
  ['Uiterlijk', /kapper|kapsalon|barber|hairdress|haar|nagel|nail|beauty|schoonheid/],
  ['Huisdieren', /dierenarts|dierenkliniek|dierenspeciaal|pets ?place|petsplace|zooplus|jumper|discus|tom&co|dierenwinkel|hondenschool|hondenuitlaat|pet\b/],
  ['Medicijnen', /apotheek|pharmacy|benu/],
  ['Gezondheidszorg', /tandarts|huisarts|fysio|ziekenhuis|kliniek|mondzorg|orthodont|psycholoog|umc|medisch/],
  ['Oog zorg', /hans anders|pearle|specsavers|eyewish|opticien|lenzen/],
  ['Openbaar vervoer', /\bns\b|ns groep|ns reizigers|ov-chip|ovpay|gvb|\bhtm\b|\bret\b|arriva|connexxion|qbuzz|keolis|ebs|uber|bolt\.eu|\bbolt\b|swapfiets|ov-fiets|greenwheels|check\.|felyx|go sharing/],
  ['Auto', /shell|\bbp\b|esso|tango|tinq|total|texaco|gulf|argos|q-park|parkeren|parking|yellowbrick|easypark|parkmobile|fastned|allego|ionity|vattenfall incharge|shell recharge|tesla|kia|anwb|apk|bandenwissel|carglass|wasstraat|car wash/],
  ['Vakantie & accomodatie', /booking\.com|airbnb|hotel|hostel|transavia|klm|easyjet|ryanair|vueling|lufthansa|corendon|tui|sunweb|expedia|camping|vakantie|schiphol|eurostar|flixbus/],
  ['Streaming diensten', /netflix|spotify|disney|videoland|hbo|max\.com|youtube|apple\.com\/bill|itunes|prime video|amazon prime|viaplay|dazn|audible|storytel/],
  ['Mobiel', /odido|t-mobile|vodafone|\bkpn\b|simyo|lebara|youfone|\bben\b|hollandsnieuwe|tele2|lyca/],
  ['Energie', /eneco|vattenfall|essent|greenchoice|budget ?energie|vandebron|energiedirect|oxxio|dunea|evides|vitens|pwn|waternet|brabant water|ziggo|delta/],
  ['Verzekering', /zilveren kruis|\bcz\b|vgz|menzis|ohra|zorgverzekering|ditzo|centraal beheer|interpolis|unive|univé|\bnn\b|nationale.?nederlanden|aegon|allianz|asr|fbto|inshared|ing verzekering|verzekering/],
  ['Hypotheek & leningen', /hypotheek|duo\b|dienst uitvoering onderwijs|huur|woonstad|vesteda|staedion|haag wonen|vidomes|ymere/],
  ['Vaste lasten - overig', /gemeente|belastingdienst|cjib|waterschap|hoogheemraadschap|vve|contributie|lidmaatschap|abonnement/],
  ['Bank', /kosten oranjepakket|oranjepakket|ing bank.*kosten|rente|bankkosten|creditcard/],
  ['Donaties', /stichting|unicef|kwf|rode kruis|greenpeace|wnf|artsen zonder|amnesty|kika|giro555/],
  ['Boeken, kranten & tijdschriften', /nrc|volkskrant|\bad\b|parool|telegraaf|trouw|fd\.nl|financieele dagblad|blendle|readly|tijdschrift/],
  ['Inrichting & meubilair', /leen bakker|kwantum|jysk|loods ?5|vtwonen|maisons du monde|beter bed|auping|swiss sense|home24|westwing|fonq|eijerkamp/]
];
const STOP = new Set(['bv', 'b.v', 'nv', 'nl', 'nld', 'the', 'van', 'de', 'het', 'en', 'den', 'haag', 'amsterdam', 'rotterdam', 'utrecht', 'via', 'ccv', 'sumup', 'zettle', 'pay', 'nlo', 'ing', 'apple', 'google', 'mollie', 'adyen', 'stripe', 'buckaroo', 'payments', 'payment', 'pas', 'term', 'ideal']);
const normTxt = s => String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
function bankKey(name) {
  const w = normTxt(name).replace(/^(sumup|zettle_?|ccv|sq|pp|paypal|mollie)\s*\*?\s*/, '').replace(/[*_]/g, ' ').replace(/[0-9]+/g, ' ')
    .replace(/[^a-zà-ÿ&'. -]/g, ' ').split(' ').filter(x => x.length > 1 && !STOP.has(x.replace(/\.$/, '')));
  return w.slice(0, 3).join(' ');
}
const tokens = s => [...new Set(normTxt(s).replace(/[0-9]+/g, ' ').split(/[^a-zà-ÿ&']+/).filter(x => x.length > 2 && !STOP.has(x)))];
const oName = t => t.o ? t.o.desc : t.desc;
// Maand (periode) waarin een transactie telt: zelf gekozen, anders de periode van de datum
const txK = (t, P, y) => t.k != null && t.ky === y ? t.k : periodOf(P, fromIso(t.date));
// Werkelijke bedragen per post uit het maandplan (uit de bankimport). Overboekingen terug van de spaarrekening
// tellen negatief; een terugboeking die je ook als 'Geld opnemen' hebt ingevoerd, telt maar één keer.
function lineActuals(y, P) {
  const act = {}, has = Array(12).fill(false), opn = S.moves.filter(m => m.kind === 'opname'), dep = {}, wd = {}, debt = {};
  for (const t of S.tx) {
    if (t.src !== 'bank') continue;
    const k = txK(t, P, y); if (k < 0 || k > 11) continue; has[k] = true;
    const g = txTarget(t);
    if (g && g.startsWith('debt:')) { const d = (S.debts || []).find(x => 'debt:' + x.id === g); if (d) (debt[d.id] = debt[d.id] || z12())[k] += d.kind === 'uitlening' ? -t.amt : t.amt; continue; }
    if (!g || !g.startsWith('line:')) continue;
    const l = S.lines.find(x => 'line:' + x.id === g); if (!l) continue;
    if (l.type === 'sparen' && t.amt < 0 && opn.some(m => Math.abs(m.amt + t.amt) < 0.01 && Math.abs(dayDiff(fromIso(m.date), fromIso(t.date))) <= 5)) continue;
    (act[l.id] = act[l.id] || z12())[k] += l.type === 'inkomen' ? -t.amt : t.amt;
    if (l.type === 'sparen') { if (t.amt > 0) (dep[l.id] = dep[l.id] || z12())[k] += t.amt; else (wd[l.id] = wd[l.id] || z12())[k] -= t.amt; }
  }
  return { act, has, dep, wd, debt };
}
// storting deze maand: gepland (of meer als je al meer hebt overgemaakt) min wat je er deze maand weer af hebt gehaald
function curSpaar(l, k, A, plan) {
  const dep = A.dep && A.dep[l.id] ? A.dep[l.id][k] : 0, wd = A.wd && A.wd[l.id] ? A.wd[l.id][k] : 0;
  return r2(Math.max(plan, dep) - wd);
}
// Rekeningen: de hoofdrekening (alle berekeningen zoals altijd) + extra spaarrekeningen (bezitting soort 'rek')
const mainAcc = () => S.settings.accName || 'Trade Republic';
const extAccs = () => S.assets.filter(a => a.type === 'rek');
const belegAccs = () => S.assets.filter(a => isBeleg(a));
// rekening waar een spaar-/beleggingspost naartoe gaat: '' = hoofdrekening, anders id van de rekening/belegging
function lineAcc(l) {
  if (l.acc != null && (l.acc === '' || S.assets.some(a => a.id === l.acc))) return l.type === 'sparen' || l.acc ? l.acc : '';
  if (l.type === 'sparen') return (extAccs().find(a => a.line === l.id) || {}).id || '';
  if (isInv(l)) return (belegAccs().find(a => assetLines(a).some(x => x.id === l.id)) || {}).id || '';
  return '';
}
const accLabel = id => id === '' ? mainAcc() : ((S.assets.find(a => a.id === id) || {}).name || '');
const potsOf = acc => (S.savPots || []).filter(p => !p.sys && (p.acc || '') === acc);
const extLineIds = () => { const ids = new Set(extAccs().map(a => a.line).filter(x => x && x !== 'none')), ex = new Set(extAccs().map(a => a.id));
  for (const l of S.lines) if (l.type === 'sparen') { if (l.acc && ex.has(l.acc)) ids.add(l.id); else if (l.acc === '') ids.delete(l.id); }
  return ids; };
function planActual(pl, A, cur) {   // plan met werkelijke bedragen voor voorbije maanden
  const q = { ...pl, inkomen: [...pl.inkomen], vast: [...pl.vast], sparen: [...pl.sparen], overboeking: [...pl.overboeking], vrij: [...pl.vrij] };
  for (let k = 0; k < Math.min(cur, 12); k++) {
    if (!A.has[k]) continue;
    for (const l of S.lines) {
      const plan = l.rest ? pl.restM[k] : +l.m[k] || 0, a = A.act[l.id] ? A.act[l.id][k] : 0, d = a - plan; if (!d) continue;
      q[l.type][k] += d; q.vrij[k] += l.type === 'inkomen' ? d : -d;
    }
    for (const db of S.debts || []) {   // hypotheek/lening: werkelijk betaald in plaats van gepland
      const a = A.debt && A.debt[db.id] ? A.debt[db.id][k] : null; if (a == null) continue;
      const plan = db.inExp && pl.debt && pl.debt[db.id] ? pl.debt[db.id][k] : 0, d = a - plan; if (!d) continue;
      if (db.kind === 'uitlening') { q.inkomen[k] += d; q.vrij[k] += d; } else { q.vast[k] += d; q.vrij[k] -= d; }
    }
  }
  // lopende maand: haal je in de maand weer geld van je spaarrekening, dan zakt die storting mee
  if (cur >= 0 && cur < 12) for (const l of S.lines) if (l.type === 'sparen') {
    const plan = l.rest ? pl.restM[cur] : +l.m[cur] || 0, d = curSpaar(l, cur, A, plan) - plan;
    if (d) { q.sparen[cur] += d; q.vrij[cur] -= d; }
  }
  q.sparenNow = [...q.sparen];
  if (cur >= 0 && cur < 12) for (const l of S.lines) if (l.type === 'sparen' && l.rest) {
    const dep = A.dep && A.dep[l.id] ? A.dep[l.id][cur] : 0, wd = A.wd && A.wd[l.id] ? A.wd[l.id][cur] : 0;
    q.sparenNow[cur] += r2(dep - wd) - curSpaar(l, cur, A, pl.restM[cur]);
  }
  // stortingen naar een andere spaarrekening gaan niet naar de hoofdrekening
  q.ext = z12(); pl.ext = z12(); const ex = extLineIds();
  for (const l of S.lines) if (l.type === 'sparen' && ex.has(l.id)) for (let k = 0; k < 12; k++) {
    const plan = l.rest ? pl.restM[k] : +l.m[k] || 0; pl.ext[k] += plan;
    q.ext[k] += k < cur && A.has[k] ? (A.act[l.id] ? A.act[l.id][k] : 0) : k === cur ? curSpaar(l, k, A, plan) : plan;
  }
  return q;
}
const txTarget = t => t.bud !== undefined ? t.bud : S.catMap[t.cat];
function ruleFor(t) {
  const R = S.rules || {};
  if (t.iban && R['iban:' + t.iban]) return R['iban:' + t.iban];
  const k = bankKey(oName(t)); return k && R['n:' + k] ? R['n:' + k] : null;
}
/* Kruisposten: overboekingen tussen je eigen rekeningen. Tellen nergens mee (niet in budgetten, niet in saldo).
   Herkend aan tegenrekening of naam uit je lijst (Instellingen → Transacties → Kruisposten). */
function isKruis(t) {
  const L = S.kruis || []; if (!L.length) return false;
  const nm = normTxt(oName(t));
  return L.some(x => x.startsWith('iban:') ? t.iban && x === 'iban:' + t.iban : nm.includes(x.slice(2)));
}
function addKruis(t) {
  S.kruis = S.kruis || [];
  const k = t.iban ? 'iban:' + t.iban : (normTxt(oName(t)) ? 'n:' + normTxt(oName(t)) : null);
  if (k && !S.kruis.includes(k)) S.kruis.push(k);
}
function validTarget(v) {
  if (v === '__ignore' || v === '__kruis' || v === '__extra' || v === '__uit' || v === '__deel') return true;
  if (v && v.startsWith('deel:')) return S.tx.some(t => t.bud === '__deel' && 'deel:' + t.id === v);
  if (v && v.startsWith('pot:')) return S.pots.some(p => 'pot:' + p.id === v);
  if (v && v.startsWith('line:')) return S.lines.some(l => 'line:' + l.id === v);
  if (v && v.startsWith('res:')) return S.moves.some(m => m.kind === 'opname' && 'res:' + m.id === v);
  if (v && v.startsWith('debt:')) return (S.debts || []).some(d => 'debt:' + d.id === v);
  return S.dyme.some(d => d.id === v);
}
function trainNB() {
  const nb = { cls: {}, tok: {}, V: new Set() };
  for (const t of S.tx) {
    const c = txTarget(t); if (!c || !validTarget(c)) continue;
    const ts = tokens(t.desc + ' ' + (t.memo || '')); if (!ts.length) continue;
    nb.cls[c] = (nb.cls[c] || 0) + 1; nb.tok[c] = nb.tok[c] || { _n: 0 };
    for (const w of ts) { nb.tok[c][w] = (nb.tok[c][w] || 0) + 1; nb.tok[c]._n++; nb.V.add(w); }
  }
  return nb;
}
function nbGuess(nb, text) {
  const ts = tokens(text).filter(w => nb.V.has(w)); if (!ts.length) return null;
  const N = sum(Object.values(nb.cls)), V = nb.V.size, sc = [];
  for (const [c, n] of Object.entries(nb.cls)) {
    let l = Math.log(n / N); for (const w of ts) l += Math.log(((nb.tok[c][w] || 0) + 0.5) / (nb.tok[c]._n + 0.5 * V));
    sc.push([c, l, ts.filter(w => nb.tok[c][w]).length]);
  }
  sc.sort((a, b) => b[1] - a[1]);
  const mx = sc[0][1], z = sum(sc.map(x => Math.exp(x[1] - mx))), p = 1 / z;
  return p >= 0.8 && sc[0][2] >= 1 && nb.cls[sc[0][0]] >= 2 ? { c: sc[0][0], p } : null;
}
function potByName(re) { const p = S.pots.find(x => !x.sys && re.test(x.name.toLowerCase())); return p ? 'pot:' + p.id : null; }
// Eén transactie indelen → { cat, target, how, why }
function classify(t, ctx) {
  const name = normTxt(t.desc), memo = normTxt(t.memo), all = name + ' ' + memo, credit = t.amt < 0;
  // geld van spaarrekening naar lopend: koppelen aan een gereserveerde opname (zelfde bedrag, rond dezelfde datum)
  if (credit) {
    const used = ctx.usedRes || (ctx.usedRes = new Set());
    if (ctx.resPick && ctx.resPick.has(t)) return { cat: 'Uitgesloten overboekingen', target: 'res:' + ctx.resPick.get(t), how: 'herkend', why: 'gereserveerde opname' };
    const left = ctx.resLeft || (ctx.resLeft = Object.fromEntries(S.moves.filter(m => m.kind === 'opname' && m.res).map(m => [m.id, resLeft(m)])));
    const ok = m => m.kind === 'opname' && m.res && left[m.id] > 0.5 && dayDiff(fromIso(m.date), fromIso(t.date)) >= -3 && dayDiff(fromIso(m.date), fromIso(t.date)) <= 30;
    const rs = S.moves.find(m => ok(m) && Math.abs(left[m.id] + t.amt) <= Math.max(0.01, left[m.id] * 0.01)) || S.moves.find(m => ok(m) && -t.amt <= left[m.id] + 0.01);
    if (rs) { used.add(rs.id); left[rs.id] = r2(left[rs.id] + t.amt); return { cat: 'Uitgesloten overboekingen', target: 'res:' + rs.id, how: 'herkend', why: 'gereserveerde opname' }; }
  }
  const sr = sigRuleFor(t); if (sr) return { cat: t.cat, target: sr, how: 'regel', why: 'jouw regel' };
  const r = ruleFor(t); if (r && validTarget(r)) return { cat: t.cat, target: r, how: 'regel', why: 'jouw regel' };
  if (isKruis(t)) return { cat: 'Uitgesloten overboekingen', target: '__kruis', how: 'herkend', why: 'kruispost' };
  // terugkerend: zelfde tegenpartij, (bijna) zelfde bedrag, ongeveer een maand eerder
  const key = bankKey(t.desc), td = fromIso(t.date);
  const prev = ctx.hist.filter(x => (t.iban ? x.iban === t.iban : key && bankKey(oName(x)) === key) && Math.sign(x.amt) === Math.sign(t.amt) &&
    Math.abs(x.amt - t.amt) <= Math.max(1, Math.abs(t.amt) * 0.1) && dayDiff(fromIso(x.date), td) >= 20 && dayDiff(fromIso(x.date), td) <= 70)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (prev && validTarget(txTarget(prev))) return { cat: prev.cat, target: txTarget(prev), how: 'terugkerend', why: `zoals ${dShort(fromIso(prev.date))}` };
  // bedrag past precies bij een post uit je maandplan (vaste last, overboeking, sparen of inkomen)
  if (t.code !== 'BA' || credit) {
    const k = periodOf(ctx.P, td), kk = Math.max(0, Math.min(11, k < 0 ? (td.getFullYear() < ctx.y ? 0 : 11) : k));
    const types = credit ? ['inkomen'] : ['vast', 'overboeking', 'sparen'];
    const ln = S.lines.find(l => types.includes(l.type) && !l.rest && (+l.m[kk] || 0) > 0 && Math.abs((+l.m[kk]) - Math.abs(t.amt)) <= Math.max(0.5, (+l.m[kk]) * 0.005));
    if (ln) return { cat: credit ? 'Salaris' : 'Vaste lasten - overig', target: 'line:' + ln.id, how: 'herkend', why: `bedrag ${ln.name}` };
  }
  if (t.iban && ctx.own.has(t.iban)) return { cat: 'Uitgesloten overboekingen', how: 'herkend', why: 'eigen rekening' };
  for (const p of S.pots) if (!p.sys && p.name.length >= 4 && new RegExp('(^|[^a-zà-ÿ])' + p.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-zà-ÿ])').test(name)) return { cat: t.cat, target: 'pot:' + p.id, how: 'herkend', why: 'naam jaarbudget' };
  if (credit) {
    if (/salaris|loon|salary|wage/.test(all)) { const sl = S.lines.find(l => l.type === 'inkomen' && /salaris|loon|salary/i.test(l.name)) || S.lines.find(l => l.type === 'inkomen');
      return { cat: 'Salaris', target: sl ? 'line:' + sl.id : undefined, how: 'herkend', why: 'inkomen' }; }
    if (/tikkie|betaalverzoek/.test(all)) return { cat: 'Terugbetaling', how: 'herkend', why: 'terugbetaling' };
  }
  const g = nbGuess(ctx.nb, t.desc + ' ' + (t.memo || '')); if (g) return { cat: t.cat, target: g.c, how: 'geleerd', why: 'eerdere keuzes' };
  for (const [c, re] of KW) if (re.test(name) || (t.code !== 'BA' && re.test(memo.slice(0, 160)))) {
    if (c === 'Uiterlijk') { const p = potByName(/kap|haar|hair|barb/); if (p) return { cat: c, target: p, how: 'herkend', why: 'kapper' }; }
    if (c === 'Huisdieren') { const p = potByName(/huisdier|hond|kat\b|dier|pet/); if (p) return { cat: c, target: p, how: 'herkend', why: 'huisdier' }; }
    return { cat: c, how: 'herkend', why: c };
  }
  if (credit) return { cat: 'Overig inkomen', how: 'herkend', why: 'bijschrijving' };
  if (/geldautomaat|cash machine|opname/.test(t.kindTxt)) return { cat: 'Geld opnemen', how: 'herkend', why: 'geldautomaat' };
  if (/incasso|direct debit/.test(t.kindTxt)) return { cat: 'Vaste lasten - overig', how: 'herkend', why: 'incasso' };
  if (/online bankieren|overschrijving|transfer|online banking/.test(t.kindTxt) && !/ideal/.test(t.kindTxt)) return { cat: 'Overige overboekingen', how: 'onzeker', why: 'overboeking' };
  return { cat: 'Ongecategoriseerd', how: 'onzeker', why: 'onbekend' };
}
const isBankHdr = hdr => { const h = hdr.map(x => normTxt(x)); return (h.includes('af bij') || h.includes('debit/credit')) && h.some(x => /naam \/ omschrijving|name \/ description/.test(x)); };
let BIMP = null;
/* ───────────── bankkoppeling via je eigen servertje (Cloudflare Worker + Enable Banking) ─────────────
   Adres en wachtwoord staan alleen op dit toestel (niet in de back-up). Per rekening kies je: transacties inlezen,
   of alleen het saldo bijhouden voor een rekening in de app. Transacties lopen door dezelfde import als een CSV. */
const BK_KEY = 'jaarbudget.bank';
const bankCfg = () => { try { return JSON.parse(localStorage.getItem(BK_KEY) || 'null') || {}; } catch (e) { return {}; } };
const bankCfgSet = c => { try { localStorage.setItem(BK_KEY, JSON.stringify(c)); } catch (e) {} };
async function bankApi(path, body) {
  const c = bankCfg(); if (!c.url || !c.token) throw new Error(T('Geen bankkoppeling ingesteld'));
  const r = await fetch(c.url.replace(/\/+$/, '') + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || ('Fout ' + r.status)); return j;
}
const BANK_LIST = [['ING', 'NL'], ['ASN Bank', 'NL'], ['Trade Republic', 'DE'], ['ABN AMRO', 'NL'], ['Rabobank', 'NL'], ['bunq', 'NL'], ['SNS', 'NL'], ['Revolut', 'LT']];
let BK = { accounts: null, err: '' };
// banken die je kunt koppelen: vaste lijst plus alle banken van de bankserver (bewaard, ververst eens per week)
const ASPSP_C = ['NL', 'BE', 'DE', 'LT'];
const bankNames = () => [...new Set([...BANK_LIST.map(([n]) => n), ...((S.settings.aspsps || {}).list || []).map(([n]) => n)])].sort((a, b) => a.localeCompare(b, LOC, { sensitivity: 'base' }));
const bankMatch = nm => { const n = normTxt(nm || ''); if (!n) return null; const L = [...BANK_LIST, ...((S.settings.aspsps || {}).list || [])];
  return L.find(([b]) => normTxt(b) === n) || L.find(([b]) => bankFw(b) === bankFw(nm)) || null; };
async function aspspRefresh() { const c = S.settings.aspsps; if (!bankCfg().url || (c && Date.now() - c.at < 7 * 864e5)) return;
  const list = []; for (const cc of ASPSP_C) try { const r = await bankApi('/aspsps?country=' + cc); for (const a of r.aspsps || []) list.push([a.name, a.country || cc]); } catch (e) { return; }
  if (list.length) { S.settings.aspsps = { at: Date.now(), list }; save(); const dl = $('#bank-dl'); if (dl) dl.innerHTML = bankNames().map(n => `<option value="${esc(n)}">`).join(''); } }
// Rekeningen in je account: elke rekening hoort vast bij een bank (niet te wijzigen) en heeft een eigen naam.
const bankFw = x => normTxt(x || '').split(' ')[0];
const bankOf = nm => { const n = normTxt(nm || ''), h = BANK_LIST.find(([b]) => n.includes(normTxt(b)) || bankFw(b) === bankFw(nm)); return h ? h[0] : ''; };
function myAccounts() {
  const st = S.settings, L = [];
  if (st.dailyBank) L.push({ key: 'pay', kind: 'pay', bank: bankOf(st.dailyBank) || st.dailyBank, name: st.dailyNick || st.dailyBank });
  L.push({ key: 'main', kind: 'sav', bank: st.accBank || bankOf(mainAcc()), name: mainAcc() });
  for (const a of extAccs()) L.push({ key: a.id, kind: 'sav', bank: a.bank || bankOf(a.name), name: a.name });
  return L;
}
function bankLinks() {
  const map = S.settings.bankUid || {}, out = {}, used = new Set();
  const accs = BK.accounts || [];
  for (const A of myAccounts()) { const u = map[A.key]; if (u && accs.some(x => x.uid === u)) { out[A.key] = u; used.add(u); } }
  for (const A of myAccounts()) { if (out[A.key]) continue; const x = accs.find(x => !used.has(x.uid) && bankFw(x.bank) === bankFw(A.bank)); if (x) { out[A.key] = x.uid; used.add(x.uid); } }
  return out;
}
function bankBar(key) {
  const A = myAccounts().find(x => x.key === key); if (!A) return '';
  const c = bankCfg(), u = bankLinks()[key], acc = u && (BK.accounts || []).find(x => x.uid === u);
  const cands = (BK.accounts || []).filter(x => bankFw(x.bank) === bankFw(A.bank));
  const hit = bankMatch(A.bank);
  if (acc && acc.expired) return `<div class="bk-bar exp"><span class="neg">${T('Koppeling verlopen')}</span><small>${T('De bank vraagt om opnieuw in te loggen.')}</small></div>${hit ? `<button class="btn primary bk-link" data-act="bank-link" data-bank="${hit[0]}|${hit[1]}">${T('Opnieuw koppelen')}</button>` : ''}`;
  if (acc) { const soon = acc.valid_until && (new Date(acc.valid_until) - Date.now()) / 864e5 < 14;
    return `<div class="bk-bar on"><span class="pos">✓ ${T('Gekoppeld')}</span><small translate="no">${esc(acc.iban || '')}${acc.valid_until ? ` · <span class="${soon ? 'neg' : ''}">${T('tot')} ${dShort(new Date(acc.valid_until))}</span>` : ''}</small></div>
      ${cands.length > 1 ? `<label class="fld"><span>${T('Rekening bij de bank')}</span><select class="bk-pick" data-key="${key}">${cands.map(x => `<option value="${x.uid}"${x.uid === u ? ' selected' : ''}>${esc(x.iban || x.name || x.uid)}</option>`).join('')}</select></label>` : ''}
      ${soon && hit ? `<button class="btn" data-act="bank-link" data-bank="${hit[0]}|${hit[1]}">${T('Koppeling vernieuwen')}</button>` : ''}`; }
  if (!hit) return '';
  return `<button class="btn primary bk-link" data-act="bank-link" data-bank="${hit[0]}|${hit[1]}">${T('Bank koppelen')}</button>`;
}
function bankRoles() { const L = bankLinks(), r = {}; for (const [k, u] of Object.entries(L)) r[u] = k; return r; }
async function sheetBank(reload) {
  const c = bankCfg();
  if (c.url && (reload || !BK.accounts)) await bankLoad();
  const ok = c.url && BK.accounts && !BK.err && !BK.edit;
  openSheet(T('Server bankkoppelingen'), ok ? `<div class="bk-ok"><span class="pos">✓ ${T('Verbonden')}</span><button class="btn-link" data-act="bank-edit">${T('Wijzigen')}</button></div>`
    : `<div class="card tight"><label class="fld"><span>${T('Adres servertje')}</span><input id="bk-url" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://….workers.dev" value="${esc(c.url || '')}"></label>
      <label class="fld"><span>${T('Wachtwoord')}</span><input id="bk-tok" type="password" autocomplete="off" value="${esc(c.token || '')}"></label>
      <button class="btn" data-act="bank-save">${T('Opslaan en testen')}</button></div>${BK.err ? `<p class="intro wrn">${esc(BK.err)}</p>` : ''}`, { kind: 'bank' });
}
async function bankLoad() { try { BK.accounts = (await bankApi('/accounts')).accounts || []; BK.err = '';
    const L = bankLinks(), keys = Object.keys(L).filter(k => !(BK.accounts.find(a => a.uid === L[k]) || {}).expired).sort();   // onthouden welke rekeningen gekoppeld zijn
    if (JSON.stringify(keys) !== JSON.stringify(S.settings.bankLinked || [])) { S.settings.bankLinked = keys; save(); }
  } catch (e) { BK.accounts = []; BK.err = e.message; } }
// terug van de bank (?code=…&state=jb…): sessie maken
async function bankReturn() {
  const q = new URLSearchParams(location.search), code = q.get('code'), st = q.get('state') || '';
  if (!code || !st.startsWith('jb')) return;
  history.replaceState(null, '', location.pathname);
  // na het inloggen opent iOS dit vaak in Safari i.p.v. in de app: het servertje maakt de koppeling, de app ziet hem daarna vanzelf
  let host = ''; try { host = atob(st.split('.')[2]); } catch (e) {}
  const show = (ok, msg) => { const d = document.createElement('div'); d.className = 'bk-done';
    d.innerHTML = `<div><div class="bk-big ${ok ? 'pos' : 'neg'}">${ok ? '✓' : '!'}</div><b>${esc(msg)}</b><p>${ok ? T('Ga terug naar de app op je beginscherm.') : T('Probeer het opnieuw vanuit de app.')}</p></div>`;
    document.body.appendChild(d); };
  if (!st.startsWith('jb.')) return show(false, T('Servertje is nog de oude versie: plak de nieuwe worker.js in Cloudflare'));
  if (!/^https:\/\/[a-z0-9.-]+\.workers\.dev$/.test(host)) return show(false, T('Koppelen mislukt'));
  try { const r = await fetch(host + '/callback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, state: st }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status);
    BK.accounts = null; show(true, T('{} gekoppeld').replace('{}', j.bank)); }
  catch (e) { show(false, T('Koppelen mislukt') + ': ' + e.message); }
}
async function bankFetch(quiet) {
  if (BK.busy) return; BK.busy = true;
  try { await bankFetch1(quiet); } finally { BK.busy = false; }
}
// automatisch ophalen bij openen (hooguit elke 4 uur; banken staan zonder jou maar 4x per dag toe)
function bankAuto() {
  const c = bankCfg(); if (!c.url || !c.token || !S.settings.wizDone && PROF.wiz) return;
  if ((Date.now() - (c.last || 0) < 4 * 36e5 && (S.settings.payBal || !S.settings.dailyBank)) || $('#sheet-root .sheet')) return;
  bankCfgSet({ ...c, last: Date.now() }); bankFetch(true);
}
// per gekoppelde rekening kiezen wat je ophaalt: transacties en/of saldo
const bankOpt = k => ({ tx: true, bal: true, ...((S.settings.bankOpt || {})[k] || {}) });
const bankOptField = k => (S.settings.bankLinked || []).includes(k) ? `<div class="lbl" style="margin:16px 0 4px">${T('Ophalen bij de bank')}</div>
  <label class="chk"><input type="checkbox" class="bank-opt" data-k="${k}" data-o="tx"${bankOpt(k).tx ? ' checked' : ''}> <span>${T('Transacties ophalen')}</span></label>
  <label class="chk"><input type="checkbox" class="bank-opt" data-k="${k}" data-o="bal"${bankOpt(k).bal ? ' checked' : ''}> <span>${T('Saldo ophalen')}</span></label>` : '';
async function bankFetch1(quiet) {
  const say = m => { if (!quiet) toast(m); };
  await bankLoad(); if (BK.err) return say(BK.err);
  const roles = bankRoles(), acc = (BK.accounts || []).filter(a => roles[a.uid] && !a.expired), exp = (BK.accounts || []).filter(a => roles[a.uid] && a.expired);
  if (exp.length && !quiet) toast(T('Koppeling verlopen') + ': ' + [...new Set(exp.map(a => a.bank))].join(', '));
  if (!acc.length) return say(T('Nog geen rekening gekoppeld'));
  if (!quiet) { bankCfgSet({ ...bankCfg(), last: Date.now() }); toast(T('Ophalen…')); }
  const d = iso(today()), y = S.settings.year, from0 = S.settings.bankFrom || {}, from1 = { ...from0 };
  const hdr = ['Date', 'Name / Description', 'Account', 'Counterparty', 'Code', 'Debit/credit', 'Amount (EUR)', 'Transaction type', 'Notifications', 'SavAcc'];
  const rows = [hdr], sav = []; let nSaldo = 0;
  const lastPay = S.tx.filter(t => t.src === 'bank' && !t.spaar && !t.acc).map(t => t.date).sort().pop();
  for (const a of acc) { const k = roles[a.uid];
    const O = bankOpt(k);
    if (k === 'pay' && O.bal) try { const B = (await bankApi('/balances?uid=' + encodeURIComponent(a.uid))).balances || [];   // betaalrekening: alleen het saldo bewaren voor je vermogen
      const b = ['ITAV', 'CLAV', 'XPCD', 'CLBD', 'ITBD'].map(t => B.find(x => x.balance_type === t)).find(Boolean) || B[0];
      if (b) { S.settings.payBal = { v: r2(parseFloat(b.balance_amount.amount)), d }; nSaldo++; } } catch (e) { say(a.bank + ': ' + (e.message === 'expired' ? T('Koppeling verlopen') : e.message)); }
    if (k !== 'pay' && O.bal) try { const B = (await bankApi('/balances?uid=' + encodeURIComponent(a.uid))).balances || [];
      const b = ['ITAV', 'CLAV', 'XPCD', 'CLBD', 'ITBD'].map(t => B.find(x => x.balance_type === t)).find(Boolean) || B[0];
      if (b) { const v = r2(parseFloat(b.balance_amount.amount));
        if (k === 'main') { if (y === bY(d)) { const e = S.moves.find(x => x.kind === 'kas' && x.saldo != null && x.date === d);
          if (e) Object.assign(e, { saldo: v }); else S.moves.push({ id: uid(), kind: 'kas', date: d, amt: 0, saldo: v, note: 'bank' }); recomputeKas(); nSaldo++; } }
        else { const A = S.assets.find(x => x.id === k); if (A) { A.vals = (A.vals || []).filter(x => x.date !== d); A.vals.push({ id: uid(), date: d, amt: v }); nSaldo++; } } } }
      catch (e) { say(a.bank + ': ' + (e.message === 'expired' ? T('Koppeling verlopen') : e.message)); }
    const from = k === 'pay' ? (lastPay || `${yS(y)}`) : (from0[a.uid] || d);   // spaarrekening: vanaf de dag van koppelen
    if (!O.tx) { if (k !== 'pay') from1[a.uid] = d; continue; }   // geen transacties voor deze rekening: later aanzetten haalt alleen nieuwe op
    try { const L = (await bankApi(`/transactions?uid=${encodeURIComponent(a.uid)}&from=${from}`)).transactions || [];
      for (const t of L) { if (t.status && t.status !== 'BOOK') continue;
        const out = t.credit_debit_indicator === 'DBIT', cp = out ? t.creditor : t.debtor, cpa = out ? t.creditor_account : t.debtor_account;
        const memo = [].concat(t.remittance_information || []).join(' '), bd = t.booking_date || t.value_date || t.transaction_date || '';
        const row = [bd.replace(/-/g, ''), (cp && cp.name) || memo.slice(0, 60) || T('Onbekend'), a.iban || '', (cpa && cpa.iban) || '', '', out ? 'Debit' : 'Credit',
          String(Math.abs(parseFloat(t.transaction_amount.amount))).replace('.', ','), (t.bank_transaction_code && t.bank_transaction_code.description) || '', memo, k === 'pay' ? '' : k];
        if (k === 'pay') rows.push(row); else { sav.push(row); if (bd > (from1[a.uid] || '')) from1[a.uid] = bd; } }
      if (k !== 'pay' && !from1[a.uid]) from1[a.uid] = d; }
    catch (e) { say(a.bank + ': ' + (e.message === 'expired' ? T('Koppeling verlopen') : e.message)); } }
  S.settings.bankFrom = from1;
  if (sav.length) { const q = S.savQueue || [], kk = r => r.join('|'), have = new Set([...q.map(kk), ...(S.savSkip || [])]); for (const r of sav) if (!have.has(kk(r))) { q.push(r); have.add(kk(r)); } S.savQueue = q; }
  save(); render();
  if (rows.length > 1) { const t0 = toast; if (quiet) toast = () => {}; try { onBankRows(rows); } finally { toast = t0; } }
  else say(nSaldo ? T('Saldi bijgewerkt · geen nieuwe transacties') : T('Geen nieuwe transacties'));
}
function onBankRows(rows) {
  const h = rows[0].map(x => normTxt(x)), col = re => h.findIndex(x => re.test(x));
  const C = { date: col(/^datum|^date/), name: col(/naam|name/), acc: col(/^rekening$|^account$/), iban: col(/tegenrekening|counterparty/), code: col(/^code$/),
    ab: col(/af bij|debit\/credit/), amt: col(/bedrag|amount/), kind: col(/mutatiesoort|transaction type/), memo: col(/mededelingen|notifications/), sav: col(/^savacc$/) };
  const own = new Set(S.ownIbans || []), items = [];
  for (const r of rows.slice(1)) if (C.acc >= 0 && r[C.acc]) own.add(String(r[C.acc]).replace(/\s/g, '').toUpperCase());
  for (const r of rows.slice(1)) {
    const dt = parseDate(r[C.date]), a = parseNum(r[C.amt]); if (!dt || isNaN(a)) continue;
    const af = /^(af|debit)/i.test(String(r[C.ab] || 'af').trim());
    let memo = String(r[C.memo] ?? '').replace(/\s+/g, ' ').trim();
    const om = memo.match(/omschrijving:\s*(.*?)(?:\s+(?:iban|kenmerk|valutadatum|machtiging|incassant|naam):|$)/i) || memo.match(/description:\s*(.*?)(?:\s+(?:iban|reference|value date):|$)/i);
    const t = { date: iso(dt), amt: r2(af ? Math.abs(a) : -Math.abs(a)), desc: String(r[C.name] ?? '').trim().slice(0, 100),
      memo: (om ? om[1] : memo).slice(0, 140), iban: String(r[C.iban] ?? '').replace(/\s/g, '').toUpperCase(), code: String(r[C.code] ?? '').trim().toUpperCase(),
      kindTxt: normTxt(r[C.kind]), src: 'bank', ...(C.sav >= 0 && r[C.sav] ? { sav: String(r[C.sav]), rk: r.join('|') } : {}) };
    const al = S.aliases && S.aliases[normTxt(t.desc)]; if (al) { t.o = { desc: t.desc, date: t.date }; t.desc = al; }   // eigen naam (onthouden)
    items.push(t);
  }
  if (!items.length) return toast('Geen transacties gevonden in dit bestand');
  // dubbele overslaan (ook als je overlappende periodes inleest)
  const key = t => `${t.o ? t.o.date : t.date}|${t.amt}|${t.o ? t.o.desc : t.desc}|${t.memo}`, have = {}, seen = {};
  for (const t of S.tx) if (t.src === 'bank' && !(t.gid && t.pi)) { const k = t.pk || key(t); have[k] = (have[k] || 0) + 1; }   // gesplitst = één transactie
  const goneN = {}; for (const k of S.txGone || []) goneN[k] = (goneN[k] || 0) + 1;  // eerder bewust verwijderd: eerst vragen
  for (const t of (S.pending && S.pending.items) || []) { const k = key(t); have[k] = (have[k] || 0) + 1; }  // nog te bekijken (later afmaken)
  for (const k of S.txSkip || []) have[k] = (have[k] || 0) + 1;   // eerder met 'Hele import verwijderen' weggegooid: nooit meer tonen
  const nb = trainNB(), fresh = [], gone = [], dupRk = []; let dup = 0;
  for (const t of items) { const k = key(t); seen[k] = (seen[k] || 0) + 1; if (seen[k] <= (have[k] || 0)) { dup++; if (t.rk) dupRk.push(t.rk); continue; } if (seen[k] - (have[k] || 0) <= (goneN[k] || 0)) { t.goneKey = k; gone.push(t); continue; } fresh.push(t); }
  if (dupRk.length) { S.savSkip = [...new Set([...(S.savSkip || []), ...dupRk])].slice(-5000); save(); render(); }   // spaarrekening: al ingelezen of weggegooid → niet steeds opnieuw in de melding
  const go = { fresh, dup, own, nb, rows };
  if (gone.length) { BGONE = { ...go, gone, pick: {} }; return sheetBankGone(); }
  bankAfterDedupe(go);
}
let BGONE = null;
function sheetBankGone() {
  const g = BGONE.gone;
  openSheet('Eerder verwijderd', `<p class="hint">${T(g.length === 1 ? 'Deze transactie had je eerder verwijderd. Vink aan wat je toch opnieuw wilt inlezen.' : 'Deze {} transacties had je eerder verwijderd. Vink aan wat je toch opnieuw wilt inlezen.').replace('{}', g.length)}</p>
    <div class="card tight">${g.map((t, i) => `<label class="txr grp-pick"><input type="checkbox" data-gone="${i}"${BGONE.pick[i] ? ' checked' : ''}><span class="t"><b translate="no">${esc(t.desc)}</b><span>${dShort(fromIso(t.date))} ${String(bY(t.date))}</span></span><span class="a ${t.amt < 0 ? 'pos' : ''}">${t.amt < 0 ? '+' + eur2(-t.amt) : eur2(t.amt)}</span></label>`).join('')}</div>
    <button class="btn primary" data-act="bank-gone-go">Verder</button>`, { kind: 'bankgone' });
}
function bankAfterDedupe({ fresh, dup, own, nb, rows }) {
  if (!fresh.length) { if (S.pending && S.pending.items.length) return bankResume(); return toast('Geen nieuwe transacties — alles was al ingelezen'); }
  // Periode kiezen: alleen het budgetjaar, en niet de periode die al via Dyme is ingelezen (anders dubbel)
  const y = S.settings.year, y0 = `${yS(y)}`, y1 = `${yE(y)}`, P = periods(y);
  const dy = S.tx.filter(x => x.src !== 'bank' && x.src !== 'hand' && x.date >= y0 && x.date <= y1).map(x => x.date).sort().pop();
  const def = dy ? iso(addDays(fromIso(dy), 1)) : y0;
  fresh.sort((a, b) => a.date.localeCompare(b.date));
  BPRE = { fresh, dup, own, nb, P, y0, y1, dy, from: def < y0 ? y0 : def, rows };
  if (fresh[0].date < BPRE.from || fresh[fresh.length - 1].date > y1) return sheetBankFrom();
  bankClassify(fresh);
}
let BPRE = null;
function bankCount() { return BPRE.fresh.filter(t => t.date >= BPRE.from && t.date <= BPRE.y1).length; }
function sheetBankFrom() {
  const f = BPRE.fresh, y = S.settings.year, n = bankCount(), out = f.filter(t => t.date < BPRE.y0 || t.date > BPRE.y1).length;
  openSheet('Bankexport inlezen', `<div class="card"><div class="kv"><span>In dit bestand</span><b>${f.length} nieuwe transacties</b></div>
    <div class="kv"><span>Periode</span><b>${dShort(fromIso(f[0].date))} ${f[0].date.slice(0, 4)} – ${dShort(fromIso(f[f.length - 1].date))} ${f[f.length - 1].date.slice(0, 4)}</b></div>
    ${out ? `<div class="kv"><span>Buiten budgetjaar ${y}</span><b>${out}</b></div>` : ''}
    ${BPRE.dy ? `<div class="kv"><span>Al eerder ingelezen t/m</span><b>${dLong(fromIso(BPRE.dy))}</b></div>` : ''}</div>
    <label class="fld"><span>Inlezen vanaf</span><input type="date" id="bank-from" data-bfrom="1" value="${BPRE.from}" min="${BPRE.y0}" max="${BPRE.y1}"></label>
    <p class="hint">Alleen transacties in budgetjaar ${y} tellen mee. ${BPRE.dy ? 'Wat al eerder in de app staat, sla je over — anders tellen die uitgaven dubbel.' : 'Kies een latere datum als je oudere transacties niet nodig hebt.'}</p>
    ${(() => { const ys = [...new Set(f.map(t => +String(bY(t.date))))].filter(v => v !== y), main = ys.sort((a, b) => f.filter(t => +String(bY(t.date)) === b).length - f.filter(t => +String(bY(t.date)) === a).length)[0];
      return main && f.filter(t => +String(bY(t.date)) === main).length > n ? `<div class="card callout"><b>Deze export is vooral van ${main}</b><div class="sub" style="margin:4px 0 10px">Je budgetjaar staat op ${y}. Wissel naar ${main} om deze transacties in te lezen.</div><button class="btn primary" data-act="bank-switch-year" data-y="${main}" style="margin:0">Wissel naar ${main} en lees in</button></div>` : ''; })()}
    <button class="btn${n ? ' primary' : ''}" data-act="bank-from-do" id="bank-from-btn"${n ? '' : ' disabled'}>${n} transacties bekijken</button>
    <button class="btn danger" data-act="bank-discard">${T('Hele import verwijderen')}</button>`, { kind: 'bankfrom', closeLabel: 'Annuleer' });
}
// transacties nooit meer aanbieden (weggegooid, of buiten de gekozen periode van een spaarrekening)
function txSkipAdd(L) { const key = t => `${t.o ? t.o.date : t.date}|${t.amt}|${t.o ? t.o.desc : t.desc}|${t.memo}`;
  S.txSkip = [...new Set([...(S.txSkip || []), ...L.map(key)])].slice(-5000);
  S.savSkip = [...new Set([...(S.savSkip || []), ...L.filter(t => t.rk).map(t => t.rk)])].slice(-5000); }
function bankClassify(list) {
  { const inL = new Set(list); txSkipAdd(BPRE.fresh.filter(t => t.rk && !inL.has(t))); }   // spaarrekening: wat buiten de periode valt komt niet steeds terug
  const { own, nb, P, dup } = BPRE, fresh = list, skipped = BPRE.fresh.length - list.length;
  if (!fresh.length) { BPRE = null; closeSheet(); return toast('Geen transacties in deze periode'); }
  const hist = S.tx.filter(x => x.src === 'bank'), ctx = { own, nb, hist, P, y: S.settings.year };
  // Opnames: bij meerdere precies gelijke bedragen kiest de app zelf de transactie die qua datum het dichtst bij ligt
  ctx.resPick = new Map(); ctx.resLeft = {};
  // komt het geld van een spaarrekening? (eigen rekening, spaar-/beleggingsbank, of een regel naar 'Naar spaarrekening') → voorkeur
  const fromSav = t => { const r = ruleFor(t), l = r && r.startsWith('line:') && S.lines.find(x => 'line:' + x.id === r);
    return (own && own.has && own.has(t.iban)) || /spaar|saving|trade ?republic|raisin|bunq|asn/i.test(`${t.desc} ${t.memo || ''}`) || (l && l.type === 'sparen') || splitRuleFor(t) || r === '__kruis' ? 0 : 1; };
  for (const m of S.moves.filter(x => x.kind === 'opname' && x.res)) {
    const left = resLeft(m); ctx.resLeft[m.id] = left; if (left <= 0.5) continue;
    const dd = t => dayDiff(fromIso(m.date), fromIso(t.date));
    const c = fresh.filter(t => t.amt < 0 && !ctx.resPick.has(t) && Math.abs(left + t.amt) <= 0.01 && dd(t) >= -3 && dd(t) <= 30).sort((a, b) => fromSav(a) - fromSav(b) || Math.abs(dd(a)) - Math.abs(dd(b)));
    if (c[0]) { ctx.resPick.set(c[0], m.id); ctx.resLeft[m.id] = 0; }
  }
  for (const t of fresh.sort((a, b) => a.date.localeCompare(b.date))) { const c = classify(t, ctx); t.cat = c.cat || 'Ongecategoriseerd'; t.how = c.how; t.why = c.why; t.target = c.target !== undefined ? c.target : S.catMap[t.cat]; if (!validTarget(t.target)) { t.target = ''; t.how = 'onzeker'; }
    // inkomsten die nergens aan gekoppeld zijn (bijv. een cadeau van oma) → Overige inkomsten van die maand
    if (t.amt < 0 && (!t.target || (t.target === '__ignore' && t.how !== 'regel')) && !['Uitgesloten overboekingen', 'Sparen', 'Beleggen'].includes(t.cat)) { t.target = '__extra'; t.how = 'herkend'; t.why = 'overige inkomsten'; } t.id = uid(); t.ky = S.settings.year; t.k = suggestK(t, P); fixKy(t);
    // bedrag gelijk aan een handmatig ingevoerde overige inkomst (bijv. terugbetaling lening) → die meteen voorstellen
    if (t.amt < 0 && !(t.how === 'regel' && t.target && t.target !== '__extra')) { const e = extraMatch(t, ctx); if (e) { t.target = '__extra'; t.how = 'herkend'; t.why = `overige inkomst “${e.name}”`; t.ext = e.id; t.k = e.k; } }
    // terugbetaling van een gedeelde uitgave: met het exacte verwachte bedrag gaat die vóór een vaste regel
    if (t.amt < 0) { const d = deelMatch(t, ctx, t.how === 'regel' && t.target && t.target !== '__extra'); if (d) { t.target = 'deel:' + d.id; t.how = 'herkend'; t.why = `terugbetaling “${d.desc}”`; t.deelHit = d.id; delete t.ext; } }
    const sr = !String(t.target || '').startsWith('res:') && splitRuleFor(t); if (sr) { const ps = applySplit(sr, t);
      if (ps.length > 1) { t.parts = ps; t.how = 'regel'; t.why = 'vaste splitsing'; t.target = ps[0].target; if (ps.some(x => !x.target)) t.grp = 'check'; }
      else if (ps.length === 1 && ps[0].target) { t.target = ps[0].target; t.how = 'regel'; t.why = 'vaste splitsing'; } }
    else { const as = accSplit(t); if (as) { t.parts = as.parts; t.target = as.parts[0].target; t.how = 'herkend'; t.why = `verdeeld over ${as.name}`; } } }
  for (const t of fresh) {
    t.pred = t.target;
    if (String(t.target || '').startsWith('res:')) { t.done = true; t.auto = 'res'; continue; }   // opname gekoppeld: hoeft niet geaccordeerd
    const a = !t.parts && !t.deelHit && autoFor(t); if (a) { t.target = a.target; t.pred = a.target; t.how = 'regel'; t.why = 'automatisch doorvoeren'; t.done = true; t.auto = 'rule'; }
  }
  const pend = (S.pending && S.pending.y === S.settings.year) ? S.pending.items : [];
  BIMP = { items: [...fresh, ...pend].sort((a, b) => b.date.localeCompare(a.date)), dup, skipped, own, open: {}, all: BPRE.fresh }; BPRE = null;
  sheetBankReview();
}
function targetOptions(sel, allowEmpty, credit = true) {
  const o = (v, txt) => `<option value="${v}"${sel === v ? ' selected' : ''}>${esc(txt)}</option>`;
  const pots = S.pots.filter(p => !p.sys);
  return (allowEmpty ? o('', '— Kies budget —') : '') + `<optgroup label="${T('Maandbudgetten')}">${S.dyme.map(d => o(d.id, d.name)).join('')}</optgroup>` +
    (pots.length ? `<optgroup label="${T('Jaarbudgetten')}">${pots.map(p => o('pot:' + p.id, p.name)).join('')}</optgroup>` : '') +
    `<optgroup label="${T('Past nergens in')}">${o('__uit', 'Overig')}</optgroup>` +
    [['vast', 'Vaste lasten'], ['overboeking', 'Overboekingen'], ['sparen', 'Naar spaarrekening'], ['inkomen', 'Inkomsten']].map(([ty, lb]) => {
      if (ty === 'sparen') {   // eerst de rekeningen (bij naam), daaronder los de spaardoelen
        const SL = S.lines.filter(l => l.type === 'sparen'), potOf = l => (S.savPots || []).find(p => !p.sys && p.line === l.id);
        const accs = SL.filter(l => !potOf(l)), goals = SL.filter(potOf), an = l => accLabel(lineAcc(l) || '') || l.name;
        const cnt = {}; for (const l of accs) cnt[an(l)] = (cnt[an(l)] || 0) + 1;
        return (accs.length ? `<optgroup label="${T('Naar rekening')}">${accs.map(l => o('line:' + l.id, cnt[an(l)] > 1 ? `${an(l)} · ${l.name}` : an(l))).join('')}</optgroup>` : '') +
          (goals.length ? `<optgroup label="${T('Spaardoelen')}">${goals.map(l => o('line:' + l.id, potOf(l).name)).join('')}</optgroup>` : '');
      }
      const ls = S.lines.filter(l => l.type === ty), DB = (S.debts || []).filter(d => (d.kind === 'uitlening') === (ty === 'inkomen')), dbo = ty === 'vast' || ty === 'inkomen' ? DB.map(d => o('debt:' + d.id, d.name)).join('') : '';
      if (ty === 'inkomen') {   // een uitgave hoort niet op een inkomst (alleen tonen als hij er al op staat)
        if (!credit) { const cur = [...ls.map(l => 'line:' + l.id), ...DB.map(d => 'debt:' + d.id), '__extra'].includes(sel); if (!cur) return ''; }
        return `<optgroup label="${T(lb)}">${ls.map(l => o('line:' + l.id, l.name)).join('')}${dbo}${o('__extra', 'Overige inkomsten')}</optgroup>`; }
      return ls.length || dbo ? `<optgroup label="${T(lb)}">${ls.map(l => o('line:' + l.id, l.name)).join('')}${dbo}</optgroup>` : ''; }).join('') +
    (() => { const rs = S.moves.filter(m => m.kind === 'opname' && m.res && ((credit && resLeft(m) > 0.5) || 'res:' + m.id === sel));
      return rs.length ? `<optgroup label="${T('Opnames van spaarrekening')}">${rs.map(m => o('res:' + m.id, `Opname ${dShort(fromIso(m.date))} · nog ${eur(Math.max(0, resLeft(m)))} van ${eur(m.amt)}`)).join('')}</optgroup>` : ''; })() +
    (() => { const ds = credit ? S.tx.filter(t => t.bud === '__deel' && (deelLeft(t) > 0.005 || 'deel:' + t.id === sel)) : [];
      return ds.length ? `<optgroup label="${T('Terugbetalingen')}">${ds.map(d => o('deel:' + d.id, `${d.desc} ${dShort(fromIso(d.date))} · nog ${eur2(Math.max(0, deelLeft(d)))}`)).join('')}</optgroup>` : ''; })() +
    (sel === '__deel' ? o('__deel', 'Gedeeld · terug te ontvangen') : '') +
    o('__kruis', 'Kruispost (eigen rekening)') + o('__ignore', 'Niet meetellen');
}
function targetName(v) {
  if (v === '__ignore') return 'Niet meetellen';
  if (v === '__deel') return 'Gedeeld · terug te ontvangen';
  if (v && v.startsWith('deel:')) { const d = S.tx.find(t => 'deel:' + t.id === v); return d ? `Terugbetaling: ${d.desc}` : 'Terugbetaling'; }
  if (v === '__kruis') return 'Kruispost (eigen rekening)';
  if (v === '__extra') return 'Overige inkomsten';
  if (v === '__uit') return 'Overig';
  if (v && v.startsWith('pot:')) return S.pots.find(p => 'pot:' + p.id === v)?.name || '?';
  if (v && v.startsWith('line:')) { const l = S.lines.find(l => 'line:' + l.id === v); if (!l) return '?';
    if (l.type === 'sparen') { const p = (S.savPots || []).find(p => !p.sys && p.line === l.id); if (p) return p.name;
      const a = accLabel(lineAcc(l) || ''), n = S.lines.filter(x => x.type === 'sparen' && accLabel(lineAcc(x) || '') === a && !(S.savPots || []).some(p => !p.sys && p.line === x.id)).length;
      return a ? (n > 1 ? `${a} · ${l.name}` : a) : l.name; }
    return l.name; }
  if (v && v.startsWith('res:')) { const m = S.moves.find(x => 'res:' + x.id === v); return m ? `Opname ${dShort(fromIso(m.date))} · ${eur(m.amt)}` : '?'; }
  if (v && v.startsWith('debt:')) return (S.debts || []).find(d => 'debt:' + d.id === v)?.name || '?';
  return S.dyme.find(d => d.id === v)?.name || '—';
}
// Voorgestelde maand: de periode van de datum; bij een post uit het maandplan de maand waarvan het geplande bedrag past
function suggestK(t, P) {
  const d = fromIso(t.date), y = S.settings.year;
  let base = periodOf(P, d); base = base < 0 ? (d.getFullYear() < y ? 0 : 11) : Math.min(base, 11);
  if (t.target && t.target.startsWith('line:')) {
    const l = S.lines.find(x => 'line:' + x.id === t.target), pl = plan();
    if (l) { const amt = Math.abs(t.amt), pv = k => k < 0 || k > 11 ? -1 : (l.rest ? pl.restM[k] : +l.m[k] || 0), ok = k => Math.abs(pv(k) - amt) <= Math.max(0.5, amt * 0.005);
      if (!ok(base)) { if (ok(base + 1) && dayDiff(d, P[base].end) <= 6) return base + 1; if (ok(base - 1) && dayDiff(P[base].start, d) <= 6) return base - 1; } }
  }
  if (dayDiff(d, P[base].end) <= 2 && base < 11 && t.target && t.target.startsWith('line:')) return base + 1;   // vlak voor salaris: hoort meestal bij de nieuwe maand
  return base;
}
function monthOptions(k) { return MON.map((n, i) => `<option value="${i}"${i === k ? ' selected' : ''}>${n}</option>`).join(''); }
const BHOW = { regel: 'jouw regel', geleerd: 'geleerd', herkend: 'herkend', terugkerend: 'terugkerend', onzeker: 'controleer' };
// Eigen omschrijving bij de transactie (bijv. bij een overboeking of Tikkie); pasbetalingen hebben alleen technische tekst
function userNote(t) {
  const m = String(t.memo || '').trim();
  if (!m || /pasvolgnr|term:|transactie:|apple pay|google pay/i.test(m) || normTxt(m) === normTxt(t.desc)) return '';
  if (/^naam:/i.test(m)) return '';   // alleen de naam van de tegenpartij, geen eigen omschrijving
  return m.slice(0, 120);
}
function bankRowInfo(t) {
  const cat = t.cat && !/^(ongecategoriseerd|overige overboekingen)$/i.test(t.cat) ? t.cat : '';
  const why = t.how === 'regel' || !t.why || t.why === t.cat ? '' : t.why;
  return `<div class="bt"><b translate="no">${esc(t.desc || '(geen naam)')}</b><span>${dShort(fromIso(t.date))} · <span class="how ${t.how}">${BHOW[t.how]}</span>${why ? ` · <span translate="no">${esc(T(why))}</span>` : ''}</span>
    ${t.o && t.o.desc !== t.desc ? `<span class="b-orig" translate="no">${esc(t.o.desc)}</span>` : ''}
    ${userNote(t) ? `<span class="b-note" translate="no">“${esc(userNote(t))}”</span>` : ''}
    ${t.deelHit || String(t.target || '').startsWith('deel:') ? `<span class="deel-tag">${T('Deelpost')} · ${T('terugbetaling verwacht')}</span>` : ''}
    ${cat ? `<span class="cat-tag" translate="no">${esc(cat)}</span>` : ''}</div>
    <span class="ba ${t.amt < 0 ? 'pos' : ''}">${t.amt < 0 ? '+' : ''}${eur2(Math.abs(t.amt))}</span>`;
}
// Transacties die er (vrijwel zeker) bij horen: eerst exact dezelfde naam; anders dezelfde tegenrekening of winkelnaam
function bankSimList(t) {
  const open = BIMP.items.filter(x => !x.done && x !== t), nm = normTxt(oName(t));
  const exact = open.filter(x => normTxt(oName(x)) === nm);
  if (exact.length) return exact;
  const ka = bankKey(t.desc);
  return open.filter(x => (t.iban && x.iban === t.iban) || (ka && ka.length >= 4 && bankKey(x.desc) === ka));
}
function bankRow(t) {
  if (t.parts && t.parts.length > 1) return `<div class="brow${t.changed ? ' chg' : ''}">${bankRowInfo(t)}
    <div class="sp-sum">${t.parts.map(p => `<span><span translate="no">${p.target ? esc(T(targetName(p.target))) : `<i class="neg">${esc(T('Kies budget'))}</i>`}</span> ${eur(p.amt)}</span>`).join('')}</div>
    <div class="bsel"><button class="btn sp-open" data-act="split-open" data-id="${t.id}">Splitsing aanpassen</button><button class="sp-btn" data-act="bank-rename" data-id="${t.id}" aria-label="Andere naam">✎</button><select class="msel" data-bk="${t.id}" aria-label="Maand">${monthOptions(t.k)}</select><button class="ok-btn" data-act="bank-ok" data-id="${t.id}" aria-label="Akkoord, doorsturen"${t.parts.every(p => p.target) ? '' : ' disabled'}>✓</button></div></div>`;
  return `<div class="brow${t.changed ? ' chg' : ''}">${bankRowInfo(t)}
    <div class="bsel"><select data-btx="${t.id}">${targetOptions(t.target, !t.target, t.amt < 0)}</select><select class="msel" data-bk="${t.id}" aria-label="Maand">${monthOptions(t.k)}</select><button class="sp-btn" data-act="bank-rename" data-id="${t.id}" aria-label="Andere naam">✎</button><button class="sp-btn" data-act="split-open" data-id="${t.id}" aria-label="Splitsen">⑂</button><button class="sp-btn" data-act="bank-kruis" data-id="${t.id}" aria-label="Kruispost">⇄</button><button class="ok-btn" data-act="bank-ok" data-id="${t.id}" aria-label="Akkoord, doorsturen"${t.target ? '' : ' disabled'}>✓</button></div></div>`;
}
function bankDraft() {   // tussenstand steeds bewaren, zodat er nooit werk verloren gaat
  S.pending = { y: S.settings.year, items: BIMP.items, dup: BIMP.dup || 0, skipped: BIMP.skipped || 0 }; S.ownIbans = [...BIMP.own];
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
}
function sheetBankReview() {
  for (const t of BIMP.items) if (!t.done) bankFix(t);
  bankDraft();
  if (BIMP.confirm) {
    const done = BIMP.items.filter(t => t.done).length, rest = BIMP.items.length - done;
    return openSheet('Bankexport inlezen', `<div class="card"><div class="lbl">Import afsluiten?</div>
      <p style="margin:8px 0 0">${done} afgehandeld · ${rest} nog te bekijken.</p></div>
      <button class="btn primary" data-act="bank-back">Terug naar import</button>
      <button class="btn" data-act="bank-close-keep">Afsluiten en later verder</button>
      <button class="btn danger" data-act="bank-discard">${T('Hele import verwijderen')}</button>`, { kind: 'bankrev', closeLabel: 'Terug' });
  }
  if (SPED && SPED.ctx === 'imp') return openSheet('Bankexport inlezen', splitHtml(), { kind: 'bankrev', closeLabel: 'Annuleer' });
  if (BIMP.ask) return sheetBankAsk();
  if (BIMP.sim) return sheetBankSim();
  const it = BIMP.items, todo = it.filter(t => !t.done), done = it.filter(t => t.done), grp = { check: [], learn: [] };
  // Elke transactie wordt beoordeeld. 'Geleerd' = ingedeeld op basis van eerdere keuzes (regels, terugkerend, kruisposten, splitsing);
  // de rest staat onder 'Controleren'. De groep ligt vast bij het inlezen: een andere keuze verplaatst hem pas na het vinkje.
  for (const t of it) if (t.grp !== 'check' && t.grp !== 'learn') t.grp = t.target && (['regel', 'geleerd', 'terugkerend'].includes(t.how) || ['kruispost', 'gereserveerde opname'].includes(t.why)) ? 'learn' : 'check';
  for (const t of todo) grp[t.grp].push(t);
  const drow = t => `<div class="brow done">${bankRowInfo(t)}<span class="dn" translate="no">→ ${esc(T(targetName(t.target)))} · ${MON[t.k]}</span><button class="undo-btn" data-act="bank-undo" data-id="${t.id}">Terugzetten</button></div>`;
  const sec = (k, title, list, openDef, all) => {
    if (!list.length) return '';
    const open = BIMP.open[k] ?? openDef;
    return `<div class="bsec-row"><button class="bsec" data-act="bank-toggle" data-k="${k}"><span>${title} (${list.length})</span><span class="chev">${open ? '▾' : '▸'}</span></button>${all && list.some(t => t.target) ? `<button class="bsec-all" data-act="bank-ok-all" data-k="${k}">Alles akkoord</button>` : ''}</div>` +
      (open ? `<div class="card tight">${list.map(k === 'done' ? drow : bankRow).join('')}</div>` : '');
  };
  const spend = sum(done.filter(t => t.target && t.target !== '__ignore' && !String(t.target).startsWith('line:') && t.amt > 0).map(t => t.amt));
  const aRes = done.filter(t => t.auto === 'res'), aRule = done.filter(t => t.auto === 'rule');
  const autoNote = aRes.length || aRule.length ? `<div class="card auto-note"><div class="lbl">Automatisch verwerkt</div>` +
    aRes.map(t => { const mv = S.moves.find(x => 'res:' + x.id === t.target); return `<div class="an-line"><b>${eur2(-t.amt)}</b> ${T('binnen op {}').replace('{}', dShort(fromIso(t.date)))} → ${T('gekoppeld aan opname van {}').replace('{}', mv ? dShort(fromIso(mv.date)) : '')}</div>`; }).join('') +
    (aRule.length ? `<div class="kv"><span>${T(aRule.length === 1 ? '1 vaste transactie doorgevoerd' : '{} vaste transacties doorgevoerd').replace('{}', aRule.length)}</span><b>${eur2(sum(aRule.map(t => Math.abs(t.amt))))}</b></div>` : '') +
    `<p class="hint" style="margin:6px 0 0">Staan onder Afgehandeld; daar kun je ze terugzetten.</p></div>` : '';
  openSheet('Bankexport inlezen', `<p class="hint"><span>${it.length} nieuwe transacties</span>${BIMP.dup ? `<span> · ${BIMP.dup} al eerder ingelezen</span>` : ''}${BIMP.skipped ? `<span> · ${BIMP.skipped} buiten gekozen periode</span>` : ''}. <span>${todo.length ? `Nog ${todo.length} te beoordelen` : 'Alles beoordeeld'} · ${eur(spend)} naar je budgetten.</span></p>` +
    autoNote + sec('check', 'Controleren', grp.check, true, false) + sec('learn', 'Geleerd van eerdere keuzes', grp.learn, grp.check.length === 0, true) + sec('done', 'Afgehandeld', done, false, false) +
    `<p class="hint">Beoordeel elke transactie: kies een budget en een maand en tik op ✓. Alleen afgehandelde transacties worden opgeslagen; de rest blijft bewaard tot je verder gaat.</p>
    ${todo.length ? `<button class="btn primary" data-act="bank-later"${done.length ? '' : ' disabled'}>Opslaan · ${done.length} afgehandeld, ${todo.length} later</button>` : `<button class="btn primary" data-act="bank-do">Opslaan · alle ${done.length} transacties</button>`}`, { kind: 'bankrev', closeLabel: 'Annuleer' });
}
function sheetBankAsk() {
  const t = BIMP.items.find(x => x.id === BIMP.ask); if (!t) { BIMP.ask = null; return sheetBankReview(); }
  openSheet('Regel updaten?', `<div class="card"><div class="lbl" translate="no">${esc(t.desc)} · ${eur2(Math.abs(t.amt))}</div>
    <div class="kv" style="margin-top:8px"><span>Voorspeld</span><b translate="no">${esc(T(targetName(t.pred)))}</b></div>
    <div class="kv"><span>Jouw keuze</span><b translate="no">${esc(T(targetName(t.target)))}</b></div></div>
    <p class="hint">Met een bijgewerkte regel deelt de app deze transactie de volgende keer zelf zo in.</p>
    <label class="chk"><input type="checkbox" id="ask-auto"><span>${T('En deze mutatie voortaan automatisch doorvoeren')}</span></label>
    <button class="btn primary" data-act="bank-ask" data-v="1">Ja, regel updaten</button>
    <button class="btn" data-act="bank-ask" data-v="0">Alleen deze keer</button>`, { kind: 'bankrev', closeLabel: 'Terug' });
}
function sheetBankSim() {
  const { src, cands, pick } = BIMP.sim, t = BIMP.items.find(x => x.id === src), n = Object.values(pick).filter(Boolean).length, allOn = n === cands.length;
  openSheet('Bankexport inlezen', `<div class="card sim-src"><div class="row"><div class="lbl">Doorgestuurd naar <b translate="no">${esc(T(targetName(t.target)))}</b> · ${MONF[t.k]}</div><button class="link" data-act="bank-sim-skip">Skip</button></div><div class="brow" style="border:0;padding-bottom:0">${bankRowInfo(t)}</div></div>
    <div class="row" style="margin:18px 4px 8px"><h2 style="margin:0">Zelfde naam (${cands.length})</h2><button class="link" data-act="bank-sim-all">${allOn ? 'Alles uit' : 'Alles aan'}</button></div>
    <div class="card tight">${cands.map(c => { const x = BIMP.items.find(y => y.id === c); return `<label class="brow sim"><input type="checkbox" data-simpick="${x.id}"${pick[x.id] ? ' checked' : ''}>${bankRowInfo(x)}<span class="cur" translate="no">nu: ${esc(T(targetName(x.target) || '—'))} · ${MON[x.k]}</span></label>`; }).join('')}</div>
    <p class="hint">Elke transactie komt in de maand van haar eigen datum; dat kun je later per transactie aanpassen.</p>
    <button class="btn primary" data-act="bank-sim-do">${n ? `Ook doorsturen (${n})` : 'Verder'}</button>`, { kind: 'bankrev', closeLabel: 'Annuleer' });
  $('#sheet-root .sheet').scrollTop = 0;
}
function bankFix(t) {
  if (t.parts && t.parts.length <= 1) { if (!t.target && t.parts[0]) t.target = t.parts[0].target; delete t.parts; }
  if (t.target && (!validTarget(t.target) || (t.target.startsWith('res:') && t.amt > 0))) { t.target = ''; if (t.how === 'regel') t.how = 'onzeker'; }
  if (t.parts) for (const p of t.parts) if (p.target && !validTarget(p.target)) p.target = '';
}
function bankOk(id) {
  const t = BIMP.items.find(x => x.id === id); if (!t) return; bankFix(t);
  if (!t.target || (t.parts && t.parts.some(p => !p.target))) return toast('Kies eerst een budget');
  t.done = true; if (t.parts) { toast('Doorgestuurd'); return sheetBankReview(); }
  if (t.how === 'onzeker') { t.learn = true; t.how = 'regel'; }
  else if (t.changed && t.pred && t.pred !== t.target && validTarget(t.pred)) { BIMP.scroll = $('#sheet-root .sheet')?.scrollTop || 0; BIMP.ask = t.id; return sheetBankReview(); }
  else if (t.changed) t.learn = true;
  bankAfterOk(t);
}
function bankAfterOk(t) {
  const id = t.id, cands = bankSimList(t).slice(0, 60);
  if (!cands.length) { toast('Doorgestuurd'); return sheetBankReview(); }
  BIMP.scroll = $('#sheet-root .sheet')?.scrollTop || 0;
  BIMP.sim = { src: id, cands: cands.map(x => x.id), pick: Object.fromEntries(cands.map(x => [x.id, true])) };
  sheetBankReview();
}
function bankSimDone(apply) {
  const { src, pick } = BIMP.sim, t = BIMP.items.find(x => x.id === src), P = periods(S.settings.year); let n = 0;
  if (apply) for (const [id, on] of Object.entries(pick)) if (on) {
    const x = BIMP.items.find(y => y.id === id); if (!x) continue;
    if (x.target !== t.target) { x.target = t.target; x.changed = true; x.how = 'regel'; if (!x.kSet) x.k = suggestK(x, P); }
    x.done = true; n++;
  }
  BIMP.sim = null; sheetBankReview();
  const sh = $('#sheet-root .sheet'); if (sh) sh.scrollTop = BIMP.scroll || 0;
  toast(n ? `${n + 1} doorgestuurd` : 'Doorgestuurd');
}
// Automatisch doorvoeren: zelfde naam én precies hetzelfde bedrag → zonder vinkje opgeslagen
// Herkenning op naam + omschrijving + bedrag (bijv. FBTO zorgverzekering ≠ FBTO reisverzekering)
const SIG_STOP = new Set(['naam', 'name', 'omschrijving', 'description', 'iban', 'kenmerk', 'reference', 'mandate', 'creditor', 'recurrent', 'sepa', 'direct', 'debit', 'value', 'date', 'datum', 'tijd', 'time', 'via', 'van', 'voor', 'the', 'and', 'eur']);
const sigOf = t => [...new Set(String(t.memo || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !/\d/.test(w) && !SIG_STOP.has(w)))].sort().slice(0, 14);
function sigSim(a, b) { a = a || []; b = b || []; if (!a.length && !b.length) return 1; if (!a.length || !b.length) return 0.5; const B = new Set(b); const i = a.filter(w => B.has(w)).length; return i / (a.length + b.length - i); }
const amtNear = (a, b, pct = 0.05) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * pct);
const autoKey = t => { const k = bankKey(oName(t)); return k ? 'n:' + k : t.iban ? 'iban:' + t.iban : ''; };
function autoFor(t) {
  const base = autoKey(t); if (!base || !S.autoRules) return null; const sg = sigOf(t);
  for (const [k, a] of Object.entries(S.autoRules)) {
    if (k !== base && !k.startsWith(base + '|')) continue;
    const ok = a.sig ? sigSim(a.sig, sg) >= 0.6 && amtNear(t.amt, a.amt) : Math.abs(a.amt - t.amt) <= 0.01;   // oude regels: precies hetzelfde bedrag
    if (ok && validTarget(a.target)) return a;
  }
  return null;
}
function setAuto(t, on) {
  const base = autoKey(t); if (!base) return 0; S.autoRules = S.autoRules || {}; const sg = sigOf(t);
  for (const [k, a] of Object.entries(S.autoRules)) if ((k === base || k.startsWith(base + '|')) && (!a.sig || sigSim(a.sig, sg) >= 0.6) && (a.sig ? amtNear(t.amt, a.amt) : Math.abs(a.amt - t.amt) <= 0.01)) delete S.autoRules[k];
  if (!on) return 0;
  S.autoRules[base + '|' + sg.join(' ')] = { target: t.target, amt: r2(t.amt), name: t.desc, sig: sg, memo: String(t.memo || '').slice(0, 60) }; learnRule(t, t.target);
  let n = 0; if (BIMP) for (const x of BIMP.items) if (x !== t && !x.done && !x.parts && autoFor(x)) { x.target = autoFor(x).target; x.how = 'regel'; x.done = true; x.auto = 'rule'; n++; }
  return n;
}
// regel met omschrijving: de beste match op omschrijving (en bij gelijke stand het dichtstbijzijnde bedrag)
function sigRuleFor(t) {
  const L = S.sigRules && S.sigRules[autoKey(t)]; if (!L || !L.length) return null; const sg = sigOf(t);
  let best = null, bs = -1;
  for (const r of L) { const sc = sigSim(r.sig, sg) - Math.min(0.2, Math.abs(r.amt - t.amt) / Math.max(1, Math.abs(r.amt)) * 0.2); if (sc > bs) { bs = sc; best = r; } }
  return best && bs >= 0.5 && validTarget(best.target) ? best.target : null;
}
function learnRule(t, target) {
  S.rules = S.rules || {};
  if (t.iban && !t.code?.startsWith('BA') && /overschrijving|online bankieren|incasso|transfer|direct debit|ideal/.test(t.kindTxt || '')) S.rules['iban:' + t.iban] = target;
  const k = bankKey(oName(t)); if (k) S.rules['n:' + k] = target;
  const ak = autoKey(t); if (ak) {   // ook onthouden met omschrijving en bedrag
    S.sigRules = S.sigRules || {}; const sg = sigOf(t), L = (S.sigRules[ak] || []).filter(r => !(sigSim(r.sig, sg) >= 0.8 && amtNear(t.amt, r.amt, 0.25)));
    L.push({ sig: sg, amt: r2(t.amt), target }); S.sigRules[ak] = L.slice(-10);
  }
}
function bankSetTarget(id, v) {
  const t = BIMP.items.find(x => x.id === id); if (!t) return;
  const k = bankKey(t.desc);
  const P = periods(S.settings.year), nm = normTxt(t.desc);
  for (const x of BIMP.items) if (x === t || (!x.done && normTxt(x.desc) === nm && (x.how !== 'regel' || x.sib))) { if (x.parts && x.parts.length <= 1) delete x.parts; x.target = v; if (x !== t) { x.how = 'regel'; x.sib = true; } x.changed = true; x.learn = x === t; if (!x.kSet) x.k = suggestK(x, P); }
  if (t.how === 'onzeker') t.how = 'regel';
  sheetBankReview();
}
/* ───────────── delen: een uitgave (deels) voorgeschoten voor anderen ─────────────
   Het terug te ontvangen deel wordt een apart deel van de transactie ('__deel') dat in geen budget telt.
   Een terugbetaling krijgt 'deel:<id>' en telt ook nergens mee: samen komen ze op nul. */
const isDeelTg = v => v === '__deel' || (!!v && String(v).startsWith('deel:'));
const deelPart = t => !t ? null : t.bud === '__deel' ? t : t.gid ? S.tx.find(x => x.gid === t.gid && x.bud === '__deel') || null : null;
const deelOwn = d => S.tx.find(x => x.gid === d.gid && x.bud !== '__deel') || d;
const deelGot = d => r2(sum(S.tx.filter(x => x.bud === 'deel:' + d.id).map(x => -x.amt)));
const deelLeft = d => r2(d.amt - deelGot(d));
const deelOpen = () => S.tx.filter(x => x.bud === '__deel' && deelLeft(x) > 0.005).sort((a, b) => b.date.localeCompare(a.date));
function deelNote(t) {
  if (t.bud && t.bud.startsWith('deel:')) return 'terugbetaling';
  const d = deelPart(t); if (!d || d === t) return ''; const l = deelLeft(d);
  return l > 0.005 ? `nog ${eur2(l)} terug` : 'terugbetaald ✓';
}
const deelNoteH = t => { const n = deelNote(t); return n ? ` · <span class="deel-n${/✓/.test(n) ? ' ok' : ''}">${esc(n)}</span>` : ''; };
// binnengekomen bedrag dat precies het openstaande deel is, of het deel van één persoon
function deelMatch(t, ctx, exactOnly) {
  const v = -t.amt, got = ctx.deelGot || (ctx.deelGot = {});
  const L = S.tx.filter(d => d.bud === '__deel' && d.date <= t.date).map(d => ({ d, left: r2(deelLeft(d) - (got[d.id] || 0)) })).filter(x => x.left > 0.005)
    .filter(({ d, left }) => Math.abs(v - left) < 0.01 || (!exactOnly && d.dn > 1 && d.dsh && Math.abs(v - r2(d.dsh / d.dn)) < 0.01 && v <= left + 0.01))
    .sort((a, b) => b.d.date.localeCompare(a.d.date));
  if (!L.length) return null; got[L[0].d.id] = r2((got[L[0].d.id] || 0) + v); return L[0].d;
}
// transactie (of groep) opnieuw opbouwen met een terug te ontvangen deel van Y (0 = niet meer delen)
function deelApply(t, Y, meta) {
  const old = t.gid ? S.tx.filter(x => x.gid === t.gid) : [t], base = old.find(x => x.id === (t.gid || t.id)) || old[0];
  const gt = t.gid ? base.gt : base.amt, sign = Math.sign(gt) || 1, pk = base.pk || bankDupKey({ ...base, amt: gt });
  const oldD = old.find(x => x.bud === '__deel');
  const rows = old.filter(x => x !== oldD).map(x => ({ src: x, id: x.id, target: x.bud, amt: Math.abs(x.amt) }));
  const own = rows.find(r => r.id === t.id) || rows[0]; if (!own) return false;
  if (oldD) own.amt = r2(own.amt + Math.abs(oldD.amt));
  if (Y > own.amt + 0.004) return false;
  own.amt = r2(own.amt - Y);
  if (Y > 0.004) rows.push({ src: oldD || own.src, id: oldD ? oldD.id : uid(), target: '__deel', amt: r2(Y), deel: true });
  const keep = rows.filter(r => r === own || r.amt > 0.004), gid = keep.length > 1 ? base.id : null;
  S.tx = S.tx.filter(x => !old.includes(x)); S.moves = S.moves.filter(m => !old.some(o => o.id === m.txId));
  keep.forEach((r, i) => {
    const x = { ...r.src, id: r.id, amt: r2(sign * r.amt) };
    for (const f of ['gid', 'pi', 'gt', 'pk', 'dn', 'dsh', 'dme', 'bud']) delete x[f];
    if (r.target !== undefined) x.bud = r.target;
    if (gid) Object.assign(x, { gid, pi: i, gt, pk });
    if (r.deel) { delete x.kLinked; delete x.ext; Object.assign(x, { dn: meta.n, dsh: meta.sh, dme: meta.me !== false }); }
    S.tx.push(x); txMove(x);
  });
  if (oldD && !(Y > 0.004)) for (const x of S.tx) if (x.bud === 'deel:' + oldD.id) { if ('dPrev' in x) { if (x.dPrev === null) delete x.bud; else x.bud = x.dPrev; delete x.dPrev; } else x.bud = '__extra'; txMove(x); }
  deelAbsorb(S.tx.find(x => x.id === own.id));
  return true;
}
// al gekoppelde terugbetalingen (koppelen aan terugbetaling) tellen als terugbetaling van het gedeelde deel
function deelAbsorb(own) {
  const d = own && deelPart(own); if (!d || d === own) return;
  for (const x of S.tx) if (x.amt < 0 && x.lg === 'tx:' + own.id && !isDeelTg(x.bud)) { x.dPrev = x.bud === undefined ? null : x.bud; x.bud = 'deel:' + d.id; txMove(x); }
}
function deelCalc() { const n = Math.max(1, Math.round(+val('#dl-n') || 1)), sh = Math.max(0, parseNum(val('#dl-amt')) || 0), me = !!($('#dl-me') || {}).checked, mine = me ? r2(sh / n) : 0; return { n, sh, me, y: r2(sh - mine), mine }; }
function deelPreview() { const c = deelCalc(), el = $('#dl-prev'); if (el) el.innerHTML = `<div class="kv"><span>${T('Jouw deel')}</span><b>${eur2(c.mine)}</b></div><div class="kv"><span>${T('Terug te ontvangen')}</span><b class="pos">${eur2(c.y)}</b></div>`; }
function sheetDeel(id) {
  const t = S.tx.find(x => x.id === id); if (!t) return;
  const d = deelPart(t), tot = Math.abs(t.gid ? t.gt : t.amt);
  openSheet('Delen', `<p class="hint">${T('Heb je voor anderen betaald? Het deel dat je terugkrijgt gaat uit je budget en komt bij "Nog terug te ontvangen".')}</p>
    <label class="chk"><input type="checkbox" id="dl-me"${d && d.dme === false ? '' : ' checked'}> <span>${T('Ik betaal zelf ook mee')}</span></label>
    <div class="fld-row"><label class="fld" style="flex:0 0 110px"><span>${T('Personen')}</span><input id="dl-n" type="number" inputmode="numeric" min="1" value="${d && d.dn ? d.dn : 2}"></label>
    <label class="fld"><span>${T('Te delen bedrag')}</span><input id="dl-amt" inputmode="decimal" value="${numIn(d && d.dsh ? d.dsh : tot)}"></label></div>
    <div class="card tight" id="dl-prev"></div>
    <p class="hint" style="margin-top:-4px">${T('Komt het bedrag binnen, dan herkent de import het als terugbetaling (ook per persoon).')}</p>
    <button class="btn primary" data-act="deel-save" data-id="${t.id}">${T('Opslaan')}</button>
    ${d ? `<button class="btn danger" data-act="deel-del" data-id="${t.id}">${T('Niet meer delen')}</button>` : ''}`, { kind: 'deel' });
  deelPreview();
}
function deelInfoHtml(t) {
  if (t.bud && t.bud.startsWith('deel:')) { const d = S.tx.find(x => 'deel:' + x.id === t.bud); return d ? `<div class="kv"><span>${T('Terugbetaling voor')}</span><b data-act="edit-tx" data-id="${deelOwn(d).id}" class="lnk" translate="no">${esc(d.desc)} ›</b></div>` : ''; }
  const d = deelPart(t); if (!d) return '';
  const got = deelGot(d), left = deelLeft(d), reps = S.tx.filter(x => x.bud === 'deel:' + d.id);
  const cand = left > 0.005 ? S.tx.filter(x => x.amt < 0 && !isDeelTg(x.bud) && x.date >= d.date && (Math.abs(-x.amt - left) < 0.01 || (d.dn > 1 && d.dsh && Math.abs(-x.amt - r2(d.dsh / d.dn)) < 0.01 && -x.amt <= left + 0.01))).slice(0, 4) : [];
  return `<div class="card tight deel-card"><div class="kv"><span>${T('Gedeeld')}${d.dn ? ` · ${d.dn} ${T('personen')}` : ''}</span><b>${eur2(d.amt)}</b></div>
    ${reps.map(x => `<div class="kv" data-act="edit-tx" data-id="${x.id}"><span translate="no">↩ ${esc(x.desc)} · ${dShort(fromIso(x.date))}</span><b class="pos">+${eur2(-x.amt)}</b></div>`).join('')}
    <div class="kv total"><span>${left > 0.005 ? T('Nog terug te ontvangen') : T('Terugbetaald')}</span><b class="${left > 0.005 ? '' : 'pos'}">${left > 0.005 ? eur2(left) : '✓ ' + eur2(got)}</b></div>
    ${cand.map(x => `<button class="btn small" data-act="deel-link" data-id="${x.id}" data-d="${d.id}">${T('Koppel')} +${eur2(-x.amt)} · <span translate="no">${esc(x.desc)}</span> · ${dShort(fromIso(x.date))}</button>`).join('')}</div>`;
}
function deelBalHtml() {   // deze periode: onder het laatste budget
  const L = deelOpen(); if (!L.length) return '';
  return `<button class="deel-bal" data-act="sheet-deellist"><b>${T('Te ontvangen')}: ${eur2(sum(L.map(deelLeft)))}</b><span class="chev">›</span></button>`;
}
function deelYearHtml() {   // dit jaar: aparte balk onder Overig
  const L = deelOpen(); if (!L.length) return '';
  return `<div class="card tight"><button class="list-btn grp plain" data-act="sheet-deellist"><span>${T('Terugbetalingen')} <small class="sub">· ${L.length} ${T('open')}</small></span><span class="r">${eur(sum(L.map(deelLeft)))} <span class="chev">›</span></span></button></div>`;
}
function sheetDeelList() {
  const L = deelOpen();
  openSheet('Nog terug te ontvangen', `<p class="hint">${T('Al uit je budget gehaald. Komt het geld binnen, dan koppel je het aan de uitgave.')}</p>
    <div class="card tight">${L.length ? L.map(d => `<div class="txr" data-act="edit-tx" data-id="${deelOwn(d).id}"><span class="t"><b translate="no">${esc(d.desc)}</b><span>${dShort(fromIso(d.date))}${d.dn ? ` · ${d.dn} ${T('personen')}` : ''}</span></span><span class="a">${eur2(deelLeft(d))}</span><span class="chev">›</span></div>`).join('') : `<div class="empty">${T('Niets meer open')}</div>`}</div>`, { kind: 'deellist' });
}
function txMove(t) {  // jaarbudget-uitgave voor een banktransactie; of koppeling aan een gereserveerde opname
  S.moves = S.moves.filter(m => m.txId !== t.id);
  for (const m of S.moves) if (m.linkTx === t.id && t.bud !== 'res:' + m.id) m.linkTx = null;
  if (t.bud && t.bud.startsWith('res:')) { const m = S.moves.find(x => 'res:' + x.id === t.bud); if (m) { m.linkTx = t.id; const l = resLinked(m); if (l > m.amt) m.amt = l; } }
  const ac = { ...(t.acc ? { acc: t.acc } : {}), ...(t.sp ? { sp: t.sp } : {}) };
  if (t.spaar && t.amt && !isDeelTg(txTarget(t)) && !String(txTarget(t) || '').startsWith('pot:')) S.moves.push({ id: uid(), kind: 'spaaruit', tg: txTarget(t), date: t.date, amt: t.amt, note: t.desc, txId: t.id, ...ac, ...(t.k != null ? { k: t.k, ky: t.ky } : {}) });
  const ptg = txTarget(t);   // ook via de categoriekoppeling naar een jaarbudget
  if (ptg && String(ptg).startsWith('pot:') && t.amt) S.moves.push({ id: uid(), kind: 'uitgave', pot: String(ptg).slice(4), date: t.date, amt: t.amt, note: t.desc, txId: t.id, ...ac, ...(t.k != null ? { k: t.k, ky: t.ky } : {}) });
}
/* ───────────── splitsen: één bedrag over meerdere posten (bijv. salaris + vergoedingen + declaratie) ───────────── */
const bankDupKey = t => `${t.o ? t.o.date : t.date}|${t.amt}|${t.o ? t.o.desc : t.desc}|${t.memo}`;
const splitKey = t => t.iban ? 'iban:' + t.iban : (bankKey(oName(t)) ? 'n:' + bankKey(oName(t)) : null);
function splitRuleFor(t) { const k = splitKey(t); return k && S.splitRules && S.splitRules[k] ? S.splitRules[k] : null; }
function planOf(target, k) {
  const l = target && target.startsWith('line:') ? S.lines.find(x => 'line:' + x.id === target) : null; if (!l) return null;
  return l.rest ? plan().restM[k] : +l.m[k] || 0;
}
// Vaste splitsing toepassen: posten in volgorde vullen met hun geplande bedrag; wat overblijft is de rest (bijv. declaratie)
function applySplit(rule, t) {
  let rem = r2(Math.abs(t.amt)); const parts = [];
  // kleinste geplande post eerst (bijv. vergoedingen), zodat de grootste (salaris) een tekort opvangt
  const rows = [...rule.rows].sort((a, b) => (planOf(a.target, t.k) ?? 0) - (planOf(b.target, t.k) ?? 0));
  for (const r of rows) {
    const want = r.plan ? (planOf(r.target, t.k) ?? 0) : +r.amt || 0, a = r2(Math.min(want, rem));
    if (a > 0 && validTarget(r.target)) { parts.push({ target: r.target, amt: a }); rem = r2(rem - a); }
  }
  if (rem > 0.004) {
    const rt = rule.rest && validTarget(rule.rest) ? rule.rest : (rule.rows.find(r => validTarget(r.target)) || {}).target || '';
    const same = rt && parts.find(p => p.target === rt);
    if (same) same.amt = r2(same.amt + rem); else parts.push({ target: rt, amt: rem, rest: true });
  }
  return parts;
}
// overboeking naar een rekening met meerdere posten (bijv. Trade Republic: Spaar + Extra aflossing hypotheek):
// herken uit welke posten het bedrag bestaat en verdeel het automatisch
function accSplit(t) {
  if (!(t.amt > 0) || t.k == null) return null;
  let acc = null; const tl = t.target && t.target.startsWith('line:') && S.lines.find(l => 'line:' + l.id === t.target);
  if (tl && tl.type === 'sparen') acc = lineAcc(tl);
  else { const txt = normTxt(`${t.desc} ${t.memo || ''}`); for (const [id, n] of [['', mainAcc()], ...extAccs().map(a => [a.id, a.name])]) if (n && txt.includes(normTxt(n))) { acc = id; break; } }
  if (acc == null) return null;
  const L = S.lines.filter(l => l.type === 'sparen' && lineAcc(l) === acc); if (L.length < 2) return null;
  const pl = plan(), ky = t.ky || S.settings.year;
  const had = l => sum(S.tx.filter(x => x.bud === 'line:' + l.id && x.k === t.k && (x.ky || ky) === ky).map(x => x.amt));   // al eerder deze maand overgemaakt
  const want = l => l.rest ? Math.max(0, pl.restM[t.k] || 0) : r2(Math.max(0, (+l.m[t.k] || 0) - had(l)));
  const fixed = L.filter(l => !l.rest && want(l) > 0), rest = L.find(l => l.rest), sf = r2(sum(fixed.map(want))), amt = r2(t.amt);
  let parts = null;
  if (Math.abs(amt - sf) <= 1) parts = fixed.map(l => ({ target: 'line:' + l.id, amt: want(l) }));
  else if (rest && amt > sf) parts = [...fixed.map(l => ({ target: 'line:' + l.id, amt: want(l) })), { target: 'line:' + rest.id, amt: r2(amt - sf), rest: true }];
  if (!parts || parts.filter(p => p.amt > 0).length < 2) return null;
  const tot = r2(sum(parts.map(p => p.amt))); if (Math.abs(tot - amt) > 0.004) parts[parts.length - 1].amt = r2(parts[parts.length - 1].amt + amt - tot);
  return { parts: parts.filter(p => p.amt > 0), name: accLabel(acc) };
}
// handmatige overige inkomst met hetzelfde bedrag (±€ 1) rond dezelfde maand, die nog niet ontvangen is
function extraMatch(t, ctx) {
  const v = -t.amt, used = ctx.extUsed || (ctx.extUsed = new Set(S.tx.filter(x => x.ext).map(x => x.ext)));
  const e = (S.extraInc || []).filter(e => !used.has(e.id) && Math.abs((+e.amt || 0) - v) <= 1 && (t.k == null || Math.abs(e.k - t.k) <= 1))
    .sort((a, b) => Math.abs(a.k - (t.k ?? a.k)) - Math.abs(b.k - (t.k ?? b.k)))[0];
  if (e) used.add(e.id); return e || null;
}
let SPED = null;   // splits-editor: { ctx: 'imp'|'tx', id, total, sign, k, desc, date, rows, learn }
function splitRemain() { return r2(SPED.total - sum(SPED.rows.map(r => +r.amt || 0))); }
function splitHtml() {
  const rem = splitRemain(), key = SPED.key;
  return `<div class="card"><div class="row"><b translate="no">${esc(SPED.desc)}</b><b class="${SPED.sign < 0 ? 'pos' : ''}">${SPED.sign < 0 ? '+' : ''}${eur2(SPED.total)}</b></div><div class="sub">${dLong(fromIso(SPED.date))} · ${MONF[SPED.k]}</div></div>
    <div class="card tight">${SPED.rows.map((r, i) => `<div class="sp-row"><select data-sptg="${i}">${targetOptions(r.target, !r.target)}</select><input inputmode="decimal" data-spamt="${i}" value="${numIn(r.amt)}"><button class="sp-del" data-act="split-del" data-i="${i}" aria-label="Regel weg"${SPED.rows.length < 2 ? ' disabled' : ''}>✕</button>
      ${planOf(r.target, SPED.k) != null ? `<span class="sp-plan">gepland ${eur(planOf(r.target, SPED.k))}</span>` : ''}</div>`).join('')}
      <button class="list-btn sub-row add-row" data-act="split-add"><span>+ Regel toevoegen</span><span class="r"></span></button></div>
    <div class="kv total" style="margin:0 4px 12px"><span>${Math.abs(rem) < 0.005 ? 'Alles verdeeld' : rem > 0 ? 'Nog te verdelen' : 'Te veel verdeeld'}</span><b class="${Math.abs(rem) < 0.005 ? 'pos' : 'neg'}">${eur2(Math.abs(rem))}</b></div>
    ${key ? `<label class="chk"><input type="checkbox" id="sp-learn"${SPED.learn ? ' checked' : ''}> <span>Altijd zo splitsen voor ‘<span translate="no">${esc(key.replace(/^n:/, '').replace(/^iban:/, 'IBAN '))}</span>’</span></label>
      <p class="hint" style="margin-top:-8px">Posten uit je maandplan krijgen dan elke maand hun geplande bedrag. Wat overblijft (bijv. een declaratie) vraagt de app elke keer aan jou.</p>` : ''}
    <button class="btn primary" data-act="split-save"${Math.abs(rem) < 0.005 && SPED.rows.every(r => r.target && +r.amt > 0) ? '' : ' disabled'}>Splitsing opslaan</button>
    <button class="btn" data-act="split-cancel">Terug</button>`;
}
function openSplit(ctx, src, rows) {
  const k = ctx === 'imp' ? src.k : Math.max(0, Math.min(11, txK(src, periods(S.settings.year), S.settings.year)));
  const total = r2(Math.abs(ctx === 'imp' ? src.amt : (src.gid ? S.tx.find(x => x.id === src.gid)?.gt ?? src.gt : src.amt)));
  SPED = { ctx, id: ctx === 'imp' ? src.id : (src.gid || src.id), total, sign: Math.sign(src.gt ?? src.amt) || 1, k, desc: oName(src), date: src.o ? src.o.date : src.date,
    rows, key: splitKey(src), learn: !!splitRuleFor(src) };
  showSplit();
}
function showSplit() { if (SPED.ctx === 'imp') sheetBankReview(); else openSheet('Splitsen', splitHtml(), { kind: 'split' }); }
function saveSplit() {
  const rows = SPED.rows.filter(r => +r.amt > 0).map(r => ({ target: r.target, amt: r2(+r.amt) }));
  if (SPED.learn && SPED.key) {   // vaste splitsing: posten met een plan krijgen hun geplande bedrag, de laatste regel is de rest
    S.splitRules = S.splitRules || {};
    S.splitRules[SPED.key] = { rows: rows.filter(r => planOf(r.target, SPED.k) != null).map(r => ({ target: r.target, plan: true })), rest: '' };
  } else if (SPED.key && S.splitRules && S.splitRules[SPED.key] && !SPED.learn) delete S.splitRules[SPED.key];
  if (SPED.ctx === 'imp') {
    const t = BIMP.items.find(x => x.id === SPED.id);
    if (rows.length === 1) { delete t.parts; t.target = rows[0].target; } else { t.parts = rows; t.target = rows[0].target; }
    t.changed = true; SPED = null; sheetBankReview(); return;
  }
  // opgeslagen transactie: groep vervangen door nieuwe delen
  const old = S.tx.filter(x => x.id === SPED.id || x.gid === SPED.id), base = old.find(x => x.id === SPED.id) || old[0];
  const pk = base.pk || bankDupKey({ ...base, amt: base.gt ?? base.amt }), gt = base.gt ?? base.amt;
  S.tx = S.tx.filter(x => !old.includes(x)); S.moves = S.moves.filter(m => !old.some(o => o.id === m.txId));
  storeParts({ ...base, amt: gt, id: SPED.id }, rows, pk);
  SPED = null; save(); render(); reopenDetail(); toast('Splitsing opgeslagen');
}
function storeParts(t, parts, pk) {
  const sign = Math.sign(t.amt) || 1;
  parts.forEach((p, i) => {
    const x = { id: i ? uid() : t.id, date: t.date, amt: r2(sign * p.amt), desc: t.desc, memo: t.memo, iban: t.iban, code: t.code, kindTxt: t.kindTxt, cat: t.cat, src: t.src || 'bank', k: t.k, ky: t.ky,
      bud: p.target, ...(parts.length > 1 ? { gid: t.id, pi: i, gt: t.amt, pk } : {}), ...(t.o ? { o: t.o } : {}) };
    S.tx.push(x); txMove(x);
  });
}
function bankStore(list) {
  for (const t of list) {
    if (t.parts && t.parts.length > 1) { storeParts(t, t.parts, bankDupKey(t)); continue; }
    if (t.learn && t.target) learnRule(t, t.target);
    const x = { id: t.id, date: t.date, amt: t.amt, desc: t.desc, memo: t.memo, iban: t.iban, code: t.code, kindTxt: t.kindTxt, cat: t.cat, src: 'bank', k: t.k, ky: t.ky, ...(t.o ? { o: t.o } : {}) };
    if (t.target && t.target !== S.catMap[t.cat]) x.bud = t.target;
    if (t.ext && t.target === '__extra') x.ext = t.ext;   // gekoppeld aan een handmatige overige inkomst
    if (t.sav === 'main') x.spaar = true; else if (t.sav) x.acc = t.sav;   // van een spaarrekening (bankkoppeling)
    S.tx.push(x); txMove(x);
  }
  return list.length;
}
function bankCommit() {
  S.ownIbans = [...BIMP.own];
  const before = new Set(S.tx.map(t => t.id)), n = bankStore(BIMP.items); S.pending = null;
  S.lastImport = iso(today()); BIMP = null;
  save(); closeSheet(); render(); toast(`${n} transacties ingelezen`);
  limitCheck(new Set(S.tx.filter(t => !before.has(t.id)).map(t => t.id)));
}
// Later afmaken: afgevinkte transacties opslaan, de rest bewaren tot je verder gaat
function bankLater() {
  S.ownIbans = [...BIMP.own];
  const done = BIMP.items.filter(t => t.done), rest = BIMP.items.filter(t => !t.done);
  const before = new Set(S.tx.map(t => t.id)); bankStore(done); S.lastImport = iso(today());
  S.pending = rest.length ? { y: S.settings.year, items: rest, dup: BIMP.dup || 0 } : null; BIMP = null;
  save(); closeSheet(); render(); toast(rest.length ? `${done.length} opgeslagen · ${rest.length} bewaard voor later` : `${done.length} transacties ingelezen`);
  limitCheck(new Set(S.tx.filter(t => !before.has(t.id)).map(t => t.id)));
}
function bankResume() {
  if (!S.pending || !S.pending.items.length) return;
  BIMP = { items: S.pending.items, dup: S.pending.dup || 0, skipped: S.pending.skipped || 0, own: new Set(S.ownIbans || []), open: {} };
  sheetBankReview();
}
// Een transactie later anders indelen (vanuit de details van een budget)
function sheetTx(id) {
  let t = S.tx.find(x => x.id === id); if (!t) return;
  if (t.bud === '__deel') { const o = deelOwn(t); if (o !== t) t = o; }
  const k = bankKey(oName(t));
  const dp = deelPart(t), d2 = dp && S.tx.filter(x => x.gid === t.gid).length === 2;
  openSheet('Transactie', `<div class="card tight"><div class="kv"><span>Bedrag</span><b class="${t.amt < 0 ? 'pos' : ''}">${d2 ? eur2(t.gt) : t.amt < 0 ? '+' + eur2(-t.amt) : eur2(t.amt)}</b></div>
    ${dp ? `<div class="kv"><span>${T('Jouw deel')}</span><b>${eur2(t.amt)}</b></div>` : ''}
    ${t.spaar ? `<div class="kv"><span>Betaald van</span><b>${T('Spaarrekening')}</b></div>` : ''}
    ${t.kLinked && S.moves.some(m => m.id === t.kLinked) ? (mv => `<div class="kv"><span>${T('Gekoppeld aan')}</span><b data-act="edit-koop" data-id="${mv.id}">${mv.amt < 0 ? T('Verkocht') : T('Gekocht')}: ${esc((S.assets.find(a => a.id === mv.asset) || {}).name || '')}</b></div>`)(S.moves.find(m => m.id === t.kLinked)) : ''}
    ${t.gid && !d2 ? `<div class="kv"><span>Deel van gesplitste transactie</span><b>${eur2(Math.abs(t.gt))}</b></div>` : ''}
    ${t.memo && t.memo !== t.desc ? `<div class="kv"><span>Omschrijving</span><b translate="no" style="font-weight:400;text-align:right;max-width:65%">${esc(t.memo)}</b></div>` : ''}
    ${t.o ? `<div class="kv"><span>Origineel</span><b translate="no" style="font-weight:400;text-align:right;max-width:65%">${esc(t.o.desc)} · ${dShort(fromIso(t.o.date))}</b></div>` : ''}</div>
    ${deelInfoHtml(t)}
    <label class="fld"><span>Naam</span><input id="tx-name" value="${esc(t.desc)}"></label>
    <label class="fld"><span>Datum</span><input type="date" id="tx-date" value="${t.date}"></label>
    <div class="fld-row"><label class="fld"><span>Budget</span><select id="tx-target">${targetOptions(txTarget(t) || '', !txTarget(t), t.amt < 0)}</select></label>
    <label class="fld" style="flex:0 0 96px"><span>Maand</span><select id="tx-k">${monthOptions(Math.max(0, Math.min(11, txK(t, periods(S.settings.year), S.settings.year))))}</select></label></div>
    ${grpSelect(txTarget(t) || '', 'tx:' + t.id, t.desc || t.cat)}
    ${k ? `<label class="chk"><input type="checkbox" id="tx-learn"${autoFor(t) ? ' checked' : ''}> <span>${T('Deze mutatie automatisch doorvoeren')}</span></label>
    <p class="hint" style="margin-top:-6px">${T('Komen naam, omschrijving en bedrag (bijna) overeen, dan wordt hij bij de import vanzelf zo ingedeeld en doorgevoerd.')}</p>` : ''}
    <button class="btn primary" data-act="save-tx" data-id="${t.id}">Opslaan</button>
    ${txTarget(t) !== '__kruis' ? `<button class="btn" data-act="tx-kruis" data-id="${t.id}">⇄ Kruispost (eigen rekening)</button>` : ''}
    ${linkBtn('tx:' + t.id)}
    ${(t.amt > 0 || dp) && txTarget(t) !== '__kruis' ? `<button class="btn" data-act="tx-deel" data-id="${t.id}">⤴ ${deelPart(t) ? T('Delen aanpassen') : T('Delen')}</button>` : ''}
    <button class="btn" data-act="split-tx" data-id="${t.id}">${t.gid ? 'Splitsing aanpassen' : 'Splitsen'}</button>
    <button class="btn danger" data-act="del-tx" data-id="${t.id}">${t.gid ? 'Hele transactie verwijderen' : 'Verwijderen'}</button>`, { kind: 'tx' });
}
// Handmatig geboekte uitgave van een jaarbudget aanpassen
function sheetMoveEdit(id) {
  const x = S.moves.find(m => m.id === id); if (!x) return;
  const pots = S.pots.filter(p => !p.sys);
  openSheet('Uitgave', `<div class="card tight"><div class="kv"><span>Bedrag</span><b>${eur2(x.amt)}</b></div></div>
    <label class="fld"><span>Naam</span><input id="mv-name" value="${esc(x.note || '')}" placeholder="${esc(S.pots.find(p => p.id === x.pot)?.name || '')}"></label>
    <label class="fld"><span>Datum</span><input type="date" id="mv-date" value="${x.date}"></label>
    <label class="fld"><span>Budget</span><select id="mv-pot">${pots.map(p => `<option value="${p.id}"${p.id === x.pot ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
    ${grpSelect('pot:' + x.pot, 'mv:' + x.id, x.note || S.pots.find(p => p.id === x.pot)?.name || '')}
    <button class="btn primary" data-act="save-move-edit" data-id="${x.id}">Opslaan</button>
    ${linkBtn('mv:' + x.id)}
    <button class="btn danger" data-act="del-move-do" data-id="${x.id}">Verwijderen</button>`, { kind: 'mv' });
}
// Balans van kruisposten dit jaar: wat er naar eigen rekeningen ging en terugkwam (hoort ongeveer op nul uit te komen)
function kruisList(y) { return S.tx.filter(t => txTarget(t) === '__kruis' && String(bY(t.date)) === String(y)).sort((a, b) => b.date.localeCompare(a.date)); }
function kruisBalHtml(m) {
  const L = kruisList(m.y); if (!L.length) return '';
  const uit = sum(L.filter(t => t.amt > 0).map(t => t.amt)), inn = sum(L.filter(t => t.amt < 0).map(t => -t.amt)), bal = inn - uit;
  return `<button class="kruis-bal" data-act="sheet-kruislist"><span>Kruisposten ${m.y}</span><span>uit ${eur(uit)} · in ${eur(inn)} · balans ${bal < 0 ? '−' + eur(-bal) : '+' + eur(bal)}</span></button>`;
}
function sheetSmart() {
  const st = S.settings;
  openSheet('Nieuw jaar en prognose', `<div class="card tight">
    <label class="list-btn plain chk-row"><span>Budget van vorig jaar overnemen</span><input type="checkbox" id="copy-prev"${st.copyPrevBudget ? ' checked' : ''}></label>
    <label class="list-btn plain chk-row"><span>Leer van uitgavenpatroon voorgaande jaren</span><input type="checkbox" id="learn-season"${st.learnSeason !== false ? ' checked' : ''}></label></div>`, { kind: 'smart' });
}
function sheetKruisList() {
  const y = S.settings.year, L = kruisList(y), uit = sum(L.filter(t => t.amt > 0).map(t => t.amt)), inn = sum(L.filter(t => t.amt < 0).map(t => -t.amt));
  openSheet(`Kruisposten ${y}`, `<div class="card"><div class="kv"><span>Naar eigen rekeningen</span><b>−${eur2(uit)}</b></div><div class="kv"><span>Van eigen rekeningen</span><b>+${eur2(inn)}</b></div>
    <div class="kv total"><span>Balans</span><b>${inn - uit < 0 ? '−' + eur2(uit - inn) : '+' + eur2(inn - uit)}</b></div><p class="hint" style="margin:8px 0 0">Kruisposten tellen nergens mee. Een balans die niet op nul uitkomt, betekent dat er per saldo geld op een andere eigen rekening staat (of vandaan kwam).</p></div>
    <div class="card tight">${L.map(t => `<div class="txr" data-act="edit-tx" data-id="${t.id}"><span class="t"><b translate="no">${esc(t.desc)}</b><span>${dShort(fromIso(t.date))}${userNote(t) ? ` · <span translate="no">“${esc(userNote(t))}”</span>` : ''}</span></span><span class="a ${t.amt < 0 ? 'pos' : ''}">${t.amt < 0 ? '+' + eur2(-t.amt) : '−' + eur2(t.amt)}</span><span class="chev">›</span></div>`).join('')}</div>`, { kind: 'kruislist' });
}
function sheetKruis() {
  const L = S.kruis || [];
  openSheet('Kruisposten', `<p class="hint">Overboekingen tussen je eigen rekeningen. Ze tellen nergens mee: niet in je budgetten en niet in het saldo. Transacties met deze tegenrekening of naam herkent de app voortaan zelf.</p>
    <div class="card tight">${L.length ? L.map(k => `<div class="list-btn plain"><span translate="no">${esc(k.startsWith('iban:') ? 'IBAN ' + k.slice(5) : k.slice(2))}</span><span class="r"><button class="link danger-link" data-act="del-kruis" data-k="${esc(k)}">Wis</button></span></div>`).join('') : '<div class="empty">Nog geen kruisposten</div>'}</div>
    <label class="fld"><span>Naam of IBAN toevoegen</span><input id="kruis-new" placeholder="bijv. BG van Eersel of NL00INGB0001234567"></label>
    <button class="btn primary" data-act="add-kruis">Toevoegen</button>
    <p class="hint">Tip: in het importscherm markeer je een transactie met ⇄ in één tik als kruispost; de app onthoudt dan de tegenrekening.</p>`, { kind: 'kruis' });
}
function sheetRules() {
  const R = Object.entries(S.rules || {}).sort((a, b) => a[0].localeCompare(b[0]));
  openSheet('Regels voor indelen', (R.length ? `<div class="card tight">` + R.map(([k, v]) => `<div class="list-btn plain"><span><span translate="no">${esc(k.replace(/^n:/, '').replace(/^iban:/, 'IBAN '))}</span><small class="sub" style="display:block;font-size:13px">→ ${esc(targetName(v))}</small></span><span class="r"><button class="link danger-link" data-act="del-rule" data-k="${esc(k)}">Wis</button></span></div>`).join('') + `</div>`
    : `<div class="empty">Nog geen regels. Die ontstaan vanzelf als je een transactie anders indeelt.</div>`) +
    `<p class="hint">Regels gaan voor alles: een transactie van deze winkel of rekening komt altijd in het gekozen budget.</p>`, { kind: 'rules' });
}

function colSelect(key, allowNone) {
  return `<select data-impmap="${key}">${allowNone ? `<option value="-1"${IMP.map[key] < 0 ? ' selected' : ''}>— geen —</option>` : ''}` +
    IMP.hdr.map((h, i) => `<option value="${i}"${IMP.map[key] === i ? ' selected' : ''}>${esc(h || 'Kolom ' + (i + 1))}</option>`).join('') + `</select>`;
}
function rowsToTx() {
  const out = [], errs = [];
  for (const r of IMP.rows.slice(1)) {
    const dt = parseDate(r[IMP.map.date]), a = parseNum(r[IMP.map.amt]);
    if (!dt || isNaN(a)) { errs.push(r); continue; }
    const cat = (IMP.map.cat >= 0 ? String(r[IMP.map.cat] ?? '').trim() : '') || '(geen categorie)';
    const desc = IMP.map.desc >= 0 ? String(r[IMP.map.desc] ?? '').trim().slice(0, 120) : '';
    const sup = IMP.map.sup >= 0 ? String(r[IMP.map.sup] ?? '').trim() : '';
    out.push({ date: iso(dt), amt: r2(IMP.sign === 'neg' ? -a : Math.abs(a)), cat, desc, ...(sup ? { sup } : {}) });
  }
  return { out, errs };
}
function sheetDymeMap() {
  const { out, errs } = rowsToTx(), pv = out.slice(0, 4);
  openSheet('Dyme-export inlezen', `
    <p class="hint">${IMP.rows.length - 1} regels gevonden. Controleer welke kolom wat is.</p>
    <div class="map-row"><span class="c">Datum</span>${colSelect('date')}</div>
    <div class="map-row"><span class="c">Bedrag</span>${colSelect('amt')}</div>
    <div class="map-row"><span class="c">Categorie</span>${colSelect('cat', true)}</div>
    <div class="map-row"><span class="c">Omschrijving</span>${colSelect('desc', true)}</div>
    <div class="map-row"><span class="c">Hoofdcategorie</span>${colSelect('sup', true)}</div>
    <div class="map-row"><span class="c">Uitgaven zijn</span><select data-impsign="1"><option value="neg"${IMP.sign === 'neg' ? ' selected' : ''}>negatief (−)</option><option value="abs"${IMP.sign === 'abs' ? ' selected' : ''}>alle bedragen</option></select></div>
    <div class="preview"><table>${pv.map(t => `<tr><td>${t.date}</td><td>${esc(t.cat)}</td><td>${esc(t.desc.slice(0, 22))}</td><td style="text-align:right">${eur2(t.amt)}</td></tr>`).join('') || '<tr><td>Nog geen geldige regels — pas de kolommen aan.</td></tr>'}</table></div>
    <p class="hint">${out.length} geldig${errs.length ? ` · ${errs.length} overgeslagen (geen datum of bedrag)` : ''}. Positieve bedragen in een gekoppelde categorie tellen als terugbetaling.</p>
    <button class="btn primary" data-act="imp-next"${out.length ? '' : ' disabled'}>Verder</button>`, { closeLabel: 'Annuleer' });
}
const normName = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
function autoMap(cat, net) {
  const c = normName(cat);
  for (const d of S.dyme) if ((d.cats || []).some(x => normName(x) === c)) return d.id;
  const hit = S.dyme.find(d => normName(d.name) === c) || S.dyme.find(d => c && (normName(d.name).includes(c) || c.includes(normName(d.name))));
  if (hit) return hit.id;
  return net < 0 ? '__ignore' : '';
}
function sheetDymeCats() {
  const { out } = rowsToTx(); IMP.tx = out;
  const cats = {};
  for (const t of out) { cats[t.cat] = cats[t.cat] || { n: 0, amt: 0, sup: t.sup }; cats[t.cat].n++; cats[t.cat].amt += t.amt; }
  const ids = new Set(S.dyme.map(d => d.id));
  const todo = Object.entries(cats).filter(([c]) => !(S.catMap[c] === '__ignore' || ids.has(S.catMap[c])));
  if (!todo.length) return doImport({});
  openSheet('Nieuwe categorieën', `<p class="hint">Deze Dyme-categorieën ken ik nog niet. Koppel ze aan een maandbudget; dit wordt onthouden.</p>` +
    todo.sort((a, b) => b[1].amt - a[1].amt).map(([c, v]) => `<div class="map-row"><span class="c">${esc(c)}<small>${v.sup && v.sup !== c ? esc(v.sup) + ' · ' : ''}${v.n}× · ${eur(v.amt)}</small></span><select data-map="${esc(c)}">${mapOptions(autoMap(c, v.amt))}</select></div>`).join('') +
    `<button class="btn primary" data-act="imp-do">Importeren</button>`, { closeLabel: 'Annuleer' });
}
function doImport(newMap) {
  Object.assign(S.catMap, newMap);
  const key = t => `${t.o ? t.o.date : t.date}|${t.amt}|${t.cat}|${t.o ? t.o.desc : t.desc}`;
  const have = {}; for (const t of S.tx) { const k = key(t); have[k] = (have[k] || 0) + 1; }
  const seen = {}; let add = 0, dup = 0;
  for (const t of IMP.tx) { const k = key(t); seen[k] = (seen[k] || 0) + 1; if (seen[k] > (have[k] || 0)) { S.tx.push({ ...t, id: uid() }); add++; } else dup++; }
  S.lastImport = iso(today());
  save(); IMP = null; closeSheet(); render();
  toast(`${add} nieuwe transacties${dup ? ` · ${dup} al aanwezig` : ''}`);
}

/* Budget-import. Kolommen: Soort; Categorie; Rekening; Doel; Grens; jan … dec; Dyme-categorieën */
function typeFromText(s) {
  s = String(s).toLowerCase().trim();
  if (/overig|extra|other/.test(s) && /inkom|income/.test(s)) return 'extra';
  if (/inkom|salaris|loon|bonus|income|salary/.test(s)) return 'inkomen';
  if (/negeer|negeren|ignore/.test(s)) return 'ignore';
  if (/dyme|variab|maandbudget|monthly budget/.test(s)) return 'dyme';
  if (/jaarbudget|yearly budget|annual budget/.test(s)) return 'pot-vrij';
  if (/spaarpost|spaarrek|losse|savings item/.test(s)) return 'pot-spaar';
  if (/^(sparen|savings).*rest|restpost|remainder/.test(s)) return 'sparen-rest';
  if (/^sparen|spaarplan|^savings/.test(s)) return 'sparen';
  if (/overb|transfer/.test(s)) return 'overboeking';
  if (/vast|fixed/.test(s)) return 'vast';
  return null;
}
async function onBudgetFile(file) {
  try {
    const rows = await readTable(file), hdr = rows[0].map(x => String(x));
    if (isBankHdr(hdr)) return onBankRows(rows);   // bankexport via de budgetknop gekozen: gewoon als bankexport inlezen
    const c = { soort: guessCol(hdr, /^soort|^type/), naam: guessCol(hdr, /categor|naam|^post|^name/), rek: guessCol(hdr, /rekening|account/),
      doel: guessCol(hdr, /^doel|richtlijn|^budget|^bedrag|^target|^goal|^amount/), grens: guessCol(hdr, /grens|max|limiet|^limit/), dyme: guessCol(hdr, /dyme|categorie[eë]n|^categories/),
      mon: MON_NL.map((n, i) => { const a = guessCol(hdr, new RegExp('^' + n)); return a >= 0 ? a : guessCol(hdr, new RegExp('^' + MON_EN[i].toLowerCase())); }) };
    if (c.soort < 0 || c.naam < 0) return toast('Kolommen Soort en Categorie niet gevonden — gebruik het sjabloon');
    const lines = [], dyme = [], pots = [], extra = [], ignore = [], skip = [];
    const val = (r, i) => i >= 0 ? parseNum(r[i]) : NaN;
    for (const r of rows.slice(1)) {
      const t = typeFromText(r[c.soort]), name = String(r[c.naam] ?? '').trim();
      if (!t || !name) { if (name) skip.push(name); continue; }
      const doel = val(r, c.doel), grens = val(r, c.grens), months = c.mon.map(i => val(r, i));
      const hasMonths = months.some(v => !isNaN(v));
      if (t === 'ignore') {
        if (c.dyme >= 0) ignore.push(...String(r[c.dyme] ?? '').split('|').map(x => x.trim()).filter(Boolean));
      } else if (t === 'extra') {
        months.forEach((v, k) => { if (!isNaN(v) && v) extra.push({ id: uid(), k, name, amt: Math.abs(v) }); });
      } else if (t === 'dyme') {
        const dJ = isNaN(doel) ? 0 : Math.abs(doel), gJ = isNaN(grens) ? dJ : Math.abs(grens);
        const dM = hasMonths ? months.map(v => isNaN(v) ? 0 : Math.abs(v)) : Array(12).fill(dJ / 12);
        const sc = sum(dM) ? gJ / sum(dM) : 1;
        dyme.push({ id: uid(), name, doel: dM, grens: dM.map(v => v * sc),
          cats: c.dyme >= 0 ? String(r[c.dyme] ?? '').split(/[|]/).map(x => x.trim()).filter(Boolean) : [] });
      } else if (t.startsWith('pot')) {
        const rek = String(c.rek >= 0 ? r[c.rek] : '').toLowerCase();
        const acct = /spaar|savings/.test(rek) ? 'spaar' : /lopend|betaal|current|checking|^ing$/.test(rek.trim()) ? 'lopend' : (t === 'pot-vrij' ? 'lopend' : 'spaar');
        const dJ = isNaN(doel) ? 0 : Math.abs(doel);
        pots.push({ id: uid(), name, doel: dJ, grens: isNaN(grens) ? dJ : Math.abs(grens), acct, vrij: t === 'pot-vrij' });
      } else {
        const m = hasMonths ? months.map(v => isNaN(v) ? 0 : Math.abs(v)) : Array(12).fill(isNaN(doel) ? 0 : Math.abs(doel));
        lines.push(t === 'sparen-rest' ? { id: uid(), type: 'sparen', rest: !lines.some(x => x.rest), name, m: z12() } : { id: uid(), type: t, name, m });
      }
    }
    if (!lines.length && !dyme.length) return toast('Geen budgetregels gevonden');
    IMP = { budget: { lines, dyme, pots, extra, ignore } };
    const t = { inkomen: z12(), vast: z12(), sparen: z12(), overboeking: z12() };
    for (const l of lines) for (let k = 0; k < 12; k++) t[l.type][k] += l.m[k];
    for (const e of extra) t.inkomen[e.k] += e.amt;
    const vrijPotDoel = sum(pots.filter(p => p.vrij).map(p => p.doel)), dymeDoel = sum(dyme.map(d => sum(d.doel)));
    const lopPotDoel = sum(pots.filter(p => p.vrij && p.acct === 'lopend').map(p => p.doel));
    const hasRest = lines.some(l => l.rest);
    if (hasRest) for (let k = 0; k < 12; k++) t.sparen[k] += t.inkomen[k] - t.vast[k] - t.sparen[k] - t.overboeking[k] - (sum(dyme.map(d => d.doel[k])) + lopPotDoel / 12);
    const vrij = t.inkomen.map((v, k) => v - t.vast[k] - t.sparen[k] - t.overboeking[k]);
    const fy = String(file.name || '').match(/20\d{2}/), suggestY = fy ? +fy[0] : S.settings.year;   // jaar uit de bestandsnaam, anders het gekozen budgetjaar
    openSheet('Budget inlezen', `<div class="card tight">
      <div class="kv"><span>Inkomen${extra.length ? ` (incl. ${extra.length}× overige inkomsten)` : ''}</span><b>${eur(sum(t.inkomen))}</b></div>
      <div class="kv"><span>Vaste lasten</span><b>${eur(sum(t.vast))}</b></div>
      <div class="kv"><span>Overboekingen</span><b>${eur(sum(t.overboeking))}</b></div>
      <div class="kv"><span>Naar spaarrekening${hasRest ? ' (incl. restpost)' : ''}</span><b>${eur(sum(t.sparen))}</b></div>
      <div class="kv total"><span>Vrije ruimte</span><b>${eur(sum(vrij))}</b></div>
      <div class="kv"><span>Maandbudgetten (${dyme.length})</span><b>${eur(dymeDoel)}</b></div>
      <div class="kv"><span>Jaarbudgetten (${pots.filter(p => p.vrij).length})</span><b>${eur(vrijPotDoel)}</b></div>
      ${ignore.length ? `<div class="kv"><span>Categorieën negeren</span><b>${ignore.length}</b></div>` : ''}
      <div class="kv"><span>Spaarposten (${pots.filter(p => !p.vrij).length})</span><b>${eur(sum(pots.filter(p => !p.vrij).map(p => p.doel)))}</b></div></div>
      ${!hasRest && Math.abs(sum(vrij) - dymeDoel - lopPotDoel) > 1 ? `<p class="hint wrn">Let op: vrije ruimte en budgetten verschillen ${eurS(sum(vrij) - dymeDoel - lopPotDoel)}.</p>` : ''}
      ${skip.length ? `<p class="hint">Overgeslagen: ${skip.map(esc).join(', ')}</p>` : ''}
      <label class="fld"><span>Boekjaar</span><input id="b-year" type="number" inputmode="numeric" value="${suggestY}"></label>
      <p class="hint">Je huidige budget wordt vervangen. Transacties, koppelingen en mutaties blijven bewaard.</p>
      <button class="btn primary" data-act="budget-do">Budget inlezen</button>`, { closeLabel: 'Annuleer' });
  } catch (err) { toast('Kon bestand niet lezen: ' + err.message); }
}
function budgetCsv(rowsIn) {
  const head = EN() ? ['Type', 'Category', 'Account', 'Target', 'Limit', ...MON_EN, 'Categories'] : ['Soort', 'Categorie', 'Rekening', 'Doel', 'Grens', ...MON_NL, 'Categorieën'];
  const f = v => v === '' || v == null ? '' : String(Math.round(v * 100) / 100).replace('.', DEC);
  if (EN()) rowsIn = rowsIn.map(r => r.map((x, i) => i === 0 || i === 2 ? (CSV_EN[x] || x) : x));
  return '﻿' + [head, ...rowsIn].map(r => r.map(x => typeof x === 'number' ? f(x) : String(x ?? '')).join(';')).join('\r\n') + '\r\n';
}
const CSV_EN = { 'Inkomen': 'Income', 'Vast': 'Fixed', 'Sparen': 'Savings', 'Sparen (rest)': 'Savings (remainder)', 'Overboeking': 'Transfer', 'Dyme': 'Monthly budget',
  'Negeren': 'Ignore', 'Overige inkomsten': 'Other income', 'Jaarbudget': 'Yearly budget', 'Spaarpost': 'Savings item', 'Lopende rekening': 'Current account', 'Spaarrekening': 'Savings account',
  'Categorieën die niet meetellen': 'Categories that do not count' };
function exportBudgetRows() {
  const T = { inkomen: 'Inkomen', vast: 'Vast', sparen: 'Sparen', overboeking: 'Overboeking' };
  return [...S.lines.map(l => l.rest ? ['Sparen (rest)', l.name, '', '', '', ...Array(12).fill(''), ''] : [T[l.type], l.name, '', '', '', ...l.m, '']),
    ...S.dyme.map(d => ['Maandbudget', d.name, '', sum(d.doel), sum(d.grens), ...d.doel, Object.entries(S.catMap).filter(([, v]) => v === d.id).map(([c]) => c).join('|')]),
    ...(Object.values(S.catMap).includes('__ignore') ? [['Negeren', 'Categorieën die niet meetellen', '', '', '', ...Array(12).fill(''), Object.entries(S.catMap).filter(([, v]) => v === '__ignore').map(([c]) => c).join('|')]] : []),
    ...S.extraInc.map(e => ['Overige inkomsten', e.name, '', '', '', ...MON.map((_, k) => k === e.k ? e.amt : ''), '']),
    ...S.pots.filter(p => !p.sys).map(p => [p.vrij ? 'Jaarbudget' : 'Spaarpost', p.name, p.acct === 'lopend' ? 'Lopende rekening' : 'Spaarrekening', +p.doel || '', +p.grens || '', ...Array(12).fill(''), ''])];
}
function templateCsv() {
  const e = Array(12).fill('');
  if (EN()) return budgetCsv([
    ['Inkomen', 'Salary', '', '', '', ...Array(12).fill(3200), ''],
    ['Inkomen', 'Bonuses', '', '', '', '', '', '', '', 2000, '', '', '', '', '', '', '', ''],
    ['Overige inkomsten', 'Tax refund', '', '', '', '', '', '', '', '', '', 450, '', '', '', '', '', ''],
    ['Vast', 'Health insurance', '', 150, '', ...e, ''],
    ['Overboeking', 'Joint account', '', 1100, '', ...e, ''],
    ['Overboeking', 'Investments', '', 300, '', ...e, ''],
    ['Sparen (rest)', 'Savings account', '', '', '', ...e, ''],
    ['Maandbudget', 'Eating out', '', 2000, 2800, ...e, 'Restaurants|Bars'],
    ['Maandbudget', 'Clothing', '', 900, 1200, ...e, 'Clothing'],
    ['Jaarbudget', 'Holidays & travel', 'Spaarrekening', 2400, 3300, ...e, ''],
    ['Jaarbudget', 'Hairdresser', 'Lopende rekening', 300, 300, ...e, ''],
    ['Spaarpost', 'Joint account (extra)', 'Spaarrekening', '', '', ...e, ''],
    ['Spaarpost', 'House', 'Spaarrekening', 5000, '', ...e, '']]);
  return budgetCsv([
    ['Inkomen', 'Salaris', '', '', '', ...Array(12).fill(3200), ''],
    ['Inkomen', 'Bonussen', '', '', '', '', '', '', '', 2000, '', '', '', '', '', '', '', ''],
    ['Overige inkomsten', 'Teruggave belasting', '', '', '', '', '', '', '', '', '', 450, '', '', '', '', '', ''],
    ['Vast', 'Zorgverzekering', '', 150, '', ...e, ''],
    ['Overboeking', 'Gezamenlijke rekening', '', 1100, '', ...e, ''],
    ['Overboeking', 'Beleggen', '', 300, '', ...e, ''],
    ['Sparen (rest)', 'Spaarrekening', '', '', '', ...e, ''],
    ['Maandbudget', 'Uit eten en drinken', '', 2000, 2800, ...e, 'Uit eten|Bar'],
    ['Maandbudget', 'Kleding en schoenen', '', 900, 1200, ...e, 'Kleding'],
    ['Jaarbudget', 'Vakantie en reizen', 'Spaarrekening', 2400, 3300, ...e, ''],
    ['Jaarbudget', 'Kapper', 'Lopende rekening', 300, 300, ...e, ''],
    ['Spaarpost', 'Gezamenlijke rekening (extra)', 'Spaarrekening', '', '', ...e, ''],
    ['Spaarpost', 'Huis', 'Spaarrekening', 5000, '', ...e, '']]);
}

/* ───────────── downloaden / delen ───────────── */
async function saveFile(name, text, type) {
  const file = new File([text], name, { type });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; } }
  catch (e) { if (e.name === 'AbortError') return; }
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ───────────── demo (fictieve gegevens) ───────────── */
function demo() {
  const T = today(), y = T.getFullYear();
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  S = defaultState(); S.demo = true; S.settings.year = y; S.settings.startSavings = 7000; S.assets[0].start[y] = 12000; S.assets[1].start[y] = 3000;
  const L = (type, name, m) => ({ id: uid(), type, name, m: Array.isArray(m) ? m : Array(12).fill(m) });
  S.lines = [L('inkomen', 'Salaris', 3300), L('inkomen', 'Bonussen', [0, 0, 0, 0, 1900, 0, 0, 0, 0, 0, 0, 0]),
    L('vast', 'Zorgverzekering', 150), L('vast', 'Abonnementen', 60), L('vast', 'Auto', 120),
    L('overboeking', 'Gezamenlijke rekening', 1100), L('overboeking', 'Beleggen', 300),
    L('sparen', 'Spaarrekening', [850, 850, 850, 850, 2750, 850, 850, 850, 850, 850, 850, 850]), L('sparen', 'Huis', 300)];
  const Dm = (name, dJ, gJ, cats) => ({ id: uid(), name, doel: Array(12).fill(r2(dJ / 12)), grens: Array(12).fill(r2(gJ / 12)), cats });
  S.dyme = [Dm('Uit eten en drinken', 2000, 2800, ['Uit eten', 'Bar & café']), Dm('Vrije tijd', 800, 1150, ['Vrije tijd']), Dm('Kleding en schoenen', 700, 1000, ['Kleding']),
    Dm('Overig', 600, 850, ['Overig']), Dm('Cadeaus en verjaardagen', 600, 850, ['Cadeaus'])];
  for (const d of S.dyme) for (const c of d.cats) S.catMap[c] = d.id;
  S.catMap['Inkomen'] = '__ignore';
  S.pots = [{ id: uid(), name: 'Vakantie en reizen', doel: 1500, grens: 2200, acct: 'spaar', vrij: true },
    { id: uid(), name: 'Kapper', doel: 300, grens: 300, acct: 'lopend', vrij: true },
    { id: uid(), name: 'Huisdier', doel: 400, grens: 400, acct: 'lopend', vrij: true },
    { id: 'gez', name: 'Gezamenlijke rekening (extra)', doel: 0, grens: 0, acct: 'spaar', vrij: false },
    { id: 'cap', name: 'Belegging/Capex', doel: 0, grens: 0, acct: 'spaar', vrij: false },
    { id: uid(), name: 'Huis', doel: 3600, grens: 3600, acct: 'spaar', vrij: false }, { ...KAS }];
  const shops = { 'Uit eten': ['Restaurant De Kade', 'Lunchroom Lot'], 'Bar & café': ['Café De Zwaan'], 'Vrije tijd': ['Pathé', 'Museum'], 'Kleding': ['COS', 'Uniqlo'], 'Overig': ['HEMA', 'Action'], 'Cadeaus': ['Boekhandel', 'Bijenkorf'] };
  const P = periods(y), cur = periodOf(P, T);
  for (let k = 0; k <= Math.min(cur, 11); k++) {
    const p = P[k], last = k === cur ? T : p.end, span = dayDiff(p.start, last) + 1, mood = 0.8 + rnd() * 0.6;
    for (const d of S.dyme) {
      const tot = d.doel[k] * mood * (0.6 + rnd() * 0.8) * (span / p.days), n = 2 + Math.floor(rnd() * 5);
      for (let i = 0; i < n; i++) { const c = d.cats[Math.floor(rnd() * d.cats.length)]; S.tx.push({ id: uid(), date: iso(addDays(p.start, Math.floor(rnd() * span))), amt: r2(tot / n * (0.5 + rnd())), cat: c, desc: shops[c][Math.floor(rnd() * shops[c].length)] }); }
    }
  }
  const pot = n => S.pots.find(p => p.name === n).id;
  const mv = (kind, mo, d, amt, potN, note) => { const dt = D(y, mo, d); if (dt <= T) S.moves.push({ id: uid(), kind, date: iso(dt), amt, pot: potN ? pot(potN) : undefined, note: note || '' }); };
  mv('uitgave', 4, 20, 640, 'Vakantie en reizen', 'Weekend weg'); mv('uitgave', 7, 2, 980, 'Vakantie en reizen', 'Zomervakantie');
  for (let k = 1; k < 12; k += 2) mv('uitgave', k, 20, 50, 'Kapper'); for (let k = 0; k < 12; k++) mv('uitgave', k, 3, 33, 'Huisdier');
  mv('uitgave', 2, 10, 450, 'Belegging/Capex', 'Nieuwe fiets');
  if (D(y, 3, 8) <= T) S.moves.push({ id: uid(), kind: 'koop', asset: 'aandelen', src: 'spaar', date: iso(D(y, 3, 8)), amt: 1000, note: 'ASML' });
  if (D(y, 4, 31) <= T) S.assets[1].vals.push({ id: uid(), date: iso(D(y, 4, 31)), amt: 4250 }); mv('opname', 6, 10, 250); mv('opname', 8, 12, 150);
  const k0 = Math.max(1, Math.min(cur - 1, 11)); if (cur > 1) S.moves.push({ id: uid(), kind: 'kas', date: iso(P[k0].start), amt: -23.4, note: '' });
  S.lastImport = iso(T);
  if (EN()) { // demo in het Engels: namen vertalen
    const N = { 'Salaris': 'Salary', 'Bonussen': 'Bonuses', 'Zorgverzekering': 'Health insurance', 'Abonnementen': 'Subscriptions', 'Gezamenlijke rekening': 'Joint account',
      'Beleggen': 'Investments', 'Spaarrekening': 'Savings account', 'Huis': 'House', 'Uit eten en drinken': 'Eating out', 'Vrije tijd': 'Leisure', 'Kleding en schoenen': 'Clothing',
      'Overig': 'Other', 'Cadeaus en verjaardagen': 'Gifts', 'Vakantie en reizen': 'Holidays & travel', 'Kapper': 'Hairdresser', 'Huisdier': 'Pet',
      'Uit eten': 'Restaurants', 'Bar & café': 'Bars', 'Kleding': 'Clothes', 'Cadeaus': 'Presents', 'Inkomen': 'Income', 'Boekhandel': 'Bookshop',
      'Weekend weg': 'Weekend away', 'Zomervakantie': 'Summer holiday', 'Nieuwe fiets': 'New bike' };
    const n = x => N[x] || x;
    for (const o of [...S.lines, ...S.dyme, ...S.pots]) if (!o.sys && !['gez', 'cap'].includes(o.id)) o.name = n(o.name);
    for (const d of S.dyme) d.cats = d.cats.map(n);
    for (const t of S.tx) { t.cat = n(t.cat); t.desc = n(t.desc); }
    for (const mv2 of S.moves) mv2.note = n(mv2.note);
    S.catMap = Object.fromEntries(Object.entries(S.catMap).map(([k, v]) => [n(k), v]));
  }
}

/* ───────────── acties ───────────── */
const val = id => $(id)?.value ?? '';
const gridVals = g => { const v = z12(); $$(`[data-grid="${g}"]`).forEach(i => { const n = parseNum(i.value); v[+i.dataset.k] = isNaN(n) ? 0 : Math.abs(n); }); return v; };
/* ───────────── Hypotheek en leningen ─────────────
   S.debts = [{ id, kind: 'hypotheek'|'lening'|'uitlening', name, amount, rate (% per jaar), years, start (datum),
                vorm: 'annuitair'|'lineair'|'aflossingsvrij', afbetalen (lening: true/false), house (waarde woning, optioneel),
                inNet (meetellen in vermogen), inExp (meenemen in maandoverzicht) }] */
const DEBT_KIND = { lening: 'Lening', uitlening: 'Uitgeleend', hypotheek: 'Hypotheek' };
const addMon = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth() + n, 1); x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; };
// Aflosschema tot en met datum 'at' (betaling elke maand op de dag van de ingangsdatum, eerste een maand na de start)
function debtCalc(d, at) {
  const L = +d.amount || 0, n = Math.max(1, Math.round((+d.years || 0) * 12)), r = (+d.rate || 0) / 1200, st = fromIso(d.start || iso(today()));
  const vorm = d.kind === 'hypotheek' ? (d.vorm || 'annuitair') : d.afbetalen === false ? 'opbouw' : +d.fixPay > 0 ? 'vast' : (d.vorm || 'annuitair');
  if (vorm === 'vast') return debtCalcFix(d, at, L, r, st);
  const annOf = (bal, m) => m <= 0 ? bal : r ? bal * r / (1 - Math.pow(1 + r, -m)) : bal / m;
  let ann = annOf(L, n), lin = L / n;
  const pay = (bal, i) => { const int = bal * r;
    if (vorm === 'opbouw') return { int, prin: -int, pay: 0 };
    if (vorm === 'aflossingsvrij') return { int, prin: i === n ? bal : 0, pay: int + (i === n ? bal : 0) };
    const prin = Math.min(bal, vorm === 'lineair' ? lin : ann - int); return { int, prin, pay: int + prin }; };
  // extra (tussentijdse) aflossingen: verlagen de schuld; de maandlast wordt herberekend over de resterende looptijd
  const X = (d.extra || []).filter(e => +e.amt > 0 && e.date).map(e => ({ d: fromIso(e.date), a: xTot(d, e) })).sort((p, q) => p.d - q.d);
  let bal = L, paid = 0, pInt = 0, pPrin = 0, i = 0, xi = 0, extra = 0;
  const applyX = (upto, done) => { let hit = false; while (xi < X.length && X[xi].d <= upto && X[xi].d <= at) { const a = Math.min(bal, X[xi].a); bal -= a; extra += a; pPrin += a; paid += a; xi++; hit = true; }
    if (hit) { ann = annOf(bal, n - done); lin = bal / Math.max(1, n - done); } };
  // een extra aflossing telt pas na de termijn die erop volgt (zoals de bank rekent: gunstigste maandlast)
  while (i < n && addMon(st, i + 1) <= at) {
    const p = pay(bal, i + 1); bal -= p.prin; paid += p.pay; pInt += p.int; pPrin += p.prin; i++;
    applyX(addMon(st, i), i);
  }
  applyX(at, i);
  const next = i < n && bal > 0.005 ? pay(bal, i + 1) : { int: 0, prin: 0, pay: 0 };
  return { bal: Math.max(0, bal), paid, pInt, pPrin, extra, done: i, left: bal > 0.005 ? n - i : 0, n, next, end: addMon(st, n), vorm };
}
// vast bedrag per maand naar keuze: de looptijd volgt uit het bedrag (tot de schuld weg is, hooguit 50 jaar)
function debtCalcFix(d, at, L, r, st) {
  const F = +d.fixPay, X = (d.extra || []).filter(e => +e.amt > 0 && e.date).map(e => ({ d: fromIso(e.date), a: xTot(d, e) })).sort((p, q) => p.d - q.d);
  const pay = bal => { const int = bal * r, p = Math.min(F, bal + int); return { int, prin: p - int, pay: p }; };
  let bal = L, paid = 0, pInt = 0, pPrin = 0, i = 0, xi = 0, extra = 0;
  const applyX = upto => { while (xi < X.length && X[xi].d <= upto && X[xi].d <= at) { const a = Math.min(bal, X[xi].a); bal -= a; extra += a; pPrin += a; paid += a; xi++; } };
  while (i < 600 && bal > 0.005 && addMon(st, i + 1) <= at) { applyX(addMon(st, i + 1)); const p = pay(bal); bal -= p.prin; paid += p.pay; pInt += p.int; pPrin += p.prin; i++; }
  applyX(at);
  let left = 0, b = bal; while (b > 0.005 && left < 600) { const p = pay(b); if (p.prin <= 0) { left = 600; break; } b -= p.prin; left++; }
  const next = bal > 0.005 ? pay(bal) : { int: 0, prin: 0, pay: 0 };
  return { bal: Math.max(0, bal), paid, pInt, pPrin, extra, done: i, left, n: i + left, next, end: addMon(st, i + left), vorm: 'vast' };
}
const debtN = d => d.kind !== 'hypotheek' && d.afbetalen !== false && +d.fixPay > 0 ? debtCalc(d, today()).n : Math.max(1, Math.round((+d.years || 0) * 12));
// betaling (bruto) die in kalendermaand k van jaar y valt
function debtPayMonth(d, y, k, bruto) {
  const st = fromIso(d.start || iso(today())), n = debtN(d);
  const i = (y - st.getFullYear()) * 12 + (k - st.getMonth());   // betaling nummer i valt in deze maand
  if (i < 1 || i > n) return 0;
  const c = debtCalc(d, addMon(st, i - 1)); return r2(c.next.pay - (bruto ? 0 : debtAftrek(d, c.next.int)));   // netto als er renteaftrek is, tenzij bruto gebudgetteerd
}
// hypotheekrenteaftrek in kalendermaand k (bij bruto budgetteren: komt als inkomen in het maandoverzicht)
function debtAftrekMonth(d, y, k) {
  const st = fromIso(d.start || iso(today())), n = Math.max(1, Math.round((+d.years || 0) * 12));
  const i = (y - st.getFullYear()) * 12 + (k - st.getMonth()); if (i < 1 || i > n) return 0;
  const c = debtCalc(d, addMon(st, i - 1)); return r2(debtAftrek(d, c.next.int));
}
const debtSign = d => d.kind === 'uitlening' ? 1 : -1;
// hypotheekrenteaftrek per maand: % van de betaalde rente, of een vast bedrag (bijv. van je voorlopige aanslag)
const debtAftrek = (d, int) => d.kind !== 'hypotheek' || !(+d.aftrek > 0) ? 0 : d.aftrekMode === 'bedrag' ? Math.min(+d.aftrek, int) : int * (+d.aftrek) / 100;
const debtsNet = () => sum((S.debts || []).filter(d => d.inNet !== false).map(d => shareF(d.share) * (debtSign(d) * debtCalc(d, today()).bal + (d.kind === 'hypotheek' ? +d.house || 0 : 0))));
function debtsHtml() {
  const D = S.debts || [];
  let h = `<h2 class="h-srch"><span>Hypotheek en leningen</span><button class="link" data-act="debt-edit" data-id="">+ Toevoegen</button></h2>`;
  if (!D.length) return h + `<div class="card"><p class="hint" style="margin:0">Voeg je hypotheek, studieschuld of een lening toe. De app rekent uit wat je per maand betaalt, hoeveel rente en aflossing dat is, en wat je nog schuldig bent.</p></div>`;
  return h + `<div class="card tight">` + D.map(d => {
    const c = debtCalc(d, today()), own = d.kind === 'uitlening', L = +d.amount || 0, frac = L ? Math.min(1, Math.max(0, 1 - c.bal / L)) : 0;
    const af = debtAftrek(d, c.next.int);
    const sub = c.vorm === 'opbouw' ? `${String(+d.rate || 0).replace('.', DEC)}% ${T('rente')}` : !c.left ? T('Afgelopen') : `${eur(c.next.pay - af)} ${T(af ? 'netto p/m' : 'p/m')} · ${T('nog {} jr').replace('{}', Math.ceil(c.left / 12))}`;
    const fS = shareF(d.share), cb = c.bal * fS;   // gedeeld: alleen jouw deel
    return `<button class="list-btn debt-row" data-act="debt-open" data-id="${d.id}"><span translate="no">${esc(d.name)}${d.inNet === false ? `<span class="eye-off" title="${T('Telt niet mee in je vermogen')}">${EYE_OFF_SVG}</span>` : ''}<small class="paid">${sub}</small></span><span class="r ${own ? 'pos' : 'neg'}">${own ? '' : '−'}${eur(cb)}</span>
      <i class="debt-line"><i style="width:${(frac * 100).toFixed(1)}%;background:${own ? 'var(--ok)' : 'var(--sav)'}"></i></i></button>`; }).join('') +
    (() => { const tot = sum(D.map(d => (d.kind === 'uitlening' ? 1 : -1) * debtCalc(d, today()).bal * shareF(d.share))); return D.length > 1 ? `<div class="list-btn plain debt-tot"><span>${T('Totaal')}</span><span class="r ${tot < 0 ? 'neg' : 'pos'}">${tot < 0 ? '−' : ''}${eur(Math.abs(tot))}</span></div>` : ''; })() + `</div>`;
}
/* ───────────── Deposito's: vast bedrag, vaste rente, vaste looptijd. De lijn laat zien hoeveel van de looptijd voorbij is. ───────────── */
function depCalc(d, at = today()) {
  const st = fromIso(d.start || iso(at)), yrs = Math.max(0.0833, +d.years || 1), end = new Date(st); end.setMonth(end.getMonth() + Math.round(yrs * 12));
  const t = Math.min(yrs, Math.max(0, (at - st) / (365.25 * 864e5))), r = (+d.rate || 0) / 100, A = +d.amount || 0, f = +d.freq || 0;
  const base = { st, end, frac: t / yrs, left: Math.max(0, Math.round((end - at) / 864e5)), done: at >= end };
  if (!f) return { ...base, now: r2(A * Math.pow(1 + r, t)), endVal: r2(A * Math.pow(1 + r, yrs)) };
  // rente wordt uitbetaald (naar je rekening): de inleg blijft gelijk, alleen de rente sinds de laatste uitbetaling staat nog op het deposito
  const per = r2(A * r * f / 12), mo = t * 12, paidN = Math.floor(mo / f + 1e-9), acc = r2(A * r * (mo - paidN * f) / 12);
  const nx = new Date(st); nx.setMonth(nx.getMonth() + (paidN + 1) * f);
  return { ...base, now: base.done ? A : r2(A + acc), endVal: A, per, paidN, paid: r2(per * paidN), next: nx <= end ? nx : null, freq: f };
}
/* ───────────── gedeelde rekening of hypotheek: alleen jouw deel telt mee in je vermogen ─────────────
   share = { on, mode: 'n' (aantal personen) | 'p' (eigen percentage), v } */
const shareF = sh => !sh || !sh.on ? 1 : sh.mode === 'p' ? Math.max(0, Math.min(100, +sh.v || 0)) / 100 : 1 / Math.max(1, +sh.v || 1);
const accShare = key => key === 'main' ? S.settings.accShare : key === 'pay' ? S.settings.payShare : (S.assets.find(a => a.id === key) || {}).share;
const accF = key => shareF(accShare(key));
const shareTxt = sh => !sh || !sh.on ? '' : sh.mode === 'p' ? `${String(+sh.v || 0).replace('.', DEC)}%` : `1/${Math.max(1, +sh.v || 1)}`;
const PERSON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>';
function shareField(p, sh, label) {
  sh = sh || {}; const on = !!sh.on, mode = sh.mode === 'p' ? 'p' : 'n', v = sh.v != null ? sh.v : (mode === 'p' ? 50 : 2);
  return `<label class="chk"><input type="checkbox" id="${p}-sh-on"${on ? ' checked' : ''} data-sh="${p}"> <span>${label || T('Gedeelde rekening')}</span></label>
    <label class="fld share-fld" id="${p}-sh-w"${on ? '' : ' hidden'}><span id="${p}-sh-l">${mode === 'p' ? T('Jouw deel (%)') : T('Aantal personen')}</span><input id="${p}-sh-v" inputmode="decimal" value="${String(v).replace('.', DEC)}" data-sh="${p}">
      <button type="button" class="sh-mode${mode === 'p' ? ' pct' : ''}" data-act="sh-mode" data-p="${p}" data-mode="${mode}" aria-label="${T('Personen of percentage')}">${mode === 'p' ? '%' : PERSON_SVG}</button></label>`;
}
const shareRead = p => { const on = $(`#${p}-sh-on`); if (!on) return undefined; const b = $(`[data-act="sh-mode"][data-p="${p}"]`);
  return { on: on.checked, mode: b ? b.dataset.mode : 'n', v: parseNum(val(`#${p}-sh-v`)) || (b && b.dataset.mode === 'p' ? 50 : 2) }; };
// saldo van de betaalrekening, opgehaald via de bankkoppeling (telt mee in je vermogen; bij een gedeelde rekening alleen jouw deel)
const payBalNow = () => S.settings.dailyBank && S.settings.payBal ? (+S.settings.payBal.v || 0) * accF('pay') : 0;
const ownWealthNow = m => m.savingsNow * accF('main') + sum(m.otherA.filter(x => x.a.type === 'rek').map(x => x.now * accF(x.id))) + m.invNow + sum(m.otherA.filter(x => x.a.type !== 'rek').map(x => x.now)) + debtsNet() + depsNow() + payBalNow();
const depsNow = () => sum((S.deposits || []).map(d => depCalc(d).now));
function depositsHtml() {
  const D = S.deposits || []; if (!D.length) return '';
  return `<h2 class="h-srch"><span>${T("Deposito's")}</span><button class="link" data-act="dep-edit" data-id="">+ ${T('Toevoegen')}</button></h2><div class="card tight">` + D.map(d => { const c = depCalc(d);
    const sub = c.done ? T('Afgelopen') : `${String(+d.rate || 0).replace('.', DEC)}% · ${T('tot')} ${MON[c.end.getMonth()]} ${c.end.getFullYear()}`;
    return `<button class="list-btn debt-row" data-act="dep-open" data-id="${d.id}"><span translate="no">${esc(d.name)}<small class="paid">${sub}</small></span><span class="r pos">${eur(c.now)}</span>
      <i class="debt-line"><i style="width:${(c.frac * 100).toFixed(1)}%;background:var(--ok)"></i></i></button>`; }).join('') + `</div>`;
}
// alle rente-uitbetalingen van deposito's die in budgetjaar y vallen: { dep, date, k, amt }
function depPayouts(y) { const out = [], P = periods(y), y0 = yS(y), y1 = yE(y);
  for (const d of S.deposits || []) { const f = +d.freq || 0; if (!f || !(+d.amount > 0)) continue;
    const st = fromIso(d.start || iso(today())), mo = Math.round(Math.max(0.0833, +d.years || 1) * 12), per = r2((+d.amount) * (+d.rate || 0) / 100 * f / 12);
    for (let n = f; n <= mo + f - 1; n += f) { const m = Math.min(n, mo), dt = new Date(st); dt.setMonth(dt.getMonth() + m); const ds = iso(dt);
      if (ds < y0 || ds > y1) continue; out.push({ dep: d, date: ds, k: Math.max(0, Math.min(11, periodOf(P, dt))), amt: n > mo ? r2(per * (mo - (n - f)) / f) : per }); } }
  return out; }
const depFreqTxt = f => ({ 1: T('per maand'), 3: T('per kwartaal'), 6: T('per halfjaar'), 12: T('per jaar') })[f] || T('elke {} maanden').replace('{}', f);
function sheetDepInfo(id) {
  const d = (S.deposits || []).find(x => x.id === id); if (!d) return; const c = depCalc(d), A = +d.amount || 0;
  openSheet(d.name, `<div class="card"><div class="row"><div class="lbl">${T('Deposito')}${d.bank ? ` · <span translate="no">${esc(d.bank)}</span>` : ''}</div><div class="lbl">${T('Waarde nu')}</div></div>
      <div class="big pos" style="text-align:right;margin:4px 0 2px">${eur(c.now)}</div>
      <div class="bar debt-bar"><i class="fill" style="width:${(c.frac * 100).toFixed(1)}%;background:var(--ok)"></i></div>
      <div class="meta"><span>${dShort(c.st)} ${c.st.getFullYear()}</span><span>${c.done ? T('Afgelopen') : T('nog {} dagen').replace('{}', c.left)}</span><span>${dShort(c.end)} ${c.end.getFullYear()}</span></div></div>
    <div class="card"><div class="kv"><span>${T('Ingelegd')}</span><b>${eur(A)}</b></div>
      ${c.freq ? `<div class="kv"><span>${T('Uitbetaling')} ${depFreqTxt(c.freq)}</span><b class="pos">+${eur2(c.per)}</b></div>
      <div class="kv sub-kv"><span>${T('Al uitbetaald')}</span><span>${eur(c.paid)}</span></div>${c.next ? `<div class="kv sub-kv"><span>${T('Volgende uitbetaling')}</span><span>${dShort(c.next)} ${c.next.getFullYear()}</span></div>` : ''}` : `<div class="kv"><span>${T('Rente tot nu')}</span><b class="pos">+${eur(c.now - A)}</b></div>`}
      <div class="kv"><span>${T('Rente')}</span><b>${String(+d.rate || 0).replace('.', DEC)}% ${T('per jaar')}</b></div>
      <div class="kv total"><span>${T('Waarde op einddatum')}</span><b>${eur(c.endVal)}</b></div></div>
    <button class="btn" data-act="dep-edit" data-id="${d.id}">${T('Aanpassen')}</button>`);
}
function sheetDep(id) {
  const d = (S.deposits || []).find(x => x.id === id) || { id: '', name: '', bank: '', amount: '', rate: '', years: 1, start: iso(today()) };
  const num = v => v === '' || v == null ? '' : String(v).replace('.', DEC);
  openSheet(id ? d.name : T('Deposito toevoegen'), `<label class="fld"><span>${T('Naam')}</span><input id="dp-name" value="${esc(d.name)}" maxlength="40" placeholder="bijv. Deposito 2 jaar"></label>
    <label class="fld"><span>${T('Bank')}</span><select id="dp-bank">${BANK_LIST.map(([n]) => `<option${d.bank === n ? ' selected' : ''}>${n}</option>`).join('')}<option value=""${d.bank && !BANK_LIST.some(([n]) => n === d.bank) || !d.bank && id ? ' selected' : ''}>${T('Andere bank')}</option></select></label>
    <div class="fld-row"><label class="fld"><span>${T('Bedrag')}</span><input id="dp-amt" inputmode="decimal" value="${num(d.amount)}" placeholder="€ 0"></label>
    <label class="fld"><span>${T('Rente % per jaar')}</span><input id="dp-rate" inputmode="decimal" value="${num(d.rate)}" placeholder="0,0"></label></div>
    <div class="fld-row"><label class="fld fld-more"><span id="dp-years-l">${d.termUnit === 'm' ? T('Looptijd (maanden)') : T('Looptijd (jaar)')}</span><input id="dp-years" inputmode="decimal" data-unit="${d.termUnit === 'm' ? 'm' : 'j'}" value="${d.termUnit === 'm' ? Math.round((+d.years || 0) * 12) : num(d.years)}"><button type="button" class="fld-dots" data-act="db-unit" data-t="dp-years" aria-label="${T('Eenheid')}">⋯</button></label>
    <label class="fld"><span>${T('Ingangsdatum')}</span><input type="date" id="dp-start" value="${d.start || iso(today())}"></label></div>
    <div class="fld-row"><label class="fld"><span>${T('Rente uitbetalen')}</span><select id="dp-freq">${[[0, 'Niet, rente bijschrijven'], [1, 'Per maand'], [3, 'Per kwartaal'], [6, 'Per halfjaar'], [12, 'Per jaar']].map(([v, t]) => `<option value="${v}"${(+d.freq || 0) === v && !d.freqC ? ' selected' : ''}>${T(t)}</option>`).join('')}<option value="c"${d.freqC ? ' selected' : ''}>${T('Anders…')}</option></select></label>
    <label class="fld" id="dp-fc-w"${d.freqC ? '' : ' hidden'}><span>${T('Elke … maanden')}</span><input id="dp-fc" inputmode="numeric" value="${d.freqC ? +d.freq : ''}"></label></div>
    <button class="btn primary" data-act="dep-save" data-id="${d.id}">${T('Opslaan')}</button>${d.id ? `<button class="btn danger" data-act="dep-del" data-id="${d.id}">${T('Verwijderen')}</button>` : ''}`);
}
function sheetDebtInfo(id) {
  const d = (S.debts || []).find(x => x.id === id); if (!d) return;
  const shd = d.share && d.share.on, vw = shd ? ((ui.debtView || {})[id] || 'p') : 't', vf = vw === 'p' ? shareF(d.share) : 1;   // gedeeld: totaal of jouw deel
  const eurV = v => eur(v * vf), eur2V = v => eur2(v * vf);
  const c = debtCalc(d, today()), L = +d.amount || 0, frac = L ? Math.min(1, Math.max(0, 1 - c.bal / L)) : 0, own = d.kind === 'uitlening';
  const yrs = Math.floor(c.left / 12), mo = c.left % 12;
  openSheet(d.name, `<div class="card"><div class="row"><div class="lbl">${esc(T(DEBT_KIND[d.kind]))}</div><div class="lbl">${shd ? `<button class="view-pill" data-act="debt-view" data-id="${d.id}">${vw === 'p' ? T('Per persoon') : T('Totaal')} ▾</button>` : (own ? T('Nog te ontvangen') : T('Nog schuld'))}</div></div>
      <div class="big ${own ? 'pos' : 'neg'}" style="text-align:right;margin:4px 0 2px">${eurV(c.bal)}</div>
      <div class="bar debt-bar"><i class="fill" style="width:${(frac * 100).toFixed(1)}%;background:${own ? 'var(--ok)' : 'var(--sav)'}"></i></div>
      <div class="sub">${T('{}% afgelost van {}').replace('{}', Math.round(frac * 100)).replace('{}', eurV(L))}</div></div>
    <div class="card"><div class="kv"><span>${c.vorm === 'opbouw' ? T('Rente loopt op (er wordt niet afgelost)') : T('Per maand (bruto)')}</span><b>${c.vorm === 'opbouw' ? '+' + eur2V(c.next.int) : eur2V(c.next.pay)}</b></div>
      ${c.vorm !== 'opbouw' ? `<div class="kv sub-kv"><span>${T('waarvan rente')}</span><span>${eur2V(c.next.int)}</span></div><div class="kv sub-kv"><span>${T('waarvan aflossing')}</span><span>${eur2V(Math.max(0, c.next.prin))}</span></div>` : ''}
      ${debtAftrek(d, c.next.int) ? `<div class="kv"><span>${T('Hypotheekrenteaftrek')}</span><b class="pos">−${eur2V(debtAftrek(d, c.next.int))}</b></div><div class="kv"><span><b>${T('Netto per maand')}</b></span><b>${eur2V(c.next.pay - debtAftrek(d, c.next.int))}</b></div>` : ''}
      ${c.vorm === 'opbouw' ? `<div class="kv"><span>${T('Opgebouwde rente')}</span><b>${eurV(c.pInt)}</b></div>` : `<div class="kv"><span>${own ? T('Al terugbetaald') : T('Al betaald')}</span><b>${eurV(c.paid)}</b></div>
      <div class="kv sub-kv"><span>${T('rente')}</span><span>${eurV(c.pInt)}</span></div><div class="kv sub-kv"><span>${T('aflossing')}</span><span>${eurV(Math.max(0, c.pPrin))}</span></div>`}
      ${d.kind === 'hypotheek' && +d.house ? `<div class="kv"><span>${T('Waarde woning')}</span><b>${eurV(+d.house)}</b></div><div class="kv sub-kv"><span>${T('Overwaarde')}</span><span>${eurV(+d.house - c.bal)}</span></div>` : ''}</div>
    <div class="card"><div class="kv"><span>${T('Rente')}</span><b>${String(+d.rate || 0).replace('.', DEC)}%</b></div>
      <div class="kv"><span>${T('Ingangsdatum')}</span><b>${dShort(fromIso(d.start))} ${String(d.start).slice(0, 4)}</b></div>
      <div class="kv"><span>${T('Looptijd')}</span><b>${c.left ? T('nog {} jaar en {} mnd').replace('{}', yrs).replace('{}', mo) : T('Afgelopen')}</b></div>
      <div class="kv"><span>${T('Einddatum')}</span><b>${MONF[c.end.getMonth()]} ${c.end.getFullYear()}</b></div>
      <div class="sub" style="margin-top:6px">${d.inNet === false ? T('telt niet mee in vermogen') : T('telt mee in je vermogen')}${d.inExp ? ' · ' + T(own ? 'in maandoverzicht als inkomen' : 'in maandoverzicht als uitgave') : ''}</div></div>
    ${d.kind !== 'uitlening' ? `<h2 class="h-srch"><span>${T('Extra aflossingen')}</span><button class="link" data-act="debtx-edit" data-d="${d.id}" data-id="">+ ${T('Toevoegen')}</button></h2>
    <div class="card tight">${(d.extra || []).length ? [...d.extra].sort((a, b) => b.date.localeCompare(a.date)).map(e => `<button class="list-btn${e.date > iso(today()) ? ' planned' : ''}" data-act="debtx-edit" data-d="${d.id}" data-id="${e.id}"><span>${dShort(fromIso(e.date))} ${String(bY(e.date))}<small class="paid">${e.date > iso(today()) ? T('gepland') + ' · ' : ''}${esc(debtXSrc(e))}</small></span><span class="r">${eur2V(xTot(d, e))}</span></button>`).join('') +
      `<div class="list-btn plain"><span>${T('Totaal extra afgelost')}</span><span class="r">${eurV(c.extra)}</span></div>` : `<div class="empty">${T('Nog geen extra aflossingen')}</div>`}</div>` : ''}
    <button class="btn" data-act="debt-edit" data-id="${d.id}">Aanpassen</button>`, { kind: 'debtinfo' });
}
// oude manier 'betaald van spaardoel' → de rekening van dat spaardoel; het spaardoel blijft verlaagd (sp)
// extra aflossing bij een gedeelde lening: ingevuld als totaal of per persoon
const xTot = (d, e) => { const f = shareF(d.share); return e.per === 'p' && f > 0 ? +e.amt / f : +e.amt; };   // gaat van de hele schuld af
const xOwn = (d, e) => e.per === 'p' ? +e.amt : +e.amt * shareF(d.share);   // gaat van jouw rekening af
function debtXMigratePots() { let ch = false;
  for (const d of S.debts || []) for (const e of d.extra || []) if (e.src && e.src.startsWith('pot:')) {
    const p = S.savPots.find(x => x.post === e.src.slice(4)); e.src = p && p.acc ? 'acc:' + p.acc : 'spaar'; if (p) e.sp = p.id; debtXSync(d, e); ch = true; }
  return ch; }
// geplande extra aflossing: komt er een betaling binnen met hetzelfde bedrag (binnen 14 dagen), dan wordt die automatisch gekoppeld
function debtXAutoLink() {
  const used = new Set(); for (const d of S.debts || []) for (const e of d.extra || []) if (e.txId) used.add(e.txId);
  for (const d of S.debts || []) for (const e of d.extra || []) {
    if (e.txId || !(+e.amt > 0) || !e.date || !['lopend', 'spaar'].includes(e.src) && !String(e.src || '').startsWith('acc:')) continue;
    const t = S.tx.find(x => { if (used.has(x.id) || !(x.amt > 0) || Math.abs(x.amt - xOwn(d, e)) >= 0.01) return false; const dd = dayDiff(fromIso(e.date), fromIso(x.date));
      return dd >= -3 && dd <= 14 && (!x.bud || x.bud.startsWith('debt:') || x.bud === '__kruis'); });   // alleen rond of na de geplande datum, en niet als hij al ergens anders is ingedeeld
    if (t) { e.txId = t.id; e.date = t.date; used.add(t.id); debtXSync(d, e); }
  }
}
// waar komt een extra aflossing vandaan
const debtXPots = () => S.savPots.filter(p => !p.sys && p.post && S.pots.some(x => x.id === p.post));
function debtXSrc(e) { const g = e.sp && S.savPots.find(p => p.id === e.sp), r = debtXSrc0(e); return g ? `${r} · ${g.name}` : r; }
function debtXSrc0(e) {
  if (e.src === 'tx' || e.txId) { const t = S.tx.find(x => x.id === e.txId); if (t) return T('gekoppeld aan {}').replace('{}', t.desc); if (e.src === 'tx') return T('gekoppelde transactie niet gevonden'); }
  if (e.src && e.src.startsWith('pot:')) { const p = S.savPots.find(x => x.post === e.src.slice(4)); return T('van {}').replace('{}', p ? p.name : T('spaarrekening')); }
  if (e.src === 'spaar') return T('van {}').replace('{}', mainAcc());
  if (e.src === 'lopend') return T('van {}').replace('{}', S.settings.dailyNick || S.settings.dailyBank || T('betaalrekening'));
  if (e.src && e.src.startsWith('acc:')) { const a = S.assets.find(x => x.id === e.src.slice(4)); return T('van {}').replace('{}', a ? a.name : T('rekening')); }
  return T('niet geboekt');
}
// boeking op de spaarrekening bijwerken (alleen als de aflossing niet aan een transactie hangt)
function debtXSync(d, e) {
  S.moves = S.moves.filter(m => m.debtX !== e.id); if (!e || e.deleted) return;
  const note = `${T('Extra aflossing')} ${d.name}`;
  if (e.src && e.src.startsWith('pot:')) S.moves.push({ id: uid(), kind: 'uitgave', pot: e.src.slice(4), date: e.date, amt: r2(xOwn(d, e)), note, debtX: e.id });
  else if (e.txId) return;   // de transactie zelf is de boeking
  else if (e.src === 'spaar') S.moves.push({ id: uid(), kind: 'spaaruit', tg: '', date: e.date, amt: r2(xOwn(d, e)), note, debtX: e.id, ...(e.sp ? { sp: e.sp } : {}) });
  else if (e.src === 'lopend') S.moves.push({ id: uid(), kind: 'spaaruit', tg: '', acc: 'lopend', date: e.date, amt: r2(xOwn(d, e)), note, debtX: e.id });
  else if (e.src && e.src.startsWith('acc:')) S.moves.push({ id: uid(), kind: 'spaaruit', tg: '', acc: e.src.slice(4), date: e.date, amt: r2(xOwn(d, e)), note, debtX: e.id, ...(e.sp ? { sp: e.sp } : {}) });
}
function sheetDebtX(did, id) {
  const d = (S.debts || []).find(x => x.id === did); if (!d) return;
  const pots = debtXPots(), hp = pots.find(p => /huis|aflos|hypothe|mortgage/i.test(p.name));
  const e = (d.extra || []).find(x => x.id === id) || { id: '', date: iso(today()), amt: '', src: hp && hp.acc ? 'acc:' + hp.acc : 'spaar', sp: hp ? hp.id : null };
  const txs = S.tx.filter(t => t.amt > 0 && t.date >= d.start).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 120);
  const srcOpt = [['lopend', S.settings.dailyNick || S.settings.dailyBank || T('Betaalrekening')], ['spaar', mainAcc()], ...extAccs().map(a => ['acc:' + a.id, a.name])];
  if (e.src && e.src !== 'none' && !srcOpt.some(([v]) => v === e.src)) srcOpt.push([e.src, debtXSrc(e)]);   // oude keuze blijft zichtbaar
  const lt = e.txId && S.tx.find(x => x.id === e.txId);
  openSheet(id ? T('Extra aflossing') : T('Extra aflossing toevoegen'), `<div class="fld-row"><label class="fld"><span>Bedrag</span><input id="dx-amt" inputmode="decimal" value="${e.amt === '' ? '' : String(e.amt).replace('.', DEC)}" placeholder="€ 0"></label>
    <label class="fld"><span>Datum</span><input type="date" id="dx-date" value="${e.date}"></label></div>
    ${d.share && d.share.on ? `<label class="fld"><span>${T('Bedrag is')}</span><select id="dx-per"><option value="t"${e.per !== 'p' ? ' selected' : ''}>${T('Totaal')}</option><option value="p"${e.per === 'p' ? ' selected' : ''}>${T('Per persoon')}</option></select></label>` : ''}
    <label class="fld"><span>Betaald van</span><select id="dx-src"><optgroup label="${T('Rekeningen')}">${srcOpt.map(([v, t]) => `<option value="${v}"${!e.sp && e.src === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</optgroup>${S.savPots.some(p => !p.sys) ? `<optgroup label="${T('Spaardoelen')}">${S.savPots.filter(p => !p.sys).map(p => `<option value="goal:${p.id}"${e.sp === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>` : ''}<optgroup label="${T('Anders')}"><option value="none"${e.src === 'none' ? ' selected' : ''}>${T('Niet van een rekening')}</option></optgroup></select></label>
    <label class="fld" id="dx-tx-w"${e.src === 'tx' ? '' : ' hidden'}><span>Transactie</span><select id="dx-tx"><option value="">— ${T('kies')} —</option>${txs.map(t => `<option value="${t.id}"${e.txId === t.id ? ' selected' : ''}>${esc(dShort(fromIso(t.date)))} · ${esc(t.desc).slice(0, 28)} · ${eur2(t.amt)}</option>`).join('')}</select></label>
    ${lt && e.src !== 'tx' ? `<p class="hint">✓ ${T('gekoppeld aan {}').replace('{}', esc(lt.desc))} · ${dShort(fromIso(lt.date))}</p>` : ''}
    <p class="hint">${T('De schuld en je maandlast worden vanaf deze datum opnieuw berekend. Een datum in de toekomst is gepland; komt de betaling binnen, dan wordt die automatisch gekoppeld.')}</p>
    <button class="btn primary" data-act="debtx-save" data-d="${d.id}" data-id="${e.id}">Opslaan</button>${e.id ? `<button class="btn danger" data-act="debtx-del" data-d="${d.id}" data-id="${e.id}">Verwijderen</button>` : ''}
    <button class="btn" data-act="debt-open" data-id="${d.id}">Terug</button>`);
}
function sheetDebt(id) {
  const d = (S.debts || []).find(x => x.id === id) || { id: '', kind: 'lening', name: '', amount: '', rate: '', years: 30, start: iso(today()), vorm: 'annuitair', afbetalen: true, house: '', inNet: true, inExp: false };
  const kindSel = Object.entries(DEBT_KIND).map(([v, t]) => `<option value="${v}"${d.kind === v ? ' selected' : ''}>${t}</option>`).join('');
  const num = v => v === '' || v == null ? '' : String(v).replace('.', DEC);
  openSheet(id ? d.name : 'Hypotheek of lening', `<label class="fld"><span>Soort</span><select id="db-kind">${kindSel}</select></label>
    <label class="fld"><span>Naam</span><input id="db-name" value="${esc(d.name)}" maxlength="40" placeholder="bijv. Hypotheek, DUO, Lening Sam"></label>
    <div class="fld-row"><label class="fld"><span><span id="db-amt-l">${d.kind === 'hypotheek' ? 'Schuld bij ingang' : 'Bedrag'}</span><span class="tot-sfx"${d.share && d.share.on ? '' : ' hidden'}> (${T('totaal')})</span></span><input id="db-amt" inputmode="decimal" value="${num(d.amount)}" placeholder="€ 0"></label>
    <label class="fld"><span>Rente % per jaar</span><input id="db-rate" inputmode="decimal" value="${num(d.rate)}" placeholder="0,0"></label></div>
    <div class="fld-row"><label class="fld fld-more" id="db-years-w"${d.kind !== 'hypotheek' && +d.fixPay > 0 && d.afbetalen !== false ? ' hidden' : ''}><span id="db-years-l">${d.termUnit === 'm' ? T('Looptijd (maanden)') : T('Looptijd (jaar)')}</span><input id="db-years" inputmode="decimal" data-unit="${d.termUnit === 'm' ? 'm' : 'j'}" value="${d.termUnit === 'm' ? Math.round((+d.years || 0) * 12) : num(d.years)}"><button type="button" class="fld-dots" data-act="db-unit" aria-label="${T('Eenheid')}">⋯</button></label>
    <label class="fld"><span>Ingangsdatum</span><input type="date" id="db-start" value="${d.start || iso(today())}"></label></div>
    <label class="fld db-h"${d.kind === 'hypotheek' ? '' : ' hidden'}><span>Vorm</span><select id="db-vorm">${[['annuitair', 'Annuïtair (gelijke maandlast)'], ['lineair', 'Lineair (dalende maandlast)'], ['aflossingsvrij', 'Aflossingsvrij (alleen rente)']].map(([v, t]) => `<option value="${v}"${(d.vorm || 'annuitair') === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <div class="fld-row db-h"${d.kind === 'hypotheek' ? '' : ' hidden'}><label class="fld"><span>Hypotheekrenteaftrek</span><select id="db-afm"><option value="pct"${d.aftrekMode !== 'bedrag' ? ' selected' : ''}>% van de rente</option><option value="bedrag"${d.aftrekMode === 'bedrag' ? ' selected' : ''}>€ per maand</option></select></label>
    <label class="fld"><span>Aftrek</span><input id="db-aftrek" inputmode="decimal" value="${num(d.aftrek)}" placeholder="0"></label></div>
    <p class="hint db-h"${d.kind === 'hypotheek' ? '' : ' hidden'} style="margin-top:-6px">Het percentage (aftrektarief) of het maandbedrag vind je op je voorlopige aanslag. De app laat dan ook je netto maandlast zien.</p>
    <label class="fld db-h"${d.kind === 'hypotheek' ? '' : ' hidden'}><span>Waarde woning<span class="tot-sfx"${d.share && d.share.on ? '' : ' hidden'}> (${T('totaal')})</span> (optioneel)</span><input id="db-house" inputmode="decimal" value="${num(d.house)}" placeholder="€ 0 — telt mee als bezit"></label>
    <label class="fld db-l"${d.kind === 'hypotheek' ? ' hidden' : ''}><span>Wordt er afbetaald?</span><select id="db-af"><option value="1"${d.afbetalen !== false && !(+d.fixPay > 0) ? ' selected' : ''}>Ja, elke maand (annuïtair)</option><option value="vast"${d.afbetalen !== false && +d.fixPay > 0 ? ' selected' : ''}>${T('Ja, vast bedrag per maand naar keuze')}</option><option value="0"${d.afbetalen === false ? ' selected' : ''}>${T('Nee, nog niet')}</option></select></label>
    <label class="fld db-l" id="db-fix-w"${d.kind !== 'hypotheek' && +d.fixPay > 0 && d.afbetalen !== false ? '' : ' hidden'}><span>${T('Bedrag per maand')}<span class="tot-sfx"${d.share && d.share.on ? '' : ' hidden'}> (${T('totaal')})</span></span><input id="db-fix" inputmode="decimal" value="${num(d.fixPay)}" placeholder="€ 0"></label>
    ${shareField('dbt', d.share, T('Gedeeld'))}
    
    <label class="chk"><input type="checkbox" id="db-net"${d.inNet !== false ? ' checked' : ''}><span>${T('Meetellen in mijn vermogen')}</span></label>
    <label class="chk"><input type="checkbox" id="db-exp"${d.inExp ? ' checked' : ''}><span id="db-exp-l">${T(d.kind === 'uitlening' ? 'Terugbetaling als inkomen in het maandoverzicht' : 'Maandlast als uitgave in het maandoverzicht')}</span></label>
    <label class="fld db-h" id="db-bud-w"${d.kind === 'hypotheek' && d.inExp ? '' : ' hidden'}><span>${T('In maandbudget')}</span><select id="db-bud"><option value="0"${!d.budBruto ? ' selected' : ''}>${T('Netto (renteaftrek gaat van de maandlast af)')}</option><option value="1"${d.budBruto ? ' selected' : ''}>${T('Bruto (renteaftrek als inkomen: Hypotheekrente)')}</option></select></label>
    <label class="chk db-h"${d.kind === 'hypotheek' ? '' : ' hidden'}><input type="checkbox" id="db-flat"${d.flatPay !== false ? ' checked' : ''}> <span>${T('Maandelijks een gelijk bedrag betalen')}</span></label>
    <p class="hint db-h"${d.kind === 'hypotheek' ? '' : ' hidden'} style="margin-top:-6px">${T('De app neemt het gemiddelde van het jaar, zodat je één vaste periodieke overschrijving kunt instellen.')}</p>
    <p class="hint">Weet je alleen de huidige schuld? Vul die in met vandaag als ingangsdatum en de resterende looptijd. Zet "maandoverzicht" uit als je de maandlast al via een vaste last of de gezamenlijke rekening betaalt, anders telt hij dubbel.</p>
    <button class="btn primary" data-act="debt-save" data-id="${d.id}">Opslaan</button>${d.id ? `<button class="btn danger" data-act="debt-del" data-id="${d.id}">Verwijderen</button>` : ''}`);
}

/* ───────────── Analyse (pijltje bij Inkomsten / Uitgaven / Sparen) ───────────── */
function anaLookup() {
  const L = {}, D = {}, Pt = {};
  for (const b of [{ lines: S.lines, dyme: S.dyme, pots: S.pots }, ...Object.values(S.budgets || {})]) {
    for (const l of b.lines || []) if (!L[l.id]) L[l.id] = l;
    for (const d of b.dyme || []) if (!D[d.id]) D[d.id] = d;
    for (const p of b.pots || []) if (!Pt[p.id]) Pt[p.id] = p;
  }
  return { L, D, Pt };
}
// soort van een transactie: in (inkomsten), out (uitgaven), sav (sparen/beleggen), of '' (telt niet mee)
function anaKind(t, lk) {
  const tg = txTarget(t); if (!tg) return { k: '', g: '' };
  if (tg === '__extra') return { k: 'in', g: 'Overige inkomsten' };
  if (tg === '__uit') return { k: 'out', g: 'Overig' };
  if (tg.startsWith('line:')) { const l = lk.L[tg.slice(5)]; if (!l) return { k: '', g: '' };
    if (l.type === 'inkomen') return { k: 'in', g: l.name };
    if (l.type === 'sparen' || isInv(l)) return { k: 'sav', g: l.name };
    return { k: 'out', g: l.type === 'vast' ? 'Vaste lasten' : l.name, sub: l.name }; }
  if (tg.startsWith('pot:')) { const p = lk.Pt[tg.slice(4)]; return p ? { k: 'out', g: p.name } : { k: '', g: '' }; }
  if (lk.D[tg]) return { k: 'out', g: lk.D[tg].name };
  return { k: '', g: '' };
}
// naam van de tegenpartij, opgeschoond (winkelnummers, plaats en landcode eraf)
function anaPayee(t) {
  if (t.o && t.o.desc !== t.desc) return t.desc;
  let s = String(t.desc || '').replace(/^(bck|c&m|sumup|zettle|sq|ccv|pay\.nl|mollie|adyen)\s*[*_]\s*/i, '').replace(/\s+via\s+tikkie.*$/i, '');
  const w = s.split(/\s+/), out = [];
  for (const x of w) { if (/\d/.test(x) && out.length) break; out.push(x); }
  s = out.join(' ').replace(/\s+(nld|nl|bel|deu|fra|esp|pol|gbr|usa|irl|lux)$/i, '').replace(/\s+(b\.?v\.?|n\.?v\.?)$/i, '').trim();
  return s || t.desc || '?';
}
function anaData(y) {
  const lk = anaLookup(), P = periods(y), P0 = periods(y - 1), rows = [];
  for (const t of S.tx) {
    let yy = y, k = txK(t, P, y);
    if (k < 0 || k > 11) { k = txK(t, P0, y - 1); yy = y - 1; if (k < 0 || k > 11) continue; }
    const c = anaKind(t, lk); if (!c.k) continue;
    rows.push({ t, y: yy, k, kind: c.k, g: c.g, sub: c.sub, v: c.k === 'in' ? -t.amt : t.amt, who: anaPayee(t) });
  }
  return rows;
}
// ── grafiekjes (svg) ──
function anaBars(vals, { cmp = null, plan = null, upto = 11, col = 'var(--over)', fmt = eur } = {}) {
  const W = 340, H = 130, pad = 18, bw = (W - 8) / 12, mx = Math.max(1, ...vals.map(v => Math.abs(v || 0)), ...(cmp || []).map(v => Math.abs(v || 0)), ...(plan || []).map(v => Math.abs(v || 0)));
  const y = v => H - pad - Math.max(0, v) / mx * (H - pad - 14);
  let g = '';
  for (let k = 0; k < 12; k++) {
    const x = 4 + k * bw, v = vals[k] || 0, fut = k > upto;
    if (cmp && cmp[k]) g += `<rect x="${x + bw * .14}" y="${y(cmp[k])}" width="${bw * .72}" height="${H - pad - y(cmp[k])}" rx="3" fill="var(--line)"/>`;
    if (!fut && v > 0) g += `<rect x="${x + bw * .26}" y="${y(v)}" width="${bw * .48}" height="${H - pad - y(v)}" rx="3" fill="${col}"/>`;
    if (plan && plan[k] > 0) g += `<line x1="${x + bw * .12}" x2="${x + bw * .88}" y1="${y(plan[k])}" y2="${y(plan[k])}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="${fut ? '3 3' : ''}" opacity=".55"/>`;
    g += `<text x="${x + bw / 2}" y="${H - 4}" text-anchor="middle" class="ana-ax">${MON[k][0]}</text>`;
  }
  return `<svg class="ana-chart" viewBox="0 0 ${W} ${H}" role="img">${g}</svg>`;
}
function anaHbars(items, col, fmt = eur) {
  const mx = Math.max(1, ...items.map(i => Math.abs(i.v)));
  return items.map(i => `<div class="ana-hb"><div class="ana-hb-top"><span translate="no">${esc(i.n)}${i.c ? ` <small class="sub">· ${i.c}×</small>` : ''}</span><b>${fmt(i.v)}</b></div><i style="width:${Math.max(2, Math.abs(i.v) / mx * 100).toFixed(1)}%;background:${col}"></i></div>`).join('');
}
const anaKpi = (lbl, val, sub, cls = '') => `<div class="ana-kpi"><span class="lbl">${lbl}</span><b class="${cls}">${val}</b>${sub ? `<small class="sub">${sub}</small>` : ''}</div>`;
const anaPct = (a, b) => b ? Math.round((a - b) / Math.abs(b) * 100) : null;
const anaVs = (a, b, upGood) => { const p = anaPct(a, b); if (p == null) return T('geen gegevens vorig jaar'); const good = upGood ? p >= 0 : p <= 0; return `<span class="${good ? 'pos' : 'neg'}">${p > 0 ? '+' : ''}${p}%</span> ${T('t.o.v. vorig jaar')}`; };
function anaGroup(rows, key) { const M = new Map(); for (const r of rows) { const k = key(r), o = M.get(k) || { n: k, v: 0, c: 0 }; o.v += r.v; o.c++; M.set(k, o); } return [...M.values()]; }
function anaPerK(rows) { const a = z12(); for (const r of rows) a[r.k] += r.v; return a; }

function sheetAna(kind) {
  const y = model().y;
  openSheet({ in: T('Inkomsten {}'), out: T('Uitgaven {}'), sav: T('Sparen en investeren {}') }[kind].replace('{}', y), anaBody(kind).h);
}
// beperkte versie voor 'Dit jaar': kerncijfers en de grafiek per maand, met een knop naar alles
function anaCompactAll() {
  const y = model().y;
  return [['in', 'Inkomsten {}'], ['out', 'Uitgaven {}'], ['sav', 'Sparen en investeren {}']].map(([k, t]) => {
    const b = anaBody(k), part = b.h.slice(0, b.cut).replace(/<h2>[^<]*<\/h2>/g, '').replace(/<\/div><div class="card">/, '<div class="ana-sep"></div>');
    return `<h2>${T(t).replace('{}', y)}</h2>${part.replace(/<\/div>$/, `<button class="btn ana-more" data-act="ana" data-s="${k}">${T('Meer inzichten')} ›</button></div>`)}`;
  }).join('');
}
function anaBody(kind) {
  let cut = 0;
  const m = model(), y = m.y, upto = Math.max(0, Math.min(11, m.cur < 0 ? 11 : m.cur)), all = anaData(y);
  const cur = all.filter(r => r.y === y && r.kind === kind && r.k <= upto), prev = all.filter(r => r.y === y - 1 && r.kind === kind);
  const prevYtd = prev.filter(r => r.k <= upto), hasPrev = prev.length > 0;
  const tot = sum(cur.map(r => r.v)), totP = sum(prevYtd.map(r => r.v)), perK = anaPerK(cur), perKP = hasPrev ? anaPerK(prev) : null;
  const legend = (c, extra = '') => `<div class="legend"><span><i style="background:${c}"></i>${y}</span>${hasPrev ? `<span><i style="background:var(--line)"></i>${y - 1}</span>` : ''}${extra}</div>`;
  let h = '';
  if (kind === 'in') {
    const exp = sum(m.pa.inkomen), col = 'var(--ok)';
    h += `<div class="card"><div class="ana-kpis">${anaKpi(T('Tot nu toe'), eur(tot), hasPrev ? anaVs(tot, totP, true) : '')}${anaKpi(T('Verwacht {}').replace('{}', y), eur(exp), T('met je planning'))}</div></div>`;
    h += `<h2>Per maand</h2><div class="card">${anaBars(perK, { cmp: perKP, plan: m.pl.inkomen, upto, col })}${legend(col, `<span><i class="l-plan"></i>${T('gepland')}</span>`)}</div>`; cut = h.length;
    const src = anaGroup(cur, r => r.g).sort((a, b) => b.v - a.v);
    const vast = sum(cur.filter(r => r.g !== 'Overige inkomsten' && !/bonus|13e|vakantiegeld|toeslag/i.test(r.g)).map(r => r.v));
    h += `<h2>Vast en eenmalig</h2><div class="card"><div class="ana-kpis">${anaKpi(T('Vast'), eur(vast), T('gem. {} per maand').replace('{}', eur(vast / Math.max(1, perK.filter(v => v > 0).length))))}${anaKpi(T('Eenmalig'), eur(tot - vast), T('bonus, terugbetalingen, enz.'))}</div>
      <div class="ana-sep"></div>${anaHbars(src, col)}</div>`;
    const who = anaGroup(cur, r => r.who).sort((a, b) => b.v - a.v).slice(0, 8);
    h += `<h2>Van wie</h2><div class="card">${anaHbars(who, col)}</div>`;
  }
  if (kind === 'out') {
    const col = 'var(--over)', plK = z12();
    for (let k = 0; k < 12; k++) plK[k] = m.pl.vast[k] + sum(S.lines.filter(l => l.type === 'overboeking' && !isInv(l)).map(l => +l.m[k] || 0)) + m.pl.keepM[k] + (m.pl.ovUit[k] || 0);
    const budYtd = sum(plK.slice(0, upto + 1));
    h += `<div class="card"><div class="ana-kpis">${anaKpi(T('Tot nu toe'), eur(tot), hasPrev ? anaVs(tot, totP, false) : '')}${anaKpi(T('Gepland tot nu toe'), eur(budYtd), `<span class="${tot <= budYtd ? 'pos' : 'neg'}">${tot <= budYtd ? T('{} onder planning').replace('{}', eur(budYtd - tot)) : T('{} boven planning').replace('{}', eur(tot - budYtd))}</span>`)}</div></div>`;
    h += `<h2>Per maand</h2><div class="card">${anaBars(perK, { cmp: perKP, plan: plK, upto, col })}${legend(col, `<span><i class="l-plan"></i>${T('gepland')}</span>`)}</div>`; cut = h.length;
    // per budget: uitgegeven vs budget tot nu toe
    const bud = new Map(); const addB = (n, b) => bud.set(n, (bud.get(n) || 0) + b);
    for (const d of S.dyme) addB(d.name, sum(d.doel.slice(0, upto + 1).map(Number)));
    for (const p of S.pots.filter(p => p.vrij)) addB(p.name, (+p.doel || 0) * (upto + 1) / 12);
    const byG = anaGroup(cur, r => r.g), byGP = new Map(anaGroup(prevYtd, r => r.g).map(o => [o.n, o.v]));
    const cmpRows = [...new Set([...bud.keys(), ...byG.map(o => o.n)])].map(n => { const o = byG.find(x => x.n === n); return { n, v: o ? o.v : 0, b: bud.has(n) ? bud.get(n) : null, p: byGP.get(n) }; });
    const saved = cmpRows.filter(r => r.b != null && r.b - r.v > 1).sort((a, b) => (b.b - b.v) - (a.b - a.v)).slice(0, 3);
    const over = cmpRows.filter(r => r.b != null && r.v - r.b > 1).sort((a, b) => (b.v - b.b) - (a.v - a.b)).slice(0, 3);
    if (saved.length || over.length) h += `<h2>Bespaard en overschreden</h2><div class="card tight">` +
      saved.map(r => `<div class="list-btn plain"><span>${esc(r.n)}<small class="paid">${eur(r.v)} ${T('van')} ${eur(r.b)}</small></span><span class="r pos">${T('{} bespaard').replace('{}', eur(r.b - r.v))}</span></div>`).join('') +
      over.map(r => `<div class="list-btn plain"><span>${esc(r.n)}<small class="paid">${eur(r.v)} ${T('van')} ${eur(r.b)}</small></span><span class="r neg">${T('{} te veel').replace('{}', eur(r.v - r.b))}</span></div>`).join('') + `</div>`;
    h += `<h2>Waar het naartoe ging</h2><div class="card">${anaHbars(byG.filter(o => o.v > 0).sort((a, b) => b.v - a.v), col)}</div>`;
    if (hasPrev) {
      const ch = cmpRows.filter(r => r.p != null).map(r => ({ ...r, d: r.v - r.p })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 5);
      if (ch.length) h += `<h2>Grootste verschillen met ${y - 1}</h2><div class="card tight">` + ch.map(r => `<div class="list-btn plain"><span>${esc(r.n)}<small class="paid">${eur(r.p)} → ${eur(r.v)}</small></span><span class="r ${r.d > 0 ? 'neg' : 'pos'}">${r.d > 0 ? '+' : '−'}${eur(Math.abs(r.d))}</span></div>`).join('') + `</div>`;
    }
    const vari = cur.filter(r => !String(txTarget(r.t)).startsWith('line:'));   // zonder vaste lasten en overboekingen
    const who = anaGroup(vari, r => r.who).filter(o => o.v > 0).sort((a, b) => b.v - a.v).slice(0, 10);
    h += `<h2>${T('Meeste geld naar')}</h2><div class="card">${anaHbars(who, col)}</div>`;
    const freq = anaGroup(vari, r => r.who).sort((a, b) => b.c - a.c).slice(0, 5);
    h += `<h2>${T('Vaakst')}</h2><div class="card tight">${freq.map(o => `<div class="list-btn plain"><span translate="no">${esc(o.n)}<small class="paid">${T('gem. {} per keer').replace('{}', eur2(o.v / o.c))}</small></span><span class="r">${o.c}× · ${eur(o.v)}</span></div>`).join('')}</div>`;
    const big = [...vari].sort((a, b) => b.v - a.v).slice(0, 5);
    h += `<h2>${T('Grootste uitgaven')}</h2><div class="card tight">${big.map(r => `<button class="list-btn" data-act="edit-tx" data-id="${r.t.id}"><span translate="no">${esc(r.t.desc)}<small class="paid">${dShort(fromIso(r.t.date))} · ${esc(r.g)}</small></span><span class="r">${eur2(r.v)}</span></button>`).join('')}</div>`;
    // terugkerende bedragen die duurder werden (abonnementen e.d.)
    const rec = new Map(); for (const r of all.filter(r => r.kind === 'out')) { const a = rec.get(r.who) || []; a.push(r); rec.set(r.who, a); }
    const up = [];
    for (const [n, a] of rec) {
      const ks = new Set(a.map(r => r.y * 12 + r.k)); if (ks.size < 3 || a.length > ks.size) continue;   // ongeveer één keer per maand
      a.sort((p, q) => p.t.date.localeCompare(q.t.date)); const f = a[0].v, l = a[a.length - 1].v;
      const near = x => a.filter(r => Math.abs(r.v - x) <= Math.max(0.05, x * 0.02)).length;   // vaste bedragen: blijven gelijk tot ze stijgen
      if (f > 0 && l > f * 1.01 && l - f >= 0.5 && l < f * 2 && near(f) + near(l) >= a.length * 0.8) up.push({ n, f, l, d: (l - f) * 12 });
    }
    if (up.length) h += `<h2>${T('Duurder geworden')}</h2><div class="card tight">${up.sort((a, b) => b.d - a.d).slice(0, 6).map(u => `<div class="list-btn plain"><span translate="no">${esc(u.n)}<small class="paid">${eur2(u.f)} → ${eur2(u.l)}</small></span><span class="r neg">+${eur(u.d)} ${T('per jaar')}</span></div>`).join('')}</div>`;
  }
  if (kind === 'sav') {
    const col = 'var(--sav)', inc = anaPerK(all.filter(r => r.y === y && r.kind === 'in' && r.k <= upto)), incP = anaPerK(all.filter(r => r.y === y - 1 && r.kind === 'in'));
    const incT = sum(inc), q = incT ? tot / incT : 0, qP = sum(incP.slice(0, upto + 1)) ? totP / sum(incP.slice(0, upto + 1)) : null;
    h += `<div class="card"><div class="ana-kpis">${anaKpi(T('Gespaard en belegd'), eur(tot), hasPrev ? anaVs(tot, totP, true) : '')}${anaKpi(T('Spaarquote'), `${Math.round(q * 100)}%`, qP != null && hasPrev ? T('vorig jaar {}%').replace('{}', Math.round(qP * 100)) : T('van je inkomen'))}</div></div>`;
    const qK = perK.map((v, k) => inc[k] ? Math.max(0, v / inc[k] * 100) : 0), qKP = hasPrev ? perKP.map((v, k) => incP[k] ? Math.max(0, v / incP[k] * 100) : 0) : null;
    h += `<h2>Per maand</h2><div class="card">${anaBars(perK, { cmp: perKP, upto, col })}${legend(col)}</div>`; cut = h.length;
    h += `<h2>${T('Spaarquote per maand')}</h2><div class="card">${anaBars(qK, { cmp: qKP, upto, col })}<div class="legend"><span>${T('% van je inkomen dat je spaarde of belegde')}</span></div></div>`;
    // vermogensgroei sinds 1 januari
    const A = (m.assets || []).filter(a => a.used), aStart = sum(A.map(a => a.start)), aNow = sum(A.map(a => a.now)), rend = sum(A.map(a => a.result));
    const sk = (arr) => sum((arr || []).slice(0, upto + 1));
    const opn = sk(m.opn), uit = sk(m.spaarUitg) + sk(m.koopSp), kas = sk(m.kas), rente = m.renteA || 0;
    const sIn = m.savingsNow - m.start - rente + opn + uit - kas;   // ingelegd op de spaarrekening (sluit precies aan op de stand)
    const aIn = sum(A.map(a => a.inlegNow + a.koop)), aRend = aNow - aStart - aIn;
    const pm = v => Math.abs(v) < 0.5 ? `<b>${eur(0)}</b>` : `<b class="${v > 0 ? 'pos' : 'neg'}">${v > 0 ? '+' : '−'}${eur(Math.abs(v))}</b>`;
    const head = (a, b) => `<div class="ana-kpis">${anaKpi(T('Begin {}').replace('{}', y), eur(a))}${anaKpi(T('Nu'), eur(b), `<span class="${b >= a ? 'pos' : 'neg'}">${b >= a ? '+' : '−'}${eur(Math.abs(b - a))}</span>`)}</div><div class="ana-sep"></div>`;
    h += `<h2>${esc(mainAcc())} ${T('sinds 1 januari')}</h2><div class="card">${head(m.start, m.savingsNow)}
      <div class="kv"><span>${T('Ingelegd')}</span>${pm(sIn)}</div><div class="kv"><span>${T('Rente')}</span>${pm(rente)}</div>
      <div class="kv"><span>${T('Opgenomen')}</span>${pm(-opn)}</div><div class="kv"><span>${T('Uitgegeven vanaf spaarrekening')}</span>${pm(-uit)}</div>
      ${kas ? `<div class="kv"><span>${T('Kasverschil')}</span>${pm(kas)}</div>` : ''}</div>`;
    if (A.length) h += `<h2>${T('Beleggingen sinds 1 januari')}</h2><div class="card">${head(aStart, aNow)}
      <div class="kv"><span>${T('Ingelegd en gekocht')}</span>${pm(aIn)}</div><div class="kv"><span>${T('Rendement')}</span>${pm(aRend)}</div></div>`;
    h += `<h2>${T('Op koers?')}</h2><div class="card"><div class="ana-kpis">${anaKpi(T('Verwacht 31 dec'), eur(m.eind))}${anaKpi(T('Gepland'), eur(m.planEind), `<span class="${m.eind >= m.planEind ? 'pos' : 'neg'}">${m.eind >= m.planEind ? '+' : '−'}${eur(Math.abs(m.eind - m.planEind))}</span>`)}</div></div>`;
    const byG = anaGroup(cur, r => r.g).sort((a, b) => b.v - a.v);
    h += `<h2>${T('Waar het naartoe ging')}</h2><div class="card">${anaHbars(byG, col)}</div>`;
  }
  if (!hasPrev) h += `<p class="hint">${T('Vergelijken met {} kan zodra er transacties van dat jaar in de app staan.').replace('{}', y - 1)}</p>`;
  return { h, cut };
}

const ACT = {
  'grp-fold': el => { const c = ui.grpClosed || (ui.grpClosed = {}); c[el.dataset.g] = !c[el.dataset.g]; render(); },
  'acc-toggle': el => { const c = ui.accClosed || (ui.accClosed = {}); c[el.dataset.acc] = !c[el.dataset.acc]; render(); },
  tab: el => { const same = ui.tab === el.dataset.tab; ui.tab = el.dataset.tab; ui.sel = null; ui.perK = null; if (!same) ui.anim = ui.tab; closeSheet(); render(); if (ui.anim === 'dash') animBars(); ui.anim = null; const t = el.dataset.scroll && document.getElementById(el.dataset.scroll); if (t) t.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0); },
  'close-sheet': () => {
    if (ui.ny && $('#sheet-root .sheet[data-kind="ny1"], #sheet-root .sheet[data-kind="ny2"]')) return ACT['ny-leave']();
    if (SPED && SPED.ctx === 'imp') SPED = null;
    if (SPED && $('#sheet-root .sheet[data-kind="split"]')) { SPED = null; }
    if (BIMP && $('#sheet-root .sheet[data-kind="bankrev"]')) { BIMP.sim = null; BIMP.confirm = true; return sheetBankReview(); }   // nooit zomaar je werk weggooien
    if (BPRE && BPRE.rows && $('#sheet-root .sheet[data-kind="bankfrom"]')) { const sv = BPRE.rows.slice(1).filter(r => r[9]); if (sv.length) { const q = S.savQueue || [], kk = r => r.join('|'), have = new Set(q.map(kk)); for (const r of sv) if (!have.has(kk(r))) q.push(r); S.savQueue = q; save(); render(); } }   // annuleren: melding blijft staan, niets gaat verloren
    closeSheet(); IMP = null; BIMP = null; BPRE = null; },
  'bank-back': () => { BIMP.confirm = false; sheetBankReview(); },
  'bank-close-keep': () => { BIMP.confirm = false; bankLater(); },
  'bank-discard': () => {   // weggegooide transacties onthouden, zodat de bank ze niet steeds opnieuw aanbiedt
    txSkipAdd([...((BIMP && BIMP.all) || []), ...((BIMP && BIMP.items) || []), ...((S.pending && S.pending.items) || []), ...((BPRE && BPRE.fresh) || [])]);
    BIMP = null; BPRE = null; S.pending = null; save(); closeSheet(); render(); toast(T('Import verwijderd')); },
  'sheet-opname': () => sheetMove('opname'),
  'sheet-uitgave': el => sheetMove('uitgave', el.dataset.pot),
  'sheet-saldo': () => sheetSaldo(),
  'pick-pot': el => { movePot = el.dataset.id; $$('.chips button').forEach(b => b.classList.toggle('on', b === el)); const h = $('#pot-hint'); if (h) h.textContent = T(potHint(S.pots.find(p => p.id === movePot))); },
  'res-open': el => {
    const m = S.moves.find(x => x.id === el.dataset.id); if (!m) return;
    const tx = S.tx.filter(t => t.bud === 'res:' + m.id).sort((a, b) => a.date.localeCompare(b.date));
    openSheet('Opname van spaarrekening', `<div class="card"><div class="kv"><span>Aangemaakt</span><b>${dLong(fromIso(m.date))}</b></div>
      <div class="kv"><span>Over te maken</span><b>${eur2(m.amt)}</b></div><div class="kv"><span>Al binnen op lopende rekening</span><b>${eur2(resLinked(m))}</b></div>
      <div class="kv"><span>Nog over te maken</span><b>${eur2(Math.max(0, resLeft(m)))}</b></div></div>
      ${tx.length ? `<h2>Gekoppelde transacties</h2><div class="card tight">${tx.map(t => `<button class="list-btn" data-act="edit-tx" data-id="${t.id}"><span translate="no">${esc(t.desc)}<small class="paid">${dShort(fromIso(t.date))}</small></span><span class="r">${eur2(-t.amt)}</span></button>`).join('')}</div>` : ''}
      <label class="fld"><span>Bedrag</span><input id="res-amt" inputmode="decimal" value="${String(m.amt).replace('.', DEC)}"></label>
      <p class="hint">De melding verdwijnt zodra het hele bedrag gekoppeld is aan binnengekomen transacties. Dat gebeurt bij de import vanzelf; je kunt ook zelf een transactie koppelen.</p>
      <button class="btn primary" data-act="res-save" data-id="${m.id}">Opslaan</button>
      <button class="btn danger" data-act="res-del" data-id="${m.id}">Opname verwijderen</button>`);
  },
  'res-save': el => { const m = S.moves.find(x => x.id === el.dataset.id), a = parseNum(val('#res-amt')); if (!m) return; if (!(a > 0)) return toast('Vul een bedrag in');
    m.amt = r2(Math.max(a, resLinked(m))); save(); closeSheet(); render(); toast('Opgeslagen'); },
  'res-del': el => { const id = el.dataset.id; S.moves = S.moves.filter(m => m.id !== id); for (const t of S.tx) if (t.bud === 'res:' + id) delete t.bud; closeSheet(); save(); render(); toast('Opname verwijderd'); },
  'res-keep': el => { const m = S.moves.find(x => x.id === el.dataset.id); if (m) m.res = false; save(); render(); toast('Opname gehandhaafd'); },
  'amt-sign': el => { const inc = el.dataset.inc !== '1'; el.dataset.inc = inc ? '1' : ''; el.textContent = inc ? '+' : '−'; el.classList.toggle('inc', inc);
    $('#f-amt-l').textContent = T(inc ? 'Inkomst (komt bij spaarrekening)' : 'Uitgave'); const tg = $('#f-tg');
    if (inc && tg) { tg.value = '__extra'; const h = $('#pot-hint'); if (h) h.textContent = T(uitgHint('__extra')); } },
  'save-move': el => {
    const sg = $('#f-sign')?.dataset.inc === '1' ? -1 : 1, amt = Math.abs(parseNum(val('#f-amt')) || 0) * sg, date = val('#f-date'), kind = el.dataset.kind;
    if (!amt) return toast('Vul een bedrag in'); if (!date) return toast('Vul een datum in');
    const tg = kind === 'uitgave' ? val('#f-tg') : '', note = val('#f-note').trim();
    const acc = kind === 'uitgave' && $('#f-macc') ? val('#f-macc') : kind === 'opname' && $('#f-oacc') ? val('#f-oacc') : '', sp = kind === 'uitgave' && $('#f-sp') && !$('#f-sp-w').hidden ? val('#f-sp') : '';
    const ac = { ...(acc ? { acc } : {}), ...(sp ? { sp } : {}) };
    if (tg === '__none') S.moves.push({ id: uid(), kind: sp && amt > 0 ? 'herv' : 'spaaruit', tg: null, date, amt: r2(amt), note, ...ac });   // direct van een rekening, zonder budget
    else if (tg && !tg.startsWith('pot:') && acc === 'lopend') {   // van de lopende rekening: telt als gewone transactie in het budget
      S.tx.push({ id: uid(), src: 'hand', date, amt: r2(amt), desc: note || targetName(tg), cat: '', bud: tg });
    } else if (tg && !tg.startsWith('pot:')) {   // van spaarrekening, op een maandbudget / vaste last / overige uitgaven
      const t = { id: uid(), src: 'hand', spaar: true, date, amt: r2(amt), desc: note || targetName(tg), cat: '', bud: tg, ...ac };
      S.tx.push(t); txMove(t);
    } else S.moves.push({ id: uid(), kind, date, amt: r2(amt), note, ...ac, ...(kind === 'uitgave' ? { pot: tg ? tg.slice(4) : movePot } : { res: true }) });
    save(); closeSheet(); render(); toast(kind === 'opname' ? 'Opname gereserveerd' : amt < 0 ? 'Inkomst opgeslagen' : 'Uitgave opgeslagen');
  },
  'save-saldo': el => {
    const v = parseNum(val('#f-saldo')), d = val('#f-sdate'), id = el.dataset.id, y = String(S.settings.year);
    if (isNaN(v)) return toast('Vul het saldo in'); if (!d) return toast('Vul een datum in');
    if (!d.startsWith(y)) return toast(`Kies een datum in boekjaar ${y}`);
    if (d > iso(today())) return toast('Kies een datum in het verleden of vandaag');
    if (saldoTaken(d, id)) return toast('Op deze datum is al een saldo ingevoerd');
    const diff = r2(v - balanceAt(d, id)), e = id && S.moves.find(x => x.id === id);
    if (e) Object.assign(e, { date: d, saldo: r2(v), amt: diff }); else S.moves.push({ id: uid(), kind: 'kas', date: d, amt: diff, saldo: r2(v), note: '' });
    save(); render();
    if (e) sheetSaldi(); else closeSheet();
    toast(Math.abs(diff) < 0.005 ? 'Saldo klopt precies' : `Kasverschil ${diff > 0 ? '+' : '−'}${eur2(Math.abs(diff))} geboekt`);
  },
  'sheet-saldi': () => sheetSaldi(),
  'save-saldo-ext': el => {
    const a = S.assets.find(x => x.id === el.dataset.acc), v = parseNum(val('#f-saldo')), d = val('#f-sdate'); if (!a) return;
    if (isNaN(v)) return toast('Vul het saldo in'); if (!d) return toast('Vul een datum in');
    a.vals = (a.vals || []).filter(x => x.date !== d); a.vals.push({ id: uid(), date: d, amt: r2(v) });
    save(); closeSheet(); render(); toast('Saldo opgeslagen');
  },
  'sheet-accounts': () => sheetAccounts(),
  'sheet-rekeningen': () => sheetRekeningen(),
  'add-rek': () => sheetAsset('', 'rek'),
  'sheet-wealth': () => sheetWealth(),
  'bank-toggle': el => { const k = el.dataset.k; BIMP.open[k] = !($(`[data-act=bank-toggle][data-k=${k}] .chev`).textContent === '▾'); sheetBankReview(); },
  'bank-do': () => bankCommit(),
  'bank-switch-year': el => { const rows = BPRE && BPRE.rows; if (!rows) return; BPRE = null; switchYear(+el.dataset.y); save(); render(); toast(`Budgetjaar ${el.dataset.y}`); onBankRows(rows); },
  'bank-kruis': el => {
    const t = BIMP.items.find(x => x.id === el.dataset.id); if (!t) return;
    addKruis(t); let n = 0;
    for (const x of BIMP.items) if (!x.done && (x === t || isKruis(x))) { x.target = '__kruis'; delete x.parts; x.changed = true; x.done = true; n++; }
    sheetBankReview(); toast(n > 1 ? `${n} kruisposten gemarkeerd` : 'Kruispost gemarkeerd');
  },
  'tx-kruis': el => { const t = S.tx.find(x => x.id === el.dataset.id); if (!t) return; addKruis(t); t.bud = '__kruis'; txMove(t); save(); render(); reopenDetail(); toast('Kruispost gemarkeerd'); },
  'sheet-kruis': () => sheetKruis(),
  'sheet-kruislist': () => sheetKruisList(),
  'sheet-smart': () => sheetSmart(),
  'sheet-smartall': () => sheetSmartAll(),
  'sheet-salary': () => sheetSalary(),
  'sheet-layout': () => sheetLayout(),
  'lay-mv': el => { const t = el.dataset.t, o = layoutOrder(t), i = o.indexOf(el.dataset.k), j = i + (+el.dataset.d); if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]]; (S.settings.layout = S.settings.layout || {})[t] = o; save(); render(); sheetLayout(); },
  'lay-reset': () => { delete S.settings.layout; save(); render(); sheetLayout(); toast(T('Standaardvolgorde')); },
  'sheet-theme': () => sheetTheme(),
  'sheet-profiles': () => sheetProfiles(),
  'me-menu': () => openSheet(PROF.name || S.settings.userName || T('Profiel'), `<div class="card tight">
    <button class="list-btn" data-act="sheet-me"><span>${T('Personalia')}<small class="paid">${T('naam, foto en betaalrekening')}</small></span><span class="r"></span></button>
    <button class="list-btn" data-act="sheet-profiles"><span>${T('Profiel wisselen')}</span><span class="r">${PROFILES.length}</span></button></div>`, { kind: 'memenu' }),
  'av-pick': () => { const f = $('#av-file'); if (f) f.click(); },
  'av-del': () => { delete S.settings.avatar; save(); render(); $('#av-prev').outerHTML = avatarHtml(PROF.name || S.settings.userName, true); },
  'del-kruis': el => { S.kruis = (S.kruis || []).filter(k => k !== el.dataset.k); save(); render(); sheetKruis(); },
  'add-kruis': () => { const v = val('#kruis-new').trim(); if (!v) return; const ib = v.replace(/\s/g, '').toUpperCase();
    const k = /^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(ib) ? 'iban:' + ib : 'n:' + normTxt(v); S.kruis = S.kruis || []; if (!S.kruis.includes(k)) S.kruis.push(k); save(); render(); sheetKruis(); },
  'bank-rename': el => {
    const t = BIMP.items.find(x => x.id === el.dataset.id); if (!t) return;
    const orig = oName(t), same = BIMP.items.filter(x => x !== t && !x.done && normTxt(oName(x)) === normTxt(orig)).length, had = !!(S.aliases && S.aliases[normTxt(orig)]);
    openSheet('Andere naam', `<div class="card"><div class="kv"><span>Naam bij de bank</span><b translate="no" style="font-weight:400;text-align:right;max-width:62%">${esc(orig)}</b></div>
      <div class="kv"><span>${dShort(fromIso(t.date))}</span><b>${t.amt < 0 ? '+' : ''}${eur2(Math.abs(t.amt))}</b></div></div>
      <label class="fld"><span>Naam in de app</span><input id="rn-name" value="${esc(t.desc)}" maxlength="100" autocomplete="off"></label>
      ${same ? `<label class="chk"><input type="checkbox" id="rn-all" checked><span>${T(same === 1 ? 'Ook voor 1 andere transactie met deze naam' : 'Ook voor {} andere transacties met deze naam').replace('{}', same)}</span></label>` : ''}
      <label class="chk"><input type="checkbox" id="rn-keep"${had || !t.o ? ' checked' : ''}><span>${T('Onthouden voor volgende imports')}</span></label>
      <h2>Automatisch doorvoeren</h2>
      <label class="chk"><input type="checkbox" id="rn-auto"${S.autoRules && S.autoRules[autoKey(t)] ? ' checked' : ''}${t.target && !t.parts ? '' : ' disabled'}><span>${T('Deze mutatie automatisch doorvoeren')}</span></label>
      ${t.target && !t.parts ? '' : `<p class="hint">Kies eerst een budget.</p>`}
      <p class="hint">Leeg laten zet de oorspronkelijke naam terug.</p>
      <button class="btn primary" data-act="bank-rename-save" data-id="${t.id}">Opslaan</button><button class="btn" data-act="bank-rename-back">Terug</button>`, { kind: 'bank-rename' });
  },
  'bank-rename-back': () => sheetBankReview(),
  'bank-rename-save': el => {
    const t = BIMP.items.find(x => x.id === el.dataset.id); if (!t) return sheetBankReview();
    const orig = oName(t), nk = normTxt(orig), name = val('#rn-name').trim().slice(0, 100), back = !name || name === orig;
    const set = x => { if (back) { if (x.o) { x.desc = x.o.desc; if (x.o.date === x.date) delete x.o; } } else { if (!x.o) x.o = { desc: x.desc, date: x.date }; x.desc = name; } };
    set(t); if ($('#rn-all')?.checked) for (const x of BIMP.items) if (x !== t && !x.done && normTxt(oName(x)) === nk) set(x);
    S.aliases = S.aliases || {};
    if (back || !$('#rn-keep')?.checked) delete S.aliases[nk]; else S.aliases[nk] = name;
    const au = $('#rn-auto'), wasAuto = !!(S.autoRules && S.autoRules[autoKey(t)]);
    if (au && !au.disabled && au.checked !== wasAuto) {
      if (au.checked) { t.done = true; t.auto = 'rule'; setAuto(t, true); } else setAuto(t, false);
    }
    if (typeof bankDraft === 'function') bankDraft();
    save(); sheetBankReview(); toast(au && au.checked !== wasAuto ? (au.checked ? 'Automatisch doorvoeren aan' : 'Automatisch doorvoeren uit') : back ? 'Oorspronkelijke naam terug' : 'Naam aangepast');
  },
  'split-open': el => { const t = BIMP.items.find(x => x.id === el.dataset.id); if (!t) return;
    openSplit('imp', t, t.parts ? t.parts.map(p => ({ ...p })) : [{ target: t.target, amt: r2(Math.abs(t.amt)) }, { target: '', amt: 0 }]); },
  'split-tx': el => { const t = S.tx.find(x => x.id === el.dataset.id); if (!t) return;
    const g = t.gid ? S.tx.filter(x => x.gid === t.gid).sort((a, b) => a.pi - b.pi) : [t];
    openSplit('tx', t.gid ? { ...t, id: t.gid } : t, g.length > 1 ? g.map(x => ({ target: txTarget(x) || '', amt: r2(Math.abs(x.amt)) })) : [{ target: txTarget(t) || '', amt: r2(Math.abs(t.amt)) }, { target: '', amt: 0 }]); },
  'split-add': () => { const rem = splitRemain(); SPED.rows.push({ target: '', amt: rem > 0 ? rem : 0 }); showSplit(); },
  'split-del': el => { SPED.rows.splice(+el.dataset.i, 1); showSplit(); },
  'split-save': () => saveSplit(),
  'split-cancel': () => { const c = SPED.ctx; SPED = null; if (c === 'imp') sheetBankReview(); else reopenDetail(); },
  'bank-later': () => bankLater(),
  'bank-resume': () => bankResume(),
  'bank-sim-all': () => { const p = BIMP.sim.pick, on = !Object.values(p).every(Boolean); for (const k in p) p[k] = on; sheetBankSim(); },
  'bank-from-do': () => { const v = val('#bank-from'); if (v) BPRE.from = v; bankClassify(BPRE.fresh.filter(t => t.date >= BPRE.from && t.date <= BPRE.y1)); },
  'bank-ok': el => bankOk(el.dataset.id),
  'sheet-auto': () => {
    const A = Object.entries(S.autoRules || {});
    openSheet('Automatisch doorvoeren', `<p class="hint">Transacties waarvan naam, omschrijving en bedrag (bijna) overeenkomen worden bij de import zonder vinkje opgeslagen. Aanzetten doe je bij een transactie met ‘Deze mutatie automatisch doorvoeren’.</p>
      <div class="card tight">${A.length ? A.map(([k, a]) => `<div class="list-btn plain"><span translate="no">${esc(a.name || k.replace(/^n:|^iban:/, '').split('|')[0])}<small class="paid">${a.memo ? esc(a.memo) + ' · ' : ''}${esc(T(targetName(a.target)))}</small></span><span class="r">${a.sig ? '≈ ' : ''}${eur2(Math.abs(a.amt))} <button class="link neg" data-act="auto-del" data-k="${esc(k)}">${T('Uit')}</button></span></div>`).join('') : '<div class="empty">Nog niets ingesteld</div>'}</div>`);
  },
  'auto-del': el => { if (S.autoRules) delete S.autoRules[el.dataset.k]; save(); ACT['sheet-auto'](); render(); toast('Automatisch doorvoeren uit'); },
  'bank-gone-go': () => {
    if (!BGONE) return closeSheet();
    const g = BGONE.gone.filter((t, i) => $(`[data-gone="${i}"]`)?.checked);
    for (const t of g) { const i = S.txGone.indexOf(t.goneKey); if (i >= 0) S.txGone.splice(i, 1); delete t.goneKey; BGONE.fresh.push(t); }
    BGONE.dup += BGONE.gone.length - g.length; const go = BGONE; BGONE = null; save(); bankAfterDedupe(go);
  },
  'bank-undo': el => { const t = BIMP.items.find(x => x.id === el.dataset.id); if (t) { t.done = false; delete t.auto; } sheetBankReview(); },
  'bank-ask': el => {
    const t = BIMP.items.find(x => x.id === BIMP.ask); BIMP.ask = null; if (!t) return sheetBankReview();
    const yes = el.dataset.v === '1'; t.learn = yes; let n = 0;
    if (yes) { learnRule(t, t.target); if ($('#ask-auto')?.checked) n = setAuto(t, true); save(); }
    if (n) toast(T('Regel bijgewerkt · {} ook automatisch doorgevoerd').replace('{}', n)); else if (yes) toast('Regel bijgewerkt');
    bankAfterOk(t);
  },
  'bank-ok-all': el => { const k = el.dataset.k; for (const t of BIMP.items) if (!t.done && t.target && (!t.parts || t.parts.every(p => p.target)) && t.grp === k) t.done = true; sheetBankReview(); toast('Doorgestuurd'); },
  'bank-sim-do': () => bankSimDone(true),
  'bank-sim-skip': () => bankSimDone(false),
  'edit-tx': el => sheetTx(el.dataset.id),
  'tx-deel': el => sheetDeel(el.dataset.id),
  'sheet-deellist': () => sheetDeelList(),
  'deel-save': el => { const t = S.tx.find(x => x.id === el.dataset.id); if (!t) return; const c = deelCalc();
    if (!(c.sh > 0) || (c.me && c.n < 2)) return toast(c.me ? 'Kies minstens 2 personen en een bedrag' : 'Vul een bedrag in');
    if (!deelApply(t, c.y, { n: c.n, sh: c.sh, me: c.me })) return toast('Dat is meer dan deze uitgave');
    save(); render(); reopenDetail(); sheetTx(t.id); toast('Gedeeld'); },
  'deel-del': el => { const t = S.tx.find(x => x.id === el.dataset.id); if (!t) return; deelApply(t, 0, {}); save(); render(); reopenDetail(); sheetTx(t.id); toast('Niet meer gedeeld'); },
  'deel-link': el => { const x = S.tx.find(t => t.id === el.dataset.id), d = S.tx.find(t => t.id === el.dataset.d); if (!x || !d) return;
    x.bud = 'deel:' + d.id; delete x.ext; txMove(x); save(); render(); reopenDetail(); sheetTx(deelOwn(d).id); toast('Gekoppeld'); },
  'srch': el => {
    const card = document.getElementById(el.dataset.for); if (!card) return;
    let box = card.querySelector(':scope > .srch-box');
    if (box) { box.remove(); srchFilter(card, ''); el.classList.remove('on'); return; }
    box = document.createElement('div'); box.className = 'srch-box';
    box.innerHTML = `<input type="search" class="srch-in" placeholder="${esc(T('Zoeken…'))}" autocomplete="off" enterkeyhint="search">`;
    card.prepend(box); el.classList.add('on');
    const inp = box.firstChild; inp.addEventListener('input', () => srchFilter(card, inp.value)); inp.focus();
  },
  'grp-new': () => { const d = ui.detail; if (d) sheetGroup(budKey(d.kind, d.id), null); },
  'grp-open': el => { const d = ui.detail; if (d) sheetGroup(budKey(d.kind, d.id), el.dataset.id); },
  'grp-back': () => reopenDetail(),
  'set-rest': el => { const l = S.lines.find(x => x.id === el.dataset.id); if (!l) return; const on = !l.rest;
    S.lines.forEach(x => { if (x.type === 'sparen') x.rest = false; }); l.rest = on; save(); render(); reopenDetail(); toast(on ? T('{} krijgt nu het restbedrag').replace('{}', l.name) : T('Geen restpost meer')); },
  'grp-save': () => {
    const e = ui.grpEd; if (!e) return; const name = val('#grp-name').trim(); if (!name) return toast('Geef de groep een naam');
    S.groups = S.groups || {}; const gs = S.groups[e.bk] = S.groups[e.bk] || [];
    let g = e.gid && gs.find(x => x.id === e.gid);
    if (!g) { if (gs.some(x => grpNm(x.name) === grpNm(name))) return toast('Die groep bestaat al'); g = { id: uid(), name }; gs.push(g); } else g.name = name;
    for (const c of document.querySelectorAll('#grp-list input[data-key]')) {
      const cur = grpFor(e.bk, c.dataset.key, c.dataset.name);
      if (c.checked && cur !== g.id) setGrp(e.bk, c.dataset.key, c.dataset.name, g.id);
      else if (!c.checked && cur === g.id) setGrp(e.bk, c.dataset.key, c.dataset.name, '');
    }
    save(); render(); reopenDetail(); toast('Groep opgeslagen');
  },
  'grp-del': () => {
    const e = ui.grpEd; if (!e || !e.gid) return;
    S.groups[e.bk] = groupsOf(e.bk).filter(x => x.id !== e.gid); if (!S.groups[e.bk].length) delete S.groups[e.bk];
    for (const [k, v] of Object.entries(S.grpName || {})) if (v === e.gid) delete S.grpName[k];
    for (const [k, v] of Object.entries(S.grpOf || {})) if (v === e.gid) delete S.grpOf[k];
    save(); render(); reopenDetail(); toast('Groep verwijderd');
  },
  'ov-toggle': () => { ui.ovOpen = !ui.ovOpen; render(); },
  ana: el => sheetAna(el.dataset.s),
  'debt-edit': el => sheetDebt(el.dataset.id),
  'debt-open': el => sheetDebtInfo(el.dataset.id),
  'debtx-edit': el => sheetDebtX(el.dataset.d, el.dataset.id),
  'debtx-save': el => {
    const d = (S.debts || []).find(x => x.id === el.dataset.d); if (!d) return;
    let src = val('#dx-src'), sp = ''; if (src.startsWith('goal:')) { const g = S.savPots.find(p => p.id === src.slice(5)); sp = g ? g.id : ''; src = g && g.acc ? 'acc:' + g.acc : 'spaar'; }   // spaardoel → de rekening waar het op staat
    const e0 = (d.extra || []).find(x => x.id === el.dataset.id), txId = src === 'tx' ? val('#dx-tx') : (e0 && e0.txId) || null, t = src === 'tx' && txId ? S.tx.find(x => x.id === txId) : null;
    let amt = parseNum(val('#dx-amt')), date = val('#dx-date');
    if (src === 'tx' && !t) return toast('Kies een transactie'); if (t) { if (!(amt > 0)) amt = t.amt; if (!date) date = t.date; }
    if (!(amt > 0)) return toast('Vul een bedrag in'); if (!date) return toast('Kies een datum');
    d.extra = d.extra || []; let e = d.extra.find(x => x.id === el.dataset.id);
    if (!e) { e = { id: uid() }; d.extra.push(e); }
    if (sp) e.sp = sp; else delete e.sp; Object.assign(e, { amt: r2(amt), date, src, txId: txId || null }); if ($('#dx-per')) e.per = val('#dx-per'); debtXSync(d, e);
    save(); render(); sheetDebtInfo(d.id); toast('Extra aflossing opgeslagen');
  },
  'debtx-del': el => { const d = (S.debts || []).find(x => x.id === el.dataset.d); if (!d) return;
    S.moves = S.moves.filter(m => m.debtX !== el.dataset.id); d.extra = (d.extra || []).filter(x => x.id !== el.dataset.id);
    save(); render(); sheetDebtInfo(d.id); toast('Verwijderd'); },
  'debt-save': el => {
    const kind = val('#db-kind'), name = val('#db-name').trim() || T(DEBT_KIND[kind]).replace(/ \(.*\)/, ''), amount = parseNum(val('#db-amt')), rate = parseNum(val('#db-rate')) || 0, start = val('#db-start');
    const unit = ($('#db-years') || {}).dataset?.unit || 'j', yv = parseNum(val('#db-years')), afv = val('#db-af'), fix = kind !== 'hypotheek' && afv === 'vast' ? parseNum(val('#db-fix')) || 0 : 0;
    const years = fix > 0 ? (yv > 0 ? (unit === 'm' ? yv / 12 : yv) : 30) : unit === 'm' ? yv / 12 : yv;
    if (!(amount > 0)) return toast('Vul een bedrag in'); if (kind !== 'hypotheek' && afv === 'vast' && !(fix > 0)) return toast(T('Vul het bedrag per maand in')); if (!(years > 0)) return toast('Vul een looptijd in'); if (!start) return toast('Kies een ingangsdatum');
    const data = { kind, name, amount: r2(amount), rate, years, start, vorm: val('#db-vorm') || 'annuitair', afbetalen: val('#db-af') !== '0', fixPay: fix > 0 ? r2(fix) : 0, termUnit: unit, share: shareRead('dbt'), house: kind === 'hypotheek' ? (parseNum(val('#db-house')) || 0) : 0, aftrek: kind === 'hypotheek' ? Math.max(0, parseNum(val('#db-aftrek')) || 0) : 0, aftrekMode: val('#db-afm') || 'pct', inNet: $('#db-net').checked, inExp: $('#db-exp').checked, budBruto: kind === 'hypotheek' && val('#db-bud') === '1', flatPay: kind === 'hypotheek' && !!($('#db-flat') && $('#db-flat').checked) };
    S.debts = S.debts || []; const d = S.debts.find(x => x.id === el.dataset.id);
    if (d) Object.assign(d, data); else S.debts.push({ id: uid(), ...data });
    save(); closeSheet(); render(); toast('Opgeslagen');
  },
  'debt-del': el => { const dd = (S.debts || []).find(x => x.id === el.dataset.id), xs = new Set(((dd && dd.extra) || []).map(e => e.id)); S.moves = S.moves.filter(m => !xs.has(m.debtX)); S.debts = (S.debts || []).filter(x => x.id !== el.dataset.id); save(); closeSheet(); render(); toast('Verwijderd'); },
  'extra-toggle': () => { ui.extraOpen = !ui.extraOpen; render(); },
  'sub-toggle': () => { ui.subOpen = !ui.subOpen; render(); },
  'month-tx': el => sheetMonthTx(+el.dataset.k),
  'link-pick': el => sheetLinkPick(el.dataset.k),
  'link-do': el => { const a = el.dataset.a, b = el.dataset.b, oa = linkObj(a), ob = linkObj(b); if (!oa || !ob) return;
    const [head, kid] = oa.amt > 0 ? [a, b] : [b, a], oh = linkObj(head), ok = linkObj(kid);
    delete oh.lg; ok.lg = head; if (head.startsWith('tx:')) deelAbsorb(S.tx.find(x => 'tx:' + x.id === head)); save(); render(); reopenDetail(); toast('Gekoppeld'); },
  'link-del': el => { const k = el.dataset.k, o = linkObj(k); if (o) delete o.lg;
    for (const x of [...S.tx, ...S.moves]) if (x.lg === k) delete x.lg; save(); render(); reopenDetail(); toast('Koppeling verwijderd'); },
  'edit-move': el => sheetMoveEdit(el.dataset.id),
  'detail-scope': el => { const d = ui.detail; if (d) sheetBudgetDetail(d.kind, d.id, el.dataset.k === '' ? null : +el.dataset.k); },
  'line-detail': el => sheetBudgetDetail(el.dataset.kind || 'line', el.dataset.id, +el.dataset.k),
  'save-tx': el => {
    const t = S.tx.find(x => x.id === el.dataset.id); if (!t) return; const v = val('#tx-target'); if (!v) return toast('Kies een budget'); if (v.startsWith('res:') && t.amt > 0) return toast('Een uitgave kun je niet aan een opname koppelen');
    const name = val('#tx-name').trim(), d = val('#tx-date');
    if (!d || !fromIso(d)) return toast('Kies een datum');
    if ((name && name !== t.desc) || d !== t.date) { if (!t.o) t.o = { desc: t.desc, date: t.date }; t.desc = name || t.desc; t.date = d; }
    t.bud = v === S.catMap[t.cat] ? undefined : v; if (t.bud === undefined) delete t.bud;
    t.k = +val('#tx-k'); t.ky = S.settings.year;
    const lc = isDeelTg(v) ? null : $('#tx-learn'); if (lc) { const was = !!autoFor(t); if (lc.checked) { learnRule(t, v); setAuto({ ...t, target: v }, true); } else if (was) setAuto(t, false); }
    if ($('#grp-sel') && $("#grp-sel").dataset.gbk === v) grpSave('tx:' + t.id, t.desc || t.cat);
    txMove(t); save(); render(); reopenDetail(); toast('Opgeslagen');
  },
  'del-tx': el => { const id = el.dataset.id, t = S.tx.find(x => x.id === id);
    if (t) { S.txGone = (S.txGone || []).concat(t.src === 'bank' ? (t.pk || bankDupKey(t)) : []).slice(-3000); }
    const grp = t && t.gid ? S.tx.filter(x => x.gid === t.gid).map(x => x.id) : [id];
    S.tx = S.tx.filter(x => !grp.includes(x.id)); S.moves = S.moves.filter(m => !grp.includes(m.txId));
    for (const m of S.moves) if (grp.includes(m.linkTx)) m.linkTx = null; save(); render(); reopenDetail(); toast('Verwijderd'); },
  'save-move-edit': el => {
    const x = S.moves.find(m => m.id === el.dataset.id); if (!x) return; const d = val('#mv-date'); if (!d || !fromIso(d)) return toast('Kies een datum');
    x.note = val('#mv-name').trim(); x.date = d; x.pot = val('#mv-pot'); if ($('#grp-sel') && $("#grp-sel").dataset.gbk === 'pot:' + x.pot) grpSave('mv:' + x.id, x.note || S.pots.find(p => p.id === x.pot)?.name || ''); save(); render(); reopenDetail(); toast('Opgeslagen');
  },
  'sheet-rules': () => sheetRules(),
  'del-rule': el => { delete S.rules[el.dataset.k]; save(); sheetRules(); },
  'edit-asset': el => sheetAsset(el.dataset.id),
  'sheet-assetval': el => sheetAssetVal(el.dataset.id),
  'sheet-koop': () => { ui.koopSell = false; sheetKoop(); },
  'save-asset': el => {
    const name = val('#a-name').trim(), type = val('#a-type'); if (!name) return toast('Vul een naam in');
    const st = parseNum(val('#a-start')), rt = parseNum(val('#a-ret')), y = S.settings.year;
    let a = S.assets.find(x => x.id === el.dataset.id);
    if (!a) { a = { id: uid(), start: {}, vals: [] }; if ($('#a-bank')) { const h = bankMatch(val('#a-bank')); a.bank = h ? h[0] : val('#a-bank').trim(); } S.assets.push(a); }
    { const sh = shareRead('ast'); if (sh) a.share = sh; }
    const oldName = a.name, linked = a.id && isBeleg(a) ? S.lines.filter(l => isInv(l) && lineAcc(l) === a.id) : [];
    let ln = val('#a-line'), nl = null; const isRek = type === 'rek';
    if (ln === 'new') { const ex = S.lines.find(l => (isRek ? l.type === 'sparen' && l.acc === a.id : isInv(l) && lineAcc(l) === a.id));   // periodieke inleg: maak een post aan en open het budgetplan
      nl = ex || { id: uid(), type: isRek ? 'sparen' : 'overboeking', inv: !isRek || undefined, name, m: z12(), acc: a.id, rest: false }; if (!ex) S.lines.push(nl); ln = nl.id; }
    Object.assign(a, { name, type, line: ln, ret: isNaN(rt) ? aType({ type }).ret : rt });
    if (linked.length === 1 && oldName !== name) { linked[0].inv = true; linked[0].acc = a.id; linked[0].name = name; }
    if ($('#a-auto') && ($('#a-auto').dataset.inv ? !$('#a-auto').checked : $('#a-auto').checked)) delete a.start[y]; else a.start[y] = isNaN(st) ? 0 : st;
    save(); render(); if (nl) return sheetLine(nl.id); sheetWealth(); toast('Opgeslagen');
  },
  'del-asset': el => confirmSheet('Verwijderen?', 'De belegging of bezitting, de ingevoerde waarden en de geboekte aankopen worden verwijderd.', 'del-asset-do', el.dataset.id),
  'del-asset-do': el => { const id = el.dataset.id; S.assets = S.assets.filter(a => a.id !== id); S.moves = S.moves.filter(x => !(x.kind === 'koop' && x.asset === id)); save(); render(); sheetWealth(); toast('Verwijderd'); },
  'del-assetval': el => { const a = S.assets.find(x => x.id === el.dataset.id); if (!a) return; a.vals = a.vals.filter(v => v.id !== el.dataset.vid); save(); render(); sheetAsset(a.id); },
  'save-assetval': () => {
    const a = S.assets.find(x => x.id === val('#v-asset')), d = val('#v-date'), v = parseNum(val('#v-amt')), y = String(S.settings.year);
    if (!a) return; if (isNaN(v)) return toast('Vul een bedrag in');
    if (!d || d.slice(0, 4) !== y) return toast(`Kies een datum in ${y}`); if (d > iso(today())) return toast('Datum ligt in de toekomst');
    a.vals = a.vals.filter(x => x.date !== d); a.vals.push({ id: uid(), date: d, amt: r2(v) });
    save(); closeSheet(); render(); toast('Waarde opgeslagen');
  },
  'save-koop': () => {
    const a = val('#k-asset'), d = val('#k-date'), v = parseNum(val('#k-amt')), y = String(S.settings.year);
    if (isNaN(v) || v <= 0) return toast('Vul een bedrag in');
    if (!d || d.slice(0, 4) !== y) return toast(`Kies een datum in ${y}`); if (d > iso(today())) return toast('Datum ligt in de toekomst');
    const sell = ui.koopSell === true;   // verkoop = negatieve aankoop: geld terug op de rekening, waarde belegging omlaag
    const data = { kind: 'koop', asset: a, src: val('#k-src'), date: d, amt: r2(Math.abs(v)) * (sell ? -1 : 1), note: val('#k-note').trim(), sell: sell || undefined };
    let mv = ui.koopId && S.moves.find(x => x.id === ui.koopId);
    if (mv) Object.assign(mv, data); else S.moves.push(mv = { id: uid(), ...data });
    const nt = val('#k-tx') || null;
    if (mv.kTx && mv.kTx !== nt) { const o = S.tx.find(x => x.id === mv.kTx); if (o && o.kLinked === mv.id) { delete o.kLinked; if (o.bud === '__kruis') delete o.bud; txMove(o); } }
    mv.kTx = nt;
    if (nt) { const t = S.tx.find(x => x.id === nt); if (t) { t.kLinked = mv.id; t.bud = '__kruis'; txMove(t); } }   // bijschrijving/afschrijving telt niet meer in budgetten
    ui.koopId = null;
    save(); closeSheet(); render(); toast(sell ? 'Verkoop opgeslagen' : 'Aankoop opgeslagen');
  },
  'edit-koop': el => sheetKoop(el.dataset.id),
  'koop-mode': el => { ui.koopSell = el.dataset.v === '1'; const keep = { a: val('#k-asset'), v: val('#k-amt'), d: val('#k-date'), n: val('#k-note') }; sheetKoop(ui.koopId, true);
    $('#k-asset').value = keep.a; $('#k-amt').value = keep.v; $('#k-date').value = keep.d; $('#k-note').value = keep.n; },
  'lq-vv': () => { const to = val('#lq-to'); if (to) lqApply(to, {}); },
  'lq-ovr': () => { const it = ui.lq.shift(); toast(T('Blijft op {}').replace('{}', it.name)); limitNext(); },   // overschrijding: gewoon op de eigen post laten
  'lq-skip': () => { ui.lq.shift(); limitNext(); },
  'sheet-ovr': () => sheetOvr(),
  'sheet-overig': () => sheetOverig(),
  'vv-pick': el => { const { kind, id, k, amt } = el.dataset, opts = [...S.dyme.filter(d => d.id !== id).map(d => [d.id, d.name]), ...vrijPots().filter(p => p.id !== id).map(p => ['pot:' + p.id, p.name])];
    pop(`<div class="pop-t">${T('{} naar een ander budget').replace('{}', eur2(+amt))}</div><p class="hint">${T('De laatste uitgaven worden zo gesplitst dat dit budget op de limiet uitkomt. In het andere budget staan ze bij Vervangposten.')}</p>
      <label class="fld"><span>${T('Naar budget')}</span><select id="vv-to">${opts.map(([v, n]) => `<option value="${v}">${esc(n)}</option>`).join('')}</select></label>
      <button class="btn primary" data-act="vv-do" data-kind="${kind}" data-id="${id}" data-k="${k}" data-amt="${amt}">${T('Vervangpost aanmaken')}</button>
      <button class="btn danger" data-act="vv-do" data-ovr="1" data-kind="${kind}" data-id="${id}" data-k="${k}" data-amt="${amt}">${T('Overschrijding registreren')}</button><button class="btn" data-act="pop-close">${T('Annuleer')}</button>`); },
  'vv-do': el => { const { kind, id, k, amt } = el.dataset, ovr = !!el.dataset.ovr, to = val('#vv-to'); if (ovr) { popClose(); return toast(T('Blijft op de eigen post')); } if (!to) return;
    const done = vvMove(kind, id, k === '' ? null : +k, +amt, to, ovr ? { ovr: 1 } : {}); popClose(); save(); render(); reopenDetail(); toast(T('{} verplaatst naar {}').replace('{}', eur2(done)).replace('{}', targetName(to))); },
  'ny-open': () => { const y = S.settings.year, d = S.nyDraft && S.nyDraft.y === y ? S.nyDraft : S.nyLast && S.nyLast.y === y ? S.nyLast : null; /* opnieuw openen: wat je eerder invulde */ ui.ny = d ? { ...d } : { base: 'act', pct: {}, add: [], akind: 'dyme', lim: 'same', limv: {} }; delete ui.ny.rows; sheetNewYear(1); },
  'pop-close': (el, e) => { if (!e || e.target === el) popClose(); },
  'ny-addpop': () => pop(`<div class="pop-t">${T('Budget toevoegen')}</div>
    <label class="fld"><span>${T('Naam')}</span><input id="ny-an"></label><label class="fld"><span>${T('Per jaar')}</span><input id="ny-aa" inputmode="decimal" placeholder="€ 0"></label>
    <div class="seg seg-sm"><button data-act="ny-akind" data-v="dyme" class="${ui.ny.akind === 'dyme' ? 'on' : ''}">${T('Maandbudget')}</button><button data-act="ny-akind" data-v="pot" class="${ui.ny.akind === 'pot' ? 'on' : ''}">${T('Jaarbudget')}</button></div>
    <button class="btn primary" data-act="ny-add">${T('Toevoegen')}</button>`),
  'ny-leave': () => pop(`<div class="pop-t">${T('Budgetten {} nog niet klaar').replace('{}', S.settings.year + 1)}</div><p class="hint">${T('Wil je later verder, of je keuzes verwijderen?')}</p>
    <button class="btn primary" data-act="ny-later">${T('Later doorgaan')}</button><button class="btn danger" data-act="ny-discard">${T('Verwijderen')}</button><button class="btn" data-act="pop-close">${T('Annuleer')}</button>`),
  'ny-later': () => { nyDraftSave(); popClose(); closeSheet(); render(); },
  'ny-discard': () => { delete S.nyDraft; ui.ny = null; save(); popClose(); closeSheet(); render(); },
  'ny-save2': () => pop(`<div class="pop-t">${T('Weet je het zeker?')}</div><p class="hint">${T('De bedragen en limieten worden in {} gezet. Dit kun je niet ongedaan maken.').replace('{}', S.settings.year + 1)}</p>
    <button class="btn primary" data-act="ny-save3">${T('Ja, opslaan')}</button><button class="btn" data-act="pop-close">${T('Annuleer')}</button>`),
  'ny-save3': () => { const ny = S.settings.year + 1; (S.nyDone = S.nyDone || {})[ny - 1] = true; popClose(); nyApply(); { const d = { ...ui.ny }; delete d.rows; S.nyLast = { ...d, y: ny - 1 }; } delete S.nyDraft; ui.ny = null; save(); closeSheet(); render(); toast(T('Budgetten {} staan klaar').replace('{}', ny)); },
  'ny-base': el => { ui.ny.base = el.dataset.v; sheetNewYear(1); },
  'ny-akind': el => { ui.ny.akind = el.dataset.v; $$('[data-act=ny-akind]').forEach(b => b.classList.toggle('on', b === el)); },
  'ny-pct': el => { const id = el.dataset.id; ui.ny.pct[id] = (ui.ny.pct[id] || 0) + (+el.dataset.d); const r = nyRows().find(x => x.id === id), row = $('#ny-' + id);
    if (r && row) { row.outerHTML = nyRowHtml(r); trDom($('#ny-list')); } const R = nyRows(), t = sum(R.map(nyNew)); $('#ny-tot').textContent = eur(t); $('#ny-diff').innerHTML = nyDiff(t, sum(R.filter(r => !r.isNew).map(nyBase)), S.settings.year); },
  'ny-add': () => { const n = val('#ny-an').trim(), a = parseNum(val('#ny-aa')); if (!n) return toast('Vul een naam in'); if (!(a > 0)) return toast('Vul een bedrag in');
    ui.ny.add.push({ id: 'n' + uid(), kind: ui.ny.akind, name: n, base: a, bud: a, grens: a, exp: a, isNew: true }); popClose(); sheetNewYear(1); },
  'ny-step': el => sheetNewYear(+el.dataset.s),
  'ny-limmode': () => { const st = ui.ny; nyLimRead(); st.limMode = st.limMode === 'eur' ? 'pct' : 'eur'; sheetNewYear(2); },
  'ny-limp': el => { const id = el.dataset.id, r = nyRows().find(x => x.id === id); if (!r) return; ui.ny.limp[id] = Math.max(0, nyLimP(r) + (+el.dataset.d)); const row = $('#nyl-' + id); if (row) { row.outerHTML = nyLimRow(r); trDom($('#nyl-list')); } },
  'ny-save': () => { nyLimRead();
    const ny = S.settings.year + 1;
    pop(`<div class="pop-t">${T('Budgetten {} overschrijven?').replace('{}', ny)}</div><p class="hint">${T('De budgetten van {} krijgen deze bedragen en limieten. Budgetten die hier niet staan blijven bestaan.').replace(/\{\}/g, ny)}</p>
      <button class="btn primary" data-act="ny-save2">${T('Overschrijven')}</button><button class="btn" data-act="pop-close">${T('Annuleer')}</button>`); },
  'year-step': el => { const ny = S.settings.year + (+el.dataset.d); if (ny < 2000 || ny > 2100) return; switchYear(ny); save(); render(); },
  'budget-detail': el => sheetBudgetDetail(el.dataset.kind, el.dataset.id, null),
  'edit-saldo': el => sheetSaldo(el.dataset.id),
  'del-saldo': el => { S.moves = S.moves.filter(m => m.id !== el.dataset.id); save(); render(); sheetSaldi(); toast('Verwijderd'); },
  'del-move': el => {
    const x = S.moves.find(m => m.id === el.dataset.id); if (!x) return;
    const p = S.pots.find(c => c.id === x.pot);
    openSheet('Mutatie', `<div class="card tight"><div class="kv"><span>${x.kind === 'opname' ? 'Opname' : x.kind === 'kas' ? 'Kasverschil' : x.kind === 'koop' ? (x.amt < 0 ? 'Verkocht: ' : 'Gekocht: ') + esc(S.assets.find(a => a.id === x.asset)?.name || '') : esc(p?.name || '')}</span><b>${eur2(x.amt)}</b></div><div class="kv"><span>Datum</span><b>${dLong(fromIso(x.date))}</b></div>${x.note ? `<div class="kv"><span>Notitie</span><b>${esc(x.note)}</b></div>` : ''}</div>
      <button class="btn danger" data-act="del-move-do" data-id="${x.id}">Verwijderen</button>`);
  },
  'del-move-do': el => { for (const t of S.tx) if (t.kLinked === el.dataset.id) { delete t.kLinked; if (t.bud === '__kruis') delete t.bud; txMove(t); }
    S.moves = S.moves.filter(m => m.id !== el.dataset.id); save(); render(); if (ui.detail && $('#sheet-root .sheet[data-kind="mv"]')) reopenDetail(); else closeSheet(); toast('Verwijderd'); },
  'chart-sel': el => { const k = +el.dataset.k; ui.sel = ui.sel === k ? null : k; render(); },
  budmode: el => { ui.budMode = el.dataset.mode; render(); },
  'chart-mode': el => switchChart(el.dataset.mode),
  'prog-opts': () => sheetProgOpts(),
  'per-opts': () => sheetPerOpts(),
  'sheet-me': () => { const st = S.settings;
    openSheet(T('Personalia'), `<div class="av-edit">${avatarHtml(PROF.name || st.userName, true)}<div><button class="btn small" data-act="av-pick">${T('Foto kiezen')}</button>${st.avatar ? `<button class="link" data-act="av-del">${T('Verwijderen')}</button>` : ''}</div><input type="file" id="av-file" accept="image/*" hidden></div>
      <label class="fld"><span>${T('Naam')}</span><input id="me-name" maxlength="30" value="${esc(PROF.name || st.userName || '')}"></label>
      <label class="fld"><span>${T('Betaalrekening')}</span><input id="me-bank" list="me-banks" maxlength="40" value="${esc(st.dailyBank || '')}" placeholder="${T('bijv. ING')}"><datalist id="me-banks">${((window.BANKS || {}).nl || []).map(b => `<option value="${esc(b)}">`).join('')}</datalist></label>
      <p class="hint">${T('De rekening waarvan je de transacties inleest.')}</p>
      <button class="btn primary" data-act="save-me">${T('Opslaan')}</button>`); },
  'save-me': () => { const n = val('#me-name').trim(); S.settings.userName = n; S.settings.dailyBank = val('#me-bank').trim(); const p = PROFILES.find(x => x.id === PROF.id); if (p) { p.name = n; PROF.name = n; saveProfiles(); } save(); closeSheet(); render(); toast('Opgeslagen'); },
  'dup-prev': () => { const y = S.settings.year, pv = (S.budgets || {})[y - 1]; if (!pv) return; const b = clone(pv);
    S.lines = b.lines || []; S.dyme = b.dyme || []; S.pots = (b.pots || []).length ? b.pots : S.pots; S.extraInc = []; S.extraUit = [];
    if (!S.pots.some(p => p.sys === 'kas')) S.pots.push({ ...KAS });
    save(); render(); toast(`${T('Budget van')} ${y - 1} ${T('overgenomen')}`); },
  'prof-new': () => { const id = uid(); PROFILES.push({ id, name: '', key: 'jaarbudget.p.' + id, wiz: true, from: PROF.id }); saveProfiles(); switchProfile(id); },
  'prof-open': el => { const p = PROFILES.find(x => x.id === el.dataset.id); if (!p) return; const cur = p.id === PROF.id;
    openSheet(p.name || (p.id === 'main' ? T('Hoofdprofiel') : T('Nieuw profiel')), `<label class="fld"><span>${T('Naam')}</span><input id="prof-name" maxlength="30" value="${esc(p.name || '')}" placeholder="${esc(p.id === 'main' ? T('Hoofdprofiel') : T('Nieuw profiel'))}"></label>
      <button class="btn${cur ? ' primary' : ''}" data-act="prof-save" data-id="${p.id}">${T('Naam opslaan')}</button>
      ${cur ? `<p class="hint">${T('Dit is het profiel dat nu open staat.')}</p>` : `<button class="btn primary" data-act="prof-switch" data-id="${p.id}">${T('Open dit profiel')}</button>`}
      ${p.id !== 'main' ? `<button class="btn" data-act="prof-wiz" data-id="${p.id}">${T('Setup wizard opnieuw doorlopen')}</button><button class="btn danger" data-act="prof-del" data-id="${p.id}">${T('Profiel verwijderen')}</button>` : `<p class="hint">${T('Het hoofdprofiel bevat je bestaande gegevens en kan niet worden verwijderd.')}</p>`}`); },
  'prof-save': el => { const p = PROFILES.find(x => x.id === el.dataset.id); if (!p) return; p.name = val('#prof-name').trim(); saveProfiles(); closeSheet(); render(); toast('Opgeslagen'); },
  'prof-switch': el => switchProfile(el.dataset.id),
  'prof-wiz': el => { const p = PROFILES.find(x => x.id === el.dataset.id); if (!p) return; p.wiz = true; saveProfiles(); try { localStorage.removeItem(p.key); } catch (e) {} switchProfile(p.id); },
  'prof-del': el => { const i = PROFILES.findIndex(x => x.id === el.dataset.id); if (i < 1) return; if (!confirm(T('Dit profiel en al zijn gegevens verwijderen?'))) return;
    const cur = PROFILES[i].id === PROF.id; try { localStorage.removeItem(PROFILES[i].key); } catch (e) {} PROFILES.splice(i, 1); saveProfiles();
    if (cur) return switchProfile('main'); closeSheet(); render(); },
  'acc-tx': el => { ui.atx = null; sheetAccTx(el.dataset.acc); },
  'atx-f': el => { ui.atx.f = el.dataset.v; sheetAccTx(ui.atx.acc); },
  'atx-sort': () => { const o = ['new', 'old', 'amt']; ui.atx.so = o[(o.indexOf(ui.atx.so) + 1) % 3]; sheetAccTx(ui.atx.acc); },
  'uit-breakdown': () => sheetUitBreakdown(),
  'grow-pct': () => { ui.growPct = !ui.growPct; render(); },
  'prog-mode': el => { ui.progMode = el.dataset.mode; render(); },
  'sheet-pots': () => sheetPots(),
  'pot-saldo': el => { const p = S.savPots.find(x => x.id === el.dataset.id); if (!p) return; const m = model();
    const has = r2(p.acc ? extPotAmt(m, p) : ((potsNow(m).find(x => x.id === p.id) || {}).amt || 0));
    const tot = p.acc ? ((m.assets.find(a => a.id === p.acc) || {}).now || 0) : m.savingsNow;
    const goals = sum(S.savPots.filter(q => !q.sys && (q.acc || '') === (p.acc || '')).map(q => q.acc ? extPotAmt(m, q) : ((potsNow(m).find(x => x.id === q.id) || {}).amt || 0)));
    const free = r2(tot - goals);
    openSheet(T('Saldo spaardoel wijzigen'), `<div class="card tight"><div class="kv"><span translate="no">${esc(p.name)} ${T('nu')}</span><b>${eur2(has)}</b></div>
      <div class="kv"><span>${T('Vrije ruimte')} <span translate="no">${esc(p.acc ? accLabel(p.acc) : mainAcc())}</span> ${T('nu')}</span><b>${eur2(free)}</b></div></div>
      <label class="fld"><span>${T('Nieuw saldo')} <span translate="no">${esc(p.name)}</span></span><input id="ps-new" inputmode="decimal" value="${String(has).replace('.', DEC)}" data-has="${has}" data-free="${free}"></label>
      <div class="card tight"><div class="kv total"><span>${T('Nieuwe vrije ruimte')}</span><b id="ps-free">${eur2(free)}</b></div></div>
      <p class="hint">${T('Het geld blijft op je rekening; alleen de verdeling tussen spaardoel en vrije ruimte verandert. Je saldo blijft gelijk.')}</p>
      <button class="btn primary" data-act="pot-saldo-save" data-id="${p.id}">${T('Opslaan')}</button>`, { kind: 'potsaldo' }); },
  'pot-saldo-save': el => { const p = S.savPots.find(x => x.id === el.dataset.id), i = $('#ps-new'); if (!p || !i) return;
    const nv = parseNum(i.value); if (!(nv >= 0)) return toast('Vul een bedrag in');
    const d = r2((+i.dataset.has || 0) - nv); if (Math.abs(d) < 0.005) return closeSheet();
    if (-d > (+i.dataset.free || 0) + 0.005) return toast(T('Zo veel vrije ruimte is er niet'));
    S.moves.push({ id: uid(), kind: 'herv', sp: p.id, date: iso(today()), amt: d, note: '', ...(p.acc ? { acc: p.acc } : {}) });
    save(); render(); sheetSavPot(p.id); toast('Saldo aangepast'); },
  'sp-calc': () => { const by = val('#sp-by'); mpOpen(by ? +by.slice(0, 4) : +($('#sp-calc') || { dataset: {} }).dataset.y || S.settings.year); },
  'mp-year': el => mpOpen(+el.dataset.y),
  'mp-close': (el, e) => { if (!e || e.target === el) mpClose(); },
  'mp-pick': el => { $('#sp-by').value = el.dataset.v; mpClose(); spCalc(); },
  'mp-clear': () => { $('#sp-by').value = ''; mpClose(); const c = $('#sp-calc'), mh = $('#sp-mnd-h'); if (c && mh) mh.textContent = T('Komt als storting in je maandplan, vanaf') + ' ' + MONF[+c.dataset.k0] + ' ' + c.dataset.y + '.'; },
  'herv-new': el => { const p = S.savPots.find(x => x.id === el.dataset.id); if (!p) return; const m = model();
    const has = p.acc ? extPotAmt(m, p) : ((potsNow(m).find(x => x.id === p.id) || {}).amt || 0);
    openSheet(T('Geld uit spaardoel halen'), `<p class="hint">${T('Het geld blijft op je rekening en gaat naar vrij spaargeld. Je saldo blijft gelijk; pas als je het uitgeeft gaat het eraf.')}</p>
      <div class="card tight"><div class="kv"><span translate="no">${esc(p.name)}</span><b>${eur2(has)}</b></div></div>
      <label class="fld"><span>${T('Bedrag')}</span><input id="hv-amt" inputmode="decimal" value="${String(r2(Math.max(0, has))).replace('.', DEC)}"></label>
      <label class="fld"><span>${T('Datum')}</span><input id="hv-date" type="date" value="${iso(today())}"></label>
      <label class="fld"><span>${T('Notitie')}</span><input id="hv-note" maxlength="60"></label>
      <button class="btn primary" data-act="herv-save" data-id="${p.id}" data-max="${r2(Math.max(0, has))}">${T('Verplaatsen')}</button>`); },
  'herv-save': el => { const p = S.savPots.find(x => x.id === el.dataset.id); if (!p) return; let a = parseNum(val('#hv-amt')); const mx = +el.dataset.max || 0;
    if (!(a > 0)) return toast('Vul een bedrag in'); if (a > mx + 0.005) { a = mx; toast(T('Meer dan er in zit; aangepast naar {}').replace('{}', eur2(mx))); }
    S.moves.push({ id: uid(), kind: 'herv', sp: p.id, date: val('#hv-date') || iso(today()), amt: r2(a), note: val('#hv-note').trim(), ...(p.acc ? { acc: p.acc } : {}) });
    save(); closeSheet(); render(); toast('Verplaatst naar vrij spaargeld'); },
  'edit-savpot': el => { ui.savBack = el.dataset.back || ''; ui.potAcc = el.dataset.acc || ''; sheetSavPot(el.dataset.id); },
  'save-savpot': el => {
    const name = val('#sp-name').trim(); if (!name) return toast('Vul een naam in');
    const data = { name, acc: $('#sp-acc') ? val('#sp-acc') : '', line: $('#sp-line') ? val('#sp-line') || null : (S.savPots.find(x => x.id === el.dataset.id) || {}).line || null, post: $('#sp-post') ? val('#sp-post') || null : (S.savPots.find(x => x.id === el.dataset.id) || {}).post || null, doel: Math.max(0, parseNum(val('#sp-doel')) || 0), lineName: null, postName: null };
    const ln = data.line && S.lines.find(l => l.id === data.line); if (ln && lineAcc(ln) !== data.acc) ln.acc = data.acc;
    for (const o of S.savPots) if (o.id !== el.dataset.id) { if (data.line && o.line === data.line) o.line = null; if (data.post && o.post === data.post) o.post = null; }
    let p = S.savPots.find(x => x.id === el.dataset.id);
    if (p) Object.assign(p, data); else S.savPots.push(p = { id: uid(), ...data });
    // startsaldo voor dit jaar (leeg = automatisch de eindstand van vorig jaar)
    const y = +S.settings.year, by = $('#sp-by') ? val('#sp-by') : '';
    if (by) p.by = by; else delete p.by;
    // maandelijks overmaken: storting in het maandplan (nieuw of de gekoppelde), vanaf de huidige maand
    const mi = $('#sp-mnd'); if (mi) { const v = r2(Math.max(0, parseNum(mi.value) || 0)), was = +mi.dataset.was || 0;
      if (Math.abs(v - was) > 0.004) { const m = model(), k0 = Math.max(0, Math.min(11, m.cur < 0 ? 0 : m.cur));
        let ln = p.line && S.lines.find(l => l.id === p.line);
        if (!ln && v > 0) { ln = { id: uid(), type: 'sparen', name, m: Array(12).fill(0), acc: data.acc }; S.lines.push(ln); p.line = data.line = ln.id; }
        if (ln) { ln.m = ln.m || Array(12).fill(0); for (let k = k0; k < 12; k++) ln.m[k] = v; } } }
    // doeldatum: alleen storten tot en met die maand
    { const ln = p.line && S.lines.find(l => l.id === p.line); if (ln && p.by && +p.by.slice(0, 4) === y) { const m = model(), k0 = Math.max(0, Math.min(11, m.cur < 0 ? 0 : m.cur)), kb = +p.by.slice(5) - 1;
      for (let k = Math.max(k0, kb + 1); k < 12; k++) ln.m[k] = 0; } }
    // zelfde naam overal: storting (ook in andere jaren) en spaarpost
    const rn = (arr, id) => { const o = (arr || []).find(x => x.id === id); if (!o || o.name === name) return; const old = o.name;
      for (const b of Object.values(S.budgets || {})) for (const x of [...(b.lines || []), ...(b.pots || [])]) if (x.name === old) x.name = name;
      for (const x of [...S.lines, ...S.pots]) if (x.name === old && (x.id === id || x.type === 'sparen' || x.acct === 'spaar')) x.name = name; };
    if (data.line) rn(S.lines, data.line);
    if (data.post) rn(S.pots, data.post);
    save(); render(); ui.savBack === 'asset' ? sheetAsset(ui.potAcc) : ui.savBack === 'acc' ? sheetAccounts() : ui.savBack === 'none' ? closeSheet() : sheetPots(); toast('Opgeslagen');
  },
  'del-savpot': el => { if (el.dataset.back) ui.savBack = el.dataset.back; S.savPots = S.savPots.filter(p => p.id !== el.dataset.id); save(); render(); ui.savBack === 'asset' ? sheetAsset(ui.potAcc) : ui.savBack === 'acc' ? sheetAccounts() : ui.savBack === 'none' ? closeSheet() : sheetPots(); toast('Verwijderd'); },
  'pot-up': el => { const i = S.savPots.findIndex(p => p.id === el.dataset.id); if (i > 0) { [S.savPots[i - 1], S.savPots[i]] = [S.savPots[i], S.savPots[i - 1]]; save(); render(); sheetPots(); } },
  'pot-down': el => { const i = S.savPots.findIndex(p => p.id === el.dataset.id); if (i >= 0 && i < S.savPots.length - 1) { [S.savPots[i + 1], S.savPots[i]] = [S.savPots[i], S.savPots[i + 1]]; save(); render(); sheetPots(); } },
  'bar-scale': el => {   // balken en ticks schuiven zichtbaar naar hun nieuwe lengte
    const sel = '.bar .fill, .bar .tick', key = x => x.classList.contains('fill') ? 'width' : 'left', was = el.classList.contains('on');
    const old = new Map($$('.bl[data-id]').map(b => [b.dataset.id, $$(sel, b).map(x => x.style[key(x)])]));
    S.settings.barScale = !S.settings.barScale; save(); render();
    const nb = $('.scale-btn'); if (nb) { nb.classList.toggle('on', was); void nb.offsetWidth; nb.classList.toggle('on', !was); }
    const todo = [];
    for (const b of $$('.bl[data-id]')) { const o = old.get(b.dataset.id); if (!o) continue;
      $$(sel, b).forEach((x, i) => { if (o[i] == null) return; const k = key(x), nv = x.style[k]; x.style.transition = 'none'; x.style[k] = o[i]; todo.push([x, k, nv]); }); }
    void document.body.offsetWidth;
    for (const [x, k, nv] of todo) { x.style.transition = `${k} .5s cubic-bezier(.2,.8,.2,1)`; x.style[k] = nv; }
  },
  'sheet-sort': () => openSheet('Sorteren', `<div class="card tight">${SORT_OPTS.map(([k, n]) =>
    `<button class="list-btn plain lang-opt" data-act="sort" data-s="${k}"><span>${n}</span><span class="r">${(S.settings.sort || 'groot') === k ? '✓' : ''}</span></button>`).join('')}</div>`),
  theme: el => { S.settings.theme = el.dataset.v; applyTheme(); save(); render(); $$('.sheet [data-act=theme] .tick').forEach(x => { x.textContent = x.closest('[data-act]').dataset.v === el.dataset.v ? '✓' : ''; }); },
  'sheet-lang': () => openSheet('Taal kiezen', `<div class="card tight">${[['nl', 'Nederlands'], ['en', 'English']].map(([l, n]) =>
    `<button class="list-btn plain lang-opt" data-act="lang" data-l="${l}"><span translate="no">${n}</span><span class="r">${(S.settings.lang || 'nl') === l ? '✓' : ''}</span></button>`).join('')}</div>`),
  lang: el => { closeSheet(); S.settings.lang = el.dataset.l; setLangFormats(S.settings.lang); document.documentElement.lang = S.settings.lang; save(); render(); },
  sort: el => { closeSheet(); S.settings.sort = el.dataset.s; save(); render(); },
  'plan-month': el => { ui.planMonth = +el.dataset.k; render(); },
  'edit-line': el => sheetLine(el.dataset.id),
  'range-apply': el => {
    const g = el.dataset.grid, v = parseNum(val('#rt-amt-' + g)); if (isNaN(v)) return toast('Vul een bedrag in');
    let a = +val('#rt-from-' + g), b = +val('#rt-to-' + g); if (a > b) [a, b] = [b, a];
    $$(`[data-grid="${g}"]`).forEach(i => { const k = +i.dataset.k; if (k >= a && k <= b) { i.value = numIn(Math.abs(v)); i.classList.add('flash'); setTimeout(() => i.classList.remove('flash'), 600); } });
    updateGridTotal(g); toast(`${MON[a]} t/m ${MON[b]} aangepast — vergeet niet op te slaan`);
  },
  'grid-fill': el => { const g = $$(`[data-grid="${el.dataset.grid}"]`); g.forEach(i => { i.value = g[0].value; }); updateGridTotal(el.dataset.grid); },
  'save-line': el => {
    const name = val('#l-name').trim() || lineNameAuto(); if (!name) return toast('Vul een naam in');
    const l = S.lines.find(x => x.id === el.dataset.id), type = val('#l-type'), rest = val('#l-rest') === '1' && type === 'sparen';
    const data = { name, type, rest, m: $('[data-grid="m"]') ? gridVals('m') : (l ? l.m : z12()), ...(type === 'overboeking' && $('#l-inv') ? { inv: val('#l-inv') === '1' } : {}) };
    if (rest) S.lines.forEach(x => { if (x !== l) x.rest = false; });
    if ($('#l-cat')) {
      let c = val('#l-cat'); if (c === '__new') { c = val('#l-catnew').trim(); if (!c) return toast(T('Vul een naam in voor de groep')); const L = catsFor(type); if (!L.includes(c)) L.push(c); }
      data.cat = c || null;
    }
    const linkable = type === 'sparen' || (type === 'overboeking' && data.inv);
    if (linkable && $('#l-acc') && !$('#l-acc-w').hidden) data.acc = val('#l-acc');
    const potSel = type === 'sparen' && $('#l-pot') ? val('#l-pot') : '';
    const potX = potSel && potSel !== 'new' ? S.savPots.find(p => p.id === potSel) : null;
    if (potX) data.name = potX.name;   // post heet zoals de spaarpot
    else if (type === 'overboeking' && data.inv && data.acc) { const A = S.assets.find(a => a.id === data.acc); if (A) data.name = A.name; }   // en een beleggingspost zoals de belegging
    let ln = l; if (l) Object.assign(l, data); else S.lines.push(ln = { id: uid(), ...data });
    if (data.acc != null) for (const a of S.assets) if (a.line === ln.id && a.id !== data.acc) a.line = 'none';   // oude koppeling vanuit de rekening opruimen
    if (linkable) { ensureSavPots();
      for (const p of S.savPots) if (!p.sys && p.line === ln.id && p.id !== potSel) p.line = null;
      if (potX) { potX.line = ln.id; potX.lineName = ln.name; }
      else if (potSel === 'new') S.savPots.push({ id: uid(), name: ln.name, line: ln.id, post: null, acc: data.acc || '', lineName: ln.name }); }
    save(); closeSheet(); render(); toast('Opgeslagen');
  },
  'del-line': el => { const id = el.dataset.id; S.lines = S.lines.filter(l => l.id !== id); afterDelete(requeueTarget('line:' + id)); },
  'edit-dyme': el => sheetDyme(el.dataset.id),
  'bud-conv': el => { const k = budConvert(el.dataset.id); if (!k) return; save(); render(); closeSheet(); toast(k === 'pot' ? T('Nu een jaarbudget') : T('Nu een maandbudget')); },
  'edit-extra': el => sheetExtra(el.dataset.id, el.dataset.kind),
  'save-extra': el => {
    const uit = el.dataset.kind === 'uit', L = uit ? S.extraUit : S.extraInc;
    const name = val('#e-name').trim() || (uit ? 'Overige uitgaven' : 'Overige inkomsten'), amt = parseNum(val('#e-amt')), k = +val('#e-k');
    if (isNaN(amt)) return toast('Vul een bedrag in');
    const e = L.find(x => x.id === el.dataset.id);
    if (e) Object.assign(e, { name, amt: r2(Math.abs(amt)), k }); else L.push({ id: uid(), name, amt: r2(Math.abs(amt)), k });
    ui.planMonth = k; save(); closeSheet(); render(); toast('Opgeslagen');
  },
  'del-extra': el => { if (el.dataset.kind === 'uit') S.extraUit = S.extraUit.filter(x => x.id !== el.dataset.id); else S.extraInc = S.extraInc.filter(x => x.id !== el.dataset.id); save(); closeSheet(); render(); },
  'uit-toggle': () => { ui.uitOpen = !ui.uitOpen; render(); },
  'dyme-spread': () => {
    const d = parseNum(val('#d-doel-j')), g = parseNum(val('#d-grens-j'));
    if (!isNaN(d)) $$('[data-grid="doel"]').forEach(i => { i.value = numIn(d / 12); });
    if (!isNaN(g)) $$('[data-grid="grens"]').forEach(i => { i.value = numIn(g / 12); });
    updateGridTotal('doel'); updateGridTotal('grens');
  },
  'save-dyme': el => {
    const name = val('#d-name').trim(); if (!name) return toast('Vul een naam in');
    const doel = gridVals('doel'), grens = gridVals('grens').map((g, k) => Math.max(g, doel[k]));
    const d = S.dyme.find(x => x.id === el.dataset.id);
    if (d) Object.assign(d, { name, doel, grens }); else S.dyme.push({ id: uid(), name, doel, grens, cats: [] });
    save(); closeSheet(); render(); toast('Opgeslagen');
  },
  'del-dyme': el => delAsk('dyme', el.dataset.id),
  'del-do': el => { const { kind, id } = el.dataset; popClose();
    if (kind === 'dyme') { S.dyme = S.dyme.filter(d => d.id !== id); afterDelete(requeueTarget(id)); }
    else { if (S.moves.some(m => m.pot === id && !m.txId && (m.ky != null ? m.ky : +String(bY(m.date))) === S.settings.year)) return toast('Er staan nog mutaties op deze post'); S.pots = S.pots.filter(p => p.id !== id); afterDelete(requeueTarget('pot:' + id)); } },
  'edit-pot': el => sheetPot(el.dataset.id),
  'sheet-newbud': () => openSheet(T('Nieuwe tracker of budget aanmaken'), `<div class="card tight">
    <button class="list-btn" data-act="edit-pot" data-id=""><span>${T('Jaarbudget')}<small class="paid">${T('één bedrag voor het hele jaar, met doel en limiet')}</small></span><span class="r"></span></button>
    <button class="list-btn" data-act="edit-dyme" data-id=""><span>${T('Maandbudget')}<small class="paid">${T('een bedrag per maand, met doel en limiet')}</small></span><span class="r"></span></button>
    <button class="list-btn" data-act="sheet-tracker"><span>${T('Tracker')}<small class="paid">${T('alleen bijhouden wat je uitgeeft, zonder doel of limiet')}</small></span><span class="r"></span></button></div>`, { kind: 'newbud' }),
  'sheet-tracker': () => openSheet(T('Nieuwe tracker'), `<label class="fld"><span>Naam</span><input id="tr-name" maxlength="40" placeholder="${T('bijv. Investeringen')}"></label>
    <label class="fld"><span>Betaald van</span><select id="tr-acct"><option value="spaar">Spaarrekening</option><option value="lopend">Lopende rekening</option></select></label>
    <p class="hint">${T('Een tracker telt alleen wat je erop boekt. Er staat geen bedrag in je planning of prognose.')}</p>
    <button class="btn primary" data-act="save-tracker">Opslaan</button>`, { kind: 'tracker' }),
  'save-tracker': () => { const name = val('#tr-name').trim(); if (!name) return toast('Vul een naam in');
    S.pots.splice(S.pots.length - 1, 0, { id: uid(), name, doel: 0, grens: 0, acct: val('#tr-acct'), vrij: false, track: true });
    save(); closeSheet(); render(); toast('Opgeslagen'); },
  'save-pot': el => {
    const name = val('#p-name').trim(); if (!name) return toast('Vul een naam in');
    const d = parseNum(val('#p-doel')), g = parseNum(val('#p-grens')), doel = isNaN(d) ? 0 : Math.abs(d);
    const data = { name, doel, grens: isNaN(g) ? doel : Math.max(doel, Math.abs(g)), acct: $('#p-acct') ? val('#p-acct') : 'lopend', vrij: $('#p-vrij') ? val('#p-vrij') === '1' : (S.pots.find(x => x.id === el.dataset.id) || { vrij: true }).vrij !== false };   // bestaande soort blijft
    const p = S.pots.find(x => x.id === el.dataset.id);
    if (p) Object.assign(p, data); else S.pots.splice(S.pots.length - 1, 0, { id: uid(), ...data });
    save(); closeSheet(); render(); toast('Opgeslagen');
  },
  'del-pot': el => delAsk('pot', el.dataset.id),
  'sheet-catmap': () => sheetCatmap(),
  'save-catmap': () => { $$('[data-map]').forEach(s => { if (s.value) S.catMap[s.dataset.map] = s.value; else delete S.catMap[s.dataset.map]; }); save(); closeSheet(); render(); toast('Koppelingen opgeslagen'); },
  'pick-dyme': () => $('#file-dyme').click(),
  'sheet-bank': () => sheetBank(true),
  'sheet-payacc': () => sheetPayAcc(),
  'sh-mode': el => { const p = el.dataset.p, i = $(`#${p}-sh-v`), m0 = el.dataset.mode, v = parseNum(i.value) || 0, m1 = m0 === 'n' ? 'p' : 'n';
    i.value = String(m1 === 'p' ? r2(100 / Math.max(1, v || 2)) : Math.max(1, Math.round(100 / Math.max(1, v || 50)))).replace('.', DEC);
    el.dataset.mode = m1; el.classList.toggle('pct', m1 === 'p'); el.innerHTML = m1 === 'p' ? '%' : PERSON_SVG; $(`#${p}-sh-l`).textContent = m1 === 'p' ? T('Jouw deel (%)') : T('Aantal personen');
    if (p === 'main' || p === 'pay') { S.settings[p === 'main' ? 'accShare' : 'payShare'] = shareRead(p); save(); render(); } },
  'smart-info': () => openSheet(T('Slimme budgetten'), `<p class="intro">${T('Je geeft niet elke maand evenveel uit. De app kijkt in je vorige jaren in welke maanden je meer of minder uitgeeft, en verdeelt je jaarbudget daarnaar. Zo zie je per maand een aangeraden budget, en kom je aan het eind van het jaar goed uit.')}</p>
    <p class="intro">${T('In de grafiek op Overzicht staat je gemiddelde per maand als grijze lijn. Bij een jaarbudget zie je hoeveel je tot nu toe had mogen uitgeven.')}</p>
    ${smartOK(+S.settings.year) ? '' : `<p class="intro wrn">${T('Kan pas na 1 jaar aan gegevens (nu {} maanden)').replace('{}', smartMonths(+S.settings.year))}</p>`}`),
  'drift-ask': el => { const l = S.lines.find(x => x.id === el.dataset.id); if (!l) return; const from = +el.dataset.from, to = +el.dataset.to, k = +el.dataset.k;
    pop(`<b style="display:block;font-size:17px;margin-bottom:6px" translate="no">${esc(l.name)}</b><p style="margin:0 0 14px">${T('Bedrag aanpassen van {a} naar {b}?').replace('{a}', eur2(from)).replace('{b}', eur2(to))}</p>
      <p class="sub" style="margin:-6px 0 14px">${k >= 11 ? T('Geldt voor heel {}.').replace('{}', +S.settings.year + 1) : T('Geldt vanaf {} t/m december.').replace('{}', MONF[k + 1])}</p>
      <button class="btn primary" data-act="drift-do" data-id="${l.id}" data-to="${to}" data-k="${k}">${T('Aanpassen')}</button><button class="btn" data-act="drift-no" data-id="${l.id}" data-to="${to}">${T('Nee')}</button>`); },
  'drift-no': el => { (S.settings.driftNo = S.settings.driftNo || {})[el.dataset.id] = +el.dataset.to; save(); popClose(); render(); },
  'drift-do': el => { const l = S.lines.find(x => x.id === el.dataset.id); if (!l) return; const to = +el.dataset.to, k = +el.dataset.k; if (k >= 11) { const n = driftNextLine(l); if (n) n.m = n.m.map(() => to); } else for (let i = k + 1; i < 12; i++) l.m[i] = to; save(); popClose(); render(); toast(T('Aangepast')); },
  'pl-name': el => {   // afgekapte naam bij de vermogenscirkel: tik toont de hele naam in een wolkje
    document.querySelectorAll('.pl-tip').forEach(x => x.remove()); if (el.scrollWidth <= el.clientWidth + 1) return;
    const t = document.createElement('div'); t.className = 'pl-tip'; t.textContent = el.textContent; el.parentElement.appendChild(t);
    setTimeout(() => t.remove(), 2500); },
  'donut-flip': () => { ui.wealthNeg = !ui.wealthNeg; ui.wiggle = true; render(); setTimeout(() => { ui.wiggle = false; const w = $('.donut-wrap.wiggle'); if (w) w.classList.remove('wiggle'); }, 800); },
  'db-unit': el => { const t = el.dataset.t || 'db-years', i = $('#' + t); if (!i) return; const u = i.dataset.unit || 'j';
    pop(`<div class="lbl" style="margin-bottom:10px">${T('Looptijd in')}</div><button class="list-btn plain" data-act="db-unit-set" data-t="${t}" data-u="j"><span>${T('Jaren')}</span><span class="r">${u === 'j' ? '✓' : ''}</span></button><button class="list-btn plain" data-act="db-unit-set" data-t="${t}" data-u="m"><span>${T('Maanden')}</span><span class="r">${u === 'm' ? '✓' : ''}</span></button>`); },
  'db-unit-set': el => { const t = el.dataset.t || 'db-years', i = $('#' + t), u = el.dataset.u; popClose(); if (!i || i.dataset.unit === u) return; const v = parseNum(i.value) || 0;
    i.value = u === 'm' ? String(Math.round(v * 12)) : String(r2(v / 12)).replace('.', DEC); i.dataset.unit = u; $('#' + t + '-l').textContent = u === 'm' ? T('Looptijd (maanden)') : T('Looptijd (jaar)'); },
  'sheet-back': () => { const prev = (ui.sheetStack || []).pop(); if (!prev || !ACT[prev.act]) return closeSheet();
    const keep = ui.sheetStack; $('#sheet-root').innerHTML = ''; ui.sheetStack = keep; ui.backOpen = prev;
    ACT[prev.act]({ dataset: prev.ds, value: prev.ds.value }, null); ui.backOpen = null; },
  'tour-start': () => tourStart(),
  'tour-yes': () => { closeSheet(); tourStart(); },
  'tour-no': () => { S.settings.tourDone = true; save(); closeSheet(); },
  fold: el => { const f = el.parentElement, k = f.dataset.fold; f.classList.toggle('open'); (ui.fold = ui.fold || {})[k] = f.classList.contains('open'); },
  'dep-open': el => sheetDepInfo(el.dataset.id),
  'debt-view': el => { const id = el.dataset.id, cur = (ui.debtView || {})[id] || 'p';
    pop(`<div class="lbl" style="margin-bottom:10px">${T('Bedragen tonen')}</div><button class="list-btn plain" data-act="debt-view-set" data-id="${id}" data-v="t"><span>${T('Totaal')}</span><span class="r">${cur === 't' ? '✓' : ''}</span></button><button class="list-btn plain" data-act="debt-view-set" data-id="${id}" data-v="p"><span>${T('Per persoon')}</span><span class="r">${cur === 'p' ? '✓' : ''}</span></button>`); },
  'debt-view-set': el => { popClose(); ui.debtView = { ...(ui.debtView || {}), [el.dataset.id]: el.dataset.v }; sheetDebtInfo(el.dataset.id); },
  'dep-edit': el => sheetDep(el.dataset.id),
  'dep-save': el => { const id = el.dataset.id, n = v => { const x = parseNum(v); return isNaN(x) ? 0 : x; };   // parseNum snapt ook '€ 10.000'
    const amt = n(val('#dp-amt')); if (!(amt > 0)) return toast(T('Vul een bedrag in'));
    const unit = $('#dp-years').dataset.unit === 'm' ? 'm' : 'j', yv = n(val('#dp-years')), fs = val('#dp-freq'), fc = Math.round(n(val('#dp-fc')));
    if (fs === 'c' && !(fc > 0)) return toast(T('Vul in om de hoeveel maanden'));
    const d = { id: id || uid(), name: val('#dp-name').trim() || T('Deposito'), bank: val('#dp-bank'), amount: amt, rate: n(val('#dp-rate')), years: (unit === 'm' ? yv / 12 : yv) || 1, termUnit: unit, freq: fs === 'c' ? fc : +fs || 0, freqC: fs === 'c' || undefined, start: val('#dp-start') || iso(today()) };
    S.deposits = S.deposits || []; const i = S.deposits.findIndex(x => x.id === id); if (i >= 0) S.deposits[i] = d; else S.deposits.push(d);
    save(); render(); sheetDepInfo(d.id); },
  'dep-del': el => { S.deposits = (S.deposits || []).filter(x => x.id !== el.dataset.id); save(); closeSheet(); render(); },
  'sav-import': () => { if (S.pending && S.pending.items.length) return toast(T('Maak eerst de import van je betaalrekening af'));
    const q = S.savQueue || []; if (!q.length) return; S.savQueue = []; save();
    onBankRows([['Date', 'Name / Description', 'Account', 'Counterparty', 'Code', 'Debit/credit', 'Amount (EUR)', 'Transaction type', 'Notifications', 'SavAcc'], ...q]); },
  'bank-save': async () => { bankCfgSet({ url: val('#bk-url').trim(), token: val('#bk-tok').trim() }); BK.accounts = null; BK.edit = false;
    try { await bankApi('/ping'); toast(T('Verbinding werkt')); } catch (e) { toast(e.message); } sheetBank(true); },
  'bank-edit': () => { BK.edit = true; sheetBank(); },
  'bank-link': async el => { if (!bankCfg().url) return sheetBank(true); const [name, country] = el.dataset.bank.split('|');
    try { const r = await bankApi('/auth', { name, country, redirect: location.origin + location.pathname }); location.href = r.url; } catch (e) { toast(e.message); } },
  'bank-fetch': () => bankFetch(),
  'pick-budget': () => $('#file-budget').click(),
  'pick-backup': () => $('#file-backup').click(),
  'imp-next': () => sheetDymeCats(),
  'imp-do': () => { const nm = {}; $$('[data-map]').forEach(s => { if (s.value) nm[s.dataset.map] = s.value; }); doImport(nm); },
  'budget-do': () => {
    const { lines, dyme, pots, extra, ignore } = IMP.budget, yr = parseInt(val('#b-year'), 10);
    if (S.demo) { S = defaultState(); }
    if (yr > 2000 && yr < 2100 && yr !== S.settings.year) switchYear(yr);   // budget hoort bij het gekozen jaar
    // bestaande ids behouden (op naam, over alle jaren), zodat mutaties, transacties en Dyme-koppelingen blijven kloppen
    const byName = (arr, n) => arr.find(x => normName(x.name) === normName(n));
    const other = Object.values(S.budgets || {});
    for (const d of dyme) { const ex = byName([...S.dyme, ...other.flatMap(b => b.dyme || [])], d.name); if (ex) d.id = ex.id; }
    for (const l of lines) { const ex = [...S.lines, ...other.flatMap(b => b.lines || [])].find(x => x.type === l.type && normName(x.name) === normName(l.name)); if (ex) l.id = ex.id; }
    const keepPots = S.pots.filter(p => p.sys || S.moves.some(m => m.pot === p.id));
    for (const p of pots) { const ex = byName([...S.pots, ...other.flatMap(b => b.pots || [])], p.name); if (ex && !ex.sys) p.id = ex.id; }
    for (const p of keepPots) if (!pots.some(x => x.id === p.id)) pots.push(p);
    for (const p of [{ id: 'gez', name: 'Gezamenlijke rekening (extra)' }, { id: 'cap', name: 'Belegging/Capex' }]) if (!pots.some(x => x.id === p.id || normName(x.name) === normName(p.name))) pots.push({ ...p, doel: 0, grens: 0, acct: 'spaar', vrij: false });
    pots.sort((a, b) => (a.sys ? 1 : 0) - (b.sys ? 1 : 0) || (b.vrij - a.vrij));
    for (const sp of S.savPots || []) {
      if (sp.line) { const old = S.lines.find(l => l.id === sp.line), nw = old && lines.find(l => normName(l.name) === normName(old.name)); sp.line = nw ? nw.id : null; }
    }
    if (!(S.savPots || []).some(p => !p.sys)) S.savPotsInit = false;
    S.lines = lines; S.dyme = dyme; S.pots = pots; S.extraInc = extra || []; S.baseline = null;
    for (const d of dyme) for (const c of d.cats || []) S.catMap[c] = d.id;
    for (const c of ignore || []) S.catMap[c] = '__ignore';
    if (yr > 2000 && yr < 2100) S.settings.year = yr;
    IMP = null; migrateOverig(S); save(); closeSheet(); ui.tab = 'budget'; ui.budMode = 'jaar'; render(); toast('Budget ingelezen');
  },
  'budget-template': () => saveFile(EN() ? 'budget-template.csv' : 'jaarbudget-sjabloon.csv', templateCsv(), 'text/csv'),
  'budget-export': () => saveFile(`jaarbudget-${S.settings.year}.csv`, budgetCsv(exportBudgetRows()), 'text/csv'),
  backup: () => saveFile(`jaarbudget-backup-${iso(today())}.json`, JSON.stringify(S), 'application/json'),
  'info-prognose': () => sheetInfo(),
  demo: () => { if ((S.lines.length || S.dyme.length) && !S.demo) return confirmSheet('Demogegevens laden?', 'Je eigen gegevens worden vervangen. Maak eerst een back-up.', 'demo-do'); ACT['demo-do'](); },
  'demo-do': () => { demo(); save(); closeSheet(); ui.tab = 'dash'; render(); toast('Demo geladen'); },
  wipe: () => confirmSheet('Alles wissen?', S.demo ? 'De demogegevens worden verwijderd.' : 'Al je budgetten, transacties en mutaties worden van dit toestel verwijderd.', 'wipe-do'),
  'wipe-do': () => { S = defaultState(); save(); closeSheet(); ui.tab = 'dash'; render(); toast('Gewist'); },
  'clear-tx': () => confirmSheet('Transacties wissen?', 'Alle ingelezen transacties worden verwijderd. Budgetten, koppelingen en mutaties blijven.', 'clear-tx-do'),
  'clear-tx-do': () => { S.tx = []; S.txGone = []; S.moves = S.moves.filter(m => !m.txId); S.lastImport = null; save(); closeSheet(); render(); toast('Transacties gewist'); },
  rebase: () => confirmSheet('Prognose begin jaar vastzetten?', 'De lijn "prognose begin jaar" in de grafiek wordt vervangen door je huidige plan.', 'rebase-do'),
  'rebase-do': () => { S.baseline = null; model(); save(); closeSheet(); render(); toast('Vastgezet'); },
  'new-year': () => confirmSheet(`Boekjaar ${S.settings.year + 1} starten?`, S.settings.copyPrevBudget ? 'De prognose voor einde jaar wordt het voorlopige startsaldo; pas het aan zodra je het echte saldo weet. Je budget wordt overgenomen; lees daarna je nieuwe budget in of pas het aan.' : 'De prognose voor einde jaar wordt het voorlopige startsaldo; pas het aan zodra je het echte saldo weet. Het nieuwe jaar begint met een leeg budget; lees daarna je budget in.', 'new-year-do'),
  'new-year-do': () => { const m = model(), ny = S.settings.year + 1, had = !!S.yearSet[ny]; switchYear(ny);
    if (!had) S.settings.startSavings = r2(m.eind);
    for (const x of m.assets) if (x.a.start[ny] == null) x.a.start[ny] = r2(x.end); save(); closeSheet(); render(); toast(`Boekjaar ${S.settings.year}`); }
};
function updateGridTotal(g) { const t = $(`#grid-total-${g}`); if (t) t.textContent = eur(sum(gridVals(g))); const j = $(`#d-${g}-j`); if (j && (g === 'doel' || g === 'grens') && document.activeElement !== j) j.value = numIn(sum(gridVals(g))); }

// Staven in Overzicht schieten vanaf 0 omhoog (via attributen: werkt ook in Safari)
let barObs = null;
function animBars() {
  const go = () => {
    const rs = $$('svg.chart g rect').map(r => ({ r, y: +r.getAttribute('y'), h: +r.getAttribute('height'), d: +(r.parentNode.style.getPropertyValue('--d') || 0) * 45 }));
    if (!rs.length) return;
    for (const o of rs) { o.r.setAttribute('y', o.y + o.h); o.r.setAttribute('height', 0); }
    let t0 = performance.now(); const dur = 650, ease = t => { const c = 1.4; t -= 1; return 1 + (c + 1) * t * t * t + c * t * t; };
    const step = now => { let busy = false;
      for (const o of rs) { const t = Math.min(1, Math.max(0, (now - t0 - o.d) / dur)); if (t < 1) busy = true;
        const h = Math.max(0, o.h * ease(t)); o.r.setAttribute('y', o.y + o.h - h); o.r.setAttribute('height', h); }
      if (busy) requestAnimationFrame(step); };
    const svg = rs[0].r.closest('svg'); if (barObs) barObs.disconnect();
    const start = () => { t0 = performance.now(); requestAnimationFrame(step); };
    if (!('IntersectionObserver' in window)) return start();
    barObs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { barObs.disconnect(); barObs = null; start(); } }, { threshold: .35 });
    barObs.observe(svg);
  };
  const sp = $('#splash'); if (sp && !sp.classList.contains('out')) setTimeout(animBars, 200); else go();
}
// Tabbalk: het glas schuift mee als je met je vinger over de tabs glijdt; loslaten kiest de tab eronder
let TABDRAG = null;
(() => {
  const bar = () => $('#tabbar'), glass = () => $('#tab-glass');
  const idxAt = x => { const r = bar().getBoundingClientRect(), w = (r.width - 12) / 4; return { f: Math.max(0, Math.min(3, (x - r.left - 6 - w / 2) / w)), w }; };
  document.addEventListener('touchstart', e => { if (!e.target.closest('#tabbar')) return; TABDRAG = { x0: e.touches[0].clientX, moved: false }; }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!TABDRAG) return; const x = e.touches[0].clientX; if (!TABDRAG.moved && Math.abs(x - TABDRAG.x0) < 6) return;
    TABDRAG.moved = true; e.preventDefault(); const g = glass(); g.classList.add('drag'); g.style.transition = 'scale .2s ease'; g.style.setProperty('--gi', idxAt(x).f);
  }, { passive: false });
  document.addEventListener('touchend', e => {
    if (!TABDRAG) return; const d = TABDRAG; TABDRAG = null; const g = glass(); g.classList.remove('drag'); g.style.transition = '';
    if (!d.moved) return; const i = Math.round(idxAt(e.changedTouches[0].clientX).f), b = $$('#tabbar button')[i];
    g.style.setProperty('--gi', i); dragEnd = Date.now(); if (b && b.dataset.tab !== ui.tab) ACT.tab(b);
  });
})();
// Volgorde van maandbudgetten aanpassen: ingedrukt houden (± 0,4 s) en slepen
let DRAG = null, dragEnd = 0;
document.addEventListener('touchstart', e => {
  const row = e.target.closest('[data-reorder] > [data-id]'); if (!row || e.touches.length > 1) return;
  const y0 = e.touches[0].clientY, x0 = e.touches[0].clientX;
  DRAG = { row, list: row.parentElement, y0, x0, on: false, timer: setTimeout(() => {
    if (!DRAG) return; DRAG.on = true; DRAG.last = DRAG.y0; DRAG.off = 0;
    row.classList.add('dragging'); DRAG.list.classList.add('reordering'); try { navigator.vibrate && navigator.vibrate(10); } catch (er) {}
  }, 420) };
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!DRAG) return; const t = e.touches[0];
  if (!DRAG.on) { if (Math.abs(t.clientY - DRAG.y0) > 8 || Math.abs(t.clientX - DRAG.x0) > 8) { clearTimeout(DRAG.timer); DRAG = null; } return; }
  e.preventDefault();
  const { row, list } = DRAG; DRAG.off += t.clientY - DRAG.last; DRAG.last = t.clientY;
  const prev = row.previousElementSibling, next = row.nextElementSibling;
  if (next && DRAG.off > next.offsetHeight / 2) { const h = next.offsetHeight; list.insertBefore(next, row); DRAG.off -= h; }
  else if (prev && DRAG.off < -prev.offsetHeight / 2) { const h = prev.offsetHeight; list.insertBefore(row, prev); DRAG.off += h; }
  row.style.transform = `translateY(${DRAG.off}px) scale(1.02)`;
}, { passive: false });
const dragStop = () => {
  if (!DRAG) return; clearTimeout(DRAG.timer); const d = DRAG; DRAG = null; if (!d.on) return;
  dragEnd = Date.now(); d.row.classList.remove('dragging'); d.row.style.transform = ''; d.list.classList.remove('reordering');
  const ids = [...d.list.children].map(r => r.dataset.id), pos = id => ids.indexOf(id);
  // alleen de verschoven posten wisselen van plek; de rest van de lijst blijft staan
  const reord = arr => { const idx = arr.map((x, i) => ids.includes(x.id) ? i : -1).filter(i => i >= 0), sel = idx.map(i => arr[i]).sort((a, b) => pos(a.id) - pos(b.id)); idx.forEach((i, j) => { arr[i] = sel[j]; }); };
  if (d.list.dataset.reorder === 'budall') { S.settings.budOrder = ids; S.settings.sort = 'custom'; save(); render(); return; }
  const L = { dyme: S.dyme, lines: S.lines, pots: S.pots }[d.list.dataset.reorder]; if (L) { reord(L); save(); render(); }
};
document.addEventListener('touchend', dragStop); document.addEventListener('touchcancel', dragStop);
document.addEventListener('contextmenu', e => { if (e.target.closest('[data-reorder]')) e.preventDefault(); });
document.addEventListener('gesturestart', e => e.preventDefault());   // geen knijp-zoom
document.addEventListener('click', e => {
  if (Date.now() - dragEnd < 400) { e.preventDefault(); return; }   // na slepen geen klik
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const f = ACT[el.dataset.act]; if (f) { e.preventDefault(); ui.lastAct = { act: el.dataset.act, ds: { ...el.dataset } }; f(el, e); ui.lastAct = null; }
});
document.addEventListener('input', e => {
  if (e.target.id === 'a-bank') { const h = $('#a-bank-h'), v = e.target.value.trim(), m = bankMatch(v);   // laat zien of de bank via de bankserver te koppelen is
    if (h) h.innerHTML = !v ? '' : m ? `<span class="pos">✓ ${T('{} kun je koppelen: saldo en transacties komen automatisch binnen').replace('{}', esc(m[0]))}</span>` : T('Niet gevonden bij de bankkoppeling — je houdt het saldo dan zelf bij'); }
  const t = e.target;
  if (t.dataset.grid) updateGridTotal(t.dataset.grid);
  if (t.id === 'f-saldo' || t.id === 'f-sdate') updateSaldoPreview();
  if (t.id === 'dl-n' || t.id === 'dl-amt' || t.id === 'dl-me') deelPreview();
  if (t.id === 'ps-new') { const f = $('#ps-free'); if (f) { const v = r2((+t.dataset.free || 0) + (+t.dataset.has || 0) - (parseNum(t.value) || 0)); f.textContent = eur2(v); f.className = v < 0 ? 'neg' : ''; } }
  if (t.id === 'sp-doel' && $('#sp-by') && val('#sp-by')) spCalc();
});
document.addEventListener('change', e => {
  if (e.target.id === 'dl-me') deelPreview();
  const t = e.target;
  if (t.dataset.set) {
    const k = t.dataset.set; let v;
    if (k === 'invLine' || k === 'yearStart') v = t.value;
    if (k === 'yearStart') { S.settings.yearStart = v; fixAllKy(); if (syncBookYear(true)) { save(); render(); toast(T('Boekjaar {}').replace('{}', S.settings.year)); return; } }
    else if (YEAR_KEYS.includes(k)) { v = parseNum(t.value); if (isNaN(v)) v = 0; }
    else { v = parseInt(t.value, 10); if (isNaN(v)) return; if (k === 'payday') v = Math.min(28, Math.max(1, v)); }
    S.settings[k] = v; save(); render(); { const pd = $('#sheet-root .paydays'); if (pd) pd.innerHTML = paydaysHtml(periods(+S.settings.year)); } return;
  }
  if (t.id === 'av-file' && t.files && t.files[0]) {   // profielfoto: vierkant bijsnijden en verkleinen, blijft alleen op dit toestel (en in je back-up)
    const img = new Image(), url = URL.createObjectURL(t.files[0]);
    img.onload = () => { const z = 192, c = document.createElement('canvas'); c.width = c.height = z; const g = c.getContext('2d'), m = Math.min(img.width, img.height);
      g.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, z, z); URL.revokeObjectURL(url);
      S.settings.avatar = c.toDataURL('image/jpeg', 0.82); save(); render(); const pv = $('#av-prev'); if (pv) pv.outerHTML = avatarHtml('', true); };
    img.src = url; return;
  }
  if (t.id === 'f-sdate') { updateSaldoPreview(); return; }
  if (t.dataset.impmap) { IMP.map[t.dataset.impmap] = +t.value; sheetDymeMap(); return; }
  if (t.id === 'mt-sort' && ui.detail && ui.detail.kind === 'month') { ui.mtSort = t.value; sheetMonthTx(ui.detail.k); return; }
  if (t.id === 'copy-prev') { S.settings.copyPrevBudget = t.checked; save(); render(); return; }
  if (t.id === 'learn-season') { S.settings.learnSeason = t.checked; save(); render(); return; }
  if (t.id === 'k-tx' && t.value) { const o = t.selectedOptions[0]; $('#k-amt').value = String(o.dataset.amt).replace('.', DEC); $('#k-date').value = o.dataset.date; return; }
  if (t.classList && t.classList.contains('per-acc')) { const L = $$('.per-acc').filter(x => x.checked).map(x => x.value); S.settings.perAcc = L.length ? L : ['']; save(); render(); if (!L.length) sheetPerOpts(); return; }
  if (t.classList && t.classList.contains('prog-acc')) { const L = $$('.prog-acc').filter(x => x.checked).map(x => x.value); S.settings.progAcc = L.length ? L : ['']; save(); render(); if (!L.length) sheetProgOpts(); return; }
  if (t.id === 'a-auto') { const f = $('#a-start'), auto = t.dataset.inv ? !t.checked : t.checked; f.disabled = auto; if (auto) f.value = numIn(+t.dataset.prev); return; }
  if (t.classList && t.classList.contains('bank-opt')) { const o = S.settings.bankOpt = S.settings.bankOpt || {}; o[t.dataset.k] = { ...bankOpt(t.dataset.k), [t.dataset.o]: t.checked }; save(); return; }
  if (t.id === 'auto-start') { S.settings.startAuto = !t.checked; save(); render(); sheetAccounts(); return; }
  if (t.dataset.sptg != null && SPED) { SPED.rows[+t.dataset.sptg].target = t.value; return showSplit(); }
  if (t.dataset.spamt != null && SPED) { const v = parseNum(t.value); SPED.rows[+t.dataset.spamt].amt = isNaN(v) ? 0 : r2(Math.abs(v)); return showSplit(); }
  if (t.id === 'sp-learn' && SPED) { SPED.learn = t.checked; return; }
  if (t.dataset.perk) { ui.perK = +t.value; render(); return; }
  if (t.id === 'f-acc') { sheetSaldo(null, t.value || null); return; }
  if (t.id === 'dp-freq') { const w = $('#dp-fc-w'); if (w) w.hidden = t.value !== 'c'; return; }
  if (t.id === 'dx-src') { const w = $('#dx-tx-w'); if (w) w.hidden = t.value !== 'tx'; }
  if (t.id === 'dx-tx' && t.value) { const x = S.tx.find(z => z.id === t.value); if (x) { $('#dx-amt').value = String(x.amt).replace('.', DEC); $('#dx-date').value = x.date; } }
  if (t.id === 'db-exp') { const w = $('#db-bud-w'); if (w) w.hidden = !t.checked || val('#db-kind') !== 'hypotheek'; }
  if (t.id === 'db-af') { const v = t.value === 'vast' && val('#db-kind') !== 'hypotheek'; const f = $('#db-fix-w'), y = $('#db-years-w'); if (f) f.hidden = !v; if (y) y.hidden = v; }
  if (t.id === 'db-kind') { const h = t.value === 'hypotheek'; document.querySelectorAll('.db-h').forEach(e => e.hidden = !h); document.querySelectorAll('.db-l').forEach(e => e.hidden = h); { const w = $('#db-bud-w'); if (w) w.hidden = !h || !$('#db-exp').checked; }
    $('#db-amt-l').textContent = T(h ? 'Schuld bij ingang' : 'Bedrag'); $('#db-exp-l').textContent = T(t.value === 'uitlening' ? 'Terugbetaling als inkomen in het maandoverzicht' : 'Maandlast als uitgave in het maandoverzicht'); }
  if (t.id === 'acc-main' && t.value) { if (swapMain(t.value)) { save(); render(); sheetAccounts(); toast(T('Hoofdrekening is nu {}').replace('{}', mainAcc())); } return; }
  if (t.dataset && t.dataset.sh) { const p = t.dataset.sh, w = $(`#${p}-sh-w`); if (t.type === 'checkbox' && w) w.hidden = !t.checked; if (p === 'dbt' && t.type === 'checkbox') $$('.tot-sfx').forEach(x => { x.hidden = !t.checked; });
    if (p === 'main' || p === 'pay') { S.settings[p === 'main' ? 'accShare' : 'payShare'] = shareRead(p); save(); render(); } }
  if (t.id === 'smart-bud') { S.settings.smartBud = t.checked; save(); render(); }
  if (t.id === 'pay-nick') { S.settings.dailyNick = t.value.trim(); save(); render(); }
  if (t.classList && t.classList.contains('bk-pick')) { (S.settings.bankUid = S.settings.bankUid || {})[t.dataset.key] = t.value; save(); toast(T('Opgeslagen')); }
  if (t.id === 'acc-name') { S.settings.accName = t.value.trim() || 'Trade Republic'; save(); render(); }
  if (t.id === 'l-type') { const w = $('#l-inv-w'); if (w) w.hidden = t.value !== 'overboeking'; lineAccRefresh(); { const sl = $('#l-cat'); if (sl) { sl.innerHTML = catOpts(t.value, ''); const nw = $('#l-catnew-w'); if (nw) nw.hidden = true; } } }
  if (t.id === 'l-cat') { const w = $('#l-catnew-w'); if (w) { w.hidden = t.value !== '__new'; if (t.value === '__new') $('#l-catnew').focus(); } }
  if (t.id === 'l-inv') lineAccRefresh();
  if (t.id === 'l-acc') { const p = $('#l-pot'); if (p) p.innerHTML = potOpts(t.value, '', val('#l-rest') === '1'); lineNameHint(); }
  if (t.id === 'l-pot') lineNameHint();
  if (t.id === 'f-tg' || t.id === 'f-macc') { if (t.id === 'f-macc') mutRefresh(); else { const h = $('#pot-hint'); if (h) h.textContent = mutHint(); } if (t.value.startsWith('pot:')) movePot = t.value.slice(4); return; }
  if (t.dataset.btx) { bankSetTarget(t.dataset.btx, t.value); return; }
  if (t.dataset.bk) { const x = BIMP.items.find(y => y.id === t.dataset.bk); if (x) { x.k = +t.value; x.kSet = true; } return; }
  if (t.dataset.bfrom && BPRE) { if (t.value) BPRE.from = t.value; const b = $('#bank-from-btn'); if (b) b.textContent = T(`${bankCount()} transacties bekijken`); return; }
  if (t.dataset.simpick) { BIMP.sim.pick[t.dataset.simpick] = t.checked; const n = Object.values(BIMP.sim.pick).filter(Boolean).length, b = $('[data-act=bank-sim-do]'); if (b) b.textContent = T(n ? `Ook doorsturen (${n})` : 'Verder'); return; }
  if (t.dataset.impsign) { IMP.sign = t.value; sheetDymeMap(); return; }
  if (t.id === 'file-dyme' && t.files[0]) { onDymeFile(t.files[0]); t.value = ''; }
  if (t.id === 'file-budget' && t.files[0]) { onBudgetFile(t.files[0]); t.value = ''; }
  if (t.id === 'file-backup' && t.files[0]) {
    t.files[0].text().then(txt => {
      const s = JSON.parse(txt);
      if (!s || s.version !== 2 || !Array.isArray(s.lines)) throw new Error('onbekend formaat');
      S = normalize(s); save(); render(); toast('Back-up teruggezet');
    }).catch(err => toast('Back-up ongeldig: ' + err.message));
    t.value = '';
  }
});

let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = T(msg); t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); const k = (document.querySelector('#sheet-root .sheet') || {}).dataset; if (k && k.kind === 'bank') sheetBank(true); else if (k && ['rekeningen', 'payacc', 'accounts', 'asset'].includes(k.kind)) sheetRekeningen(true); else if (!k) bankAuto(); else BK.accounts = null; } });

/* ───────────── Setup wizard (nieuw profiel) ─────────────
   Loopt één keer bij een nieuw profiel. Verzamelt rekeningen, inkomsten, uitgaven, beleggingen/leningen,
   saldi en bedragen per maand, en zet daar een begroting van op. */
const WZ = {
  nl: {
    welcome: 'Welcome to', start: 'Start', lang: 'Kies je taal:', name: 'Wat is je *naam*?', namePh: 'Je voornaam', next: 'Volgende', go: 'Ga door', tap: 'Tap',
    s1: ['Welkom bij *Track One*{n}', 'Hier heb je al je *uitgaven, budgetten, portfolio’s en leningen* op één plek', 'Offline, en daarmee *onhackbaar*', 'Zo weet je je vermogen nu en *in de toekomst*', 'Laten we beginnen met *jouw situatie* in kaart te brengen'],
    banks: 'Welke *bankrekeningen* (voor sparen en betalen) heb je?', bankPh: 'Typ de naam van je bank', bankMore: '+ Nog een rekening', bankAdd: 'Toevoegen',
    inc: 'Hoe zien jouw *inkomsten* eruit?', exp: 'Hoe zien jouw *uitgaven* eruit?', expSub: 'Wat er niet tussen staat, kan je later zelf toevoegen.',
    inv: 'Heb je *beleggingen, bezittingen of leningen*?', none: 'Geen van deze',
    s2: ['Dank je wel voor het invoeren', 'Track One staat *in het midden* tussen al je rekeningen', 'Om het jezelf makkelijk te maken, kies je het beste *één lopende rekening* om aan deze omgeving te koppelen', 'Hier houd je de *transacties* bij vanuit deze rekening', 'Daarvoor *exporteer* je elke maand, of zo vaak je wil, je transacties vanuit je bank', 'Vervolgens kan je ze hier *koppelen aan je budgetten* en bijhouden', 'Welke rekening gebruik je voor je *dagelijkse uitgaven*?'],
    s3: ['Dank je wel. Laten we vaststellen wat de *saldi* van je overige rekeningen en bezittingen *nu* zijn'],
    balHint: 'Vul in wat je weet. Je kan het later altijd aanpassen.', owe: 'nog schuld', house: 'waarde woning', lent: 'nog te ontvangen',
    s4: ['We zijn er nu *bijna*', 'Ik wil graag weten hoe de *cashflow* door het jaar eruit gaat zien', '*Geen zorgen*, je kan alles later nog aanpassen'],
    cfHint: 'Tik op een post om de bedragen per maand in te vullen.', expMove: 'Klopt deze verdeling? Houd ingedrukt om te verplaatsen.', estNote: 'Schatting: vakantiegeld en bonus worden zwaarder belast (bijzonder tarief). Het precieze bedrag staat op je loonstrook.', cfTitle: 'Voer hier de bedragen in', aiLink: 'Gebruik Claude voor snelle berekening', ai1: 'Kopieer deze prompt', aiCopy: 'Kopieer prompt', aiCopied: 'Gekopieerd naar klembord', ai2: 'Exporteer alle transacties vanuit je bankrekening en upload ze samen met de prompt in Claude', ai3: 'Kopieer het antwoord van Claude', ai4: 'Plak het antwoord hier', aiPh: 'Plak hier het antwoord van Claude', aiPaste: 'Plakken', aiApply: 'Invullen', aiErr: 'Dit antwoord kan ik niet lezen. Kopieer het hele antwoord van Claude, inclusief de JSON.', aiDone: 'posten ingevuld', leftover: 'wat er overblijft', dropHere: 'Sleep hier een uitgave naartoe', perMonth: 'per maand', perYear: 'per jaar', notSet: 'nog invullen',
    gInc: 'Inkomsten', gVast: 'Vaste lasten', gDyme: 'Maandbudgetten', gPot: 'Jaarbudgetten', gSav: 'Sparen en beleggen', gDebt: 'Hypotheek en leningen',
    s5: ['Klaar! Laten we *beginnen*.'], slide: 'Open mijn tracks'
  },
  en: {
    welcome: 'Welcome to', start: 'Start', lang: 'Choose your language:', name: 'What is your *name*?', namePh: 'Your first name', next: 'Next', go: 'Continue', tap: 'Tap',
    s1: ['Welcome to *Track One*{n}', 'All your *spending, budgets, portfolios and loans* in one place', 'Offline, and therefore *unhackable*', 'So you know your net worth today and *in the future*', 'Let’s start by mapping out *your situation*'],
    banks: 'Which *bank accounts* (for saving and paying) do you have?', bankPh: 'Type the name of your bank', bankMore: '+ Another account', bankAdd: 'Add',
    inc: 'What does your *income* look like?', exp: 'What do your *expenses* look like?', expSub: 'Anything missing you can add yourself later.',
    inv: 'Do you have *investments, assets or loans*?', none: 'None of these',
    s2: ['Thank you for filling this in', 'Track One sits *in the middle* of all your accounts', 'To keep it simple, pick *one current account* to connect to this environment', 'This is where you keep track of the *transactions* from this account', 'To do that, you *export* your transactions from your bank every month, or as often as you like', 'Then you can *link them to your budgets* here and keep track', 'Which account do you use for your *daily spending*?'],
    s3: ['Thank you. Let’s set the current *balances* of your other accounts and assets'],
    balHint: 'Fill in what you know. You can always change it later.', owe: 'still owed', house: 'home value', lent: 'still to receive',
    s4: ['We’re *almost* there', 'I’d like to know what your *cash flow* looks like through the year', '*Don’t worry*, you can change everything later'],
    cfHint: 'Tap an item to enter the amounts per month.', expMove: 'Is this split right? Press and hold to move.', estNote: 'Estimate: holiday pay and bonuses are taxed at a higher special rate. The exact amount is on your payslip.', cfTitle: 'Enter the amounts here', aiLink: 'Use Claude for a quick calculation', ai1: 'Copy this prompt', aiCopy: 'Copy prompt', aiCopied: 'Copied to clipboard', ai2: 'Export all transactions from your bank account and upload them together with the prompt in Claude', ai3: 'Copy Claude’s answer', ai4: 'Paste the answer here', aiPh: 'Paste Claude’s answer here', aiPaste: 'Paste', aiApply: 'Fill in', aiErr: 'I can’t read this answer. Copy Claude’s full answer, including the JSON.', aiDone: 'items filled in', leftover: 'whatever is left', dropHere: 'Drag an expense here', perMonth: 'per month', perYear: 'per year', notSet: 'to fill in',
    gInc: 'Income', gVast: 'Fixed costs', gDyme: 'Monthly budgets', gPot: 'Yearly budgets', gSav: 'Saving and investing', gDebt: 'Mortgage and loans',
    s5: ['Done! Let’s *get started*.'], slide: 'Open my tracks'
  }
};
// inkomsten: [sleutel, nl, en, categorie, naam post]
const WZ_INC = [
  ['werk', 'Inkomsten uit werk', 'Income from work', 'Inkomsten uit werk', 'Salaris'], ['bonus', 'Bonus / 13e maand', 'Bonus / 13th month', 'Inkomsten uit werk', 'Bonus'],
  ['zzp', 'Eigen bedrijf / freelance', 'Own business / freelance', 'Inkomsten uit werk', 'Freelance'], ['dividend', 'Dividend', 'Dividends', 'Beleggingen', 'Dividend'],
  ['rente', 'Rente', 'Interest', 'Beleggingen', 'Rente'], ['huur', 'Huurinkomsten', 'Rental income', 'Vastgoed', 'Huurinkomsten'],
  ['uitleen', 'Uitgeleende leningen', 'Loans you lent out', 'Uitgeleende leningen', 'Terugbetaling lening'], ['toeslag', 'Toeslagen', 'Benefits / allowances', 'Overheid', 'Toeslagen'],
  ['kind', 'Kinderbijslag', 'Child benefit', 'Overheid', 'Kinderbijslag'], ['uitkering', 'Uitkering', 'Social benefits', 'Overheid', 'Uitkering'],
  ['pensioen', 'Pensioen / AOW', 'Pension', 'Pensioen', 'Pensioen'], ['alimentatie', 'Alimentatie', 'Alimony', 'Overige inkomsten', 'Alimentatie'],
  ['overig', 'Overige inkomsten', 'Other income', '', '']
];
// uitgaven: [sleutel, nl, en, soort] — soort: vast (vaste last), dyme (maandbudget), pot (jaarbudget)
const WZ_EXP = [
  ['huur', 'Huur', 'Rent', 'vast'], ['energie', 'Energie', 'Energy', 'vast'], ['water', 'Water', 'Water', 'vast'], ['internet', 'Internet & tv', 'Internet & TV', 'vast'],
  ['mobiel', 'Mobiel', 'Mobile phone', 'vast'], ['zorg', 'Zorgverzekering', 'Health insurance', 'vast'], ['verz', 'Overige verzekeringen', 'Other insurance', 'vast'],
  ['gem', 'Gemeentelijke belastingen', 'Municipal taxes', 'vast'], ['stream', 'Streamingdiensten', 'Streaming services', 'vast'], ['sportab', 'Sportabonnement', 'Gym membership', 'vast'],
  ['autovast', 'Auto (verzekering & belasting)', 'Car (insurance & tax)', 'vast'], ['ov', 'OV-abonnement', 'Public transport pass', 'vast'], ['opvang', 'Kinderopvang', 'Childcare', 'vast'],
  ['doel', 'Goede doelen', 'Charity', 'vast'], ['abo', 'Overige abonnementen', 'Other subscriptions', 'vast'], ['gezrek', 'Gezamenlijke rekening', 'Joint account', 'vast'],
  ['bood', 'Boodschappen', 'Groceries', 'dyme'], ['eten', 'Uit eten & drinken', 'Eating & drinking out', 'dyme'], ['lunch', 'Lunch & koffie', 'Lunch & coffee', 'dyme'],
  ['uitgaan', 'Uitgaan', 'Going out', 'dyme'], ['verzorg', 'Persoonlijke verzorging', 'Personal care', 'dyme'], ['huisdier', 'Huisdier', 'Pet', 'dyme'],
  ['brandstof', 'Brandstof / laden', 'Fuel / charging', 'dyme'], ['vervoer', 'Vervoer & parkeren', 'Transport & parking', 'dyme'], ['hobby', 'Hobby’s & sport', 'Hobbies & sport', 'dyme'],
  ['kids', 'Kinderen', 'Children', 'dyme'], ['gezond', 'Gezondheid & medicijnen', 'Health & medicine', 'dyme'], ['shop', 'Online shoppen', 'Online shopping', 'dyme'],
  ['vakantie', 'Vakantie & reizen', 'Holidays & travel', 'pot'], ['kleding', 'Kleding & accessoires', 'Clothing & accessories', 'pot'], ['cadeau', 'Cadeaus & verjaardagen', 'Gifts & birthdays', 'pot'],
  ['wonen', 'Wonen & inrichting', 'Home & furnishing', 'pot'], ['onderhoud', 'Onderhoud huis', 'Home maintenance', 'pot'], ['elektro', 'Elektronica', 'Electronics', 'pot'],
  ['opleiding', 'Opleiding', 'Education', 'pot'], ['autoond', 'Auto-onderhoud', 'Car maintenance', 'pot'], ['feest', 'Feestdagen', 'Holidays & celebrations', 'pot']
];
// beleggingen, bezittingen en leningen: [sleutel, nl, en, soort, type]
const WZ_INV = [
  ['aandelen', 'Aandelen', 'Stocks', 'asset', 'aandelen'], ['etf', 'ETF’s', 'ETFs', 'asset', 'rekening'], ['fonds', 'Beleggingsfondsen', 'Mutual funds', 'asset', 'rekening'],
  ['obligaties', 'Obligaties', 'Bonds', 'asset', 'rekening'], ['crypto', 'Crypto', 'Crypto', 'asset', 'crypto'], ['pensioen', 'Pensioenbeleggen', 'Pension investing', 'asset', 'pensioen'],
  ['vastgoed', 'Vastgoed', 'Real estate', 'asset', 'overig'], ['auto', 'Auto', 'Car', 'asset', 'auto'],
  ['hypotheek', 'Hypotheek', 'Mortgage', 'debt', 'hypotheek'], ['lening', 'Persoonlijke lening', 'Personal loan', 'debt', 'lening'], ['studie', 'Studieschuld', 'Student loan', 'debt', 'lening'],
  ['uitleen', 'Geld uitgeleend', 'Money lent out', 'debt', 'uitlening']
];
var WIZ = null;
// statusbalkkleur: meta-tags vervangen (iOS leest een gewijzigde tag niet altijd opnieuw in)
function setThemeMetas(list) { document.querySelectorAll('meta[name=theme-color]').forEach(m => m.remove());
  for (const [c, media] of list) { const m = document.createElement('meta'); m.name = 'theme-color'; m.content = c; if (media) { m.media = media; m.dataset.media = media; } document.head.appendChild(m); } }
const wzL = () => (WIZ && WIZ.d.lang) || 'nl';
const wzT = k => (WZ[wzL()] || WZ.nl)[k];
const wzN = row => wzL() === 'en' ? row[2] : row[1];
const wzMark = s => esc(s).replace(/\*(.+?)\*/g, '<em>$1</em>');
const wzLines = k => wzT(k).map(l => wzMark(l.replace('{n}', WIZ.d.name ? `, ${WIZ.d.name}` : '')));
function wizStart() {
  WIZ = { step: 0, tok: 0, d: { lang: 'nl', name: '', banks: [], region: 'nl', inc: new Set(), exp: new Set(), inv: new Set(), daily: '', bal: {}, expKind: {} } };
  const el = document.createElement('div'); el.id = 'wiz'; el.className = 'wiz'; el.innerHTML = `<div class="wiz-body" id="wiz-body"></div><div class="wiz-foot" id="wiz-foot"></div><div class="wiz-tap" id="wiz-tap" hidden><span>${wzT('tap')}</span><i></i><i></i><i></i></div>`;
  document.body.appendChild(el); document.body.classList.add('wiz-on'); document.documentElement.classList.add('wiz-on');
  setThemeMetas([['#141412']]);   // geen lichte balk bovenaan
  el.addEventListener('click', wizClick); el.addEventListener('input', wizInput); el.addEventListener('pointerdown', wizPress);
  el.addEventListener('touchmove', e => { if (WIZ && WIZ.dragging) e.preventDefault(); }, { passive: false });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'wz-bank') { e.preventDefault(); wizAddBank(e.target.value); } if (e.key === 'Enter' && e.target.id === 'wz-name') { e.preventDefault(); wizNext(); } if (e.key === 'Enter' && e.target.id === 'wq-in') { e.preventDefault(); wizWorkNext(); } });
  wizShow();
}
const wizBody = () => $('#wiz-body'), wizFoot = () => $('#wiz-foot');
// elke nieuwe pagina: oude inhoud vervaagt langzaam, nieuwe komt langzaam op. instant: alleen de inhoud verversen
function wizSet(body, foot = '', cls = '', then, instant) {
  const b = wizBody(), f = wizFoot(), tok = ++WIZ.tok; tapHint(false);
  const put = () => { if (tok !== WIZ.tok) return; b.className = 'wiz-body ' + cls + (instant ? '' : ' hide'); b.innerHTML = body; f.innerHTML = foot; if (!instant) f.classList.add('hide');
    b.scrollTop = 0; fmtAmts(b); void b.offsetWidth; b.classList.remove('hide'); f.classList.remove('hide'); if (then) then(); };
  if (instant || !b.innerHTML.trim()) return put();
  b.classList.add('hide'); f.classList.add('hide'); setTimeout(put, 600);
}
// onderbalk: terug-pijltje links, verder rechts
const nav = (label, act = 'wz-next', on = true, back = true) => `${back ? `<button class="wiz-back" data-wz="wz-back" aria-label="Terug">‹</button>` : '<span></span>'}${label ? `<button class="wiz-go" data-wz="${act}"${on ? '' : ' hidden'}>${label} <span>›</span></button>` : ''}`;
// pills speels gerangschikt: rijen die samen een cirkel vormen
function cloud(opts, sel, attr, extra = '') {
  return `<div class="wiz-pills">${opts.map((o, i) => `<button class="wiz-pill${sel.has(o[0]) ? ' on' : ''}${extra}" data-wz="${attr}" data-k="${o[0]}" style="--i:${i}">${esc(wzN(o))}</button>`).join('')}</div>`;
}
function tapHint(on) { const t = $('#wiz-tap'); if (t) { t.hidden = !on; t.querySelector('span').textContent = wzT('tap'); } }
// verhaal: zin voor zin; bij tikken schuift de vorige zin subtiel omhoog en vervaagt
function wizStory(key, done, keep, inline) {
  WIZ.story = { lines: wzLines(key), i: 0, done, keep, inline };
  wizSet('<div class="wiz-story live" id="wz-story"><div class="wiz-stack" id="wz-stack"></div></div>', '', 'wstory', wizStoryNext);
}
function wizStoryNext() {
  const st = WIZ.story; if (!st) return;
  clearTimeout(WIZ.idle); tapHint(false);
  if (st.i >= st.lines.length) { WIZ.story = null; st.done(); return; }
  const box = $('#wz-story'), stack = $('#wz-stack'); for (const p of stack.children) p.classList.add(p.classList.contains('old') ? 'older' : 'old');
  const p = document.createElement('p'); p.className = 'wiz-line'; p.innerHTML = st.lines[st.i++]; stack.appendChild(p);
  const ty = `translateY(${Math.round(box.clientHeight / 2 - (p.offsetTop + p.offsetHeight / 2))}px)`;   // nieuwe zin precies in het midden
  if (st.i === 1) { stack.style.transition = 'none'; stack.style.transform = ty; void stack.offsetWidth; stack.style.transition = ''; } else stack.style.transform = ty;
  if (st.inline && st.i >= st.lines.length) {   // vraag als laatste zin: de keuzes verschijnen er direct onder, geen nieuwe pagina
    WIZ.story = null; stack.insertAdjacentHTML('beforeend', st.inline()); const f = wizFoot(); f.classList.add('hide'); f.innerHTML = st.foot ? st.foot() : nav(''); if (st.after) st.after(); setTimeout(() => f.classList.remove('hide'), st.foot ? 900 : 200); return; }
  WIZ.idle = setTimeout(() => tapHint(true), 5000);
}
const storyStatic = key => `<div class="wiz-story static"><p class="wiz-line">${wzLines(key).slice(-1)[0]}</p></div>`;   // alleen de laatste zin (de vraag) blijft staan
function wizShow() {
  const d = WIZ.d, s = WIZ.step;
  if (s === 0) return wizSet(`<div class="wiz-hello"><div class="w1">${wzT('welcome')}</div><div class="w2">Track</div><div class="w2">One</div></div>`, `${PROFILES.length > 1 ? `<button class="wiz-back" data-wz="wz-cancel" aria-label="Terug">‹</button>` : '<span></span>'}<button class="wiz-start" data-wz="wz-next">${wzT('start')} <span>›</span></button>`, 'wcenter');
  if (s === 1) return wizSet(`<h1 class="wiz-q">${wzT('lang')}</h1><div class="wiz-pills">${[['nl', 'Nederlands'], ['en', 'English']].map(([l, n]) => `<button class="wiz-pill${d.lang === l ? ' on' : ''}" data-wz="lang" data-k="${l}">${n}</button>`).join('')}</div>`, nav(wzT('next')));
  if (s === 2) return wizSet(`<h1 class="wiz-q">${wzMark(wzT('name'))}</h1><input class="wiz-in" id="wz-name" maxlength="30" autocomplete="given-name" placeholder="${esc(wzT('namePh'))}" value="${esc(d.name)}">`, nav(wzT('next'), 'wz-next', !!d.name), '', () => $('#wz-name').focus());
  if (s === 3) return wizStory('s1', () => { WIZ.step++; wizShow(); });
  if (s === 4) return wizBanks();
  if (s === 5) return wizSet(`<h1 class="wiz-q">${wzMark(wzT('inc'))}</h1>${cloud(WZ_INC, d.inc, 'inc')}`, nav(wzT('go')));
  if (s === 6) { WIZ.grouped = false; return wizSet(`<h1 class="wiz-q">${wzMark(wzT('exp'))}</h1><p class="wiz-sub">${esc(wzT('expSub'))}</p>${cloud(WZ_EXP, d.exp, 'exp')}`, nav(wzT('go'), 'wz-exp-done')); }
  if (s === 7) return wizSet(`<h1 class="wiz-q">${wzMark(wzT('inv'))}</h1>${cloud(WZ_INV, d.inv, 'inv')}`, nav(wzT('go')));
  if (s === 8) return WIZ.direct || !d.banks.length ? wizDaily(true) : wizStory('s2', null, true, dailyPills);
  if (s === 9) return WIZ.direct ? wizBalances() : wizStory('s3', () => wizBalances(), true);
  if (s === 10) return WIZ.direct ? wizCashflow() : wizStory('s4', () => { wizBuild(); wizCashflow(); }, true);
  if (s === 11) { wizStory('s5', null, true, () => ''); Object.assign(WIZ.story, { foot: slideHtml, after: slideInit }); return; }
}
function wizNext() { const d = WIZ.d;
  if (WIZ.step === 2) { d.name = (val('#wz-name') || '').trim(); if (!d.name) return; }
  WIZ.direct = false; WIZ.step++; wizShow(); }
// terug: naar de vorige vraag (verhalen worden overgeslagen)
function wizBack() {
  const s = WIZ.step;
  if (WIZ.work) { WIZ.work = null; WIZ.step = 5; WIZ.direct = false; return wizShow(); }
  if (s === 6 && WIZ.grouped) { WIZ.grouped = false; return wizShow(); }
  const to = { 1: 0, 2: 1, 4: 2, 5: 4, 6: 5, 7: 6, 8: 7, 9: 8, 10: 9 }[s]; if (to == null) return;
  if (s === 10) WIZ.cf = false;
  WIZ.step = to; WIZ.direct = to >= 8; WIZ.story = null; clearTimeout(WIZ.idle); wizShow();
}
// stap: banken met aanvullen (NL of Europa)
function wizBanks(instant) {
  const d = WIZ.d, more = !d.banks.length || WIZ.moreBank;
  wizSet(`<h1 class="wiz-q">${wzMark(wzT('banks'))}</h1>
    <div class="wiz-chips" id="wz-chips">${d.banks.map((b, i) => `<span class="wiz-chip">${esc(b)}<button data-wz="bank-del" data-i="${i}" aria-label="x">×</button></span>`).join('')}</div>
    <div class="wiz-bank" id="wz-bankrow"${more ? '' : ' hidden'}><input class="wiz-in" id="wz-bank" autocomplete="off" placeholder="${esc(wzT('bankPh'))}"><button class="wiz-flag" data-wz="region" aria-label="NL / EU">${d.region === 'nl' ? '🇳🇱' : '🇪🇺'}</button></div>
    <div class="wiz-sugg" id="wz-sugg"></div>
    ${more ? '' : `<button class="wiz-link" data-wz="bank-more">${esc(wzT('bankMore'))}</button>`}`, nav(wzT('go'), 'wz-next', d.banks.length > 0), '', () => { if (more) $('#wz-bank').focus(); }, instant);
}
function wizSugg(q) {
  const box = $('#wz-sugg'); if (!box) return; q = normTxt(q || '');
  if (!q) { box.innerHTML = ''; return; }
  const L = ((window.BANKS || {})[WIZ.d.region] || []), hit = L.filter(b => normTxt(b).includes(q)).sort((a, b) => normTxt(a).indexOf(q) - normTxt(b).indexOf(q)).slice(0, 6);
  box.innerHTML = hit.map(b => `<button class="wiz-sg" data-wz="bank-pick" data-b="${esc(b)}">${esc(b)}</button>`).join('') + (hit.some(b => normTxt(b) === q) ? '' : `<button class="wiz-sg add" data-wz="bank-pick" data-b="${esc($('#wz-bank').value.trim())}">${esc(wzT('bankAdd'))} “${esc($('#wz-bank').value.trim())}”</button>`);
}
function wizAddBank(b) { b = (b || '').trim(); if (!b) return; if (!WIZ.d.banks.some(x => x.toLowerCase() === b.toLowerCase())) WIZ.d.banks.push(b); WIZ.moreBank = false; wizBanks(true); }
// uitgaven: niet gekozen verdwijnen, de rest wordt ingedeeld; ingedrukt houden om te verplaatsen
const expKind = e => WIZ.d.expKind[e[0]] || e[3];
function wizExpGroups(instant) {
  const d = WIZ.d; WIZ.grouped = true;
  const show = () => wizSet(`<h1 class="wiz-q">${wzMark(wzT('exp'))}</h1><p class="wiz-sub">${esc(wzT('expMove'))}</p>${[['vast', wzT('gVast')], ['dyme', wzT('gDyme')], ['pot', wzT('gPot')]].map(([k, n]) => { const xs = WZ_EXP.filter(e => expKind(e) === k && d.exp.has(e[0]));
      return `<div class="wiz-grp" data-kind="${k}"><div class="wiz-gh">${esc(n)}</div>${xs.length ? cloud(xs, d.exp, 'expm', ' movable') : `<div class="wiz-drop">${esc(wzT('dropHere'))}</div>`}</div>`; }).join('')}`, nav(wzT('go')), '', null, instant);
  if (instant) return show();
  wizBody().querySelectorAll('.wiz-pill:not(.on)').forEach(x => x.classList.add('gone'));
  setTimeout(show, d.exp.size ? 500 : 0);
}
function wizPress(e) {
  const p = e.target.closest('.wiz-pill.movable'); if (!p) return;
  const x0 = e.clientX, y0 = e.clientY; let ghost = null;
  const t = setTimeout(() => {
    ghost = p.cloneNode(true); ghost.className = 'wiz-pill on wiz-ghost'; document.body.appendChild(ghost); p.classList.add('lifted'); WIZ.dragging = true;
    try { navigator.vibrate && navigator.vibrate(10); } catch (er) {} mv({ clientX: x0, clientY: y0 });
  }, 380);
  const mv = ev => { if (!ghost) { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) > 10) end(); return; }
    ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px';
    $$('.wiz-grp').forEach(g => g.classList.remove('over')); const g = document.elementFromPoint(ev.clientX, ev.clientY); const gr = g && g.closest('.wiz-grp'); if (gr) gr.classList.add('over'); };
  const up = ev => { if (ghost) { const g = document.elementFromPoint(ev.clientX, ev.clientY), gr = g && g.closest('.wiz-grp'); if (gr) WIZ.d.expKind[p.dataset.k] = gr.dataset.kind; } end(); if (ghost) wizExpGroups(true); };
  const end = () => { clearTimeout(t); WIZ.dragging = false; removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', end); if (ghost) ghost.remove(); p.classList.remove('lifted'); $$('.wiz-grp').forEach(g => g.classList.remove('over')); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', end);
}
// welke bank is de dagelijkse (lopende) rekening
const dailyPills = () => `<div class="wiz-pills wiz-daily">${WIZ.d.banks.map(b => `<button class="wiz-pill${WIZ.d.daily === b ? ' on' : ''}" data-wz="daily" data-b="${esc(b)}">${esc(b)}</button>`).join('')}</div>`;
function wizDaily(direct) {
  const d = WIZ.d; if (!d.banks.length) { WIZ.step = 9; return wizShow(); }
  const pillsH = dailyPills();
  if (direct) return wizSet(storyStatic('s2') + pillsH, nav(''), 'wstory');
  const box = $('#wz-story'); if (!box) return; box.insertAdjacentHTML('beforeend', pillsH); wizFoot().innerHTML = nav('');
}
// saldi van overige rekeningen, beleggingen en leningen
function wizBalItems() {
  const d = WIZ.d, it = [];
  for (const b of d.banks) if (b !== d.daily) it.push({ k: 'bank:' + b, n: b });
  for (const o of WZ_INV) if (d.inv.has(o[0])) it.push({ k: 'inv:' + o[0], n: wzN(o), debt: o[3] === 'debt' ? o[4] : null });
  return it;
}
function wizBalances() {
  const d = WIZ.d, it = wizBalItems();
  if (!it.length) { WIZ.step = 10; return wizShow(); }
  wizSet(`${storyStatic('s3')}<p class="wiz-sub">${esc(wzT('balHint'))}</p><div class="wiz-bal">${it.map(x => `<label class="wiz-row"><span>${esc(x.n)}${x.debt ? `<small>${esc(wzT(x.debt === 'uitlening' ? 'lent' : 'owe'))}</small>` : ''}</span><input class="wiz-in sm" inputmode="decimal" data-bal="${esc(x.k)}" placeholder="€ 0" value="${d.bal[x.k] != null ? numIn(d.bal[x.k]) : ''}"></label>${x.debt === 'hypotheek' ? `<label class="wiz-row sub"><span>${esc(wzT('house'))}</span><input class="wiz-in sm" inputmode="decimal" data-bal="house" placeholder="€ 0" value="${d.bal.house != null ? numIn(d.bal.house) : ''}"></label>` : ''}`).join('')}</div>`, nav(wzT('go'), 'wz-bal-done'), '', null, WIZ.direct === 'inst');
}
// alles omzetten naar het profiel; bij opnieuw opbouwen (na terug) blijven ingevulde bedragen bewaard
function wizBuild() {
  const d = WIZ.d, y = S.settings.year, z = () => z12(), lang = d.lang;
  const tn = (nl, en) => lang === 'en' ? en : nl;
  const old = { lines: {}, dyme: {}, pots: {}, debts: {} };
  for (const l of S.lines || []) old.lines[l.type + '|' + l.name] = l; for (const x of S.dyme || []) old.dyme[x.name] = x;
  for (const x of S.pots || []) old.pots[x.name] = x; for (const x of S.debts || []) old.debts[x.kind + '|' + x.name] = x;
  S.settings.lang = lang; setLangFormats(lang); document.documentElement.lang = lang;
  S.settings.userName = d.name; S.settings.dailyBank = d.daily || ''; if (!S.settings.created) S.settings.created = iso(today());
  S.lines = []; S.dyme = []; S.pots = [{ ...KAS }]; S.assets = []; S.debts = []; S.savPots = []; S.incCats = [];
  const keepM = (type, name) => { const o = old.lines[type + '|' + name]; return o ? [...o.m] : z(); };
  const savBanks = d.banks.filter(b => b !== d.daily);
  S.settings.accName = savBanks[0] || (d.daily ? `${d.daily} ${tn('Sparen', 'Savings')}` : tn('Spaarrekening', 'Savings account'));
  S.settings.accBank = savBanks[0] || d.daily || '';
  S.settings.startSavings = +d.bal['bank:' + savBanks[0]] || 0; S.settings.startAuto = false;
  for (const b of savBanks.slice(1)) S.assets.push({ id: uid(), type: 'rek', name: b, bank: b, line: 'none', ret: 0, start: { [y]: +d.bal['bank:' + b] || 0 }, vals: [] });
  const w = d.inc.has('werk') && d.work ? d.work : null, bonusAmt = w && w.bonus === 'ja' && w.bval ? (w.bnet != null ? w.bnet : estBonus(w)) : 0;
  for (const o of WZ_INC) if (d.inc.has(o[0]) && o[4]) { if (o[0] === 'bonus' && bonusAmt) continue; const cat = o[3]; if (cat && !S.incCats.includes(cat)) S.incCats.push(cat);
    const m = o[0] === 'werk' && w && w.net && !old.lines['inkomen|' + o[4]] ? Array(12).fill(Math.round(w.net)) : keepM('inkomen', o[4]);
    S.lines.push({ id: uid(), type: 'inkomen', name: o[4], m, cat: cat || null }); }
  if (w) {
    if (w.day) S.settings.payday = Math.min(28, Math.max(1, w.day));   // salarisdag bepaalt de maandperiodes
    const work = 'Inkomsten uit werk'; if (!S.incCats.includes(work)) S.incCats.push(work);
    if (w.vac === 'nee' && w.net) { const m = z(); m[4] = w.vacAmt != null ? w.vacAmt : estVac(w); S.lines.push({ id: uid(), type: 'inkomen', name: tn('Vakantiegeld', 'Holiday pay'), m, cat: work }); }   // ongeveer 8%, in mei
    if (bonusAmt) { const m = z(); m[11] = bonusAmt; S.lines.push({ id: uid(), type: 'inkomen', name: tn('Bonussen', 'Bonuses'), m, cat: work }); }   // in december
  }
  for (const e of WZ_EXP) if (d.exp.has(e[0])) {
    const n = wzN(e), k = expKind(e);
    if (k === 'vast') S.lines.push({ id: uid(), type: 'vast', name: n, m: keepM('vast', n) });
    else if (k === 'dyme') { const o = old.dyme[n]; S.dyme.push({ id: uid(), name: n, doel: o ? [...o.doel] : z(), grens: o ? [...o.grens] : z(), cats: [] }); }
    else { const o = old.pots[n]; S.pots.splice(S.pots.length - 1, 0, { id: uid(), name: n, doel: o ? o.doel : 0, grens: o ? o.grens : 0, acct: o ? o.acct : 'lopend', vrij: o ? o.vrij : true }); }
  }
  S.lines.push({ id: uid(), type: 'sparen', name: 'Spaar', rest: true, m: z(), acc: '' });
  const today0 = iso(today());
  for (const o of WZ_INV) if (d.inv.has(o[0])) {
    const v = +d.bal['inv:' + o[0]] || 0;
    if (o[3] === 'asset') { const A = { id: uid(), type: o[4], name: wzN(o), line: 'none', ret: (ASSET_TYPES.find(t => t.id === o[4]) || {}).ret || 0, start: { [y]: v }, vals: [] }; S.assets.push(A);
      if (aType(A).beleg) S.lines.push({ id: uid(), type: 'overboeking', inv: true, name: A.name, m: keepM('overboeking', A.name), acc: A.id }); }
    else { const hyp = o[4] === 'hypotheek', od = old.debts[o[4] + '|' + wzN(o)];
      S.debts.push({ id: uid(), kind: o[4], name: wzN(o), amount: v, rate: od ? od.rate : hyp ? 3.5 : 5, years: od ? od.years : hyp ? 30 : 5, start: today0, vorm: od ? od.vorm : 'annuitair', afbetalen: true, house: hyp ? (+d.bal.house || 0) : 0, aftrek: od ? od.aftrek : 0, inExp: v > 0, extra: [] }); }
  }
  save(); render();
}
// cashflow: alle posten, tik om per maand in te vullen (opent de bestaande schermen)
function wizCashflow(instant) {
  WIZ.cf = true;
  const row = (act, id, n, v, yr) => `<button class="wiz-cf" data-act="${act}" data-id="${id}"><span>${esc(n)}</span><span class="${v ? '' : 'todo'}">${v ? `${eur(v)} <small>${esc(wzT(yr ? 'perYear' : 'perMonth'))}</small>` : esc(wzT('notSet'))}</span><i>›</i></button>`;
  const avg = a => sum(a) / 12;
  // eenmalig bedrag (bonus, vakantiegeld): toon het bedrag en de maand in plaats van een gemiddelde
  const lrow = l => { const nz = l.m.map((v, k) => [v, k]).filter(x => x[0]); if (nz.length !== 1) return row('edit-line', l.id, l.name, avg(l.m));
    return `<button class="wiz-cf" data-act="edit-line" data-id="${l.id}"><span>${esc(l.name)}</span><span>${eur(nz[0][0])} <small>${wzL() === 'en' ? 'in' : 'in'} ${esc(T(MONF[nz[0][1]]).toLowerCase())}</small></span><i>›</i></button>`; };
  const g = (t, items) => items.length ? `<div class="wiz-gh l">${esc(t)}</div><div class="wiz-cfl">${items.join('')}</div>` : '';
  const L = t => S.lines.filter(l => l.type === t || (t === 'sav' && (l.type === 'sparen' || isInv(l))));
  wizSet(`<h1 class="wiz-q">${esc(wzT('cfTitle'))}</h1><button class="wiz-ai-link" data-wz="ai-toggle">${esc(wzT('aiLink'))} <span>›</span></button><p class="wiz-sub">${esc(wzT('cfHint'))}</p>
    ${g(wzT('gInc'), L('inkomen').map(lrow))}
    ${g(wzT('gVast'), L('vast').map(l => row('edit-line', l.id, l.name, avg(l.m))))}
    ${g(wzT('gDebt'), (S.debts || []).map(x => row('debt-edit', x.id, x.name, x.inExp ? debtPayMonth(x, +S.settings.year, Math.max(0, today().getMonth())) : 0)))}
    ${g(wzT('gDyme'), S.dyme.map(x => row('edit-dyme', x.id, x.name, avg(x.doel))))}
    ${g(wzT('gPot'), S.pots.filter(p => !p.sys).map(p => row('edit-pot', p.id, p.name, +p.doel, true)))}
    ${g(wzT('gSav'), L('sav').map(l => l.rest ? `<div class="wiz-cf plain"><span>${esc(S.settings.accName)}</span><span class="todo">${esc(wzT('leftover'))}</span></div>` : row('edit-line', l.id, l.name, avg(l.m))))}`, nav(wzT('go'), 'wz-cf-done'), '', null, instant);
}
/* Vragen over inkomsten uit werk: zelfde tik-stijl, maar met een antwoord per vraag */
const WZ_WORK = {
  nl: [{ k: 'day', q: 'Op welke dag ontvang je uiterlijk je *salaris*?', t: 'day' }, { k: 'net', q: 'Voer het *netto* bedrag per maand in', t: 'amt' },
    { k: 'vac', q: 'Is dat inclusief *vakantiegeld*?', t: 'yn' },
    { k: 'vacAmt', q: 'Geschat *netto* vakantiegeld in mei. Pas het aan als je het precies weet.', t: 'est', if: d => d.vac === 'nee', est: d => estVac(d) },
    { k: 'bonus', q: 'Ontvang je een *eindejaarsuitkering of bonus*?', t: 'yn' },
    { k: 'bval', q: 'Wat is hiervan het *bruto* bedrag of percentage?', t: 'amtpct', if: d => d.bonus === 'ja' },
    { k: 'bnet', q: 'Geschatte *netto* bonus in december. Pas het aan als je het precies weet.', t: 'est', if: d => d.bonus === 'ja' && d.bval > 0, est: d => estBonus(d) },
    { k: 'other', q: 'Ontvang je nog *andere vergoedingen* of inkomsten vanuit werk? Die kan je later gemakkelijk zelf toevoegen.', t: 'info' }],
  en: [{ k: 'day', q: 'On which day do you receive your *salary* at the latest?', t: 'day' }, { k: 'net', q: 'Enter the *net* amount per month', t: 'amt' },
    { k: 'vac', q: 'Does that include *holiday pay*?', t: 'yn' },
    { k: 'vacAmt', q: 'Estimated *net* holiday pay in May. Adjust it if you know the exact amount.', t: 'est', if: d => d.vac === 'nee', est: d => estVac(d) },
    { k: 'bonus', q: 'Do you receive a *year-end payment or bonus*?', t: 'yn' },
    { k: 'bval', q: 'What is the *gross* amount or percentage?', t: 'amtpct', if: d => d.bonus === 'ja' },
    { k: 'bnet', q: 'Estimated *net* bonus in December. Adjust it if you know the exact amount.', t: 'est', if: d => d.bonus === 'ja' && d.bval > 0, est: d => estBonus(d) },
    { k: 'other', q: 'Do you receive any *other allowances* or income from work? You can easily add those yourself later.', t: 'info' }]
};
// Vakantiegeld en bonus zijn een percentage van het bruto salaris en worden belast met het bijzonder tarief,
// dat hoger ligt dan de belasting op het gewone salaris. Vanuit het netto salaris schatten we daarom ~80% van 'percentage × 12 × netto'.
const NET_FACTOR = 0.8;
const estVac = d => Math.round((d.net || 0) * 12 * 0.08 * NET_FACTOR);
const estBonus = d => Math.round(d.unit === '%' ? (d.bval || 0) / 100 * (d.net || 0) * 12 * NET_FACTOR : (d.bval || 0) * NET_FACTOR);
function wizWork(start) {
  const d = WIZ.d; d.work = d.work || { unit: '%' };
  WIZ.work = { i: -1 }; WIZ.story = null;
  wizSet('<div class="wiz-story live" id="wz-story"><div class="wiz-stack" id="wz-stack"></div></div>', '', 'wstory', () => wizWorkNext(start));
}
function wizWorkNext() {
  const d = WIZ.d, w = d.work, Q = WZ_WORK[wzL()] || WZ_WORK.nl, st = WIZ.work;
  // vorige vraag vastleggen
  if (st.i >= 0) { const q = Q[st.i];
    if (q.t === 'day') { const v = parseInt(val('#wq-in'), 10); if (!(v >= 1 && v <= 31)) return $('#wq-in').focus(); w.day = v; }
    if (q.t === 'amt' || q.t === 'amtpct') { const v = Math.abs(parseNum(val('#wq-in'))); if (q.t === 'amt' && !(v > 0)) return $('#wq-in').focus(); const k = q.k === 'net' ? 'net' : 'bval';
      if (w[k] !== (isNaN(v) ? 0 : v)) { w.vacAmt = w.vacAmt && k === 'net' ? null : w.vacAmt; if (k === 'bval') w.bnet = null; } w[k] = isNaN(v) ? 0 : v; }   // basis veranderd: schatting opnieuw
    if (q.t === 'est') { const v = Math.abs(parseNum(val('#wq-in'))); w[q.k] = isNaN(v) ? 0 : Math.round(v); } }
  let i = st.i + 1; while (i < Q.length && Q[i].if && !Q[i].if(w)) i++;
  if (i >= Q.length) { WIZ.work = null; WIZ.step = 6; WIZ.direct = false; return wizShow(); }
  st.i = i; const q = Q[i], box = $('#wz-story'), stack = $('#wz-stack');
  for (const p of stack.children) { p.classList.add(p.classList.contains('old') ? 'older' : 'old'); p.querySelectorAll('input,button').forEach(x => { x.disabled = true; x.removeAttribute('id'); }); }
  const ans = q.t === 'day' ? `<input class="wiz-in wq" id="wq-in" inputmode="numeric" maxlength="2" placeholder="25" value="${w.day || ''}">`
    : q.t === 'amt' ? `<input class="wiz-in wq" id="wq-in" inputmode="decimal" placeholder="€ 0" value="${w.net ? numIn(w.net) : ''}">`
    : q.t === 'amtpct' ? `<div class="wq-row"><input class="wiz-in wq${w.unit === '%' ? ' no-eur' : ''}" id="wq-in" inputmode="decimal" placeholder="${w.unit === '%' ? '8' : '€ 0'}" value="${w.bval ? numIn(w.bval) : ''}"><button class="wiz-unit" data-wz="wq-unit">${w.unit}</button></div>`
    : q.t === 'est' ? `<input class="wiz-in wq" id="wq-in" inputmode="decimal" placeholder="€ 0" value="${numIn(w[q.k] != null ? w[q.k] : q.est(w))}"><p class="wiz-sub wq-note">${esc(wzT('estNote'))}</p>`
    : q.t === 'yn' ? `<div class="wiz-pills">${[['ja', wzL() === 'en' ? 'Yes' : 'Ja'], ['nee', wzL() === 'en' ? 'No' : 'Nee']].map(([v, n]) => `<button class="wiz-pill${w[q.k] === v ? ' on' : ''}" data-wz="wq-yn" data-k="${q.k}" data-v="${v}">${n}</button>`).join('')}</div>` : '';
  const el = document.createElement('div'); el.className = 'wiz-qa'; el.innerHTML = `<p class="wiz-line">${wzMark(q.q)}</p>${ans}`; stack.appendChild(el);
  const ty = `translateY(${Math.round(box.clientHeight / 2 - (el.offsetTop + el.offsetHeight / 2))}px)`;
  if (i === 0 || !stack.style.transform) { stack.style.transition = 'none'; stack.style.transform = ty; void stack.offsetWidth; stack.style.transition = ''; } else stack.style.transform = ty;
  fmtAmts(el);
  wizFoot().innerHTML = nav(q.t === 'yn' ? '' : wzT('next'), 'wq-next');
  const inp = $('#wq-in'); if (inp) setTimeout(() => inp.focus(), 500);
}
/* Schuifknop 'Open mijn tracks': knop naar rechts schuiven opent de app */
const slideHtml = () => `<div class="wiz-slide" id="wz-slide"><span class="wiz-slide-txt">${esc(wzT('slide'))}</span><span class="wiz-slide-chev"><i>›</i><i>›</i><i>›</i></span><div class="wiz-knob" id="wz-knob">›</div></div>`;
function slideInit() {
  const tr = $('#wz-slide'), k = $('#wz-knob'); if (!tr || !k) return;
  let x0 = null, max = 0, x = 0;
  k.addEventListener('pointerdown', e => { x0 = e.clientX - x; max = tr.clientWidth - k.offsetWidth - 8; k.setPointerCapture(e.pointerId); k.style.transition = 'none'; });
  k.addEventListener('pointermove', e => { if (x0 == null) return; x = Math.max(0, Math.min(max, e.clientX - x0)); k.style.transform = `translateX(${x}px)`; tr.style.setProperty('--p', x / max); });
  const up = () => { if (x0 == null) return; x0 = null; k.style.transition = '';
    if (x > max * 0.82) { x = max; k.style.transform = `translateX(${max}px)`; tr.classList.add('done'); setTimeout(wizFinish, 300); }
    else { x = 0; k.style.transform = ''; tr.style.setProperty('--p', 0); } };
  k.addEventListener('pointerup', up); k.addEventListener('pointercancel', up);
}
/* Snel invullen met Claude: prompt met een sjabloon van alle gekozen posten; het antwoord (JSON) vult alles in */
function aiItems() {
  const it = [];
  for (const l of S.lines) { if (l.rest) continue; const t = l.type === 'inkomen' ? 'inkomen' : l.type === 'vast' ? 'vaste_last' : l.type === 'sparen' ? 'sparen' : isInv(l) ? 'beleggen' : null; if (t) it.push({ id: l.id, naam: l.name, soort: t, maanden: Array(12).fill(0) }); }
  for (const d of S.dyme) it.push({ id: d.id, naam: d.name, soort: 'maandbudget', maanden: Array(12).fill(0) });
  for (const p of S.pots.filter(p => !p.sys)) it.push({ id: p.id, naam: p.name, soort: 'jaarbudget', jaar: 0 });
  return it;
}
function aiPrompt() {
  const tpl = JSON.stringify({ trackone: 1, posten: aiItems() }, null, 1).replace(/\[\n\s*(0,\s*)+0\n\s*\]/g, '[0,0,0,0,0,0,0,0,0,0,0,0]');
  return wzL() === 'en'
    ? `You are my personal finance assistant. Attached are my bank transactions (an export of my current account).\n\nTask: for every item in the template below, work out the amount per month for the coming year, based on my actual transactions.\n- "inkomen" (income): net amount received per month. Put once-a-year amounts (holiday pay, bonus) in the right month.\n- "vaste_last" (fixed costs): amount per month; quarterly or yearly bills in the month they are paid.\n- "maandbudget" (monthly budget): realistic spending per month, based on my average. Account for seasons (e.g. December).\n- "jaarbudget" (yearly budget): one total for the whole year in "jaar".\n- "sparen"/"beleggen" (saving/investing): what I transfer each month.\nMonths run January to December. Use positive amounts in euros without the € sign, rounded to whole euros. Keep "id", "naam" and "soort" exactly as they are. If you cannot find anything for an item, make a reasonable estimate.\n\nReply with ONLY the filled-in JSON, no other text:\n\n${tpl}`
    : `Je bent mijn persoonlijke financiële assistent. In de bijlage staan mijn banktransacties (export van mijn betaalrekening).\n\nOpdracht: bereken voor elke post in het sjabloon hieronder het bedrag per maand voor het komende jaar, op basis van mijn werkelijke transacties.\n- "inkomen": netto ontvangen per maand. Zet eenmalige bedragen per jaar (vakantiegeld, bonus) in de juiste maand.\n- "vaste_last": bedrag per maand; kwartaal- of jaarbedragen in de maand waarin ze betaald worden.\n- "maandbudget": realistische uitgaven per maand, op basis van mijn gemiddelde. Houd rekening met seizoenen (bijv. december).\n- "jaarbudget": één totaalbedrag voor het hele jaar in "jaar".\n- "sparen"/"beleggen": wat ik elke maand overmaak.\nDe maanden lopen van januari tot en met december. Gebruik positieve bedragen in euro's zonder €-teken, afgerond op hele euro's. Laat "id", "naam" en "soort" precies staan zoals ze zijn. Vind je voor een post niets, maak dan een redelijke schatting.\n\nAntwoord ALLEEN met de ingevulde JSON, zonder andere tekst:\n\n${tpl}`;
}
// pop-up met stappen (cijfers in rondjes, verbonden met een lijn); de prompt zelf is niet zichtbaar
const RING = `<svg class="ld-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="33" class="ld-bg"/><circle cx="50" cy="50" r="33" class="ld-fg"/></svg>`;
function aiOpen() {
  const el = document.createElement('div'); el.className = 'wiz-pop'; el.id = 'wz-pop';
  el.innerHTML = `<div class="wiz-pop-card" id="wz-popc"><button class="wiz-pop-x" data-wz="ai-close" aria-label="Sluit">×</button><h2>${esc(wzT('aiLink'))}</h2><ol class="wiz-steps">
    <li><span class="n">1</span><div><b>${esc(wzT('ai1'))}</b><button class="wiz-ai-btn" data-wz="ai-copy">${esc(wzT('aiCopy'))}</button><span class="wiz-ai-ok" id="ai-copied" hidden>✓ ${esc(wzT('aiCopied'))}</span></div></li>
    <li><span class="n">2</span><div><b>${esc(wzT('ai2'))}</b></div></li>
    <li><span class="n">3</span><div><b>${esc(wzT('ai3'))}</b></div></li>
    <li><span class="n">4</span><div><b>${esc(wzT('ai4'))}</b><button class="wiz-ai-btn on" data-wz="ai-paste">${esc(wzT('aiPaste'))}</button>
      <div id="ai-manual" hidden><textarea class="wiz-in wiz-ai-in" id="ai-answer" placeholder="${esc(wzT('aiPh'))}"></textarea><button class="wiz-ai-btn on" data-wz="ai-apply" style="margin-top:8px">${esc(wzT('aiApply'))}</button></div>
      <span class="wiz-ai-ok err" id="ai-msg" hidden></span></div></li></ol>
    <textarea id="ai-prompt" class="wiz-hide" readonly tabindex="-1" aria-hidden="true">${esc(aiPrompt())}</textarea></div><div class="wiz-pop-load" id="wz-load" hidden>${RING}</div>`;
  $('#wiz').appendChild(el);
}
function aiClose() { const el = $('#wz-pop'); if (!el) return; el.classList.add('out'); setTimeout(() => el.remove(), 450); }
function aiApply(txt) {
  let o = null; const t = String(txt || '').replace(/```(json)?/gi, ''), a = t.indexOf('{'), b = t.lastIndexOf('}');
  try { o = JSON.parse(t.slice(a, b + 1)); } catch (e) { o = null; }
  const list = o && (o.posten || o.items);
  if (!Array.isArray(list)) return 0;
  const num = v => { const n = typeof v === 'number' ? v : parseNum(String(v)); return isNaN(n) ? 0 : Math.abs(Math.round(n * 100) / 100); };
  const m12 = x => { const a = Array.isArray(x.maanden || x.months) ? (x.maanden || x.months) : null; return a && a.length === 12 ? a.map(num) : null; };
  let n = 0;
  for (const x of list) {
    const l = S.lines.find(y => y.id === x.id) || S.lines.find(y => !y.rest && y.name === x.naam), d = S.dyme.find(y => y.id === x.id) || S.dyme.find(y => y.name === x.naam), p = S.pots.find(y => !y.sys && (y.id === x.id || y.name === x.naam));
    if (l && m12(x)) { l.m = m12(x); n++; }
    else if (d && m12(x)) { d.doel = m12(x); d.grens = d.doel.map(v => Math.round(v * 1.15)); n++; }
    else if (p && x.jaar != null) { p.doel = num(x.jaar); p.grens = Math.round(p.doel * 1.15); n++; }
  }
  if (n) save();
  return n;
}
function wizRefresh() { if (WIZ && WIZ.cf && !$('.sheet')) { const sc = wizBody().scrollTop; wizCashflow(true); wizBody().scrollTop = sc; } }
function wizFinish() {
  const p = PROFILES.find(x => x.id === PROF.id); if (p) { p.wiz = false; p.name = WIZ.d.name || p.name; saveProfiles(); }
  S.settings.wizDone = true; save();
  const el = $('#wiz'); el.classList.add('out'); document.body.classList.remove('wiz-on'); document.documentElement.classList.remove('wiz-on', 'wiz-boot'); setThemeMetas([['#F3F0E9', '(prefers-color-scheme: light)'], ['#121211', '(prefers-color-scheme: dark)']]); applyTheme();
  setTimeout(() => { el.remove(); WIZ = null; ui.tab = 'dash'; ui.anim = 'dash'; render(); ui.anim = null; }, 800);
}
// eerste scherm terug: dit nieuwe profiel weggooien en terug naar het vorige
function wizCancel() {
  const i = PROFILES.findIndex(x => x.id === PROF.id), from = PROF.from && PROFILES.some(x => x.id === PROF.from) ? PROF.from : 'main';
  if (i > 0) { try { localStorage.removeItem(PROF.key); } catch (e) {} PROFILES.splice(i, 1); saveProfiles(); }
  switchProfile(from);
}
function wizAiDo(t) {
  const c = $('#wz-popc'), ld = $('#wz-load');
  c.classList.add('fading'); setTimeout(() => { ld.hidden = false; }, 350);   // alles vervaagt, klein draaiend rondje zolang hij laadt
  setTimeout(() => {
    const n = aiApply(t);
    if (!n) { ld.hidden = true; c.classList.remove('fading'); const msg = $('#ai-msg'); msg.hidden = false; msg.textContent = wzT('aiErr'); return; }
    aiClose(); wizBody().classList.add('hide'); setTimeout(() => { wizCashflow(true); wizBody().classList.add('hide'); void wizBody().offsetWidth; wizBody().classList.remove('hide'); toast(`${n} ${wzT('aiDone')}`); }, 450);
  }, 1500);
}
function wizInput(e) {
  const t = e.target;
  if (t.id === 'wz-name') { WIZ.d.name = t.value.trim(); const b = wizFoot().querySelector('.wiz-go'); if (b) b.hidden = !WIZ.d.name; }
  if (t.id === 'wz-bank') wizSugg(t.value);
  if (t.dataset.bal) { const v = parseNum(t.value); WIZ.d.bal[t.dataset.bal] = isNaN(v) ? null : Math.abs(v); }
}
function wizClick(e) {
  const b = e.target.closest('[data-wz]'), d = WIZ.d;
  if (!b) { if (WIZ.story && !e.target.closest('input,button,label')) wizStoryNext(); return; }
  const a = b.dataset.wz;
  if (a === 'wz-next') { if (WIZ.step === 6 && WIZ.grouped) { WIZ.direct = false; WIZ.step = 7; return wizShow(); }
    if (WIZ.step === 5 && d.inc.has('werk') && !WIZ.work) return wizWork(); return wizNext(); }
  if (a === 'wq-next') return wizWorkNext();
  if (a === 'wq-yn') { d.work[b.dataset.k] = b.dataset.v; b.parentNode.querySelectorAll('.wiz-pill').forEach(x => x.classList.toggle('on', x === b)); setTimeout(wizWorkNext, 350); return; }
  if (a === 'wq-unit') { const w = d.work; w.unit = w.unit === '%' ? '€' : '%'; b.textContent = w.unit; const inp = $('#wq-in'); inp.classList.toggle('no-eur', w.unit === '%'); inp.placeholder = w.unit === '%' ? '8' : '€ 0';
    const v = parseNum(inp.value); inp.value = isNaN(v) ? '' : numIn(Math.abs(v)); if (w.unit === '€') fmtAmt(inp); inp.focus(); return; }
  if (a === 'wz-back') return wizBack();
  if (a === 'wz-cancel') return wizCancel();
  if (a === 'lang') { d.lang = b.dataset.k; S.settings.lang = d.lang; setLangFormats(d.lang); b.parentNode.querySelectorAll('.wiz-pill').forEach(x => x.classList.toggle('on', x === b)); const q = wizBody().querySelector('.wiz-q'); if (q) q.textContent = wzT('lang'); wizFoot().innerHTML = nav(wzT('next')); return; }
  if (a === 'inc' || a === 'exp' || a === 'inv') { const set = d[a], k = b.dataset.k; set.has(k) ? set.delete(k) : set.add(k); b.classList.toggle('on', set.has(k)); return; }
  if (a === 'wz-exp-done') return wizExpGroups();
  if (a === 'region') { d.region = d.region === 'nl' ? 'eu' : 'nl'; b.textContent = d.region === 'nl' ? '🇳🇱' : '🇪🇺'; wizSugg($('#wz-bank').value); $('#wz-bank').focus(); return; }
  if (a === 'bank-pick') return wizAddBank(b.dataset.b);
  if (a === 'bank-del') { d.banks.splice(+b.dataset.i, 1); return wizBanks(true); }
  if (a === 'bank-more') { WIZ.moreBank = true; return wizBanks(true); }
  if (a === 'daily') { d.daily = b.dataset.b; b.parentNode.querySelectorAll('.wiz-pill').forEach(x => x.classList.toggle('on', x === b)); setTimeout(() => { WIZ.direct = false; WIZ.step = 9; wizShow(); }, 500); return; }
  if (a === 'wz-bal-done') { WIZ.direct = false; WIZ.step = 10; return wizShow(); }
  if (a === 'ai-toggle') return aiOpen();
  if (a === 'ai-close') return aiClose();
  if (a === 'ai-copy') { const ta = $('#ai-prompt'), txt = ta.value, ok = () => { $('#ai-copied').hidden = false; };
    (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(txt) : Promise.reject()).then(ok).catch(() => { ta.removeAttribute('readonly'); ta.select(); try { document.execCommand('copy'); ok(); } catch (er) {} ta.setAttribute('readonly', ''); }); return; }
  if (a === 'ai-paste') { const manual = () => { $('#ai-manual').hidden = false; $('#ai-answer').focus(); };   // lezen van klembord niet toegestaan: dan zelf plakken
    if (navigator.clipboard && navigator.clipboard.readText) navigator.clipboard.readText().then(t => t ? wizAiDo(t) : manual()).catch(manual); else manual(); return; }
  if (a === 'ai-apply') return wizAiDo(val('#ai-answer'));
  if (a === 'wz-cf-done') { WIZ.cf = false; WIZ.step = 11; return wizShow(); }
}

try {
  { const bel = new Set(belegAccs().map(a => a.id)); if ((S.savPots || []).some(p => p.acc && bel.has(p.acc))) S.savPots = S.savPots.filter(p => !(p.acc && bel.has(p.acc))); }
  if (!S.settings.created) { const ds = [...(S.tx || []).map(t => t.date), ...(S.moves || []).map(m => m.date)].filter(Boolean).sort(); S.settings.created = ds[0] || iso(today()); }
  if (!S.settings.mig97) { S.settings.mig97 = true;   // beleggingspost koppelen aan de belegging en dezelfde naam geven
    for (const A of belegAccs()) { const ls = S.lines.filter(l => isInv(l) && lineAcc(l) === A.id); if (ls.length === 1) { ls[0].inv = true; ls[0].acc = A.id; ls[0].name = A.name; } } }
  if (!S.settings.mig96) { S.settings.mig96 = true;
    const fx = arr => { for (const l of arr || []) if (l.type === 'sparen' && l.rest && l.name === mainAcc()) l.name = 'Spaar'; };
    fx(S.lines); for (const b of Object.values(S.budgets || {})) fx(b && b.lines); }
  if (!S.settings.mig95) { S.settings.mig95 = true;
    const fix = arr => { const v = (arr || []).find(l => l.type === 'sparen' && /^vrij$/i.test((l.name || '').trim())); if (!v) return;
      v.name = 'Spaar'; v.acc = ''; arr.forEach(x => { if (x.type === 'sparen') x.rest = false; }); v.rest = true; };
    fix(S.lines); for (const b of Object.values(S.budgets || {})) fix(b && b.lines);
    if (S.moves && S.moves.some(m => m.kind === 'kas' && m.saldo != null)) recomputeKas(); }
  if (!S.settings.mig93) { S.settings.mig93 = true; const y = S.settings.year;
    if (!S.settings.startAuto && !(+S.settings.startSavings) && S.yearSet[y - 1]) S.settings.startAuto = true;
    for (const a of S.assets || []) if (a.start[y] === 0 && Object.keys(a.start).some(k => +k < y)) delete a.start[y]; }
  syncAutoStart(); localStorage.setItem(KEY, JSON.stringify(S));
} catch (e) {}
// eenmalig herstel: transacties van 2026 die per ongeluk van hun budget zijn gehaald (Kleding, Cadeau's), terug naar dat budget
// (op id, anders op een hash van datum|bedrag|naam; er staan geen omschrijvingen of bedragen in de code)
for (const [flag, pre, K] of [['fixKl1', 'kleding', [["r7wtnoioqnn", "1b9c221c"], ["roqtxvxmjke", "7f1a51e1"], ["wpvbdds7zez", "5d0e4320"], ["377z04jy8t7", "abd80151"], ["6b07zsxn8t5", "855435b1"], ["clipi39ot7h", "449395ad"], ["fvjeqijrnkb", "536e9274"], ["0tvtecl3nke", "8cd87a13"], ["2c0binyh3re", "e93ec277"], ["gkkbuwldt10", "46bed5fc"], ["l8dybivuou3", "b87bd637"], ["he2x3mfnou0", "fc4ff26f"], ["5lokl6vmou1", "c3aff87"], ["sbugg8e9otx", "a06fbd8d"], ["ryks7bf0otw", "89d86700"], ["u1fy12bbou5", "71ba4d18"], ["cf129y8eufl", "2d4984bf"], ["9jo92h06u24", "c9f519b8"], ["6ni56h9ohwg", "5142ccab"], ["3wijs2jzhwf", "1b434e6f"], ["lnzi522s1s1", "d68f2f21"], ["bh0oa1ye1s0", "6c517c51"], ["r61u1w7xme", "41f7d340"]]], ['fixCad1', 'cadeau', [["ity1qb43qno", "b238d130"], ["3xs07imnjke", "1dc7b9c"], ["55hu9sjgjkd", "c3ad2729"], ["cwjio28cjkd", "bd9245a2"], ["ih94qycjjkd", "10052e8e"], ["ggh3unmqxim", "abc3e142"], ["qmut52l782m", "132ff6f9"], ["5q9pk53z82m", "2613c8cd"], ["7i4b88wi82l", "64ae2501"], ["mca4m9rf82k", "efe92377"], ["1cmcwvlx82k", "bdf0ad5a"], ["rm754qc482k", "554f6ade"], ["15hl079l82k", "7c40c0eb"], ["w49i8n4s82j", "fe1596fb"], ["zf54a1ets7w", "ba3314ef"], ["h9plz0hos7v", "8e4eeed6"], ["yp87c8pcs7v", "91ae777c"], ["hjiuycdhs7v", "ea412144"], ["gcrager4s7u", "af4803be"], ["npf6qubes7t", "c9cc611c"], ["9dtbbel2s7t", "158f76bf"], ["quxpj1vgs7s", "edd52e2"], ["g4273yf2zf2", "a3e073d8"], ["t4egzfhnzf2", "9b3a4d89"], ["er1li50wzf1", "f8001b61"], ["bbik8e8fzf1", "b28776d"], ["ef45fneszey", "bd98ce06"], ["k5iqp4x78tg", "4faa7cb8"], ["qup6wxnh8te", "96c8b122"], ["9xy8uf7b8te", "1d4ed6d9"], ["tkyz8gdj8tc", "52f34aa4"], ["s2kj9fr18tc", "369511c3"], ["pxdqwcki8t0", "9946cdd5"], ["8jkh2m2rt7n", "fa78e328"], ["t7r8xoq9t7n", "70503ee9"], ["076wcyiot7n", "d9797732"], ["7ay46ol9t7m", "9c281185"], ["aeukezobt7m", "17c4ee80"], ["r6f6wj7ot14", "7f1fac4e"], ["bkfwaizut10", "e47d156a"], ["ly6glrt0t0s", "56862d80"], ["7vsg5hset0z", "bab8906d"], ["dwvftiujou5", "b8c542bd"], ["s3ubk0ybufk", "a697f4a5"], ["jnd244b8ufb", "afafb340"], ["bwoai15hu3t", "e5cd7839"], ["qd95fh85lgk", "337b84f8"], ["vggsthiymj4", "1508b3dc"], ["4s1sgmnfmj3", "776edef7"], ["xwvhfxijmj3", "51d5930d"], ["uomyw8mofo8", "34743dc1"], ["1oiqlhp5fo8", "ec528e10"], ["cr2r6x3kfo8", "220262ee"], ["98rpalok92f", "b153dba0"]]]]) (() => { if (S[flag]) return;
  const nm = x => String(x || '').toLowerCase(), y = 2026, bd = +S.settings.year === y ? { dyme: S.dyme, pots: S.pots } : (S.budgets || {})[y];
  const d = bd && (bd.dyme || []).find(x => nm(x.name).startsWith(pre)), p = !d && bd && (bd.pots || []).find(x => nm(x.name).startsWith(pre));
  if (!d && !p) return; const to = d ? d.id : 'pot:' + p.id;
  const hs = s => { let x = 5381; for (const c of s) x = ((x * 33) ^ c.charCodeAt(0)) >>> 0; return x.toString(16); };
  const ids = new Set(K.map(k => k[0])), hh = new Set(K.map(k => k[1])); let n = 0;
  for (const t of S.tx) { if (!(ids.has(t.id) || hh.has(hs(`${t.date}|${t.amt}|${t.desc || ''}`)))) continue; if (txTarget(t) === to || t.bud === '__deel' || isDeelTg(t.bud)) continue;
    t.bud = to; delete t.vv; delete t.ovr; txMove(t); n++; }
  S[flag] = 1; save(); if (n) setTimeout(() => toast(`${n} ${d ? d.name : p.name}-transacties teruggezet`), 1200); })();
// zelfherstel: staat een transactie op 'pot:X' terwijl X in dát jaar een maandbudget is (of andersom), dan hoort hij bij dat budget van dat jaar
(() => { const yb = {}, pc = {}, PP = y => pc[y] || (pc[y] = periods(y)), get = y => yb[y] || (yb[y] = +S.settings.year === y ? { dyme: S.dyme, pots: S.pots } : (S.budgets || {})[y] || { dyme: [], pots: [] });
  let n = 0;
  for (const t of S.tx) { const tg = txTarget(t); if (!tg || tg.startsWith('__') || tg.startsWith('line:') || tg.startsWith('deel:') || tg.startsWith('res:')) continue;
    const y0 = +String(bY(t.date)), y = t.ky != null ? t.ky : (txK(t, PP(y0 - 1), y0 - 1) === 11 ? y0 - 1 : y0), b = get(y), isPot = tg.startsWith('pot:'), id = tgId(tg);   // begin januari kan nog bij december van vorig jaar horen
    if (isPot && !(b.pots || []).some(p => p.id === id) && (b.dyme || []).some(d => d.id === id)) { t.bud = id; txMove(t); n++; }
    else if (!isPot && !(b.dyme || []).some(d => d.id === id) && (b.pots || []).some(p => p.id === id)) { t.bud = 'pot:' + id; txMove(t); n++; } }
  if (n) save(); })();
// herstelde eigen delen (v137–139): id en budget terughalen via een eerder gekoppelde terugbetaling, anders via gelijke transacties
(() => { const F = S.tx.filter(t => t.fixDeel); if (!F.length) return; const ids = new Set(S.tx.map(t => t.id));
  for (const own of F) { const d = S.tx.find(x => x.gid === own.gid && x.bud === '__deel');
    const orph = S.tx.filter(x => x.amt < 0 && x.lg && x.lg.startsWith('tx:') && !ids.has(x.lg.slice(3)) && x.date >= own.date && -x.amt <= Math.abs(own.gt) + 0.01).sort((a, b) => a.date.localeCompare(b.date))[0];
    let bud;
    if (orph) { const oid = orph.lg.slice(3), gid = own.id; ids.add(oid); own.id = oid; own.gid = oid; if (d) d.gid = oid; for (const x of S.tx) if (x.gid === gid) x.gid = oid; if (orph.bud !== undefined && !isDeelTg(orph.bud)) bud = orph.bud; }
    if (bud === undefined) { const k = bankKey(oName(own)), c = {}; for (const x of S.tx) if (x !== own && x.amt > 0 && !x.gid && !isDeelTg(x.bud) && x.bud !== undefined && k && bankKey(oName(x)) === k) c[x.bud] = (c[x.bud] || 0) + 1;
      bud = Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0]; }
    if (bud !== undefined && validTarget(bud)) own.bud = bud; delete own.fixDeel; txMove(own); deelAbsorb(own); }
  save(); })();
ui.anim = ui.tab; render(); ui.anim = null;
if (debtXMigratePots()) save(); fixAllKy(); if (!S.demo && syncBookYear()) render();   // nieuw boekjaar al begonnen (bijv. salaris in december)
{ const st = S.settings; let ch = false;   // eenmalig: bank vastleggen bij bestaande rekeningen
  if (st.accBank == null) { st.accBank = bankOf(mainAcc()); ch = true; }
  for (const a of extAccs()) if (a.bank == null) { a.bank = bankOf(a.name); ch = true; }
  if (ch) save(); }
/* ───────────── Rondleiding: donkere waas, het besproken deel licht op, tik om door te gaan.
   Bij 'act'-stappen moet de gebruiker zelf op het opgelichte deel tikken. ───────────── */
const TOUR = { i: -1, el: null, busy: false };
const tvCard = txt => [...document.querySelectorAll('#main .card, #main h2, #main .section-head')].find(c => c.textContent.includes(txt));
const tvSel = sel => () => document.querySelector(sel);
const TOUR_STEPS = () => [
  { t: () => (document.querySelector('#main .np-days') || document.querySelector('#main .next-period'))?.closest('.card'), x: L('Hier zie je hoeveel *dagen* het nog duurt tot je volgende salaris. Je budget loopt per periode: van *salaris tot salaris*.', 'This shows how many *days* until your next salary. Your budget runs per period: from *payday to payday*.') },
  { t: () => tvCard(L('Deze periode · maandbudgetten', 'This period · monthly budgets')) || tvCard('maandbudgetten'), x: L('Wat je deze periode hebt uitgegeven aan je *maandbudgetten*, met je doel en je grens.', 'What you spent on your *monthly budgets* this period, with your goal and limit.') },
  { t: () => tvCard(L('Prognose eind', 'Forecast end')), x: L('Waar je rekeningen *eind dit jaar* naar verwachting staan, op basis van je budget en je uitgaven tot nu.', 'Where your accounts are expected to *end this year*, based on your budget and spending so far.') },
  { t: () => tvCard(L('Uitgaven maandbudgetten per maand', 'Monthly budget spending per month')), x: L('Je uitgaven *per maand*. Tik op een maand voor de details per budget.', 'Your spending *per month*. Tap a month for details per budget.') },
  { act: 1, t: tvSel('#tabbar [data-tab="budget"]'), x: L('Tik op *Budgetten*.', 'Tap *Budgets*.'), pre: () => { ui.budMode = 'periode'; } },
  { t: tvSel('#main .seg'), x: L('Budgetten heeft twee weergaven: *deze periode* en *dit jaar*.', 'Budgets has two views: *this period* and *this year*.') },
  { t: tvSel('#main .seg'), x: L('*Deze periode* gaat over nu: per maandbudget wat je deze maand nog kunt uitgeven. Dat begint elke periode opnieuw.', '*This period* is about now: what you can still spend per monthly budget. It starts fresh every period.') },
  { t: tvSel('#main .seg'), x: L('*Dit jaar* kijkt verder: *jaarbudgetten* zoals vakantie, en of je over het hele jaar binnen je doel blijft.', '*This year* looks further: *yearly budgets* such as holidays, and whether you stay on target over the whole year.') },
  { t: () => tvCard(L('Maandbudgetten ·', 'Monthly budgets ·')), x: L('Je *maandbudgetten*, met wat je nog *per dag* kunt uitgeven.', 'Your *monthly budgets*, with what you can still spend *per day*.') },
  { t: tvSel('#main .section-head.in'), x: L('Het maandplan heeft drie soorten posten. *Inkomsten*: wat er binnenkomt, zoals je salaris.', 'The month plan has three kinds of items. *Income*: what comes in, such as your salary.') },
  { t: tvSel('#main .section-head.out'), x: L('*Uitgaven*: vaste lasten, overboekingen en je budgetten.', '*Expenses*: fixed costs, transfers and your budgets.') },
  { t: tvSel('#main .section-head.sav'), x: L('*Sparen en investeren*: wat naar je spaarrekening en beleggingen gaat. Via het inlezen van je bank worden alle transacties *automatisch* aan deze posten gekoppeld.', '*Saving and investing*: what goes to savings and investments. When your bank transactions come in, they are linked to these items *automatically*.') },
  { act: 1, t: tvSel('#main .sub-row[data-act="line-detail"]'), x: L('Tik op een *post*.', 'Tap an *item*.') },
  { t: tvSel('#sheet-root .sheet'), x: L('Hier pas je *per maand* het bedrag van deze post aan en zie je de transacties.', 'Here you change the amount *per month* and see the transactions.'), wait: 1 },
  { act: 1, t: tvSel('#sheet-root .sheet-head [data-act="close-sheet"]'), x: L('*Sluit* dit scherm.', '*Close* this screen.') },
  { act: 1, t: tvSel('#main .seg [data-mode="jaar"]'), x: L('Tik op *Dit jaar*.', 'Tap *This year*.') },
  { t: () => tvCard(L('Prognose vrije ruimte', 'Forecast free space')), x: L('Je *vrije ruimte* dit jaar: wat je naar verwachting uitgeeft buiten je vaste lasten, met de bandbreedte van de prognose.', 'Your *free space* this year: what you expect to spend beyond fixed costs, with the forecast range.') },
  { t: () => tvCard(L('Jaar verstreken', 'Year elapsed')), x: L('Je *jaarbudgetten*, zoals vakantie en cadeaus. Het streepje laat zien hoe ver het jaar is.', 'Your *yearly budgets*, such as holidays and gifts. The marker shows how far the year is.') },
  { t: () => [...document.querySelectorAll('#main h2')].find(h => /Inkomsten|Income/.test(h.textContent))?.nextElementSibling, x: L('Je inkomsten, uitgaven en sparen over het hele jaar. Met *Meer inzichten* zie je de details.', 'Your income, spending and savings over the year. *More insights* shows the details.') },
  { t: () => document.querySelector('#main #mv-list') || document.querySelector('#main .card:last-of-type'), x: L('Onderaan alle *mutaties* van dit jaar, zoals stortingen en opnames.', 'At the bottom, all *movements* this year, such as deposits and withdrawals.') },
  { act: 1, t: tvSel('#tabbar [data-tab="spaar"]'), x: L('Tik op *Vermogen*.', 'Tap *Wealth*.') },
  { t: () => document.querySelector('#main .card'), x: L('Je *totale vermogen*: rekeningen, beleggingen en je woning.', 'Your *total wealth*: accounts, investments and your home.') },
  { t: () => [...document.querySelectorAll('#main h2')].find(h => /Hypotheek|Mortgage|Deposito/.test(h.textContent))?.nextElementSibling || [...document.querySelectorAll('#main .card')].pop(), x: L('Onderaan staan je *hypotheek*, *leningen* en *deposito’s*.', 'At the bottom: your *mortgage*, *loans* and *deposits*.') },
  { act: 1, t: tvSel('#tabbar [data-tab="instel"]'), x: L('Tik op *Instellingen*.', 'Tap *Settings*.') },
  { t: () => document.querySelector('#main [data-act="pick-dyme"]'), x: L('Hier pas je alles nog aan. Lukt het automatisch inlezen niet, dan lees je hier je *bankexport* in.', 'Change anything here. If automatic import fails, read in your *bank export* here.') },
  { t: tvSel('#main #tour-btn'), x: L('Hier start je deze *rondleiding* opnieuw.', 'Restart this *tour* here.') },
  { end: 1, x: L('Klaar. *Veel succes!*', 'Done. *Good luck!*') },
];
function tourStart() {
  closeSheet && closeSheet(); TOUR.steps = TOUR_STEPS(); TOUR.i = -1;
  const t = document.querySelector('[data-tab="dash"]'); if (t) t.click();
  if (!TOUR.el) { const el = document.createElement('div'); el.id = 'tour'; el.innerHTML = `<div class="tour-hole"></div><div class="tour-bub"></div><div class="wiz-tap tour-tap" hidden><span>${L('Tik ergens op het scherm', 'Tap anywhere')}</span><i></i><i></i><i></i></div>`;
    document.body.appendChild(el); TOUR.el = el; el.addEventListener('click', tourTap, true);
    window.addEventListener('resize', tourPlace); document.addEventListener('scroll', tourPlace, true); }
  TOUR.el.hidden = false; setTimeout(tourNext, 250);
  const loop = () => { if (!TOUR.el.hidden) { tourPlace(); requestAnimationFrame(loop); } }; requestAnimationFrame(loop);
}
function tourEnd() { clearTimeout(TOUR.tapT); if (TOUR.el) { TOUR.el.hidden = true; TOUR.el.querySelector('.tour-bub').innerHTML = ''; } TOUR.i = -1; S.settings.tourDone = true; save(); }
function tourTarget() { const st = TOUR.steps[TOUR.i]; if (!st || st.end) return null; try { return st.t(); } catch (e) { return null; } }
function tourNext() {
  TOUR.i++; const st = TOUR.steps[TOUR.i]; if (!st) return tourEnd();
  if (st.pre) st.pre();
  const el = tourTarget();
  if (!st.end && !el) return tourNext();   // onderdeel bestaat niet bij deze gebruiker: overslaan
  TOUR.el.classList.toggle('t-act', !!st.act); TOUR.el.classList.toggle('t-end', !!st.end);
  // wizard-stijl: de vorige zin schuift omhoog en vervaagt, de nieuwe komt van onderen; kernwoorden in groen
  const bub = TOUR.el.querySelector('.tour-bub'); [...bub.children].forEach(c => { c.classList.add('old'); setTimeout(() => c.remove(), 650); });
  const ln = document.createElement('p'); ln.className = 'wiz-line tour-line'; ln.innerHTML = esc(st.x).replace(/\*(.+?)\*/g, '<em>$1</em>'); bub.appendChild(ln);
  const tap = TOUR.el.querySelector('.tour-tap'); tap.hidden = true; clearTimeout(TOUR.tapT); if (!st.act) TOUR.tapT = setTimeout(() => { tap.hidden = false; }, 3500);
  // tekst staat altijd bovenaan; het besproken deel komt eronder in beeld
  if (el && !el.closest('#sheet-root') && !el.closest('#tabbar')) { const r = el.getBoundingClientRect(), vh = innerHeight, Z = tourZone(), room = vh - 100 - Z;
    const d = r.height > room ? r.top - Z - 8 : r.top - Z - (room - r.height) / 2;
    if (r.top < Z + 4 || r.bottom > vh - 96) window.scrollBy({ top: d, behavior: 'smooth' }); }
  TOUR.busy = true; tourPlace(); setTimeout(() => { TOUR.busy = false; }, 350);
}
// tekstzone bovenaan; past het besproken deel daar niet onder (bovenaan de pagina), dan staat de tekst onderaan
const tourZone = () => { const b = TOUR.el && TOUR.el.querySelector('.tour-bub'); if (!b) return 200; const l = b.lastElementChild; return 28 + (l ? l.offsetHeight : 90) + 40; };
function tourPlace() {
  if (!TOUR.el || TOUR.el.hidden) return; const el = tourTarget(), hole = TOUR.el.querySelector('.tour-hole');
  if (!el) { hole.style.cssText = `left:50%;top:55%;width:0;height:0`; TOUR.el.classList.remove('t-low'); return; }
  const r = el.getBoundingClientRect(), p = 6, vh = innerHeight, inPage = !el.closest('#sheet-root') && !el.closest('#tabbar');
  const low = inPage && !TOUR.busy ? r.top < tourZone() - 2 : TOUR.el.classList.contains('t-low');
  TOUR.el.classList.toggle('t-low', !!low && inPage);
  const top = Math.max(inPage && !low ? tourZone() : 8, r.top - p), bot = Math.min(vh - (low ? tourZone() + 60 : 8), r.bottom + p);
  hole.style.cssText = `left:${r.left - p}px;top:${top}px;width:${r.width + 2 * p}px;height:${Math.max(0, bot - top)}px`;
}
function tourTap(e) {
  e.stopPropagation(); e.preventDefault(); if (TOUR.busy) return;
  const st = TOUR.steps[TOUR.i]; if (!st) return tourEnd();
  if (st.end) return tourEnd();
  if (st.act) { const el = tourTarget(); if (!el) return tourNext(); const r = el.getBoundingClientRect();
    if (e.clientX < r.left - 8 || e.clientX > r.right + 8 || e.clientY < r.top - 8 || e.clientY > r.bottom + 8) { TOUR.el.classList.remove('nudge'); void TOUR.el.offsetWidth; TOUR.el.classList.add('nudge'); return; }
    TOUR.el.style.pointerEvents = 'none'; el.click(); TOUR.el.style.pointerEvents = '';
    TOUR.busy = true; setTimeout(() => { TOUR.busy = false; tourNext(); }, 450); return; }
  tourNext();
}
function tourAsk() {
  if (S.settings.tourDone || document.getElementById('wiz') || $('#sheet-root .sheet') || ui.tab !== 'dash' || !(S.lines.length || S.dyme.length)) return;
  openSheet(T('Rondleiding?'), `<p class="intro">${T('Wil je een korte rondleiding door de app? Je kunt hem later altijd opnieuw starten via Instellingen.')}</p>
    <button class="btn primary" data-act="tour-yes">${T('Ja, laat zien')}</button><button class="btn" data-act="tour-no">${T('Nee, bedankt')}</button>`, { kind: 'tour' });
}
// eenmalig: eerder geregistreerde overschrijdingen terug naar hun eigen post (samengevoegd met het oorspronkelijke deel)
{ const L = S.tx.filter(t => t.ovr || (t.vv && tgId(t.bud || '') === t.vv)); for (const t of L) {   // ook een 'vervangpost' naar zijn eigen post
    const orig = S.dyme.some(d => d.id === t.vv) || Object.values(S.budgets || {}).some(B => (B.dyme || []).some(d => d.id === t.vv)) ? t.vv : 'pot:' + t.vv;
    const sib = t.gid && S.tx.find(x => x.gid === t.gid && x !== t && !x.ovr && !x.vv);
    if (sib) { sib.amt = r2(sib.amt + t.amt); S.tx = S.tx.filter(x => x !== t); S.moves = S.moves.filter(m => m.txId !== t.id);
      if (!S.tx.some(x => x.gid === sib.gid && x !== sib)) { for (const f of ['gid', 'pi', 'gt']) delete sib[f]; }
      txMove(sib); }
    else { t.bud = orig; delete t.vv; delete t.ovr; txMove(t); } }
  if (L.length) save(); }
bankReturn(); setTimeout(bankAuto, 2500); setTimeout(tourAsk, 2200);
setTimeout(animBars, 50);
if (PROF.wiz && !S.settings.wizDone) { const st = $('.splash-text'); if (st) st.textContent = ''; wizStart(); }   // na het startscherm
// Opstartanimatie: ring loopt rond, daarna "Welcome back." en de app verschijnt. Tik om over te slaan.
(() => {
  const sp = $('#splash'); if (!sp) return;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let gone = false;
  const hide = () => { if (gone) return; gone = true; sp.classList.add('out'); setTimeout(() => sp.remove(), 500); };
  setTimeout(hide, reduce ? 900 : 2500);
  sp.addEventListener('click', hide);
})();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadSW = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadSW && !reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
}
window.__jb = { parseNum, parseDate, model, periods, payday, plan, get S() { return S; }, onDymeFile, get BIMP() { return BIMP; }, get BPRE() { return BPRE; } };
})();
