import * as store from "./store.js";
import { BEHEERDERS } from "./firebase-config.js";
import { ic, hydrateIcons } from "./icons.js";
import { holidaysOf, DEFAULT as FD_DEFAULT } from "./holidays.js";
import { VERSION_TEXT, BUILD } from "./version.js";
import * as prijs from "./prices.js";
import { openHelp, stopReading } from "./help.js";
import { canListen, listen, stopListening, speak, stopSpeaking, parseWhen } from "./voice.js";
import { key, parse, addDays, dayDiff, dim, sameDay, startOfWeek, toMin, pad, expand, ageOn } from "./dates.js";
import { readCalendarFile, parseIcs } from "./import.js";

// ------------------------------------------------------------ hulpjes
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (d, o) => d.toLocaleDateString("nl-NL", o);
const KLEUREN = ["#2f6fb5", "#c2416b", "#2e9e5b", "#e07b00", "#7b4fc9", "#0f9aa8", "#b5462f", "#6b8e23", "#d4a017", "#5f6b7a"];
const GEZIN_KLEUR = "#5f6b7a";
const BDAY_KLEUR = "#d6336c";
const HOUR = 56;
hydrateIcons();

// oogje bij elk wachtwoordveld: wachtwoord tonen / verbergen
document.querySelectorAll('input[type="password"]').forEach(inp => {
  const wrap = document.createElement("span");
  wrap.className = "pw-wrap";
  inp.parentNode.insertBefore(wrap, inp);
  wrap.appendChild(inp);
  const b = document.createElement("button");
  b.type = "button"; b.className = "pw-eye"; b.setAttribute("aria-label", "Wachtwoord tonen");
  b.innerHTML = ic("eye");
  b.onclick = () => {
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    b.innerHTML = ic(show ? "eyeOff" : "eye");
    b.setAttribute("aria-label", show ? "Wachtwoord verbergen" : "Wachtwoord tonen");
    inp.focus();
  };
  wrap.appendChild(b);
});

/** Huidige leeftijd in jaren, of null als onbekend. */
function ageNow(datum, jaarOnbekend) {
  if (!datum || jaarOnbekend) return null;
  const b = parse(datum), t = new Date();
  let a = t.getFullYear() - b.getFullYear();
  if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) a--;
  return a >= 0 ? a : null;
}
/** Eerstvolgende verjaardag (vandaag telt mee) + leeftijd die dan bereikt wordt. */
function nextBirthday(datum, jaarOnbekend) {
  const b = parse(datum), t = new Date(), today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  let y = t.getFullYear();
  const at = yy => new Date(yy, b.getMonth(), Math.min(b.getDate(), dim(yy, b.getMonth())));
  let d = at(y); if (d < today) d = at(++y);
  return { date: d, days: Math.round((d - today) / 86400000), age: jaarOnbekend ? null : y - b.getFullYear() };
}
const jaar = n => n === 1 ? "1 jaar" : n + " jaar";
const whenText = days => days === 0 ? "vandaag!" : days === 1 ? "morgen" : `over ${days} dagen`;

function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
}


// ------------------------------------------------------------ eigen vensters i.p.v. confirm()/alert()
/** Vraagt "Weet je het zeker?"; resolve true bij ja. */
function ask(msg, { ok = "Verwijderen", danger = true, cancel = "Annuleren" } = {}) {
  return new Promise(res => {
    const d = $("#askDlg");
    $("#askMsg").textContent = danger ? `${msg}\n\nWeet je het zeker?` : msg;
    $("#askYes").textContent = ok;
    $("#askYes").className = "btn " + (danger ? "danger-fill" : "primary");
    $("#askNo").textContent = cancel;
    $("#askNo").classList.toggle("hidden", cancel === null);
    const done = v => { d.close(); res(v); };
    $("#askYes").onclick = () => done(true);
    $("#askNo").onclick = () => done(false);
    d.oncancel = e => { e.preventDefault(); done(false); };
    d.showModal();
    setTimeout(() => $("#askNo").focus(), 50);
  });
}
/** Melding met één OK-knop. */
const notify = msg => ask(msg, { ok: "OK", danger: false, cancel: null });
/** Beheerder mag gezinsleden, hun verjaardag/e-mail, uitnodigingen en feestdagen beheren. */
const isAdmin = () => store.isDemo || (BEHEERDERS || []).map(store.normEmail).includes(state.me)
  || state.toegang.some(t => t.id === state.me && t.rol === "beheerder");
/** Superbeheerder: het vaste beheeraccount (meersamsung@gmail.com); alleen die ziet het logboek. */
const isSuper = () => store.isDemo || (BEHEERDERS || []).map(store.normEmail).includes(state.me);
const alleenLezen = () => !store.isDemo && state.toegang.some(t => t.id === state.me && t.rol === "lezen");
const ADMIN_MSG = "Alleen de beheerder kan dit wijzigen.";
// ------------------------------------------------------------ status
const saved = (() => { try { return JSON.parse(localStorage.getItem("ga-ui")) || {}; } catch { return {}; } })();
const state = {
  view: saved.view || "maand",
  dagModus: saved.dagModus || "tijdlijn",
  modi: { week: "uitgebreid", maand: "uitgebreid", jaar: "uitgebreid", ...(saved.modi || {}) },
  tab: saved.tab || "alle",
  verborgen: Array.isArray(saved.verborgen) ? saved.verborgen : [],
  bronUit: Array.isArray(saved.bronUit) ? saved.bronUit : [],   // gekoppelde agenda's ("k:<id>"), "bday" en "taak" die even uit staan   // gezinsleden waarvan de agenda even uit staat
  tlVan: Number.isInteger(saved.tlVan) ? saved.tlVan : 7,   // tijdlijn: eerste uur
  tlTot: Number.isInteger(saved.tlTot) ? saved.tlTot : 22,  // tijdlijn: laatste uur (24 = middernacht)
  cursor: new Date(),
  leden: [],
  afspraken: [],
  toegang: [],
  taken: [],
  boodschappen: [],
  koppelingen: [],
  labeltarieven: [],
  uren: { periode: "maand", labels: [], lid: "alle", groep: "label", ...(saved.uren || {}) },  // overzicht Uren
  feestdagen: null,
  me: ""
};
const rememberUi = () => { try { localStorage.setItem("ga-ui", JSON.stringify({ view: state.view, tab: state.tab, dagModus: state.dagModus, modi: state.modi, tlVan: state.tlVan, tlTot: state.tlTot, verborgen: state.verborgen, bronUit: state.bronUit, uren: { periode: state.uren.periode, labels: state.uren.labels, lid: state.uren.lid, groep: state.uren.groep } })); } catch { } };

const lid = id => state.leden.find(m => m.id === id);
const sortedLeden = () => [...state.leden].sort((a, b) => (a.volgorde ?? 99) - (b.volgorde ?? 99) || a.naam.localeCompare(b.naam));

/** Afspraken incl. automatische verjaardagen van gezinsleden, gefilterd op tabblad. */
function visibleEvents() {
  const virt = state.leden.filter(m => m.geboortedatum).map(m => ({
    id: "lid-" + m.id, lidId: m.id, virtual: true, type: "verjaardag", titel: m.naam,
    datum: m.geboortedatum, herhaling: "jaarlijks", heleDag: true, leden: [m.id]
  }));
  const fd = [];
  const y0 = state.cursor.getFullYear();
  for (let y = y0 - 1; y <= y0 + 1; y++) for (const h of holidaysOf(y, fdCfg())) {
    if (!h.off) fd.push({ id: "fd-" + h.datum, virtual: true, type: "feestdag", titel: h.naam, datum: h.datum, heleDag: true, herhaling: "geen", leden: [] });
  }
  // agenda's die met het vinkje onder de naam even uit staan: een afspraak verdwijnt pas
  // als iedereen voor wie hij is, uit staat; afspraken voor het hele gezin blijven staan
  // taken met een datum staan als hele-dag-item in de agenda
  const tk = state.taken.filter(t => t.datum && !t.klaar).map(t => ({ id: "taak-" + t.id, taakId: t.id, virtual: true, type: "taak", titel: t.titel,
    datum: t.datum, heleDag: true, herhaling: "geen", leden: t.leden || [] }));
  const uit = new Set(state.verborgen.filter(id => lid(id)));
  const bron = new Set(state.bronUit);
  const all = [...state.afspraken, ...virt, ...fd, ...tk]
    .filter(e => !(e.koppelingId && bron.has("k:" + e.koppelingId)) && !(e.type === "verjaardag" && bron.has("bday")) && !(e.type === "taak" && bron.has("taak")) && !(e.type === "feestdag" && bron.has("fd")) && !(e.type === "vakantie" && bron.has("vac")))
    .filter(e => !uit.size || !e.leden?.length || e.leden.some(id => !uit.has(id)));
  if (state.tab === "alle") return all;
  return all.filter(e => !e.leden?.length || e.leden.includes(state.tab));
}

const VAC_KLEUR = "#e07b00";
const FD_KLEUR = "#a8326e";
const fdCfg = () => state.feestdagen || FD_DEFAULT;
/** Privé-afspraak van iemand anders: alleen het tijdvak is zichtbaar. */
const isBusy = ev => (ev.zichtbaarheid === "bezet" || ev.zichtbaarheid === "betrokkenen")
  && !ev._eigen && !ev._lezer && store.normEmail(ev.eigenaar) !== state.me;
const isPrivate = ev => !!ev.zichtbaarheid && ev.zichtbaarheid !== "alles";
const VIS_IC = { betrokkenen: "users", bezet: "lock", prive: "eyeOff" };
const visIc = (ev, cls) => ic(VIS_IC[ev.zichtbaarheid] || "lock", cls);
/** Mag ik deze afspraak wijzigen? Afgeschermde afspraken alleen door de maker. */
const canEdit = ev => !ev || !isPrivate(ev) || ev._eigen || !ev.eigenaar || store.normEmail(ev.eigenaar) === state.me;
const ownerName = email => state.leden.find(m => m.email && m.email === store.normEmail(email))?.naam || (email ? String(email).split("@")[0] : "iemand");
const colorOf = ev => ev.type === "verjaardag" ? BDAY_KLEUR : ev.type === "vakantie" ? VAC_KLEUR : ev.type === "feestdag" ? FD_KLEUR : (lid(ev.leden?.[0])?.kleur || GEZIN_KLEUR);
/** Rondje met pasfoto of beginletter in de eigen kleur. */
const avHtml = (m, cls = "") => m.foto
  ? `<span class="av photo ${cls}" style="--c:${m.kleur};background-image:url('${m.foto}')" title="${esc(m.naam)}"></span>`
  : `<span class="av ${cls}" style="background:${m.kleur}" title="${esc(m.naam)}">${esc(m.naam.charAt(0).toUpperCase())}</span>`;
const ledenOf = ev => (ev.leden || []).map(lid).filter(Boolean);
/** Alle personen van een afspraak, elk met eigen kleur (en foto). */
const whoHtml = ev => {
  const l = ledenOf(ev);
  if (!l.length) return ev.type === "feestdag" || ev.type === "verjaardag" ? "" : `<span class="pchip gezin">Hele gezin</span>`;
  return l.map(m => `<span class="pchip" style="--c:${m.kleur}">${avHtml(m, "xs")}${esc(m.naam)}</span>`).join("");
};
/** Kleurstreep links: één kleur, of meerdere kleuren onder elkaar bij meer personen. */
const stripeOf = ev => {
  const l = ledenOf(ev);
  if (l.length < 2 || ev.type === "verjaardag" || ev.type === "vakantie") return "";
  const n = l.length;
  return `--stripe:linear-gradient(to bottom, ${l.map((m, i) => `${m.kleur} ${i / n * 100}% ${(i + 1) / n * 100}%`).join(", ")});`;
};
const whoOf = ev => {
  const n = (ev.leden || []).map(id => lid(id)?.naam).filter(Boolean);
  return n.length ? n.join(", ") : ev.type === "verjaardag" || ev.type === "feestdag" ? "" : "Hele gezin";
};
const labelOf = (o) => {
  const { ev, start } = o;
  if (ev.type === "verjaardag") {
    const a = ageOn(ev, start);
    return `${ev.titel}${a !== null && a >= 0 ? ` wordt ${a}` : ""}`;
  }
  if (isBusy(ev)) return "Bezet";
  return ev.titel;
};
const timeOf = o => {
  const { ev } = o;
  if (ev.type === "verjaardag" || ev.heleDag) return "hele dag";
  if (o.multi && !o.first) return "…";
  return ev.start || "";
};

function itemHtml(o) {
  const { ev } = o;
  return `<button class="item ${ev.type === "verjaardag" ? "bday" : ev.type === "vakantie" ? "vac" : ev.type === "feestdag" ? "hol" : ""} ${isBusy(ev) ? "busy" : ""}" style="--c:${colorOf(ev)};${stripeOf(ev)}" data-ev="${esc(ev.id)}" data-occ="${key(o.start)}">
    <span class="time">${esc(timeOf(o))}${!ev.heleDag && ev.eind && ev.type !== "verjaardag" && !(o.multi && !o.first) ? `<br>${esc(ev.eind)}` : ""}</span>
    <span class="body"><span class="t">${ev.type === "taak" ? ic("check", "bd-ic") : ev.type === "verjaardag" ? (ev.foto ? `<span class="av photo xs bdav" style="--c:#d6336c;background-image:url('${ev.foto}')"></span>` : ic("cake", "bd-ic")) : ev.type === "vakantie" ? ic("sun", "vac-ic") : ev.type === "feestdag" ? ic("flag", "fd-ic") : isPrivate(ev) ? visIc(ev, "lock-ic") : ""}${esc(labelOf(o))}${lbTag(ev)}</span>
    <span class="who">${whoHtml(ev)}${ev.notitie ? `<span class="note">${esc(ev.notitie)}</span>` : ""}${ev.locatie && !isBusy(ev) ? `<span class="loc" data-maps="${esc(ev.locatie)}">${ic("pin")}${esc(ev.locatie)}</span>` : ""}${ev.herhaling && ev.herhaling !== "geen" && ev.type !== "verjaardag" ? ic("repeat", "mini-ic") : ""}</span>${ev.bijlagen?.length && !isBusy(ev) ? `<span class="atts">${ev.bijlagen.slice(0, 4).map((b, i) => `<span class="att-thumb" data-att="${esc(ev.id)}" data-i="${i}" style="background-image:url('${b.data}')"></span>`).join("")}</span>` : ""}</span>
  </button>`;
}

// ------------------------------------------------------------ tabbladen
/** Het gezinslid dat bij het ingelogde account hoort (op e-mailadres). */
const ikZelf = () => state.leden.find(m => m.email && store.normEmail(m.email) === state.me) || null;
function renderGezinsNaam() {
  const n = (state.algemeen?.gezinsnaam || "").trim();
  $("#gezinsNaam").textContent = n;
  document.title = n ? `Gezinsagenda ${n}` : "GA Gezinsagenda";
}
function renderTabs() {
  renderGezinsNaam();
  // eigen agenda met naam; de anderen alleen als rondje (foto of beginletter)
  const eigen = ikZelf();
  const anderen = sortedLeden().filter(m => m !== eigen);
  if (state.tab !== "alle" && !lid(state.tab)) state.tab = "alle";
  const uit = new Set(state.verborgen);
  const vink = (id, aan, label, kleur) => `<button type="button" class="tabvink ${aan ? "aan" : ""}" style="--tabc:${kleur}" data-vink="${esc(id)}" role="switch" aria-checked="${aan}" aria-label="${esc(label)}" title="${esc(label)}">${aan ? ic("tick") : ""}</button>`;
  const tab = (t, metNaam) => `<span class="tabcol ${uit.has(t.id) ? "uit" : ""}">
    <button class="tab ${metNaam ? "" : "mini"} ${state.tab === t.id ? "on" : ""}" style="--tabc:${t.kleur}" data-tab="${esc(t.id)}" role="tab" aria-label="${esc(t.naam)}" title="${esc(t.naam)}${ageNow(t.geboortedatum) !== null ? " (" + ageNow(t.geboortedatum) + ")" : ""}">
      ${avHtml(t)}${metNaam ? esc(t.naam) : ""}
      ${metNaam && ageNow(t.geboortedatum) !== null ? `<span class="age">${ageNow(t.geboortedatum)}</span>` : ""}
    </button>${vink(t.id, !uit.has(t.id), (uit.has(t.id) ? "Agenda van " : "Agenda verbergen van ") + t.naam + (uit.has(t.id) ? " weer tonen" : ""), t.kleur)}</span>`;
  const allesAan = !state.verborgen.some(id => lid(id));
  $("#memberTabs").innerHTML =
    `<span class="tabcol"><button class="tab mini alle ${state.tab === "alle" ? "on" : ""}" data-tab="alle" role="tab" aria-label="Iedereen" title="Iedereen">${ic("users")}</button>${vink("alle", allesAan, allesAan ? "Alle agenda's verbergen (gezinsafspraken blijven staan)" : "Alle agenda's weer tonen", "var(--accent)")}</span>` +
    (eigen ? tab(eigen, true) : "") + anderen.map(m => tab(m, false)).join("") + bronSchakelaars();
}

/** Eén knop (>>) achter het laatste gezinslid; die klapt uit met extra filters: gekoppelde agenda's, verjaardagen, feestdagen, taken. */
let bronOpen = false;
function bronLijst() {
  const kop = [...new Map(state.afspraken.filter(e => e.koppelingId).map(e => [e.koppelingId, e.koppelingNaam || "Gekoppelde agenda"])).entries()];
  return [...kop.map(([id, naam]) => ["k:" + id, /afval/i.test(naam) ? "trash" : "repeat", naam, "#64748b"]),
    ["bday", "cake", "Verjaardagen", BDAY_KLEUR], ["fd", "flag", "Feestdagen", FD_KLEUR], ["vac", "sun", "Vakanties", VAC_KLEUR], ["taak", "check", "Taken met een datum", "#2f6fb5"]];
}
function bronSchakelaars() {
  const lijst = bronLijst(), uit = lijst.filter(([k]) => state.bronUit.includes(k)).length;
  return `<span class="bron-scheid" aria-hidden="true"></span><span class="tabcol bron"><button type="button" class="bronknop ${bronOpen ? "open" : ""} ${uit ? "filtert" : ""}" data-bronmenu aria-expanded="${bronOpen}" aria-label="Meer filters" title="Meer filters">${ic("chevronsRight")}${uit ? `<b class="bron-tel">${uit}</b>` : ""}</button></span>`;
}
function renderBronPaneel() {
  const p = $("#bronPaneel");
  p.classList.toggle("hidden", !bronOpen);
  if (!bronOpen) return;
  const uit = new Set(state.bronUit);
  p.innerHTML = `<div class="bron-kop"><b>Wat staat er in de agenda?</b><button type="button" class="lnk" data-bronalles>${state.bronUit.length ? "Alles aan" : "Alles uit"}</button></div>` +
    bronLijst().map(([k, icoon, naam, kleur]) => { const aan = !uit.has(k);
      return `<button type="button" class="bron-rij ${aan ? "" : "uit"}" data-bron="${esc(k)}" role="switch" aria-checked="${aan}" style="--tabc:${kleur}"><span class="bron-ic">${ic(icoon)}</span><span class="bron-naam">${esc(naam)}</span><span class="tabvink ${aan ? "aan" : ""}">${aan ? ic("tick") : ""}</span></button>`; }).join("");
  const kop = document.querySelector(".topbar").getBoundingClientRect();
  p.style.top = kop.bottom + "px";
}
$("#bronPaneel").addEventListener("click", e => {
  if (e.target.closest("[data-bronalles]")) { state.bronUit = state.bronUit.length ? [] : bronLijst().map(([k]) => k); rememberUi(); return render(true); }
  const r = e.target.closest("[data-bron]"); if (!r) return;
  const k = r.dataset.bron; state.bronUit = state.bronUit.includes(k) ? state.bronUit.filter(x => x !== k) : [...state.bronUit, k];
  rememberUi(); render(true);
});
document.addEventListener("click", e => {
  if (!bronOpen || e.target.closest("#bronPaneel") || e.target.closest("[data-bronmenu]")) return;
  bronOpen = false; renderTabs(); renderBronPaneel();
}, true);
$("#memberTabs").addEventListener("click", e => {
  if (e.target.closest("[data-bronmenu]")) { bronOpen = !bronOpen; renderTabs(); return renderBronPaneel(); }
  const v = e.target.closest("[data-vink]");
  if (v) {
    const id = v.dataset.vink;
    if (id === "alle") state.verborgen = state.verborgen.some(x => lid(x)) ? [] : state.leden.map(m => m.id);
    else state.verborgen = state.verborgen.includes(id) ? state.verborgen.filter(x => x !== id) : [...state.verborgen, id];
    rememberUi(); return render(true);
  }
  const b = e.target.closest("[data-tab]"); if (!b) return;
  const id = b.dataset.tab;
  if (id === "+") return openMember(null);
  if (id === state.tab && id !== "alle") return openMember(lid(id)); // nogmaals tikken = bewerken
  state.tab = id; rememberUi(); render();
  b.scrollIntoView({ inline: "center", behavior: "smooth", block: "nearest" });
});

// ------------------------------------------------------------ weergaven
let keepScroll = false;
function render(keep = false) {
  keepScroll = keep;
  renderTabs(); renderBronPaneel(); renderAppsBtn();
  document.querySelectorAll(".viewbar button").forEach(b => b.classList.toggle("on", b.dataset.view === state.view));
  const y = $("#view").scrollTop;
  const lijst = state.view === "taken" || state.view === "boodschappen" || state.view === "uren";
  document.body.classList.toggle("lijst-view", lijst);
  document.body.classList.toggle("alleen-lezen", alleenLezen());
  $("#modeBar").innerHTML = state.view === "dag" ? dagSeg() : ["week", "maand", "jaar"].includes(state.view) ? modusSeg(state.view) : "";
  ({ dag: renderDay, week: renderWeek, maand: renderMonth, jaar: renderYear, taken: renderTaken, boodschappen: renderBoodschappen, uren: renderUren })[state.view]();
  if (keep) $("#view").scrollTop = y;
}

const DAG_MODI = [["tijdlijn", "Tijdlijn"], ["uitgebreid", "Uitgebreid"], ["compact", "Compact"]];
/** Keuze Uitgebreid / Compact voor week, maand en jaar. */
const MODUS_IC = { tijdlijn: ["timeline", "Tijdlijn"], uitgebreid: ["listBig", "Uitgebreid"], compact: ["listSmall", "Compact"] };
const modusSeg = v => ["uitgebreid", "compact"].map(k => `<button type="button" data-modus="${k}" class="mode-btn ${state.modi[v] === k ? "on" : ""}" aria-label="${MODUS_IC[k][1]}" title="${MODUS_IC[k][1]}">${ic(MODUS_IC[k][0])}</button>`).join("");
/** Lijst per dag (voor maand/jaar uitgebreid). */
function dagLijst(map, from, to, kop) {
  let out = "";
  for (let d = new Date(from); d <= to; d = addDays(d, 1)) {
    const list = map.get(key(d)) || []; if (!list.length) continue;
    out += `<section class="wday ${sameDay(d, new Date()) ? "today" : ""}"><h3 data-day="${key(d)}"><span>${fmt(d, { weekday: "long", day: "numeric", month: kop ? "long" : "short" })}</span><span class="muted">›</span></h3>${list.map(compactHtml).join("")}</section>`;
  }
  return out;
}
const dagSeg = () => DAG_MODI.map(([k, t]) => `<button type="button" data-dagmodus="${k}" class="mode-btn ${state.dagModus === k ? "on" : ""}" aria-label="${t}" title="${t}">${ic(MODUS_IC[k][0])}</button>`).join("");
const startMin = o => (o.ev.type === "verjaardag" || o.ev.heleDag || (o.multi && !o.first)) ? -1 : toMin(o.ev.start);

/** Dagoverzicht als lijst: uitgebreid (alle details) of compact (één regel per afspraak). */
function renderDayList(d, list) {
  const items = [...list].sort((a, b) => startMin(a) - startMin(b));
  const now = new Date(), nowM = sameDay(now, d) ? now.getHours() * 60 + now.getMinutes() : -2;
  const personen = new Set(items.flatMap(o => o.ev.leden || []));
  let html = "";
  if (!items.length) return html + `<p class="empty">${ic("calendar", "empty-ic")}Niets gepland</p>`;
  const n = items.filter(o => o.ev.type !== "feestdag").length;
  html += `<p class="daysum">${n} ${n === 1 ? "item" : "items"}${personen.size ? ` · ${personen.size} ${personen.size === 1 ? "persoon" : "personen"}` : ""}</p>`;
  let nuGezet = nowM < 0;
  const nuLijn = () => { nuGezet = true; return `<div class="nowrow"><span>nu ${pad(now.getHours())}:${pad(now.getMinutes())}</span></div>`; };
  html += `<div class="daylist ${state.dagModus}">`;
  for (const o of items) {
    if (!nuGezet && startMin(o) >= 0 && startMin(o) > nowM) html += nuLijn();
    html += state.dagModus === "compact" ? compactHtml(o) : itemHtml(o);
  }
  if (!nuGezet) html += nuLijn();
  return html + `</div>`;
}
/** Kleine plaatjes (foto's en krabbels) bij een afspraak; tik opent ze schermvullend. */
function thumbsHtml(ev, max = 3, size = 0) {
  if (!ev.bijlagen?.length || isBusy(ev)) return "";
  const st = size ? `width:${size}px;height:${size}px;` : "";
  return `<span class="mthumbs">${ev.bijlagen.slice(0, max).map((b, i) => `<span class="att-thumb" data-att="${esc(ev.id)}" data-i="${i}" style="${st}background-image:url('${b.data}')"></span>`).join("")}${ev.bijlagen.length > max ? `<span class="att-more">+${ev.bijlagen.length - max}</span>` : ""}</span>`;
}
function compactHtml(o) {
  const { ev } = o, l = ledenOf(ev);
  const t = timeOf(o) === "hele dag" ? "hele dag" : `${esc(timeOf(o))}${!ev.heleDag && ev.eind && !(o.multi && !o.first) ? `–${esc(ev.eind)}` : ""}`;
  const icn = ev.type === "taak" ? ic("check", "mini-ic") : ev.type === "verjaardag" ? ic("cake", "mini-ic") : ev.type === "vakantie" ? ic("sun", "mini-ic") : ev.type === "feestdag" ? ic("flag", "mini-ic") : isPrivate(ev) ? visIc(ev, "mini-ic") : "";
  return `<button class="crow ${isBusy(ev) ? "busy" : ""}" style="--c:${colorOf(ev)}" data-ev="${esc(ev.id)}" data-occ="${key(o.start)}">
    <span class="ct">${t}</span><span class="cdot"></span><span class="cti">${icn}${esc(labelOf(o))}${lbTag(ev)}</span>
    ${ev.locatie && !isBusy(ev) ? `<span class="cloc" data-maps="${esc(ev.locatie)}">${ic("pin")}<span>${esc(ev.locatie)}</span></span>` : ""}${thumbsHtml(ev, 2)}<span class="cav">${l.map(m => avHtml(m, "xs")).join("")}</span></button>`;
}

function renderDay() {
  const c0 = state.cursor, d = new Date(c0.getFullYear(), c0.getMonth(), c0.getDate());
  $("#periodTitle").textContent = fmt(d, { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
  const list = expand(visibleEvents(), d, d).get(key(d)) || [];
  if (state.dagModus !== "tijdlijn") {
    $("#view").innerHTML = renderDayList(d, list);
    if (!keepScroll) $("#view").scrollTop = 0;
    return;
  }
  const allDay = list.filter(o => o.ev.type === "verjaardag" || o.ev.heleDag || o.multi);
  const timed = list.filter(o => !allDay.includes(o));

  let h0 = state.tlVan, h1 = Math.max(state.tlVan + 1, state.tlTot);
  for (const o of timed) {
    h0 = Math.min(h0, Math.floor(toMin(o.ev.start) / 60));
    h1 = Math.max(h1, Math.ceil(toMin(o.ev.eind || o.ev.start) / 60));
  }
  h1 = Math.min(24, Math.max(h1, h0 + 1));

  // overlap-indeling in kolommen
  const blocks = timed.map(o => {
    const s = toMin(o.ev.start); let e = toMin(o.ev.eind); if (e <= s) e = s + 60;
    return { o, s, e };
  }).sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [], clusterEnd = -1;
  const flush = () => {
    const cols = [];
    for (const b of cluster) {
      let c = cols.findIndex(end => end <= b.s);
      if (c < 0) { c = cols.length; cols.push(0); }
      cols[c] = b.e; b.col = c;
    }
    cluster.forEach(b => b.cols = cols.length);
    cluster = [];
  };
  for (const b of blocks) {
    if (b.s >= clusterEnd && cluster.length) flush();
    cluster.push(b); clusterEnd = Math.max(clusterEnd, b.e);
  }
  if (cluster.length) flush();

  let html = (allDay.length ? `<div class="allday">${allDay.map(itemHtml).join("")}</div>` : "");
  html += `<div class="timeline" style="height:${(h1 - h0) * HOUR}px">`;
  for (let h = h0; h < h1; h++) html += `<div class="hour"><span>${pad(h)}:00</span></div>`;
  for (const b of blocks) {
    const top = (b.s - h0 * 60) / 60 * HOUR;
    const height = Math.max(26, (b.e - b.s) / 60 * HOUR - 2);
    const w = 100 / b.cols;
    const tsz = Math.max(18, Math.min(44, height - 8));
    const th = b.cols <= 2 ? thumbsHtml(b.o.ev, b.cols > 1 ? 1 : 3, tsz) : "";
    const thN = th ? Math.min(b.o.ev.bijlagen.length, b.cols > 1 ? 1 : 3) : 0;
    html += `<button class="block ${th ? "has-th" : ""} ${isBusy(b.o.ev) ? "busy" : ""} ${canDrag(b.o.ev) ? "drag" : ""} ${ledenOf(b.o.ev).length > 1 ? "multi" : ""}" data-h0="${h0}" data-dur="${b.e - b.s}" data-ev="${esc(b.o.ev.id)}" data-occ="${key(b.o.start)}"
      style="--c:${colorOf(b.o.ev)};${stripeOf(b.o.ev)}${thN ? `padding-right:${thN * (tsz + 3) + 8}px;` : ""}top:${top}px;height:${height}px;left:calc(${b.col * w}% + 3px);width:calc(${w}% - 6px)">
      <b>${isPrivate(b.o.ev) ? visIc(b.o.ev, "mini-ic") + " " : ""}${esc(labelOf(b.o))}${lbTag(b.o.ev)}</b><span class="btime">${esc(b.o.ev.start)}–${esc(b.o.ev.eind || "")}</span>${b.o.ev.locatie && !isBusy(b.o.ev) ? `<span class="bloc" data-maps="${esc(b.o.ev.locatie)}">${ic("pin")}${esc(b.o.ev.locatie)}</span>` : ""}<span class="bavs">${ledenOf(b.o.ev).length ? ledenOf(b.o.ev).map(m => avHtml(m, "xs")).join("") : "Hele gezin"}</span>${th}</button>`;
  }
  const now = new Date();
  if (sameDay(now, d)) {
    const m = now.getHours() * 60 + now.getMinutes();
    if (m >= h0 * 60 && m <= h1 * 60) html += `<div class="nowline" style="top:${(m - h0 * 60) / 60 * HOUR}px"></div>`;
  }
  html += `</div>`;
  if (!list.length) html = `<p class="empty">${ic("calendar", "empty-ic")}Niets gepland</p>` + html;
  $("#view").innerHTML = html;
  // scroll naar 'nu' of eerste afspraak
  if (keepScroll) return;
  const first = $("#view .block, #view .nowline");
  $("#view").scrollTop = first ? Math.max(0, first.offsetTop - 120) : 0;
}

function renderWeek() {
  const s = startOfWeek(state.cursor), e = addDays(s, 6);
  const sameMonth = s.getMonth() === e.getMonth();
  $("#periodTitle").innerHTML = `Week ${isoWeek(s)}<small>${s.getDate()}${sameMonth ? "" : " " + fmt(s, { month: "short" })} – ${fmt(e, { day: "numeric", month: "short" })}</small>`;
  const map = expand(visibleEvents(), s, e);
  const today = new Date();
  const compact = state.modi.week === "compact";
  let html = `<div class="week ${compact ? "compact" : ""}">`;
  for (let i = 0; i < 7; i++) {
    const d = addDays(s, i), list = map.get(key(d)) || [];
    html += `<section class="wday ${sameDay(d, today) ? "today" : ""}">
      <h3 data-day="${key(d)}"><span>${fmt(d, { weekday: "long", day: "numeric", month: "short" })}</span><span class="muted">›</span></h3>
      ${list.length ? list.map(compact ? compactHtml : itemHtml).join("") : `<div class="none">—</div>`}
    </section>`;
  }
  $("#view").innerHTML = html + `</div>`;
  if (!keepScroll) $("#view").scrollTop = 0;
}

function renderMonth() {
  const c = state.cursor, y = c.getFullYear(), m = c.getMonth();
  $("#periodTitle").textContent = fmt(c, { month: "long", ...(y !== new Date().getFullYear() ? { year: "numeric" } : {}) });
  const first = new Date(y, m, 1);
  const gridStart = startOfWeek(first);
  const weeks = Math.ceil((((first.getDay() + 6) % 7) + dim(y, m)) / 7);
  const gridEnd = addDays(gridStart, weeks * 7 - 1);
  const map = expand(visibleEvents(), gridStart, gridEnd);
  const today = new Date();
  const max = window.innerWidth >= 700 ? 4 : 3;
  const mCompact = state.modi.maand === "compact";
  let html = `<div class="month ${mCompact ? "compact" : ""}">` + ["ma", "di", "wo", "do", "vr", "za", "zo"].map(d => `<div class="dow">${d}</div>`).join("");
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(gridStart, i), list = map.get(key(d)) || [];
    html += `<button class="mcell ${d.getMonth() !== m ? "other" : ""} ${sameDay(d, today) ? "today" : ""}" data-day="${key(d)}">
      <span class="n">${d.getDate()}</span>
      ${mCompact ? `<span class="mdots">${list.slice(0, 6).map(o => `<i style="background:${colorOf(o.ev)}"></i>`).join("")}${list.length > 6 ? "<b>+</b>" : ""}</span>` : list.slice(0, max).map(o => `<span class="bar" style="--c:${colorOf(o.ev)}">${ledenOf(o.ev).length > 1 ? `<span class="bdots">${ledenOf(o.ev).map(m => `<i style="background:${m.kleur}"></i>`).join("")}</span>` : ""}${o.ev.type === "taak" ? ic("check", "mini-ic") : o.ev.type === "verjaardag" ? ic("cake", "mini-ic") : o.ev.type === "vakantie" ? ic("sun", "mini-ic") : o.ev.type === "feestdag" ? ic("flag", "mini-ic") : isPrivate(o.ev) ? ic("lock", "mini-ic lk") : ""}${esc(o.ev.type === "verjaardag" ? o.ev.titel : (o.ev.heleDag || o.multi || max < 4 ? "" : (o.ev.start || "") + " ") + labelOf(o))}</span>`).join("")}
      ${!mCompact && list.length > max ? `<span class="more">+${list.length - max} meer</span>` : ""}
    </button>`;
  }
  html += `</div>`;
  if (!mCompact) {
    const lijst = dagLijst(map, first, new Date(y, m, dim(y, m)));
    html += `<div class="week month-list">${lijst || `<p class="empty">Niets gepland deze maand.</p>`}</div>`;
  }
  $("#view").innerHTML = html;
  if (!keepScroll) $("#view").scrollTop = 0;
}

function renderYear() {
  const y = state.cursor.getFullYear();
  $("#periodTitle").textContent = String(y);
  const from = new Date(y, 0, 1), to = new Date(y, 11, 31);
  const map = expand(visibleEvents(), from, to);
  const today = new Date();
  const yUit = state.modi.jaar === "uitgebreid";
  let html = `<div class="year">`;
  for (let m = 0; m < 12; m++) {
    const first = new Date(y, m, 1), off = (first.getDay() + 6) % 7;
    let cells = "";
    for (let i = 0; i < off; i++) cells += `<span></span>`;
    for (let d = 1; d <= dim(y, m); d++) {
      const dt = new Date(y, m, d), list = map.get(key(dt)) || [];
      const bd = list.some(o => o.ev.type === "verjaardag");
      const vc = list.some(o => o.ev.type === "vakantie");
      const fdd = list.some(o => o.ev.type === "feestdag");
      const cls = [bd ? "bd" : vc ? "vc" : list.some(o => o.ev.type !== "feestdag") ? "has" : "", fdd ? "fd" : "", sameDay(dt, today) ? "td" : ""].join(" ");
      cells += `<span class="${cls}">${d}</span>`;
    }
    html += `<button class="mini" data-month="${m}"><h4>${fmt(first, { month: "long" })}</h4><div class="g">${cells}</div></button>`;
  }
  html += `</div>`;

  // verjaardagenlijst van dit jaar
  const bdays = [];
  for (const [k, list] of map) for (const o of list) if (o.ev.type === "verjaardag" && o.first) bdays.push({ k, o });
  bdays.sort((a, b) => a.k.localeCompare(b.k));
  if (yUit) {
    for (let m = 0; m < 12; m++) {
      const lijst = dagLijst(map, new Date(y, m, 1), new Date(y, m, dim(y, m)));
      if (lijst) html += `<h3 class="ymonth" data-month="${m}">${cap(fmt(new Date(y, m, 1), { month: "long" }))}</h3><div class="week">${lijst}</div>`;
    }
  } else if (bdays.length) {
    html += `<div class="bdlist"><h3>${ic("cake")}Verjaardagen in ${y}</h3>` +
      bdays.map(({ k, o }) => itemHtml({ ...o, start: parse(k) }).replace(`<span class="time">hele dag`, `<span class="time">${fmt(parse(k), { day: "numeric", month: "short" })}`)).join("") +
      `</div>`;
  }
  $("#view").innerHTML = html;
  if (!keepScroll) $("#view").scrollTop = 0;
}

$("#modeBar").addEventListener("click", e => {
  const dm = e.target.closest("[data-dagmodus]");
  if (dm) { state.dagModus = dm.dataset.dagmodus; rememberUi(); return render(); }
  const mo = e.target.closest("[data-modus]");
  if (mo) { state.modi = { ...state.modi, [state.view]: mo.dataset.modus }; rememberUi(); return render(); }
});

// ------------------------------------------------------------ navigatie
function move(dir) {
  if (state.view === "taken" || state.view === "boodschappen" || state.view === "uren") return;
  const c = state.cursor;
  state.cursor = {
    dag: () => addDays(c, dir),
    week: () => addDays(c, 7 * dir),
    maand: () => new Date(c.getFullYear(), c.getMonth() + dir, 1),
    jaar: () => new Date(c.getFullYear() + dir, c.getMonth(), 1)
  }[state.view]();
  render();
}
$("#prevBtn").onclick = () => move(-1);
$("#nextBtn").onclick = () => move(1);
$("#todayBtn").onclick = () => { state.cursor = new Date(); render(); };
$("#periodTitle").onclick = () => { state.cursor = new Date(); render(); };
document.querySelectorAll(".viewbar button").forEach(b => b.onclick = () => { state.view = b.dataset.view; rememberUi(); render(); });

// vegen
let tx = 0, ty = 0;
// ------------------------------------------------------------ slepen in de tijdlijn
/** Een afspraak verslepen: even vasthouden, dan omhoog (eerder) of omlaag (later). Stappen van 5 minuten. */
const canDrag = ev => ev && !ev.virtual && ev.type === "afspraak" && !ev.heleDag && !ev.einde && !isBusy(ev) && canEdit(ev);
const STAP = 5, HOLD_MS = 350;
const hhmm = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
let drag = null, dragJustEnded = false;
$("#view").addEventListener("pointerdown", e => {
  const el = e.target.closest(".block.drag");
  if (!el || e.button > 0) return;
  const d = { el, id: el.dataset.ev, y0: e.clientY, x0: e.clientX, top0: el.offsetTop, h0: +el.dataset.h0, dur: +el.dataset.dur, on: false, pid: e.pointerId };
  d.timer = setTimeout(() => {
    d.on = true;
    el.classList.add("dragging");
    try { el.setPointerCapture(d.pid); } catch { }
    navigator.vibrate?.(15);
  }, e.pointerType === "mouse" ? 150 : HOLD_MS);
  drag = d;
});
$("#view").addEventListener("pointermove", e => {
  if (!drag) return;
  const dy = e.clientY - drag.y0;
  if (!drag.on) {
    if (Math.abs(dy) > 8 || Math.abs(e.clientX - drag.x0) > 8) { clearTimeout(drag.timer); drag = null; }
    return;
  }
  const h = $("#view .timeline").offsetHeight;
  let top = Math.max(0, Math.min(h - 10, drag.top0 + dy));
  let m = Math.round((drag.h0 * 60 + top / HOUR * 60) / STAP) * STAP;
  m = Math.max(0, Math.min(24 * 60 - drag.dur, m));
  drag.min = m;
  drag.el.style.top = ((m - drag.h0 * 60) / 60 * HOUR) + "px";
  drag.el.querySelector(".btime").textContent = `${hhmm(m)}–${hhmm(Math.min(m + drag.dur, 24 * 60 - 1))}`;
});
// tijdens slepen niet scrollen of vegen
$("#view").addEventListener("touchmove", e => { if (drag?.on) e.preventDefault(); }, { passive: false });
const endDrag = async e => {
  if (!drag) return;
  const d = drag; drag = null;
  clearTimeout(d.timer);
  if (!d.on) return;
  dragJustEnded = true; setTimeout(() => dragJustEnded = false, 400);
  d.el.classList.remove("dragging");
  const ev = state.afspraken.find(x => x.id === d.id);
  if (e.type === "pointercancel" || d.min == null || !ev || hhmm(d.min) === ev.start) return render(true);
  const start = hhmm(d.min), eind = hhmm(Math.min(d.min + d.dur, 24 * 60 - 1));
  if (ev.herhaling && ev.herhaling !== "geen"
    && !await ask(`"${ev.titel}" en alle herhalingen verplaatsen naar ${start}?`, { ok: "Verplaatsen", danger: false })) return render(true);
  try {
    await store.saveEvent({ ...ev, start, eind, _vorig: ev.zichtbaarheid, lezers: ev.lezers });
  } catch (err) { notify("Verplaatsen mislukt: " + err.message); render(true); }
};
$("#view").addEventListener("pointerup", endDrag);
$("#view").addEventListener("pointercancel", endDrag);
$("#view").addEventListener("contextmenu", e => { if (e.target.closest(".block.drag")) e.preventDefault(); });

$("#view").addEventListener("touchstart", e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
$("#view").addEventListener("touchend", e => {
  const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
  if (dragJustEnded || drag?.on) return;
  if (Math.abs(dx) > 70 && Math.abs(dy) < 50) move(dx < 0 ? 1 : -1);
}, { passive: true });

// klikken in de weergave
$("#view").addEventListener("click", e => {
  if (dragJustEnded) return;
  const mo = e.target.closest("[data-modus]");
  if (mo) { state.modi = { ...state.modi, [state.view]: mo.dataset.modus }; rememberUi(); return render(); }
  const dm = e.target.closest("[data-dagmodus]");
  if (dm) { state.dagModus = dm.dataset.dagmodus; rememberUi(); return render(); }
  const mp = e.target.closest("[data-maps]");
  if (mp) return window.open(mapsUrl(mp.dataset.maps), "_blank", "noopener");
  const att = e.target.closest("[data-att]");
  if (att) { const evx = state.afspraken.find(x => x.id === att.dataset.att); if (evx) return openViewer(evx.bijlagen, +att.dataset.i); }
  const ev = e.target.closest("[data-ev]");
  if (ev) {
    const id = ev.dataset.ev;
    if (id.startsWith("lid-")) return openMember(lid(id.slice(4)));
    if (id.startsWith("fd-")) return;
    if (id.startsWith("taak-")) { const t = state.taken.find(x => x.id === id.slice(5)); return t ? openTask(t) : undefined; }
    const found = state.afspraken.find(x => x.id === id);
    if (found && isBusy(found)) return notify(`${found.zichtbaarheid === "betrokkenen" ? "Afspraak alleen voor de betrokkenen" : "Privé-afspraak"} van ${ownerName(found.eigenaar)}.\nJe ziet alleen dat ${whoOf(found) === "Hele gezin" ? "het gezin" : whoOf(found)} dan bezet is.`);
    return openEvent(found);
  }
  const day = e.target.closest("[data-day]");
  if (day) { state.cursor = parse(day.dataset.day); state.view = "dag"; rememberUi(); return render(); }
  const mon = e.target.closest("[data-month]");
  if (mon) { state.cursor = new Date(state.cursor.getFullYear(), +mon.dataset.month, 1); state.view = "maand"; rememberUi(); render(); }
});

// ------------------------------------------------------------ dialogen
document.querySelectorAll("dialog").forEach(d => {
  d.addEventListener("click", e => {
    if (e.target.closest("[data-close]")) return d.close();
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  });
});

// --- afspraak
let editing = null, evType = "afspraak", chosen = new Set();
const setType = t => {
  evType = t;
  document.body.classList.toggle("type-verjaardag", t === "verjaardag");
  document.body.classList.toggle("type-vakantie", t === "vakantie");
  const V = t === "vakantie";
  document.querySelectorAll("#typeSeg button").forEach(b => b.classList.toggle("on", b.dataset.type === t));
  $("#titelLabel").textContent = t === "verjaardag" ? "Naam" : V ? "Bestemming / omschrijving" : "Titel";
  $("#datumLabel").textContent = t === "verjaardag" ? "Geboortedatum" : V ? "Van" : "Datum";
  $("#eindeLabel").textContent = V ? "Tot en met" : "t/m";
  $("#ledenLegend").textContent = t === "verjaardag" ? "Familie van (optioneel)" : V ? "Wie gaat er op vakantie?" : "Voor wie?";
  $("#ledenHint").textContent = t === "verjaardag" ? "Bijv. opa van Sanne: kies Sanne. Leeg laten mag." : "Niemand gekozen = hele gezin";
};
document.querySelectorAll("#typeSeg button").forEach(b => b.onclick = () => setType(b.dataset.type));
let vis = "alles";
const VIS_HINT = {
  alles: "Het hele gezin ziet alles.",
  betrokkenen: "De gekozen personen (met e-mailadres) zien alles. De rest ziet alleen \"Bezet\".",
  bezet: "De anderen zien alleen het tijdvak als \"Bezet\". Titel, notitie en locatie zie alleen jij.",
  prive: "Alleen jij ziet deze afspraak. Voor de anderen staat er niets."
};
const setVis = v => {
  vis = v;
  document.querySelectorAll("#visSeg button").forEach(b => b.classList.toggle("on", b.dataset.vis === v));
  $("#visHint").textContent = VIS_HINT[v];
};
document.querySelectorAll("#visSeg button").forEach(b => b.onclick = () => setVis(b.dataset.vis));
let bdFoto = "", bdFotoBron = "";
function renderBdFoto() {
  const el = $("#fBdFotoPrev");
  el.style.backgroundImage = bdFoto ? `url('${bdFoto}')` : "";
  el.classList.toggle("photo", !!bdFoto);
  el.innerHTML = bdFoto ? "" : ic("cake");
  $("#fBdFotoDel").classList.toggle("hidden", !bdFoto);
  $("#fBdFotoEdit").classList.toggle("hidden", !bdFoto);
}
$("#fBdFotoEdit").onclick = async () => {
  try { const d = await openCrop(bdFotoBron || bdFoto, 256); if (d) { bdFoto = d.foto; bdFotoBron = d.bron; renderBdFoto(); } } catch (err) { notify(err.message); }
};
$("#fBdFotoIn").onchange = async e => {
  const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
  try { const d = await openCrop(f, 256); if (d) { bdFoto = d.foto; bdFotoBron = d.bron; renderBdFoto(); } } catch (err) { notify(err.message); }
};
$("#fBdFotoCam").onchange = e => $("#fBdFotoIn").onchange(e);
$("#fBdFotoDel").onclick = async () => { if (await ask("Foto verwijderen?")) { bdFoto = ""; bdFotoBron = ""; renderBdFoto(); } };
$("#fHeleDag").onchange = () => $("#timeRow").classList.toggle("hidden", $("#fHeleDag").checked);
$("#fHerhaling").onchange = () => $("#totLabel").classList.toggle("hidden", $("#fHerhaling").value === "geen");

function renderChips() {
  $("#fLeden").innerHTML = sortedLeden().map(m =>
    `<button type="button" class="chip ${chosen.has(m.id) ? "on" : ""}" style="--c:${m.kleur}" data-id="${esc(m.id)}">${avHtml(m, "xs")}${esc(m.naam)}</button>`
  ).join("") || `<span class="muted">Voeg eerst gezinsleden toe via de instellingen</span>`;
}
$("#fLeden").onclick = e => {
  const b = e.target.closest("[data-id]"); if (!b) return;
  chosen.has(b.dataset.id) ? chosen.delete(b.dataset.id) : chosen.add(b.dataset.id);
  renderChips();
};

let chosenLabel = "";
function renderLabelChips() {
  $("#fLabels").innerHTML = alleLabels().map(l =>
    `<button type="button" class="chip lb-chip ${chosenLabel === l.id ? "on" : ""}" style="--c:${esc(l.kleur)}" data-label="${esc(l.id)}">${ic("tag", "mini-ic")}${esc(l.naam)}</button>`).join("")
    || `<span class="muted">Nog geen labels. De beheerder maakt ze aan bij Instellingen, Labels.</span>`;
}
$("#fLabels").onclick = e => {
  const b = e.target.closest("[data-label]"); if (!b) return;
  chosenLabel = chosenLabel === b.dataset.label ? "" : b.dataset.label;
  renderLabelChips();
};

function openEvent(ev, dateKey, type) {
  editing = ev || null;
  const d = dateKey || key(state.view === "dag" || state.view === "week" ? state.cursor : new Date());
  $("#eventDlgTitle").textContent = ev ? ({ verjaardag: "Verjaardag", vakantie: "Vakantie" }[ev.type] || "Afspraak") : ({ verjaardag: "Nieuwe verjaardag", vakantie: "Nieuwe vakantie" }[type] || "Nieuwe afspraak");
  setType(ev?.type || type || "afspraak");
  $("#fTitel").value = ev?.titel || "";
  $("#fDatum").value = ev?.datum || (type === "verjaardag" ? "" : d);
  $("#fEinde").value = ev?.einde || "";
  $("#fJaarOnbekend").checked = !!ev?.jaarOnbekend;
  $("#fHeleDag").checked = !!ev?.heleDag;
  $("#fStart").value = ev?.start || "09:00";
  $("#fEind").value = ev?.eind || "10:00";
  $("#fHerhaling").value = ev?.herhaling && ev.type !== "verjaardag" ? ev.herhaling : "geen";
  $("#fTot").value = ev?.tot || "";
  $("#fNotitie").value = ev?.notitie || "";
  setVis(VIS_HINT[ev?.zichtbaarheid] ? ev.zichtbaarheid : "alles");
  bijlagen = (ev?.bijlagen || []).map(b => ({ ...b })); renderBijlagen();
  bdFoto = ev?.type === "verjaardag" ? (ev.foto || "") : ""; bdFotoBron = ev?.type === "verjaardag" ? (ev.fotoBron || "") : ""; renderBdFoto();
  $("#fLocatie").value = ev?.locatie || ""; updateMaps();
  chosen = new Set(ev ? ev.leden || [] : state.tab !== "alle" ? [state.tab] : []);
  renderChips();
  chosenLabel = ev?.label || ""; renderLabelChips();
  $("#fHeleDag").onchange(); $("#fHerhaling").onchange();
  const gekoppeld = !!ev?.koppelingId;
  $("#deleteEventBtn").classList.toggle("hidden", !ev || !canEdit(ev) || gekoppeld);
  $("#eventForm").classList.toggle("readonly", !canEdit(ev) || gekoppeld);
  $("#roNote").textContent = gekoppeld ? `Deze afspraak komt uit de gekoppelde agenda ${ev.koppelingNaam || ""} en wordt daar vandaan bijgewerkt. Wijzigen doe je in die agenda zelf.`
    : canEdit(ev) ? "" : `Alleen ${ownerName(ev.eigenaar)} kan deze afspraak wijzigen.`;
  $("#eventDlg").showModal();
  if (!ev) setTimeout(() => $("#fTitel").focus(), 50);
}
// + knop: keuzemenu afspraak / verjaardag
const fabMenu = $("#fabMenu");
const toggleFab = open => { fabMenu.classList.toggle("hidden", !open); $("#addBtn").classList.toggle("open", open); };
$("#addBtn").onclick = e => {
  e.stopPropagation();
  if (state.view === "taken") return openTask(null);
  if (state.view === "boodschappen") return $("#bsInput")?.focus();
  toggleFab(fabMenu.classList.contains("hidden"));
};
fabMenu.onclick = e => {
  const b = e.target.closest("[data-new]"); if (!b) return;
  toggleFab(false); openEvent(null, null, b.dataset.new);
};
document.addEventListener("click", e => { if (!e.target.closest("#fabMenu")) toggleFab(false); });

$("#eventForm").onsubmit = async e => {
  e.preventDefault();
  if (editing?.koppelingId) return notify("Deze afspraak komt uit een gekoppelde agenda en kan hier niet worden gewijzigd.");
  const bday = evType === "verjaardag";
  const ev = {
    id: editing?.id,
    type: evType,
    titel: $("#fTitel").value.trim(),
    datum: $("#fDatum").value,
    leden: [...chosen],
    notitie: $("#fNotitie").value.trim(),
    eigenaar: editing?.eigenaar || state.me,
    _eigen: editing?._eigen,
    _vorig: editing?.zichtbaarheid,
    zichtbaarheid: evType === "afspraak" ? vis : "alles",
    lezers: [...chosen].map(id => lid(id)?.email).filter(Boolean),
    bijlagen: bijlagen.slice(),
    foto: evType === "verjaardag" ? bdFoto : undefined,
    fotoBron: evType === "verjaardag" && bdFoto ? (bdFotoBron || undefined) : undefined,
    locatie: evType === "verjaardag" ? "" : $("#fLocatie").value.trim(),
    label: evType === "verjaardag" ? "" : chosenLabel
  };
  if (bday) {
    Object.assign(ev, { herhaling: "jaarlijks", heleDag: true, jaarOnbekend: $("#fJaarOnbekend").checked });
  } else if (evType === "vakantie") {
    Object.assign(ev, { herhaling: "geen", heleDag: true });
    const einde = $("#fEinde").value;
    if (einde && einde < ev.datum) return notify("De einddatum ligt vóór de begindatum.");
    if (einde && einde > ev.datum) ev.einde = einde;
  } else {
    Object.assign(ev, {
      heleDag: $("#fHeleDag").checked,
      herhaling: $("#fHerhaling").value
    });
    const einde = $("#fEinde").value;
    if (einde && einde > ev.datum) ev.einde = einde;
    if (ev.herhaling !== "geen" && $("#fTot").value) ev.tot = $("#fTot").value;
    if (!ev.heleDag) {
      ev.start = $("#fStart").value; ev.eind = $("#fEind").value;
      if (!ev.einde && ev.eind && ev.eind <= ev.start) return notify("De eindtijd moet na de begintijd liggen.");
    }
  }
  if (!ev.titel || !ev.datum) return;
  if (!canEdit(editing)) return notify(`Alleen ${ownerName(editing.eigenaar)} kan deze afspraak wijzigen.`);
  if (ev.zichtbaarheid === "betrokkenen" && !chosen.size) return notify("Kies bij \"Voor wie?\" wie er betrokken zijn.");
  try { await store.saveEvent(ev); $("#eventDlg").close(); }
  catch (err) { notify("Opslaan mislukt: " + err.message); }
};
$("#deleteEventBtn").onclick = async () => {
  if (!editing || !canEdit(editing)) return;
  const msg = editing.herhaling && editing.herhaling !== "geen" && editing.type !== "verjaardag"
    ? `"${editing.titel}" en alle herhalingen verwijderen?` : `"${editing.titel}" verwijderen?`;
  if (!await ask(msg)) return;
  try { await store.deleteEvent(editing.id); $("#eventDlg").close(); }
  catch (err) { notify("Verwijderen mislukt: " + err.message); }
};

// --- gezinslid
let editingMember = null, memberColor = KLEUREN[0], memberFoto = "", memberFotoBron = "";
/** Naam, pasfoto en telefoonnummer: alleen de superbeheerder en de persoon zelf (een nieuw gezinslid maakt de beheerder aan). */
const magProfiel = m => isSuper() || !m?.id || (!!m.email && store.normEmail(m.email) === state.me);
function renderFotoPrev() {
  const naam = $("#mNaam").value.trim() || "?";
  const el = $("#mFotoPrev");
  el.style.background = memberFoto ? "" : memberColor;
  el.style.backgroundImage = memberFoto ? `url('${memberFoto}')` : "";
  el.classList.toggle("photo", !!memberFoto);
  el.textContent = memberFoto ? "" : naam.charAt(0).toUpperCase();
  $("#mFotoDel").classList.toggle("hidden", !memberFoto || !magProfiel(editingMember));
  $("#mFotoEdit").classList.toggle("hidden", !memberFoto || !magProfiel(editingMember));
}
/** Foto verkleinen tot een vierkante pasfoto van 192×192 (klein genoeg voor de database). */
function resizePhoto(file) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const S = 192, c = document.createElement("canvas"); c.width = c.height = S;
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - s) / 2, sy = Math.max(0, (img.naturalHeight - s) / 2 - s * 0.08); // iets hoger: gezicht
      c.getContext("2d").drawImage(img, sx, sy, s, s, 0, 0, S, S);
      URL.revokeObjectURL(url);
      res(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Deze afbeelding kan niet worden geopend.")); };
    img.src = url;
  });
}
$("#mFotoCam").onchange = e => $("#mFotoIn").onchange(e);
$("#mFotoIn").onchange = async e => {
  const f = e.target.files?.[0]; e.target.value = "";
  if (!f) return;
  try { const d = await openCrop(f, 256); if (d) { memberFoto = d.foto; memberFotoBron = d.bron; renderFotoPrev(); } } catch (err) { notify(err.message); }
};
$("#mFotoDel").onclick = async () => { if (await ask("Pasfoto verwijderen?")) { memberFoto = ""; memberFotoBron = ""; renderFotoPrev(); } };
$("#mFotoEdit").onclick = async () => {
  try { const d = await openCrop(memberFotoBron || memberFoto, 256); if (d) { memberFoto = d.foto; memberFotoBron = d.bron; renderFotoPrev(); } } catch (err) { notify(err.message); }
};
$("#mNaam").addEventListener("input", renderFotoPrev);
function renderColors() {
  $("#mKleuren").innerHTML = KLEUREN.map(k => `<button type="button" style="--c:${k}" class="${k === memberColor ? "on" : ""}" data-k="${k}" aria-label="kleur ${k}"></button>`).join("");
}
$("#mKleuren").onclick = e => { const b = e.target.closest("[data-k]"); if (b) { memberColor = b.dataset.k; renderColors(); renderFotoPrev(); } };

function openMember(m) {
  editingMember = m || null;
  $("#memberDlgTitle").textContent = m ? m.naam : "Nieuw gezinslid";
  $("#mNaam").value = m?.naam || "";
  $("#mGeboorte").value = m?.geboortedatum || "";
  $("#mEmail").value = m?.email || "";
  $("#mTel").value = m?.telefoon || ""; updateBel();
  memberFoto = m?.foto || ""; memberFotoBron = m?.fotoBron || "";
  $("#mPass").value = genPassword(); // elk nieuw account een eigen voorstel
  renderInvite();
  const used = new Set(state.leden.map(x => x.kleur));
  memberColor = m?.kleur || KLEUREN.find(k => !used.has(k)) || KLEUREN[0];
  renderColors(); renderFotoPrev();
  $("#deleteMemberBtn").classList.toggle("hidden", !m || !isAdmin());
  $("#mGeboorte").disabled = $("#mEmail").disabled = !isAdmin();
  const prof = magProfiel(m);
  $("#mTel").disabled = $("#mNaam").disabled = !prof;
  $("#memberForm .photo-btns").classList.toggle("hidden", !prof);
  renderFotoPrev();
  const noten = [];
  if (!isAdmin()) noten.push("Verjaardag en e-mailadres kan alleen de beheerder wijzigen.");
  if (!prof) noten.push(`De naam, pasfoto en het telefoonnummer kan alleen ${m?.naam || "deze persoon"} zelf of de superbeheerder wijzigen.`);
  $("#mAdminNote").textContent = noten.join(" ");
  $("#mAdminNote").classList.toggle("hidden", !noten.length);
  if ($("#settingsDlg").open) $("#settingsDlg").close();
  $("#memberDlg").showModal();
}
// --- e-mail & uitnodigen
const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const toegangOf = email => email ? state.toegang.find(t => t.id === store.normEmail(email)) : null;
const tsDate = t => !t ? null : t.toDate ? t.toDate() : new Date(t);
function inviteStatus(email) {
  email = store.normEmail(email);
  if (!email) return { s: "geen", text: "" };
  if (email === state.me) return { s: "actief", text: "Dit ben jij – je hebt toegang" };
  const t = toegangOf(email);
  if (!t) return { s: "niet", text: "Heeft nog geen account" };
  const rolTxt = { beheerder: "Beheerder", lezen: "Alleen lezen" }[t.rol] || "Gezinslid";
  if (t.actief) return { s: "actief", text: `${rolTxt} · laatst actief ${fmt(tsDate(t.actief), { day: "numeric", month: "short" })}` };
  if (t.account) return { s: "uitgenodigd", text: `${rolTxt} · account aangemaakt, nog niet ingelogd` };
  const d = tsDate(t.uitgenodigd);
  return { s: "uitgenodigd", text: `Uitgenodigd${d ? " op " + fmt(d, { day: "numeric", month: "short" }) : ""} · wacht op aanmelding` };
}
function heeftAccount(email) {
  email = store.normEmail(email);
  const t = toegangOf(email);
  // Een oude uitnodiging zonder account telt niet: dan kan de beheerder alsnog een account aanmaken.
  return !!(t && (t.account || t.actief)) || VASTE_ACCOUNTS.includes(email);
}
function renderInvite() {
  const email = store.normEmail($("#mEmail").value);
  const box = $("#mInvite");
  const zichtbaar = validEmail(email) && (isAdmin() || email === state.me);
  box.classList.toggle("hidden", !zichtbaar);
  if (!zichtbaar) return;
  const st = inviteStatus(email), acc = heeftAccount(email), adm = isAdmin();
  const hoofd = (BEHEERDERS || []).map(store.normEmail).includes(email);
  box.dataset.s = acc ? (st.s === "niet" ? "actief" : st.s) : "niet";
  $("#mInviteIcon").innerHTML = ic(acc ? "check" : "user");
  $("#mInviteText").textContent = acc
    ? (hoofd ? "Hoofdbeheerder" : st.s === "niet" ? "Heeft vaste toegang" : st.text)
    : (toegangOf(email) ? "Uitgenodigd, maar nog geen account: maak er hieronder een aan" : "Heeft nog geen account");
  $("#mPassWrap").classList.toggle("hidden", !adm || acc);
  $("#mRolWrap").classList.toggle("hidden", !adm);
  if (acc || $("#mRol").dataset.email !== email) $("#mRol").value = hoofd ? "beheerder" : (toegangOf(email)?.rol || "lid");
  $("#mRol").dataset.email = email;
  $("#mRol").disabled = hoofd || email === state.me;
  $("#inviteBtn").classList.toggle("hidden", !adm || acc);
  $("#waInviteBtn").classList.toggle("hidden", !adm || !acc || email === state.me);
  $("#waInviteBtn").querySelector("span").textContent = "Inloggegevens via WhatsApp";
  $("#mPwBtn").classList.toggle("hidden", !adm || !acc || hoofd || email === state.me);
  $("#revokeBtn").classList.toggle("hidden", !adm || !toegangOf(email) || VASTE_ACCOUNTS.includes(email));
}
$("#mEmail").addEventListener("input", renderInvite);

function memberFromForm() {
  return {
    id: editingMember?.id,
    naam: magProfiel(editingMember) ? $("#mNaam").value.trim() : (editingMember?.naam || ""),
    geboortedatum: isAdmin() ? ($("#mGeboorte").value || "") : (editingMember?.geboortedatum || ""),
    email: isAdmin() ? store.normEmail($("#mEmail").value) : (editingMember?.email || ""),
    telefoon: magProfiel(editingMember) ? $("#mTel").value.trim() : (editingMember?.telefoon || ""),
    kleur: memberColor,
    foto: magProfiel(editingMember) ? (memberFoto || "") : (editingMember?.foto || ""),
    fotoBron: magProfiel(editingMember) ? (memberFoto ? memberFotoBron || "" : "") : (editingMember?.fotoBron || ""),
    volgorde: editingMember?.volgorde ?? state.leden.length
  };
}
async function saveMemberForm() {
  const m = memberFromForm();
  if (!m.naam) { $("#mNaam").focus(); throw new Error("Vul eerst een naam in."); }
  if (m.email && !validEmail(m.email)) throw new Error("Dat e-mailadres klopt niet.");
  const old = editingMember?.email;
  m.id = await store.saveMember(m);
  // e-mailadres gewijzigd? Dan oude toegang intrekken.
  if (old && old !== m.email && toegangOf(old)) await store.revoke(old);
  editingMember = { ...editingMember, ...m };
  return m;
}
$("#memberForm").onsubmit = async e => {
  e.preventDefault();
  try { await saveMemberForm(); $("#memberDlg").close(); }
  catch (err) { notify("Opslaan mislukt: " + err.message); }
};
// Account aanmaken bij een gezinslid, direct in dit venster
$("#mGen").onclick = () => { const p = $("#mPass"); p.value = genPassword(); };
$("#mRol").addEventListener("change", async () => {
  const email = store.normEmail($("#mEmail").value);
  if (!isAdmin() || !heeftAccount(email)) return; // bij een nieuw account geldt de rol bij het aanmaken
  try { await store.setAccess(email, { rol: $("#mRol").value, lidId: editingMember?.id || "", naam: $("#mNaam").value.trim() }); $("#mInviteText").textContent = "Rol opgeslagen: " + ROLLEN[$("#mRol").value]; }
  catch (err) { notify("Rol wijzigen mislukt: " + (err.code || err.message)); renderInvite(); }
});
$("#inviteBtn").onclick = async () => {
  const btn = $("#inviteBtn");
  try {
    const pw = $("#mPass").value, rol = $("#mRol").value;
    if (pw.length < 6) { $("#mPass").focus(); return notify("Kies eerst een wachtwoord van minstens 6 tekens, of tik op Bedenk er een."); }
    const m = await saveMemberForm();
    if (!m.email) return notify("Vul eerst het e-mailadres in.");
    const ander = pwVanAnder(pw, m.email);
    if (ander) { $("#mPass").focus(); return notify(`Dit wachtwoord is al aan ${ander} gegeven. Iedereen krijgt een eigen wachtwoord: kies een ander of tik op Bedenk er een.`); }
    btn.disabled = true;
    const nieuw = await store.createAccount(m.email, pw, { rol, lidId: m.id, naam: m.naam });
    if (nieuw) pwOnthoud(pw, m.email);
    $("#mPass").value = genPassword();
    $("#memberDlgTitle").textContent = m.naam;
    renderInvite();
    if (await ask(`${nieuw ? "Account aangemaakt" : "Dit account bestond al; de toegang is ingesteld"} voor ${m.naam} (${ROLLEN[rol]}).\n\nStuur de inloggegevens nu door?`, { ok: "Via WhatsApp sturen", danger: false, cancel: "Klaar" }))
      deelInlog(m, m.email, nieuw ? pw : "");
  } catch (err) {
    notify("Account aanmaken mislukt: " + ({ "auth/invalid-email": "ongeldig e-mailadres.", "auth/weak-password": "het wachtwoord is te zwak." }[err.code] || err.code || err.message));
  } finally { btn.disabled = false; }
};
/** Nette WhatsApp-tekst met inloggegevens. soort: "nieuw" | "wachtwoord" | "herinnering" */
function inlogTekst(m, email, pw, soort = "nieuw") {
  const url = location.origin + location.pathname;
  const gezin = (state.algemeen?.gezinsnaam || "").trim();
  const agenda = gezin ? `onze gezinsagenda (${gezin})` : "onze gezinsagenda";
  const naam = (m?.naam || "").trim();
  const google = /@(gmail|googlemail)\.com$/i.test(email);
  const afz = (ikZelf()?.naam || "").trim();
  const regels = [`Hoi${naam ? " " + naam : ""},`, ""];
  if (soort === "wachtwoord") regels.push(`Ik heb een nieuw wachtwoord voor je ingesteld voor ${agenda}.`);
  else if (soort === "nieuw") regels.push(`Je hebt nu een eigen account voor ${agenda}. Daarin zie je alle afspraken, verjaardagen, taken en boodschappen van het gezin.`);
  else regels.push(`Hierbij nog even je inloggegevens voor ${agenda}.`);
  regels.push("", "Zo log je in:", `1. Open ${url}`, `2. E-mailadres: ${email}`);
  regels.push(pw ? `3. Wachtwoord: ${pw}` : `3. Wachtwoord: het wachtwoord dat je al hebt${google ? " (of tik op 'Inloggen met Google')" : ""}`);
  regels.push("4. Tik op Inloggen.");
  if (soort !== "wachtwoord") regels.push("", "Tip: zet de agenda op je beginscherm. iPhone: deelknop › Zet op beginscherm. Android: menu (⋮) › Toevoegen aan startscherm.");
  if (pw) regels.push("", "Je kunt het wachtwoord daarna zelf wijzigen via Instellingen › Account.");
  if (afz) regels.push("", "Groet,", afz);
  return regels.join("\n");
}
/** Inloggegevens via WhatsApp (naar het nummer van het gezinslid, als dat bekend is). */
function deelInlog(m, email, pw, soort) {
  const text = inlogTekst(m, email, pw, soort ?? (pw ? "nieuw" : "herinnering"));
  const nr = intlPhone(m?.telefoon);
  window.open((nr ? `https://wa.me/${nr}` : "https://wa.me/") + "?text=" + encodeURIComponent(text), "_blank");
}
// --- telefoon & WhatsApp
/** Nederlands nummer naar internationaal formaat voor wa.me / tel: (06… → 316…). */
function intlPhone(t) {
  let d = String(t || "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = "31" + d.slice(1);
  return d.length >= 9 ? d : "";
}
function updateBel() {
  const n = intlPhone($("#mTel").value);
  $("#mBel").classList.toggle("hidden", !n);
  if (n) $("#mBel").href = "tel:+" + n;
}
$("#mTel").addEventListener("input", updateBel);

// Inloggegevens (opnieuw) via WhatsApp sturen
$("#waInviteBtn").onclick = async () => {
  try {
    const m = await saveMemberForm();
    if (!m.email || !heeftAccount(m.email)) return notify("Maak eerst een account aan: kies een wachtwoord en tik op Account aanmaken.");
    deelInlog(m, m.email, "");
    $("#mInviteText").textContent = "WhatsApp geopend: tik daar op verzenden.";
  } catch (err) { notify("Delen mislukt: " + (err.code || err.message)); }
};
$("#mPwBtn").onclick = async () => {
  const email = store.normEmail($("#mEmail").value);
  const m = editingMember?.id ? { ...editingMember, naam: $("#mNaam").value.trim() || editingMember.naam, telefoon: $("#mTel").value.trim() } : null;
  wachtwoordWijzigen(email, m);
};
/** Beheerder zet een nieuw wachtwoord voor een account en kan het daarna via WhatsApp doorsturen. */
function wachtwoordWijzigen(email, m) {
  if (!isAdmin()) return notify(ADMIN_MSG);
  m = m || state.leden.find(x => x.email && store.normEmail(x.email) === email) || lid(toegangOf(email)?.lidId);
  $("#apwTitle").textContent = "Wachtwoord wijzigen";
  $("#apwInfo").textContent = `Voor ${m?.naam ? m.naam + " (" + email + ")" : email}. De eerste keer vraagt Google om toestemming met het beheeraccount; dat is nodig om wachtwoorden te mogen wijzigen.`;
  $("#apwNew").value = genPassword();
  const d = $("#apwDlg");
  $("#apwGen").onclick = () => { $("#apwNew").value = genPassword(); };
  $("#apwForm").onsubmit = async e => {
    e.preventDefault();
    const pw = $("#apwNew").value;
    if (pw.length < 6) { $("#apwNew").focus(); return notify("Het wachtwoord moet minstens 6 tekens hebben."); }
    const ander = pwVanAnder(pw, email);
    if (ander) { $("#apwNew").focus(); return notify(`Dit wachtwoord is al aan ${ander} gegeven. Iedereen krijgt een eigen wachtwoord: kies een ander of tik op Bedenk er een.`); }
    const btn = $("#apwForm button[type=submit]"); btn.disabled = true; btn.textContent = "Bezig…";
    try {
      await store.adminSetPassword(email, pw);
      pwOnthoud(pw, email);
      d.close();
      if (await ask(`Het wachtwoord van ${m?.naam || email} is gewijzigd.\n\nStuur het nieuwe wachtwoord nu door?`, { ok: "Via WhatsApp sturen", danger: false, cancel: "Klaar" }))
        deelInlog(m, email, pw, "wachtwoord");
    } catch (err) {
      notify("Wachtwoord wijzigen mislukt: " + beheerFout(err));
    } finally { btn.disabled = false; btn.textContent = "Opslaan"; }
  };
  d.querySelectorAll("[data-close]").forEach(b => b.onclick = ev => { ev.preventDefault(); d.close(); });
  d.showModal();
}
function beheerFout(err) {
  const c = String(err.code || err.message || "");
  if (/popup-closed|cancelled-popup|user-cancelled/.test(c)) return "de Google-toestemming is niet gegeven.";
  if (/popup-blocked/.test(c)) return "het Google-venster werd geblokkeerd. Sta pop-ups toe en probeer opnieuw.";
  if (/PERMISSION_DENIED|INSUFFICIENT_PERMISSION|403/.test(c)) return "geen rechten. Gebruik hiervoor het beheeraccount (de eigenaar van het Firebase-project).";
  if (/WEAK_PASSWORD/.test(c)) return "het wachtwoord is te zwak.";
  return c;
}
$("#revokeBtn").onclick = async () => {
  const email = store.normEmail($("#mEmail").value);
  if (!await ask(`Toegang voor ${email} intrekken?\nDeze persoon kan de agenda daarna niet meer openen.`, { ok: "Intrekken" })) return;
  try { await store.revoke(email); renderInvite(); }
  catch (err) { notify("Intrekken mislukt: " + (err.code || err.message)); }
};
$("#deleteMemberBtn").onclick = async () => {
  const m = editingMember; if (!m) return;
  if (!await ask(`${m.naam} verwijderen?\nAfspraken die alleen voor ${m.naam} waren, worden ook verwijderd.`, { ok: "Verwijderen" })) return;
  try {
    for (const ev of state.afspraken.filter(x => x.leden?.includes(m.id))) {
      const rest = ev.leden.filter(id => id !== m.id);
      try {
        if (rest.length) await store.saveEvent({ ...ev, leden: rest });
        else await store.deleteEvent(ev.id);
      } catch (e) { console.warn("Overgeslagen (privé van iemand anders):", ev.id, e); }
    }
    await store.deleteMember(m.id);
    if (m.email && toegangOf(m.email)) await store.revoke(m.email);
    if (state.tab === m.id) state.tab = "alle";
    $("#memberDlg").close();
  } catch (err) { notify("Verwijderen mislukt: " + err.message); }
};

// --- instellingen
$("#gezinsNaamSave").onclick = async () => {
  if (!isAdmin()) return notify(ADMIN_MSG);
  const pc = $("#gPostcode").value.trim().toUpperCase().replace(/\s+/g, "");
  if (pc && !/^\d{4}[A-Z]{2}$/.test(pc)) { $("#gPostcode").focus(); return notify("Vul de postcode in als 4 cijfers en 2 letters, bijvoorbeeld 3142 AB."); }
  try {
    await store.saveAlgemeen({ gezinsnaam: $("#gezinsNaamIn").value.trim(), adres: $("#gAdres").value.trim(), postcode: pc ? pc.slice(0, 4) + " " + pc.slice(4) : "",
      plaats: cap($("#gPlaats").value.trim()), telefoon: $("#gTel").value.trim() });
    $("#gezinsNaamSave").textContent = "Opgeslagen"; setTimeout(() => $("#gezinsNaamSave").textContent = "Gezinsgegevens opslaan", 1500);
  }
  catch (err) { notify("Opslaan mislukt: " + (err.code || err.message)); }
};
function renderSettings() {
  renderUsers();
  document.body.classList.toggle("not-admin", !isAdmin());
  document.body.classList.toggle("super", isSuper());
  $("#gezinsNaamIn").value = state.algemeen?.gezinsnaam || "";
  $("#gezinsNaamIn").disabled = !isAdmin();
  const al = state.algemeen || {};
  if (document.activeElement?.closest?.("#settingsDlg label") == null) { $("#gAdres").value = al.adres || ""; $("#gPostcode").value = al.postcode || ""; $("#gPlaats").value = al.plaats || ""; $("#gTel").value = al.telefoon || ""; }
  ["#gAdres", "#gPostcode", "#gPlaats", "#gTel"].forEach(x => $(x).disabled = !isAdmin());
  const tel = intlPhone(al.telefoon); $("#gTelBel").classList.toggle("hidden", !al.telefoon); if (al.telefoon) $("#gTelBel").href = "tel:" + (tel ? "+" + tel : al.telefoon);
  renderAfval(); renderAppsLijst(); renderLabelLijst(); if (!grijsBezig) renderGrijs();
  $("#gezinsNaamSave").classList.toggle("hidden", !isAdmin());
  $("#addMemberBtn").classList.toggle("hidden", !isAdmin());
  $("#fdForm").classList.toggle("hidden", !isAdmin());
  $("#adminInfo").textContent = isAdmin() ? "Je bent beheerder." : "Gezinsleden toevoegen, verjaardagen en e-mailadressen van gezinsleden, uitnodigingen en feestdagen kan alleen de beheerder wijzigen.";
  renderVacs();
  renderFeestdagen();
  $("#memberList").innerHTML = sortedLeden().map(m => {
    const a = ageNow(m.geboortedatum);
    return `<li><button data-id="${esc(m.id)}">${avHtml(m)}
     <span class="li-main"><b>${esc(m.naam)}</b><small class="muted">${m.geboortedatum ? `${a !== null ? jaar(a) + " · " : ""}jarig ${fmt(parse(m.geboortedatum), { day: "numeric", month: "long" })}` : "Geen verjaardag ingevuld"}${m.telefoon ? " · " + esc(m.telefoon) : ""}${m.email && heeftAccount(m.email) ? ` · <span class="rolbadge">${ROLLEN[(BEHEERDERS || []).map(store.normEmail).includes(store.normEmail(m.email)) ? "beheerder" : (toegangOf(m.email)?.rol || "lid")]}</span>` : m.email ? " · geen account" : ""}</small></span>
     ${m.email ? `<span class="acc ${inviteStatus(m.email).s}" title="${esc(inviteStatus(m.email).text)}">${ic(inviteStatus(m.email).s === "actief" ? "check" : inviteStatus(m.email).s === "uitgenodigd" ? "send" : "mail")}</span>` : ""}</button></li>`;
  }).join("") || `<li class="muted">Nog geen gezinsleden</li>`;

  const bdays = state.afspraken.filter(e => e.type === "verjaardag" && e.datum)
    .map(e => ({ e, n: nextBirthday(e.datum, e.jaarOnbekend), a: ageNow(e.datum, e.jaarOnbekend) }))
    .sort((x, y) => x.n.days - y.n.days);
  // zoeken op naam, maand (bijv. "maart") of leeftijd
  const zk = ($("#bdayZoek").value || "").trim().toLowerCase();
  const gevonden = zk ? bdays.filter(({ e, n, a }) => [e.titel, fmt(parse(e.datum), { day: "numeric", month: "long" }), a !== null ? jaar(a) : "", whoOf(e)].join(" ").toLowerCase().includes(zk)) : bdays;
  $("#bdayTel").textContent = zk ? `${gevonden.length} van ${bdays.length} verjaardagen` : bdays.length > 8 ? `${bdays.length} verjaardagen, de eerstvolgende bovenaan` : "";
  $("#bdayZoek").classList.toggle("hidden", bdays.length < 6);
  $("#bdayList").innerHTML = gevonden.map(({ e, n, a }) => `<li><button data-bd="${esc(e.id)}">
     ${e.foto ? `<span class="av photo" style="--c:#d6336c;background-image:url('${e.foto}')"></span>` : `<span class="av bd">${ic("cake")}</span>`}
     <span class="li-main"><b>${esc(e.titel)}</b><small class="muted">${a !== null ? jaar(a) + " · " : ""}${fmt(n.date, { day: "numeric", month: "long" })}${e.leden?.length ? " · " + esc(whoOf(e)) : ""}</small></span>
     <span class="when ${n.days <= 7 ? "soon" : ""}">${n.age !== null ? `wordt ${n.age}<br>` : ""}${whenText(n.days)}</span></button></li>`
  ).join("") || `<li class="muted">${zk ? "Geen verjaardag gevonden" : "Nog geen losse verjaardagen"}</li>`;
}
$("#settingsBtn").onclick = () => { fdYear = null; renderSettings(); $("#settingsDlg").showModal(); };
$("#bdayList").onclick = e => {
  const b = e.target.closest("[data-bd]"); if (!b) return;
  $("#settingsDlg").close(); openEvent(state.afspraken.find(x => x.id === b.dataset.bd));
};
$("#bdayZoek").addEventListener("input", () => renderSettings());
$("#addBdayBtn").onclick = () => { $("#settingsDlg").close(); openEvent(null, null, "verjaardag"); };
$("#addVacBtn").onclick = () => { $("#settingsDlg").close(); openEvent(null, null, "vakantie"); };
$("#vacPast").onchange = renderVacs;

// --- feestdagen (zoals in de Weekplanner)
let fdYear = null;
$("#fdPrev").onclick = e => { e.preventDefault(); fdYear = (fdYear ?? state.cursor.getFullYear()) - 1; renderFeestdagen(); };
$("#fdNext").onclick = e => { e.preventDefault(); fdYear = (fdYear ?? state.cursor.getFullYear()) + 1; renderFeestdagen(); };
function renderFeestdagen() {
  const y = fdYear ?? state.cursor.getFullYear(), cfg = fdCfg();
  $("#fdYear").textContent = y;
  $("#fdList").innerHTML = holidaysOf(y, cfg).map(h => `<li class="${h.off ? "off" : ""}">
    <span class="fdd">${fmt(parse(h.datum), { weekday: "short", day: "numeric", month: "short" })}</span>
    <span class="fdn-name">${esc(h.naam)}</span>
    ${h.custom ? `<span class="tag">${h.custom.year ? "alleen " + h.custom.year : "elk jaar"}</span>
      ${isAdmin() ? `<button type="button" class="lnk" data-fddel="${esc(h.custom.id)}">Verwijderen</button>` : ""}`
    : isAdmin() ? `<button type="button" class="lnk" data-fdtog="${esc(h.orig)}">${h.off ? "Tonen" : "Verbergen"}</button>` : ""}
  </li>`).join("");
}
const saveFd = async cfg => { try { await store.saveFeestdagen(cfg); } catch (err) { notify("Opslaan mislukt: " + (err.code || err.message)); } };
$("#fdList").onclick = async e => {
  if (!isAdmin()) return;
  const cfg = JSON.parse(JSON.stringify(fdCfg()));
  cfg.hidden ||= []; cfg.custom ||= []; cfg.renamed ||= {};
  const t = e.target.closest("[data-fdtog]"), d = e.target.closest("[data-fddel]");
  if (t) {
    const n = t.dataset.fdtog;
    cfg.hidden = cfg.hidden.includes(n) ? cfg.hidden.filter(x => x !== n) : [...cfg.hidden, n];
  } else if (d) {
    const c = cfg.custom.find(x => x.id === d.dataset.fddel);
    if (!c || !await ask(`"${c.name}" verwijderen?`)) return;
    cfg.custom = cfg.custom.filter(x => x.id !== c.id);
  } else return;
  state.feestdagen = cfg; renderFeestdagen(); render(true); saveFd(cfg);
};
$("#fdForm").onsubmit = e => {
  e.preventDefault();
  if (!isAdmin()) return notify(ADMIN_MSG);
  const naam = $("#fdNaam").value.trim(), dv = $("#fdDatum").value;
  if (!naam || !dv) return notify("Vul een naam en een datum in.");
  const [Y, M, D] = dv.split("-").map(Number);
  const cfg = JSON.parse(JSON.stringify(fdCfg()));
  cfg.custom ||= []; cfg.hidden ||= []; cfg.renamed ||= {};
  const c = { id: "h" + Date.now().toString(36), name: naam, day: D, month: M };
  if (!$("#fdJaarlijks").checked) c.year = Y;
  cfg.custom.push(c);
  $("#fdNaam").value = ""; $("#fdDatum").value = "";
  state.feestdagen = cfg; renderFeestdagen(); render(true); saveFd(cfg);
};
$("#vacTable").onclick = e => {
  const r = e.target.closest("[data-vac]"); if (!r) return;
  $("#settingsDlg").close(); openEvent(state.afspraken.find(x => x.id === r.dataset.vac));
};
/** Vakantietabel: wie, van, t/m, dagen, bestemming. */
function renderVacs() {
  const t = key(new Date()), showPast = $("#vacPast").checked;
  const all = state.afspraken.filter(e => e.type === "vakantie" && e.datum)
    .map(e => ({ e, van: e.datum, tot: e.einde || e.datum }))
    .sort((a, b) => a.van.localeCompare(b.van));
  const rows = all.filter(v => showPast || v.tot >= t);
  const days = v => Math.round((parse(v.tot) - parse(v.van)) / 86400000) + 1;
  const who = e => (e.leden?.length ? e.leden.map(lid).filter(Boolean) : []);
  const per = v => {
    const A = parse(v.van), B = parse(v.tot), y = new Date().getFullYear();
    const yr = B.getFullYear() !== y ? " " + B.getFullYear() : "";
    if (v.van === v.tot) return fmt(A, { day: "numeric", month: "short" }) + yr;
    if (A.getMonth() === B.getMonth() && A.getFullYear() === B.getFullYear()) return `${A.getDate()} – ${fmt(B, { day: "numeric", month: "short" })}${yr}`;
    return `${fmt(A, { day: "numeric", month: "short" })}${A.getFullYear() !== B.getFullYear() ? " " + A.getFullYear() : ""} – ${fmt(B, { day: "numeric", month: "short" })}${yr}`;
  };
  $("#vacTable").innerHTML = `<thead><tr><th>Wie</th><th>Periode</th><th>Dgn</th><th>Bestemming</th></tr></thead><tbody>` +
    (rows.map(v => {
      const w = who(v.e);
      const st = v.tot < t ? "past" : v.van <= t ? "now" : "";
      return `<tr data-vac="${esc(v.e.id)}" class="${st}">
        <td><span class="who-cell">${w.length ? w.map(m => avHtml(m)).join("") : `<span class="muted">Gezin</span>`}</span></td>
        <td class="nr">${per(v)}</td><td class="nr">${days(v)}</td>
        <td>${esc(v.e.titel)}${st === "now" ? ` <span class="age">nu</span>` : ""}</td></tr>`;
    }).join("") || `<tr class="empty-row"><td colspan="4">${all.length ? "Geen komende vakanties" : "Nog geen vakanties"}</td></tr>`) + `</tbody>`;
}
$("#memberList").onclick = e => { const b = e.target.closest("[data-id]"); if (b) openMember(lid(b.dataset.id)); };
$("#addMemberBtn").onclick = () => openMember(null);
$("#logoutBtn").onclick = async () => { await store.logout(); $("#settingsDlg").close(); };

// ------------------------------------------------------------ inloggen
$("#loginForm").onsubmit = async e => {
  e.preventDefault();
  $("#loginMsg").textContent = ""; $("#loginMsg").classList.remove("ok");
  if (linkMode) {
    try { await store.completeLink($("#loginEmail").value); state.nieuw = true; setLinkMode(false); }
    catch (err) {
      $("#loginMsg").textContent = /invalid-email|mismatch/.test(err.code || "") ? "Dit is niet het e-mailadres waarop de uitnodiging is verstuurd."
        : /expired|invalid-action/.test(err.code || "") ? "Deze link is verlopen of al gebruikt. Vraag een nieuwe uitnodiging of inloglink aan."
        : "Mislukt: " + (err.code || err.message);
    }
    return;
  }
  if (!$("#loginPass").value) { $("#loginMsg").textContent = "Vul je wachtwoord in, of laat je een inloglink sturen."; return; }
  try { await store.login($("#loginEmail").value.trim(), $("#loginPass").value); }
  catch (err) {
    $("#loginMsg").textContent = /invalid|wrong|not-found|credential/.test(err.code || "")
      ? "E-mail of wachtwoord klopt niet." : "Inloggen mislukt: " + (err.code || err.message);
  }
};
// inloggen via e-maillink (zonder wachtwoord) en uitnodigingslinks
let linkMode = false;
function setLinkMode(on) {
  linkMode = on;
  $("#loginIntro").classList.toggle("hidden", !on);
  $("#passWrap").classList.toggle("hidden", on);
  $("#loginAlt").classList.toggle("hidden", on);
  $("#googleBtn").classList.toggle("hidden", on); $("#orLine").classList.toggle("hidden", on);
  $("#loginSubmit").textContent = on ? "Uitnodiging accepteren" : "Inloggen";
}
$("#googleBtn").onclick = async () => {
  $("#loginMsg").textContent = ""; $("#loginMsg").classList.remove("ok");
  try { await store.loginGoogle(); }
  catch (err) {
    if (/popup-closed-by-user|cancelled-popup/.test(err.code || "")) return;
    $("#loginMsg").textContent = err.code === "auth/operation-not-allowed" ? "Inloggen met Google staat nog niet aan in Firebase."
      : err.code === "auth/unauthorized-domain" ? "Dit adres is nog niet toegestaan in Firebase." : "Inloggen met Google mislukt: " + (err.code || err.message);
  }
};
$("#linkBtn").onclick = async () => {
  const email = $("#loginEmail").value.trim();
  if (!validEmail(email)) { $("#loginMsg").textContent = "Vul eerst je e-mailadres in."; return; }
  try {
    await store.sendLoginLink(email);
    $("#loginMsg").textContent = "Inloglink verstuurd! Open de e-mail op dit toestel en tik op de link (kijk ook in spam).";
    $("#loginMsg").classList.add("ok");
  } catch (err) { $("#loginMsg").textContent = "Mislukt: " + (err.code || err.message); }
};
$("#forgotBtn").onclick = async () => {
  const email = $("#loginEmail").value.trim();
  if (!email) { $("#loginMsg").textContent = "Vul eerst je e-mailadres in."; return; }
  try { await store.resetPassword(email); $("#loginMsg").textContent = "Herstelmail verstuurd (kijk ook in spam)."; }
  catch (err) { $("#loginMsg").textContent = "Mislukt: " + (err.code || err.message); }
};


// ------------------------------------------------------------ locatie → Google Maps
const mapsUrl = q => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
function updateMaps() {
  const q = $("#fLocatie").value.trim();
  $("#fMaps").href = q ? mapsUrl(q) : "#";
  $("#fMaps").classList.toggle("off", !q);
}
$("#fLocatie").addEventListener("input", updateMaps);

// ------------------------------------------------------------ bijlagen: foto & krabbel
let bijlagen = [];
const MAX_BIJLAGEN = 4, MAX_BYTES = 850000; // Firestore-document max ~1 MB

/** Afbeelding verkleinen (langste zijde max) naar JPEG-dataURL. */
function shrinkImage(src, max = 1400, q = 0.72) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * r); c.height = Math.round(img.naturalHeight * r);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      res(c.toDataURL("image/jpeg", q));
    };
    img.onerror = () => rej(new Error("Deze afbeelding kan niet worden geopend."));
    img.src = src;
  });
}
const sizeOf = list => list.reduce((n, b) => n + (b.data?.length || 0), 0);
async function addBijlage(type, dataUrl) {
  if (bijlagen.length >= MAX_BIJLAGEN) return notify(`Maximaal ${MAX_BIJLAGEN} foto's of krabbels per afspraak.`);
  let data = dataUrl;
  if (sizeOf(bijlagen) + data.length > MAX_BYTES) data = await shrinkImage(dataUrl, 1000, 0.6);
  if (sizeOf(bijlagen) + data.length > MAX_BYTES) return notify("De bijlagen worden te groot. Verwijder eerst een andere foto of krabbel.");
  bijlagen.push({ type, data });
  renderBijlagen();
}
function renderBijlagen() {
  $("#fBijlagen").innerHTML = bijlagen.map((b, i) =>
    `<button type="button" class="att-thumb" data-bi="${i}" style="background-image:url('${b.data}')" aria-label="${b.type === "krabbel" ? "Krabbel" : "Foto"} bekijken"></button>`).join("");
}
$("#fBijlagen").onclick = e => {
  const t = e.target.closest("[data-bi]"); if (!t) return;
  openViewer(bijlagen, +t.dataset.bi, i => { bijlagen.splice(i, 1); renderBijlagen(); });
};
$("#fFotoCam").onchange = e => $("#fFotoIn").onchange(e);
$("#fFotoIn").onchange = async e => {
  const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
  const url = URL.createObjectURL(f);
  try { await addBijlage("foto", await shrinkImage(url)); } catch (err) { notify(err.message); }
  finally { URL.revokeObjectURL(url); }
};
$("#fKrabbelBtn").onclick = async () => { const d = await openSketch(); if (d) addBijlage("krabbel", d); };

// --- schermvullend bekijken
let viewList = [], viewIdx = 0, viewOnDelete = null;
function showView() {
  $("#viewImg").src = viewList[viewIdx].data;
  $("#viewCount").textContent = viewList.length > 1 ? `${viewIdx + 1} / ${viewList.length}` : (viewList[viewIdx].type === "krabbel" ? "Krabbel" : "Foto");
  $("#viewPrev").classList.toggle("hidden", viewList.length < 2);
  $("#viewNext").classList.toggle("hidden", viewList.length < 2);
}
function openViewer(list, i, onDelete) {
  viewList = list; viewIdx = i; viewOnDelete = onDelete || null;
  $("#viewDel").classList.toggle("hidden", !onDelete);
  showView(); $("#viewDlg").showModal();
}
$("#viewPrev").onclick = () => { viewIdx = (viewIdx - 1 + viewList.length) % viewList.length; showView(); };
$("#viewNext").onclick = () => { viewIdx = (viewIdx + 1) % viewList.length; showView(); };
$("#viewDel").onclick = async () => {
  if (!viewOnDelete || !await ask(`Deze ${viewList[viewIdx].type === "krabbel" ? "krabbel" : "foto"} verwijderen?`)) return;
  viewOnDelete(viewIdx); $("#viewDlg").close();
};
{ let sx = 0; const v = $("#viewImg");
  v.addEventListener("touchstart", e => { sx = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
  v.addEventListener("touchend", e => { if (sx == null || viewList.length < 2) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 60) (dx < 0 ? $("#viewNext") : $("#viewPrev")).click(); }, { passive: true }); }

// --- krabbel tekenen (schermvullend)
const SK_KLEUREN = ["#111111", "#2563eb", "#e5484d", "#2e9e5b", "#e07b00", "#7b4fc9"];
const SK_DIKTES = [3, 6, 12, 22];
let skColor = SK_KLEUREN[0], skSize = 1, skStrokes = [], skResolve = null;
function skRedraw() {
  const c = $("#skCanvas"), g = c.getContext("2d"), r = c.width / c.clientWidth;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.lineCap = g.lineJoin = "round";
  for (const s of skStrokes) {
    g.strokeStyle = s.c; g.lineWidth = s.w * r; g.beginPath();
    s.p.forEach(([x, y], i) => i ? g.lineTo(x * r, y * r) : g.moveTo(x * r, y * r));
    if (s.p.length === 1) g.lineTo(s.p[0][0] * r + .1, s.p[0][1] * r);
    g.stroke();
  }
}
function skRenderBar() {
  $("#skColors").innerHTML = SK_KLEUREN.map(k => `<button type="button" style="--c:${k}" class="${k === skColor ? "on" : ""}" data-k="${k}" aria-label="kleur"></button>`).join("");
  $("#skSize").style.setProperty("--d", Math.max(5, SK_DIKTES[skSize]) + "px");
}
$("#skColors").onclick = e => { const b = e.target.closest("[data-k]"); if (b) { skColor = b.dataset.k; skRenderBar(); } };
$("#skSize").onclick = () => { skSize = (skSize + 1) % SK_DIKTES.length; skRenderBar(); };
$("#skUndo").onclick = () => { skStrokes.pop(); skRedraw(); };
$("#skClear").onclick = async () => { if (skStrokes.length && await ask("De hele krabbel wissen?", { ok: "Wissen" })) { skStrokes = []; skRedraw(); } };
function skFinish(v) { $("#sketchDlg").close(); const r = skResolve; skResolve = null; r?.(v); }
$("#skCancel").onclick = async () => { if (!skStrokes.length || await ask("Krabbel weggooien?", { ok: "Weggooien" })) skFinish(null); };
$("#skDone").onclick = async () => {
  if (!skStrokes.length) return skFinish(null);
  skFinish(await shrinkImage($("#skCanvas").toDataURL("image/png"), 1400, 0.8));
};
$("#sketchDlg").addEventListener("cancel", e => { e.preventDefault(); $("#skCancel").click(); });
{
  const c = $("#skCanvas"); let cur = null;
  const pt = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  c.addEventListener("pointerdown", e => { c.setPointerCapture(e.pointerId); cur = { c: skColor, w: SK_DIKTES[skSize] * (e.pointerType === "pen" ? Math.max(.4, e.pressure * 1.6 || 1) : 1), p: [pt(e)] }; skStrokes.push(cur); skRedraw(); });
  c.addEventListener("pointermove", e => { if (!cur) return; for (const ev of e.getCoalescedEvents?.() || [e]) cur.p.push(pt(ev)); skRedraw(); });
  const end = () => { cur = null; };
  c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
}
function openSketch() {
  return new Promise(res => {
    skResolve = res; skStrokes = []; skRenderBar();
    $("#sketchDlg").showModal();
    requestAnimationFrame(() => {
      const c = $("#skCanvas"), dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(c.clientWidth * dpr); c.height = Math.round(c.clientHeight * dpr);
      skRedraw();
    });
  });
}

// ------------------------------------------------------------ takenlijst
const HERH_DAGEN = { dagelijks: 1, wekelijks: 7, tweewekelijks: 14 };
function nextDate(datum, herh) {
  const t0 = new Date(new Date().toDateString());
  let d = datum ? parse(datum) : t0;
  do {
    d = herh === "maandelijks" ? new Date(d.getFullYear(), d.getMonth() + 1, Math.min(parse(datum || key(t0)).getDate(), dim(d.getFullYear(), d.getMonth() + 1))) : addDays(d, HERH_DAGEN[herh] || 7);
  } while (d < t0);
  return key(d);
}
/** Taak van mij (of een oude taak zonder eigenaar): dan mag ik hem wijzigen, koppelen en verwijderen. */
const eigenTaak = t => isSuper() || !t.eigenaar || store.normEmail(t.eigenaar) === state.me;
const voorMij = x => state.tab === "alle" || !x.leden?.length || x.leden.includes(state.tab);
function taskHtml(t) {
  const today = key(new Date());
  const laat = !t.klaar && t.datum && t.datum < today;
  const wanneer = t.datum ? (t.datum === today ? "vandaag" : t.datum === key(addDays(new Date(), 1)) ? "morgen" : fmt(parse(t.datum), { weekday: "short", day: "numeric", month: "short" })) : "";
  return `<div class="task ${t.klaar ? "done" : ""} ${laat ? "late" : ""}" data-task="${esc(t.id)}">
    <button type="button" class="check" data-done="${esc(t.id)}" aria-label="${t.klaar ? "Niet afgerond" : "Afvinken"}">${t.klaar ? ic("check") : ""}</button>
    <span class="body"><b>${esc(t.titel)}</b>
      <span class="who">${!eigenTaak(t) ? `<span class="owner">${ic("user", "mini-ic")} van ${esc(wieNaam(t.eigenaar))}</span>` : ""}${!t.leden?.length && !t.iedereen && t.eigenaar ? `<span class="owner">${ic("lock", "mini-ic")} alleen jij</span>` : ""}${t.iedereen && !t.leden?.length ? `<span class="owner">${ic("users", "mini-ic")} hele gezin</span>` : ""}${(t.leden || []).map(lid).filter(Boolean).map(m => `<span class="pchip" style="--c:${m.kleur}">${avHtml(m, "xs")}${esc(m.naam)}</span>`).join("")}
      ${wanneer ? `<span class="when ${laat ? "soon" : ""}">${ic("clock", "mini-ic")} ${wanneer}</span>` : ""}
      ${t.herhaling && t.herhaling !== "geen" ? ic("repeat", "mini-ic") : ""}
      ${t.notitie ? `<span class="note">${esc(t.notitie)}</span>` : ""}</span>
      ${t.bijlagen?.length ? `<span class="atts">${t.bijlagen.slice(0, 4).map((b, i) => `<span class="att-thumb" data-tatt="${esc(t.id)}" data-i="${i}" style="background-image:url('${b.data}')"></span>`).join("")}</span>` : ""}</span>
  </div>`;
}
function renderTaken() {
  $("#periodTitle").textContent = "Taken";
  const list = state.taken.filter(voorMij);
  const open = list.filter(t => !t.klaar).sort((a, b) => (a.datum || "9999").localeCompare(b.datum || "9999") || (a.gemaakt || 0) - (b.gemaakt || 0));
  const klaar = list.filter(t => t.klaar).sort((a, b) => (b.afgerond || 0) - (a.afgerond || 0));
  $("#view").innerHTML = `<form id="taakForm" class="quick-add"><input id="taakInput" placeholder="Nieuwe taak, bijv. stofzuigen" maxlength="120" autocomplete="off"><button class="btn primary" aria-label="Toevoegen">${ic("plus")}</button></form>
    <div class="tasks">${open.map(taskHtml).join("") || `<p class="empty">${ic("check", "empty-ic")}Geen open taken</p>`}</div>
    ${klaar.length ? `<details class="fold done-fold"><summary>Afgerond (${klaar.length})</summary><div class="tasks">${klaar.map(taskHtml).join("")}</div>
      <button type="button" id="clearDone" class="btn small">Afgeronde taken wissen</button></details>` : ""}`;
  $("#taakForm").onsubmit = async e => {
    e.preventDefault();
    const titel = $("#taakInput").value.trim(); if (!titel) return;
    $("#taakInput").value = "";
    await store.saveTask({ titel, leden: state.tab !== "alle" ? [state.tab] : [], iedereen: state.tab === "alle", klaar: false, herhaling: "geen", gemaakt: Date.now(), door: state.me, eigenaar: state.me });
    $("#taakInput").focus();
  };
  const cd = $("#clearDone");
  if (cd) cd.onclick = async () => { if (await ask(`${klaar.filter(eigenTaak).length} afgeronde ${klaar.filter(eigenTaak).length === 1 ? "taak" : "taken"} wissen?${klaar.some(t => !eigenTaak(t)) ? "\nTaken van anderen blijven staan; die kan alleen de maker wissen." : ""}`, { ok: "Wissen" })) for (const t of klaar.filter(eigenTaak)) await store.deleteTask(t.id); };
}
async function toggleTask(id) {
  const t = state.taken.find(x => x.id === id); if (!t) return;
  if (!t.klaar && t.herhaling && t.herhaling !== "geen") {
    const nd = nextDate(t.datum, t.herhaling);
    await store.taskStatus(t.id, { datum: nd, laatstGedaan: Date.now() });
    return notify(`Goed zo! "${t.titel}" staat nu op ${fmt(parse(nd), { weekday: "long", day: "numeric", month: "long" })}.`);
  }
  await store.taskStatus(t.id, { klaar: !t.klaar, afgerond: t.klaar ? null : Date.now() });
}
let editingTask = null, taskChosen = new Set();
let taskIedereen = false;
function renderTaskChips() {
  const mag = !editingTask || eigenTaak(editingTask);
  $("#tLeden").innerHTML = `<button type="button" class="chip ${taskIedereen ? "on" : ""}" style="--c:var(--accent)" data-allen="1" ${mag ? "" : "disabled"}>${ic("users", "mini-ic")}Hele gezin</button>` + sortedLeden().map(m => `<button type="button" class="chip ${taskChosen.has(m.id) ? "on" : ""}" style="--c:${m.kleur}" data-id="${esc(m.id)}" ${mag ? "" : "disabled"}>${avHtml(m, "xs")}${esc(m.naam)}</button>`).join("");
  const ik = mag ? "jij" : "de maker";
  $("#tLedenHint").textContent = taskIedereen ? "Het hele gezin ziet deze taak." : taskChosen.size ? `${ik[0].toUpperCase() + ik.slice(1)} en de gekozen gezinsleden zien deze taak.` : `Niemand gekozen: alleen ${ik} ziet deze taak.`;
}
$("#tLeden").onclick = e => {
  if (editingTask && !eigenTaak(editingTask)) return;
  if (e.target.closest("[data-allen]")) { taskIedereen = !taskIedereen; return renderTaskChips(); }
  const b = e.target.closest("[data-id]"); if (!b) return; taskChosen.has(b.dataset.id) ? taskChosen.delete(b.dataset.id) : taskChosen.add(b.dataset.id); renderTaskChips(); };
function openTask(t) {
  editingTask = t || null;
  $("#taskDlgTitle").textContent = t ? "Taak" : "Nieuwe taak";
  $("#tTitel").value = t?.titel || ""; $("#tDatum").value = t?.datum || "";
  $("#tHerhaling").value = t?.herhaling || "geen"; $("#tNotitie").value = t?.notitie || "";
  taakBijlagen = (t?.bijlagen || []).map(b => ({ ...b })); renderTaakBijlagen();
  taskChosen = new Set(t ? t.leden || [] : state.tab !== "alle" ? [state.tab] : []);
  taskIedereen = t ? !!t.iedereen || (!t.eigenaar && !t.leden?.length) : state.tab === "alle";
  renderTaskChips();
  const mag = !t || eigenTaak(t);
  $("#deleteTaskBtn").classList.toggle("hidden", !t || !mag);
  $("#taskForm").classList.toggle("readonly", !mag);
  ["#tTitel", "#tDatum", "#tHerhaling", "#tNotitie"].forEach(s => $(s).disabled = !mag);
  $("#taskForm .att-btns").classList.toggle("hidden", !mag);
  $("#taskForm button[type=submit]").classList.toggle("hidden", !mag);
  $("#tEigenaar").classList.toggle("hidden", mag);
  if (!mag) $("#tEigenaar").textContent = `Deze taak is van ${wieNaam(t.eigenaar)}. Je kunt hem afvinken in de lijst; alleen ${wieNaam(t.eigenaar)} kan hem wijzigen, iemand koppelen of verwijderen.`;
  $("#taskDlg").showModal();
  if (!t) setTimeout(() => $("#tTitel").focus(), 50);
}
$("#taskForm").onsubmit = async e => {
  e.preventDefault();
  const titel = $("#tTitel").value.trim(); if (!titel) return;
  const herhaling = $("#tHerhaling").value;
  let datum = $("#tDatum").value;
  if (herhaling !== "geen" && !datum) datum = key(new Date());
  try {
    if (editingTask && !eigenTaak(editingTask)) return notify("Alleen de maker kan deze taak wijzigen.");
    await store.saveTask({ ...(editingTask || { klaar: false, gemaakt: Date.now(), door: state.me, eigenaar: state.me }), titel, datum, herhaling, leden: [...taskChosen], iedereen: taskIedereen, notitie: $("#tNotitie").value.trim(), bijlagen: taakBijlagen.slice() });
    $("#taskDlg").close();
  } catch (err) { notify("Opslaan mislukt: " + (err.code || err.message)); }
};
// foto's en krabbels bij een taak (zelfde werking als bij afspraken)
let taakBijlagen = [];
function renderTaakBijlagen() {
  $("#tBijlagen").innerHTML = taakBijlagen.map((b, i) =>
    `<button type="button" class="att-thumb" data-ti="${i}" style="background-image:url('${b.data}')" aria-label="${b.type === "krabbel" ? "Krabbel" : "Foto"} bekijken"></button>`).join("");
}
async function addTaakBijlage(type, dataUrl) {
  if (taakBijlagen.length >= MAX_BIJLAGEN) return notify(`Maximaal ${MAX_BIJLAGEN} foto's of krabbels per taak.`);
  let data = dataUrl;
  if (sizeOf(taakBijlagen) + data.length > MAX_BYTES) data = await shrinkImage(dataUrl, 1000, 0.6);
  if (sizeOf(taakBijlagen) + data.length > MAX_BYTES) return notify("De bijlagen worden te groot. Verwijder eerst een andere foto of krabbel.");
  taakBijlagen.push({ type, data }); renderTaakBijlagen();
}
$("#tBijlagen").onclick = e => {
  const t = e.target.closest("[data-ti]"); if (!t) return;
  openViewer(taakBijlagen, +t.dataset.ti, i => { taakBijlagen.splice(i, 1); renderTaakBijlagen(); });
};
$("#tFotoIn").onchange = async e => {
  const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
  const url = URL.createObjectURL(f);
  try { await addTaakBijlage("foto", await shrinkImage(url)); } catch (err) { notify(err.message); }
  finally { URL.revokeObjectURL(url); }
};
$("#tFotoCam").onchange = e => $("#tFotoIn").onchange(e);
$("#tKrabbelBtn").onclick = async () => { const d = await openSketch(); if (d) addTaakBijlage("krabbel", d); };
$("#deleteTaskBtn").onclick = async () => {
  if (!editingTask || !eigenTaak(editingTask) || !await ask(`Taak "${editingTask.titel}" verwijderen?`)) return;
  await store.deleteTask(editingTask.id); $("#taskDlg").close();
};

// ------------------------------------------------------------ boodschappenlijst
let prijsStatus = "";
const euro = n => "€ " + n.toFixed(2).replace(".", ",");
const historie = () => { try { return JSON.parse(localStorage.getItem("ga-bs-historie") || "[]"); } catch { return []; } };
function onthoud(naam) {
  const h = historie().filter(x => x.toLowerCase() !== naam.toLowerCase());
  h.unshift(naam); try { localStorage.setItem("ga-bs-historie", JSON.stringify(h.slice(0, 200))); } catch { }
}
const zoekterm = b => [b.merk && !norm2(b.naam).includes(norm2(b.merk)) ? b.merk : "", b.naam].filter(Boolean).join(" ");
const norm2 = t => prijs.norm(t);
/** Boodschap van mij (of een oude zonder eigenaar): dan mag ik hem wijzigen, koppelen en verwijderen. */
const eigenItem = b => isSuper() || !b.eigenaar || store.normEmail(b.eigenaar) === state.me;
async function addBoodschap(b) {
  const bestaand = state.boodschappen.find(x => !x.klaar && eigenItem(x) && ((b.barcode && x.barcode === b.barcode) || norm2(x.naam) === norm2(b.naam)));
  if (bestaand) return store.saveItem({ ...bestaand, aantal: (bestaand.aantal || 1) + 1 });
  onthoud(b.naam);
  return store.saveItem({ aantal: 1, klaar: false, gemaakt: Date.now(), door: state.me, eigenaar: state.me, merk: "", inhoud: "", foto: "", barcode: "",
    leden: state.tab !== "alle" ? [state.tab] : [], iedereen: state.tab === "alle", ...b });
}
function ensurePrices() {
  if (prijs.pricesReady() || prijsStatus === "laden") return;
  prijsStatus = "laden";
  prijs.loadPrices().then(() => { prijsStatus = "klaar"; if (state.view === "boodschappen") render(true); if ($("#itemDlg").open) renderItemPrices(); })
    .catch(() => { prijsStatus = "fout"; if (state.view === "boodschappen") render(true); });
}
let bsTotaalOpen = (() => { try { return localStorage.getItem("ga-bs-totaal") === "1"; } catch { return false; } })();
/** Regeltje onder een boodschap: van wie hij is en voor wie. */
function bsWie(b) {
  const delen = [];
  if (!eigenItem(b) || (isSuper() && b.eigenaar && store.normEmail(b.eigenaar) !== state.me)) delen.push(`van ${esc(wieNaam(b.eigenaar))}`);
  if (b.leden?.length) delen.push(b.leden.map(lid).filter(Boolean).map(m => esc(m.naam)).join(", "));
  else if (b.eigenaar && !b.iedereen) delen.push("alleen jij");
  return delen.length ? `<small class="bs-wie">${delen.join(" · ")}</small>` : "";
}
function renderBoodschappen() {
  $("#periodTitle").textContent = "Boodschappen";
  ensurePrices();
  const zicht = state.boodschappen.filter(voorMij);
  const open = zicht.filter(b => !b.klaar).sort((a, b) => (a.gemaakt || 0) - (b.gemaakt || 0));
  const klaar = zicht.filter(b => b.klaar);
  const totals = {}; let gevonden = 0;
  const rows = open.map(b => {
    const m = prijs.pricesReady() ? prijs.matchItem(zoekterm(b), b.inhoud) : [];
    const best = m[0];
    if (m.length) gevonden++;
    for (const x of m) { totals[x.winkel] ||= { naam: x.naam, som: 0, n: 0 }; totals[x.winkel].som += x.prijs * (b.aantal || 1); totals[x.winkel].n++; }
    return `<div class="bs-item" data-item="${esc(b.id)}">
      <button type="button" class="check" data-bsdone="${esc(b.id)}" aria-label="Afvinken"></button>
      ${b.foto ? `<img class="bs-foto" src="${esc(b.foto)}" alt="">` : ""}
      <span class="body"><b>${esc(b.naam)}</b><small class="muted">${[b.merk, b.inhoud].filter(Boolean).map(esc).join(" · ")}</small>${bsWie(b)}
        ${best ? `<small class="bs-best">${euro(best.prijs * (b.aantal || 1))} bij ${esc(best.naam)}${best.omgerekend ? " (omgerekend)" : ""}</small>` : prijs.pricesReady() ? `<small class="muted">geen prijs gevonden</small>` : ""}</span>
      ${eigenItem(b) ? `<span class="qty"><button type="button" data-qty="-1" data-id="${esc(b.id)}" aria-label="Minder">${ic("minus")}</button><b>${b.aantal || 1}</b><button type="button" data-qty="1" data-id="${esc(b.id)}" aria-label="Meer">${ic("plus")}</button></span>` : `<span class="qty"><b>${b.aantal || 1}×</b></span>`}
    </div>`;
  }).join("");
  const sums = Object.entries(totals).filter(([, t]) => t.n === gevonden && gevonden > 0).sort((a, b) => a[1].som - b[1].som);
  const others = Object.entries(totals).filter(([, t]) => t.n !== gevonden).sort((a, b) => b[1].n - a[1].n || a[1].som - b[1].som);
  const pd = prijs.pricesDate();
  $("#view").innerHTML = `<form id="bsForm" class="quick-add"><input id="bsInput" list="bsHist" placeholder="Wat moet er gehaald worden?" maxlength="100" autocomplete="off">
      <button type="button" id="bsScan" class="btn" aria-label="Barcode scannen">${ic("barcode")}</button><button class="btn primary" aria-label="Toevoegen">${ic("plus")}</button></form>
    <datalist id="bsHist">${historie().map(h => `<option value="${esc(h)}">`).join("")}</datalist>
    <div class="bs-list">${rows || `<p class="empty">De boodschappenlijst is leeg.</p>`}</div>
    ${klaar.length ? `<details class="fold done-fold"><summary>In het mandje (${klaar.length})</summary><div class="bs-list">${klaar.map(b => `<div class="bs-item done" data-item="${esc(b.id)}"><button type="button" class="check" data-bsdone="${esc(b.id)}">${ic("check")}</button><span class="body"><b>${esc(b.naam)}</b></span><span class="qty"><b>${b.aantal || 1}</b></span></div>`).join("")}</div>
      <button type="button" id="bsClear" class="btn small">Mandje leegmaken</button></details>` : ""}
    <div class="bs-sum">
      ${prijsStatus === "laden" ? `<p class="muted">Supermarktprijzen laden… (eenmalig ongeveer 10 MB)</p>` : prijsStatus === "fout" ? `<p class="muted">Prijzen konden niet worden geladen. Controleer je internet.</p>` : ""}
      ${sums.length ? `<details class="fold bs-totaal" ${bsTotaalOpen ? "open" : ""}><summary>${ic("cart")}<span>Wat kost dit lijstje?</span><span class="bs-tot-kort">${euro(sums[0][1].som)} bij ${esc(sums[0][1].naam)}</span></summary>${sums.map(([id, t], i) => `<div class="shop-row ${i === 0 ? "best" : ""}"><span class="dot" style="background:${prijs.WINKELS[id].kleur}"></span><b>${t.naam}</b><span>${euro(t.som)}</span>${i === 0 ? `<em>goedkoopst</em>` : ""}</div>`).join("")}</details>` : ""}
      ${others.length && gevonden ? `<details class="fold"><summary>Winkels met niet alles (${others.length})</summary>${others.map(([id, t]) => `<div class="shop-row"><span class="dot" style="background:${prijs.WINKELS[id].kleur}"></span><b>${t.naam}</b><span>${euro(t.som)}</span><em>${t.n} van ${gevonden}</em></div>`).join("")}</details>` : ""}
      <details class="fold"><summary>Aanbiedingen bekijken</summary><div class="aanb">${Object.entries(prijs.WINKELS).map(([id, w]) => `<a class="btn small" href="${w.aanb}" target="_blank" rel="noopener"><span class="dot" style="background:${w.kleur}"></span>${w.naam}</a>`).join("")}</div></details>
      ${pd ? `<small class="muted">Prijzen: Checkjebon.nl, bijgewerkt ${fmt(pd, { day: "numeric", month: "short" })}. Een schatting: controleer in de winkel.</small>` : ""}
    </div>`;
  $("#bsForm").onsubmit = async e => {
    e.preventDefault();
    const naam = $("#bsInput").value.trim(); if (!naam) return;
    $("#bsInput").value = "";
    await addBoodschap({ naam: cap(naam) });
    $("#bsInput").focus();
  };
  $("#bsScan").onclick = openScan;
  document.querySelector(".bs-totaal")?.addEventListener("toggle", e => { bsTotaalOpen = e.target.open; try { localStorage.setItem("ga-bs-totaal", bsTotaalOpen ? "1" : "0"); } catch { } });
  const bc = $("#bsClear");
  if (bc) bc.onclick = async () => {
    const mijn = klaar.filter(eigenItem);
    if (await ask(`${mijn.length} ${mijn.length === 1 ? "product" : "producten"} uit het mandje verwijderen?${mijn.length < klaar.length ? "\nBoodschappen van anderen blijven staan; die kan alleen de maker verwijderen." : ""}`, { ok: "Leegmaken" })) for (const b of mijn) await store.deleteItem(b.id);
  };
}

// klikken in taken- en boodschappenlijst
$("#view").addEventListener("click", async e => {
  if (state.view !== "taken" && state.view !== "boodschappen") return;
  const d = e.target.closest("[data-done]"); if (d) { e.stopPropagation(); return toggleTask(d.dataset.done); }
  const bd = e.target.closest("[data-bsdone]");
  if (bd) { const b = state.boodschappen.find(x => x.id === bd.dataset.bsdone); if (b) await store.itemStatus(b.id, { klaar: !b.klaar }); return; }
  const q = e.target.closest("[data-qty]");
  if (q) {
    const b = state.boodschappen.find(x => x.id === q.dataset.id); if (!b || !eigenItem(b)) return;
    const n = (b.aantal || 1) + +q.dataset.qty;
    if (n < 1) { if (await ask(`${b.naam} van de lijst halen?`)) await store.deleteItem(b.id); return; }
    return store.saveItem({ ...b, aantal: Math.min(99, n) });
  }
  const ta = e.target.closest("[data-tatt]");
  if (ta) { const tk = state.taken.find(x => x.id === ta.dataset.tatt); if (tk) return openViewer(tk.bijlagen, +ta.dataset.i); }
  const t = e.target.closest("[data-task]"); if (t) return openTask(state.taken.find(x => x.id === t.dataset.task));
  const it = e.target.closest("[data-item]"); if (it) return openItem(state.boodschappen.find(x => x.id === it.dataset.item));
}, true);

// product: prijzen per supermarkt
let editingItem = null;
function renderItemPrices() {
  const naam = $("#iNaam").value.trim(), merk = $("#iMerk").value.trim();
  const box = $("#iPrijzen");
  if (!prijs.pricesReady()) { box.innerHTML = `<p class="muted">${prijsStatus === "fout" ? "Prijzen niet beschikbaar." : "Prijzen laden…"}</p>`; ensurePrices(); return; }
  const m = prijs.matchItem(zoekterm({ naam, merk }), $("#iInhoud").value.trim());
  box.innerHTML = m.length ? `<h3>Prijzen per supermarkt</h3>` + m.map((x, i) => `<a class="shop-row link ${i === 0 ? "best" : ""}" href="${esc(x.link)}" target="_blank" rel="noopener">
      <span class="dot" style="background:${prijs.WINKELS[x.winkel].kleur}"></span><b>${x.naam}</b>
      <span class="prod">${esc(x.product)}${x.inhoud ? ` <small>(${esc(x.inhoud)})</small>` : ""}${x.omgerekend ? ` <small>omgerekend van ${euro(x.stukprijs)}</small>` : ""}</span>
      <span>${euro(x.prijs)}</span></a>`).join("") : `<p class="muted">Geen prijzen gevonden. Probeer een andere of preciezere naam.</p>`;
}
["#iNaam", "#iMerk", "#iInhoud"].forEach(s => $(s).addEventListener("input", () => { clearTimeout(renderItemPrices.t); renderItemPrices.t = setTimeout(renderItemPrices, 300); }));
let itemChosen = new Set(), itemIedereen = false;
function renderItemChips() {
  const mag = !editingItem || eigenItem(editingItem);
  $("#iLeden").innerHTML = `<button type="button" class="chip ${itemIedereen ? "on" : ""}" style="--c:var(--accent)" data-allen="1" ${mag ? "" : "disabled"}>${ic("users", "mini-ic")}Hele gezin</button>` + sortedLeden().map(m =>
    `<button type="button" class="chip ${itemChosen.has(m.id) ? "on" : ""}" style="--c:${m.kleur}" data-id="${esc(m.id)}" ${mag ? "" : "disabled"}>${avHtml(m, "xs")}${esc(m.naam)}</button>`).join("");
  const ik = mag ? "jij" : "de maker";
  $("#iLedenHint").textContent = itemIedereen ? "Het hele gezin ziet deze boodschap." : itemChosen.size ? `${ik[0].toUpperCase() + ik.slice(1)} en de gekozen gezinsleden zien deze boodschap.` : `Niemand gekozen: alleen ${ik} ziet deze boodschap.`;
}
$("#iLeden").onclick = e => {
  if (editingItem && !eigenItem(editingItem)) return;
  if (e.target.closest("[data-allen]")) { itemIedereen = !itemIedereen; return renderItemChips(); }
  const c = e.target.closest("[data-id]"); if (!c) return;
  itemChosen.has(c.dataset.id) ? itemChosen.delete(c.dataset.id) : itemChosen.add(c.dataset.id); renderItemChips();
};
function openItem(b) {
  editingItem = b;
  itemChosen = new Set(b.leden || []); itemIedereen = !!b.iedereen || !b.eigenaar;
  const mag = eigenItem(b);
  ["#iNaam", "#iMerk", "#iInhoud", "#iAantal"].forEach(x => $(x).disabled = !mag);
  $("#deleteItemBtn").classList.toggle("hidden", !mag);
  $("#itemForm button[type=submit]").classList.toggle("hidden", !mag);
  $("#iEigenaar").classList.toggle("hidden", mag);
  if (!mag) $("#iEigenaar").textContent = `Deze boodschap is van ${wieNaam(b.eigenaar)}. Je kunt hem in het mandje leggen; alleen ${wieNaam(b.eigenaar)} kan hem wijzigen of verwijderen.`;
  renderItemChips();
  $("#itemDlgTitle").textContent = b.naam;
  $("#iNaam").value = b.naam; $("#iMerk").value = b.merk || ""; $("#iInhoud").value = b.inhoud || ""; $("#iAantal").value = b.aantal || 1;
  $("#iFoto").classList.toggle("hidden", !b.foto); if (b.foto) $("#iFoto").src = b.foto;
  renderItemPrices();
  $("#itemDlg").showModal();
}
$("#itemForm").onsubmit = async e => {
  e.preventDefault();
  const naam = $("#iNaam").value.trim(); if (!naam || !editingItem) return;
  if (!eigenItem(editingItem)) return notify("Alleen de maker kan deze boodschap wijzigen.");
  await store.saveItem({ ...editingItem, naam, merk: $("#iMerk").value.trim(), inhoud: $("#iInhoud").value.trim(), aantal: Math.max(1, Math.min(99, +$("#iAantal").value || 1)),
    leden: [...itemChosen], iedereen: itemIedereen });
  $("#itemDlg").close();
};
$("#deleteItemBtn").onclick = async () => {
  if (!editingItem || !eigenItem(editingItem) || !await ask(`${editingItem.naam} van de lijst halen?`)) return;
  await store.deleteItem(editingItem.id); $("#itemDlg").close();
};

// barcode scannen
let scanner = null;
async function handleBarcode(code) {
  $("#scanMsg").textContent = `Barcode ${code}: product opzoeken…`;
  let info = null;
  try { info = await prijs.lookupBarcode(code); } catch { }
  $("#scanDlg").close();
  if (!info || !info.naam) {
    const id = await addBoodschap({ naam: "Product " + code, barcode: code });
    await notify(`Barcode ${code} staat niet in Open Food Facts. Vul zelf de naam van het product in.`);
    const b = state.boodschappen.find(x => x.id === id);
    if (b) { openItem(b); $("#iNaam").select(); }
    return;
  }
  await addBoodschap({ naam: info.naam, merk: info.merk, inhoud: info.inhoud, foto: info.foto, barcode: code });
  notify(`${[info.merk, info.naam].filter(Boolean).join(" ")}${info.inhoud ? " (" + info.inhoud + ")" : ""} staat op de lijst.`);
}
async function openScan() {
  $("#scanCode").value = "";
  $("#scanMsg").textContent = "Richt de camera op de barcode";
  $("#scanDlg").showModal();
  try {
    scanner = prijs.startScan($("#scanVideo"));
    const code = await scanner.result;
    if (code) handleBarcode(code);
  } catch (err) {
    $("#scanMsg").textContent = /NotAllowed|Permission/i.test(err.name + err.message) ? "Geen toegang tot de camera. Typ de barcode hieronder." : "Camera lukt niet. Typ de barcode hieronder.";
  }
}
$("#scanDlg").addEventListener("close", () => { scanner?.stop(); scanner = null; });
$("#scanManual").onsubmit = e => {
  e.preventDefault();
  const code = $("#scanCode").value.replace(/\D/g, "");
  if (code.length < 8) return notify("Een barcode heeft 8 tot 14 cijfers.");
  scanner?.stop(); handleBarcode(code);
};

// ------------------------------------------------------------ gebruikers & rechten (beheerder)
const ROLLEN = { lid: "Gezinslid", lezen: "Alleen lezen", beheerder: "Beheerder" };
const VASTE_ACCOUNTS = [...(BEHEERDERS || [])].map(store.normEmail);
const mijnRol = () => (BEHEERDERS || []).map(store.normEmail).includes(state.me) ? "beheerder" : (toegangOf(state.me)?.rol || "lid");
// Elk account een eigen wachtwoord: de app onthoudt (alleen een vingerafdruk, niet het wachtwoord zelf)
// welke wachtwoorden op dit toestel al aan iemand zijn gegeven, en voorkomt dubbele.
const PW_KEY = "ga-pw-gebruikt";
const pwHash = pw => { // cyrb53
  let h1 = 0xdeadbeef ^ 7, h2 = 0x41c6ce57 ^ 7;
  for (const ch of "ga|" + pw) { const c = ch.charCodeAt(0); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
};
const pwGebruikt = () => { try { return JSON.parse(localStorage.getItem(PW_KEY)) || {}; } catch { return {}; } };
/** Is dit wachtwoord al aan een ander account gegeven? Geeft dat e-mailadres terug. */
function pwVanAnder(pw, email) {
  const e = pwGebruikt()[pwHash(pw)];
  return e && e !== store.normEmail(email) ? e : "";
}
function pwOnthoud(pw, email) {
  const m = pwGebruikt(); email = store.normEmail(email);
  for (const k of Object.keys(m)) if (m[k] === email) delete m[k]; // oud wachtwoord van dit account vervalt
  m[pwHash(pw)] = email;
  try { localStorage.setItem(PW_KEY, JSON.stringify(m)); } catch { }
}
function genPassword() {
  const w = ["zon", "maan", "boot", "fiets", "appel", "kat", "hond", "bos", "zee", "berg", "tulp", "molen", "kaas", "wolk",
    "peer", "vos", "uil", "beer", "das", "mus", "eend", "zwaan", "kikker", "egel", "haas", "paard", "koe", "geit",
    "dijk", "duin", "strand", "eiland", "rivier", "meer", "brug", "toren", "kasteel", "tent", "trein", "bus", "raket", "ster",
    "regen", "sneeuw", "storm", "bliksem", "lente", "zomer", "herfst", "winter", "koffie", "thee", "taart", "soep", "pizza", "koekje",
    "gitaar", "trommel", "fluit", "boek", "pen", "lamp", "sleutel", "klok", "jas", "muts", "sok", "laars", "bal", "vlieger"];
  const r = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const used = pwGebruikt();
  for (let t = 0; t < 50; t++) {
    const a = w[r(w.length)]; let b = w[r(w.length)]; while (b === a) b = w[r(w.length)];
    const pw = `${a}-${b}-${1000 + r(9000)}`;
    if (!used[pwHash(pw)]) return pw;
  }
  return w[r(w.length)] + "-" + crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
}
function renderUsers() {
  const docs = new Map(state.toegang.map(t => [t.id, t]));
  const gekoppeld = new Set(state.leden.filter(m => m.email).map(m => store.normEmail(m.email)));
  for (const t of state.toegang) if (t.lidId && lid(t.lidId)) gekoppeld.add(t.id);
  const emails = [...new Set([...VASTE_ACCOUNTS, ...docs.keys()])].filter(e => !gekoppeld.has(e));
  const opts = (sel, dis) => `<select data-rol="${esc(sel.email)}" ${dis ? "disabled" : ""}>${Object.entries(ROLLEN).map(([k, v]) => `<option value="${k}" ${sel.rol === k ? "selected" : ""}>${v}</option>`).join("")}</select>`;
  $("#userList").classList.toggle("leeg", !emails.length);
  $("#userList").innerHTML = emails.map(e => {
    const t = docs.get(e) || {};
    const vast = VASTE_ACCOUNTS.includes(e), hoofd = (BEHEERDERS || []).map(store.normEmail).includes(e);
    const m = state.leden.find(x => x.id === t.lidId) || state.leden.find(x => x.email && store.normEmail(x.email) === e);
    const rol = hoofd ? "beheerder" : (t.rol || "lid");
    return `<li class="user-row"><span class="u-av">${m ? avHtml(m) : `<span class="av" style="background:var(--muted)">${ic("user")}</span>`}</span>
      <span class="li-main"><b>${esc(m?.naam || e.split("@")[0])}</b><small class="muted">${esc(e)}${hoofd ? " · hoofdbeheerder" : vast ? " · vaste toegang" : ""}${t.actief ? " · actief " + fmt(tsDate(t.actief), { day: "numeric", month: "short" }) : t.account ? " · nog niet ingelogd" : ""}</small></span>
      ${opts({ email: e, rol }, hoofd || e === state.me)}
      ${!hoofd && e !== state.me ? `<button type="button" class="icon-btn" data-upw="${esc(e)}" aria-label="Wachtwoord wijzigen" title="Wachtwoord wijzigen">${ic("key")}</button><button type="button" class="icon-btn" data-urevoke="${esc(e)}" aria-label="Account verwijderen" title="Account verwijderen">${ic("trash")}</button>` : ""}
    </li>`;
  }).join("");
  $("#uLid").innerHTML = `<option value="">— geen —</option>` + sortedLeden().map(m => `<option value="${esc(m.id)}">${esc(m.naam)}</option>`).join("");
}
$("#userList").addEventListener("change", async e => {
  const sel = e.target.closest("[data-rol]"); if (!sel || !isAdmin()) return;
  try { await store.setAccess(sel.dataset.rol, { rol: sel.value }); }
  catch (err) { notify("Rol wijzigen mislukt: " + (err.code || err.message)); renderUsers(); }
});
$("#userList").addEventListener("click", async e => {
  const pwb = e.target.closest("[data-upw]");
  if (pwb && isAdmin()) return wachtwoordWijzigen(pwb.dataset.upw);
  const b = e.target.closest("[data-urevoke]"); if (!b || !isAdmin()) return;
  const email = b.dataset.urevoke;
  if (!await ask(`Account ${email} verwijderen?\nDeze persoon kan de gezinsagenda daarna niet meer openen.`, { ok: "Verwijderen" })) return;
  try { await store.revoke(email); } catch (err) { return notify("Verwijderen mislukt: " + (err.code || err.message)); }
  // Ook het inlogaccount zelf opruimen (vraagt eenmalig Google-toestemming van de beheerder).
  try { await store.adminDeleteAccount(email); }
  catch (err) { notify(`De toegang is ingetrokken; ${email} kan de agenda niet meer openen.\n\nHet inlogaccount zelf kon niet worden opgeruimd: ${beheerFout(err)}`); }
});
$("#uGen").onclick = () => { const p = $("#uPass"); p.value = genPassword(); };
function openUserForm(m) {
  document.querySelectorAll("dialog[open]").forEach(d => d.close());
  renderSettings();
  $("#settingsDlg").showModal();
  const det = $("#userForm").closest("details.set-acc"); if (det) det.open = true;
  const det2 = $("#userForm").closest("details.other-acc"); if (det2) det2.open = true;
  $("#uEmail").value = m?.email || ""; $("#uLid").value = m?.id || "";
  $("#uPass").value = genPassword();
  setTimeout(() => $("#userForm").scrollIntoView({ behavior: "smooth", block: "start" }), 100);
}
$("#userForm").onsubmit = async e => {
  e.preventDefault();
  if (!isAdmin()) return notify(ADMIN_MSG);
  const email = store.normEmail($("#uEmail").value), pw = $("#uPass").value, rol = $("#uRol").value;
  if (!validEmail(email)) return notify("Vul een geldig e-mailadres in.");
  if (pw.length < 6) return notify("Het wachtwoord moet minstens 6 tekens hebben.");
  const ander = pwVanAnder(pw, email);
  if (ander) return notify(`Dit wachtwoord is al aan ${ander} gegeven. Iedereen krijgt een eigen wachtwoord: kies een ander of tik op Bedenk er een.`);
  const m = lid($("#uLid").value);
  const btn = e.submitter || $("#userForm button[type=submit]"); btn.disabled = true;
  try {
    const nieuw = await store.createAccount(email, pw, { rol, lidId: m?.id || "", naam: m?.naam || "" });
    if (nieuw) pwOnthoud(pw, email);
    if (m && !m.email) await store.saveMember({ ...m, email });
    $("#uEmail").value = ""; $("#uPass").value = genPassword(); $("#uLid").value = ""; $("#uRol").value = "lid";
    const deel = await ask(`${nieuw ? "Account aangemaakt" : "Dit account bestond al; de toegang is ingesteld"} voor ${email} (${ROLLEN[rol]}).\n\nStuur de inloggegevens nu door?`, { ok: "Via WhatsApp sturen", danger: false, cancel: "Klaar" });
    if (deel) deelInlog(m, email, nieuw ? pw : "");
  } catch (err) {
    notify("Account aanmaken mislukt: " + ({ "auth/invalid-email": "ongeldig e-mailadres.", "auth/weak-password": "het wachtwoord is te zwak.", "auth/operation-not-allowed": "inloggen met e-mail en wachtwoord staat uit in Firebase." }[err.code] || err.code || err.message));
  } finally { btn.disabled = false; }
};
// ------------------------------------------------------------ inspreken in tekstvelden
const DICT_SEL = 'textarea, input[type="text"]:not([data-geen-dicteer]), input[type="search"]:not([data-geen-dicteer]), input:not([type]):not([data-geen-dicteer])';
let dictActief = null;
function dicteerKnop(el) {
  if (el.dataset.dict || el.closest(".dict-wrap") || el.closest("#loginForm") || el.readOnly) return;
  el.dataset.dict = "1";
  const wrap = document.createElement("span");
  wrap.className = "dict-wrap" + (el.tagName === "TEXTAREA" ? " ta" : "");
  el.parentNode.insertBefore(wrap, el);
  wrap.appendChild(el);
  const b = document.createElement("button");
  b.type = "button"; b.className = "dict-btn"; b.setAttribute("aria-label", "Inspreken"); b.title = "Inspreken";
  b.innerHTML = ic("mic");
  b.onclick = e => { e.preventDefault(); e.stopPropagation(); dicteer(el, b); };
  wrap.appendChild(b);
}
async function dicteer(el, b) {
  if (dictActief) { stopListening(); return; }
  if (!canListen()) return notify("Inspreken werkt niet in deze browser. Gebruik Chrome op Android, of Safari op de iPhone (met Siri aan).");
  if (el.disabled) return;
  stopSpeaking();
  const voor = el.value, sep = voor && !/\s$/.test(voor) ? " " : "";
  const max = +el.maxLength > 0 ? +el.maxLength : 5000;
  dictActief = el; b.classList.add("on"); el.classList.add("luistert");
  try {
    const tekst = await listen(p => { el.value = (voor + sep + p).slice(0, max); });
    let nieuw = tekst ? tekst.charAt(0).toUpperCase() + tekst.slice(1) : "";
    if (!voor && el.tagName === "TEXTAREA" && nieuw && !/[.!?]$/.test(nieuw)) nieuw += ".";
    el.value = (nieuw ? voor + sep + (voor ? tekst : nieuw) : voor).slice(0, max);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  } catch (err) {
    el.value = voor;
    if (!/no-speech|aborted/.test(err.message)) notify(/not-allowed|service-not-allowed/.test(err.message) ? "Geef de app toestemming voor de microfoon (in de browserinstellingen)." : "Inspreken lukte niet: " + err.message);
  } finally { dictActief = null; b.classList.remove("on"); el.classList.remove("luistert"); el.focus(); }
}
document.querySelectorAll(DICT_SEL).forEach(dicteerKnop);
new MutationObserver(ms => {
  for (const m of ms) for (const n of m.addedNodes) {
    if (n.nodeType !== 1) continue;
    if (n.matches?.(DICT_SEL)) dicteerKnop(n);
    n.querySelectorAll?.(DICT_SEL).forEach(dicteerKnop);
  }
}).observe(document.body, { childList: true, subtree: true });


// ------------------------------------------------------------ foto uitsnijden (zoom & verschuif)
const IW = i => i.naturalWidth || i.width, IH = i => i.naturalHeight || i.height;
const crop = { orig: null, masker: null, bg: null, img: null, s: 1, min: 1, ox: 0, oy: 0, L: 0, resolve: null, ptrs: new Map(), start: null };
function cropDraw() {
  const c = $("#cropCanvas"), g = c.getContext("2d"), W = c.width, H = c.height;
  g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  if (!crop.img) return;
  g.drawImage(crop.img, crop.ox, crop.oy, IW(crop.img) * crop.s, IH(crop.img) * crop.s);
  // donker buiten de cirkel
  g.save(); g.fillStyle = "rgba(0,0,0,.6)"; g.beginPath(); g.rect(0, 0, W, H);
  g.arc(W / 2, H / 2, crop.L / 2, 0, Math.PI * 2, true); g.fill("evenodd"); g.restore();
  g.strokeStyle = "#fff"; g.lineWidth = 2 * (window.devicePixelRatio || 1);
  g.beginPath(); g.arc(W / 2, H / 2, crop.L / 2, 0, Math.PI * 2); g.stroke();
}
function cropClamp() {
  const c = $("#cropCanvas"), W = c.width, H = c.height, iw = IW(crop.img) * crop.s, ih = IH(crop.img) * crop.s;
  const left = W / 2 - crop.L / 2, top = H / 2 - crop.L / 2;
  crop.ox = Math.min(left, Math.max(left + crop.L - iw, crop.ox));
  crop.oy = Math.min(top, Math.max(top + crop.L - ih, crop.oy));
}
function cropZoomTo(ns, cx, cy) {
  ns = Math.max(crop.min, Math.min(crop.min * 6, ns));
  crop.ox = cx - (cx - crop.ox) * ns / crop.s; crop.oy = cy - (cy - crop.oy) * ns / crop.s; crop.s = ns;
  cropClamp(); cropDraw();
  $("#cropZoom").value = String(crop.s / crop.min);
}
/** Zet de foto (opnieuw) in het uitsnijscherm, gecentreerd. */
function cropInit(img) {
  crop.img = img;
  const c = $("#cropCanvas"), dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = Math.round(c.clientWidth * dpr); c.height = Math.round(c.clientHeight * dpr);
  crop.L = Math.min(c.width, c.height) * 0.82;
  crop.min = crop.L / Math.min(IW(img), IH(img)); crop.s = crop.min;
  crop.ox = (c.width - IW(img) * crop.s) / 2;
  crop.oy = (c.height - IH(img) * crop.s) / 2 - (IH(img) > IW(img) ? IH(img) * crop.s * 0.08 : 0);
  cropClamp(); cropDraw(); $("#cropZoom").value = "1";
}
/** Een kwartslag draaien (richting 1 = rechtsom, -1 = linksom). */
function draai(img, richting) {
  const c = document.createElement("canvas"); c.width = IH(img); c.height = IW(img);
  const g = c.getContext("2d");
  g.translate(c.width / 2, c.height / 2); g.rotate(richting * Math.PI / 2);
  g.drawImage(img, -IW(img) / 2, -IH(img) / 2);
  return c;
}
/**
 * Opent het uitsnijscherm voor een bestand of een bestaande foto (dataURL).
 * Geeft { foto (vierkante JPEG), bron (de hele foto, verkleind, om later opnieuw te bewerken) } of null.
 */
function openCrop(file, size = 256) {
  return new Promise((resolve, reject) => {
    const url = typeof file === "string" ? file : URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      crop.orig = img; crop.masker = null; crop.bg = null; crop.sterkte = 50; crop.kleur = BG_KLEUREN[0][0];
      $("#cropSterkte").value = "50"; renderBgBar();
      crop.resolve = v => { if (typeof file !== "string") URL.revokeObjectURL(url); resolve(v); }; crop.size = size;
      $("#cropDlg").showModal();
      requestAnimationFrame(() => cropInit(img));
    };
    img.onerror = () => { if (typeof file !== "string") URL.revokeObjectURL(url); reject(new Error("Deze afbeelding kan niet worden geopend.")); };
    img.src = url;
  });
}
function cropFinish(ok) {
  let out = null;
  if (ok && crop.img) {
    const c = $("#cropCanvas"), o = document.createElement("canvas"); o.width = o.height = crop.size;
    const sx = (c.width / 2 - crop.L / 2 - crop.ox) / crop.s, sy = (c.height / 2 - crop.L / 2 - crop.oy) / crop.s, sw = crop.L / crop.s;
    const g = o.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, crop.size, crop.size);
    g.drawImage(crop.img, sx, sy, sw, sw, 0, 0, crop.size, crop.size);
    // de hele (gedraaide) foto bewaren, verkleind, zodat hij later opnieuw te bewerken is
    const r = Math.min(1, 800 / Math.max(IW(crop.orig), IH(crop.orig)));
    const b = document.createElement("canvas"); b.width = Math.round(IW(crop.orig) * r); b.height = Math.round(IH(crop.orig) * r);
    b.getContext("2d").drawImage(crop.orig, 0, 0, b.width, b.height);
    out = { foto: o.toDataURL("image/jpeg", 0.85), bron: b.toDataURL("image/jpeg", 0.78) };
  }
  $("#cropDlg").close(); crop.img = null; crop.orig = null; crop.masker = null;
  const r = crop.resolve; crop.resolve = null; r?.(out);
}
$("#cropOk").onclick = () => cropFinish(true);
$("#cropCancel").onclick = () => cropFinish(false);
$("#cropDlg").addEventListener("cancel", e => { e.preventDefault(); cropFinish(false); });
$("#cropZoom").addEventListener("input", e => { const c = $("#cropCanvas"); cropZoomTo(crop.min * +e.target.value, c.width / 2, c.height / 2); });
{
  const c = $("#cropCanvas");
  const pos = e => { const r = c.getBoundingClientRect(), k = c.width / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; };
  c.addEventListener("pointerdown", e => { c.setPointerCapture(e.pointerId); crop.ptrs.set(e.pointerId, pos(e)); crop.start = null; });
  c.addEventListener("pointermove", e => {
    if (!crop.ptrs.has(e.pointerId) || !crop.img) return;
    const prev = crop.ptrs.get(e.pointerId), cur = pos(e);
    crop.ptrs.set(e.pointerId, cur);
    if (crop.ptrs.size === 1) { crop.ox += cur[0] - prev[0]; crop.oy += cur[1] - prev[1]; cropClamp(); cropDraw(); return; }
    const [a, b] = [...crop.ptrs.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if (crop.start) { crop.ox += mx - crop.start.mx; crop.oy += my - crop.start.my; cropZoomTo(crop.s * d / crop.start.d, mx, my); }
    crop.start = { d, mx, my };
  });
  const up = e => { crop.ptrs.delete(e.pointerId); crop.start = null; };
  c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
  c.addEventListener("wheel", e => { e.preventDefault(); const [x, y] = pos(e); cropZoomTo(crop.s * (e.deltaY < 0 ? 1.1 : 1 / 1.1), x, y); }, { passive: false });
}

// --- achtergrond weghalen (MediaPipe, op het toestel), live met een schuif en een eigen kleur
const BG_KLEUREN = [["#ffffff", "Wit"], ["#eef1f5", "Lichtgrijs"], ["#dbe8ff", "Lichtblauw"], ["#e3f4e8", "Lichtgroen"], ["#fde7ef", "Lichtroze"], ["#1b1f25", "Donker"]];
function renderBgBar() {
  $("#cropBgBtn").classList.toggle("on", !!crop.bg);
  $("#cropBgBtn").querySelector("span").textContent = crop.bg ? "Achtergrond terug" : "Achtergrond weg";
  $("#cropBgOpties").classList.toggle("hidden", !crop.bg);
  $("#cropBgKleuren").innerHTML = BG_KLEUREN.map(([k, n]) => `<button type="button" data-bgk="${k}" style="--c:${k}" class="${crop.kleur === k ? "on" : ""}" aria-label="${n}" title="${n}"></button>`).join("") +
    `<label class="bg-eigen ${BG_KLEUREN.some(([k]) => k === crop.kleur) ? "" : "on"}" title="Eigen kleur" style="--c:${crop.kleur || "#ffffff"}"><input type="color" id="cropKleurIn" value="${crop.kleur || "#ffffff"}" aria-label="Eigen achtergrondkleur"></label>`;
  $("#cropKleurIn").oninput = e => { crop.kleur = e.target.value; e.target.parentElement.style.setProperty("--c", crop.kleur); cropBgLive(); };
  $("#cropKleurIn").onchange = () => renderBgBar();
}
/** Vervangt de getoonde afbeelding, met behoud van wat er in de cirkel staat. */
function cropSwap(nieuw) {
  const f = IW(crop.img) / IW(nieuw);
  crop.img = nieuw; crop.s *= f; crop.min *= f;
  cropClamp(); cropDraw();
}
let bgLiveRaf = 0;
/** Opnieuw samenstellen met de huidige kleur en sterkte (tijdens het schuiven hooguit één keer per beeld). */
function cropBgLive() {
  if (!crop.bg || !crop.masker || bgLiveRaf) return;
  bgLiveRaf = requestAnimationFrame(async () => {
    bgLiveRaf = 0;
    const { composite } = await import("./bgremove.js");
    crop.bg = crop.kleur;
    cropSwap(composite(crop.masker, crop.kleur, crop.sterkte));
  });
}
async function cropBg() {
  const btn = $("#cropBgBtn");
  try {
    if (!crop.masker) {
      btn.disabled = true; btn.querySelector("span").textContent = "Bezig…";
      const { personMask } = await import("./bgremove.js");
      crop.masker = await personMask(crop.orig);
    }
    const { composite } = await import("./bgremove.js");
    crop.bg = crop.kleur || BG_KLEUREN[0][0];
    cropSwap(composite(crop.masker, crop.bg, crop.sterkte));
  } catch (err) {
    console.error(err);
    notify("Achtergrond weghalen lukte niet. Controleer je internetverbinding (de eerste keer wordt een klein model gedownload) en probeer het opnieuw.");
  } finally { btn.disabled = false; renderBgBar(); }
}
$("#cropBgBtn").onclick = () => {
  if (crop.bg) { crop.bg = null; cropSwap(crop.orig); renderBgBar(); }
  else cropBg();
};
$("#cropBgKleuren").onclick = e => { const b = e.target.closest("[data-bgk]"); if (b) { crop.kleur = b.dataset.bgk; renderBgBar(); cropBgLive(); } };
$("#cropSterkte").addEventListener("input", e => { crop.sterkte = +e.target.value; cropBgLive(); });
// draaien: de hele foto een kwartslag; een al berekend masker past dan niet meer en wordt opnieuw gemaakt
async function cropDraai(richting) {
  if (!crop.orig) return;
  crop.orig = draai(crop.orig, richting); crop.masker = null;
  cropInit(crop.orig);
  if (crop.bg) await cropBg();
}
$("#cropRotL").onclick = () => cropDraai(-1);
$("#cropRotR").onclick = () => cropDraai(1);
// ------------------------------------------------------------ uitklapbare instellingen
/** Maakt van elke <h3> in de instellingen een uitklapbaar blok (stand wordt onthouden). */
function accordion(root) {
  let saved = {}; try { saved = JSON.parse(localStorage.getItem("ga-open") || "{}"); } catch { }
  const kids = [...root.children];
  kids.forEach((h, i) => {
    if (h.tagName !== "H3") return;
    const det = document.createElement("details");
    det.className = "fold set-acc";
    ["super-only", "admin-only"].forEach(c => h.classList.contains(c) && det.classList.add(c));
    const naam = h.textContent.trim().split(/\s+/)[0];
    det.open = !!saved[naam];
    const sum = document.createElement("summary");
    while (h.firstChild) sum.appendChild(h.firstChild);
    sum.className = h.className;
    det.appendChild(sum);
    // knoppen in de kop (bijv. jaar wisselen bij feestdagen) naar de inhoud verplaatsen
    sum.querySelectorAll(".fd-nav").forEach(n => { const w = document.createElement("div"); w.className = "fold-tools"; w.appendChild(n); det.appendChild(w); });
    h.replaceWith(det);
    for (let j = i + 1; j < kids.length; j++) {
      const n = kids[j];
      if (n.tagName === "H3" || n.classList.contains("sheet-actions") || n.classList.contains("version-text")) break;
      det.appendChild(n);
    }
    det.addEventListener("toggle", () => { saved[naam] = det.open; try { localStorage.setItem("ga-open", JSON.stringify(saved)); } catch { } });
  });
  const kop = root.querySelector(".sheet-head");
  if (kop?.querySelector("[data-all]")) {   // knoppen staan al bovenin (instellingen)
    kop.addEventListener("click", e => { const b = e.target.closest("[data-all]"); if (b) root.querySelectorAll("details.set-acc").forEach(d => d.open = b.dataset.all === "1"); });
    return;
  }
  const tools = document.createElement("div");
  tools.className = "acc-tools";
  tools.innerHTML = `<button type="button" class="lnk" data-all="1">Alles uitklappen</button><button type="button" class="lnk" data-all="0">Alles inklappen</button>`;
  tools.onclick = e => { const b = e.target.closest("[data-all]"); if (b) root.querySelectorAll("details.set-acc").forEach(d => d.open = b.dataset.all === "1"); };
  root.querySelector(".sheet-head")?.after(tools);
}
accordion($("#settingsDlg"));

// ------------------------------------------------------------ uitleg & versie
document.querySelectorAll("[data-version]").forEach(el => el.textContent = VERSION_TEXT);
const showHelp = () => { document.querySelectorAll("dialog[open]").forEach(d => d.close()); openHelp($("#helpDlg")); };
$("#helpBtn").onclick = showHelp;
$("#helpBtn2").onclick = showHelp;

// ------------------------------------------------------------ stembesturing
const cap = t => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
const voiceBox = $("#voiceBox");
const vState = (state_, heard) => { $("#voiceState").textContent = state_; if (heard != null) $("#voiceHeard").textContent = heard; };
function voiceHide(delay = 0) { setTimeout(() => { voiceBox.classList.add("hidden"); $("#micBtn").classList.remove("on"); }, delay); }
async function say(text) { vState("Antwoord", text); await speak(text); }

/** Gezinsleden die in de zin genoemd worden. */
function membersIn(t) {
  return state.leden.filter(m => new RegExp(`(^|\\s)${m.naam.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`).test(t));
}
function stripNames(t, ms) {
  for (const m of ms) t = t.replace(new RegExp(`\\b(voor|met|van|en)?\\s*${m.naam.toLowerCase()}\\b`, "g"), " ");
  return t.replace(/\b(voor|met|en)\s*$/, "").replace(/\s+/g, " ").trim();
}
function describeDay(d) {
  const list = expand(visibleEvents(), d, d).get(key(d)) || [];
  if (!list.length) return "niets gepland";
  return list.map(o => {
    const ev = o.ev, who = ledenOf(ev).map(m => m.naam).join(" en ");
    const tijd = ev.type === "verjaardag" || ev.heleDag || o.multi ? "" : `om ${ev.start.replace(":00", " uur").replace(/^0/, "")} `;
    return `${tijd}${labelOf(o)}${who && ev.type !== "verjaardag" ? " voor " + who : ""}`;
  }).join(", ");
}
const dayName = d => sameDay(d, new Date()) ? "Vandaag" : sameDay(d, addDays(new Date(), 1)) ? "Morgen" : cap(fmt(d, { weekday: "long", day: "numeric", month: "long" }));

/** Opent het formulier, ingevuld vanuit een gesproken zin. */
function prefill(type, w, titel, ms) {
  openEvent(null, w.datum || key(new Date()), type);
  $("#fTitel").value = cap(titel);
  if (w.datum) $("#fDatum").value = w.datum;
  if (w.einde) $("#fEinde").value = w.einde;
  if (type === "afspraak") {
    $("#fHeleDag").checked = !w.start; $("#fHeleDag").onchange();
    if (w.start) { $("#fStart").value = w.start; $("#fEind").value = w.eind; }
  }
  chosen = new Set(ms.map(m => m.id)); renderChips();
}

async function handleCommand(raw) {
  const t = " " + raw.toLowerCase().replace(/[.,!?]/g, "").replace(/\s+/g, " ").trim() + " ";
  const tt = t.trim();
  const go = (view, cursor) => { document.querySelectorAll("dialog[open]").forEach(d => d.close()); state.view = view; if (cursor) state.cursor = cursor; rememberUi(); render(); };

  if ($("#eventDlg").open && /\b(opslaan|bewaar|bewaren|sla op)\b/.test(t)) { $("#eventForm").requestSubmit(); return say("Opgeslagen."); }
  if ($("#memberDlg").open && /\b(opslaan|bewaar|sla op)\b/.test(t)) { $("#memberForm").requestSubmit(); return say("Opgeslagen."); }
  if (/^(sluit|sluiten|annuleer|annuleren|klaar|stop)\b/.test(tt)) { document.querySelectorAll("dialog[open]").forEach(d => d.close()); return say("Gesloten."); }
  if (/\b(uitleg|help)\b/.test(t)) { showHelp(); return say("Hier is de uitleg."); }
  if (/\binstellingen\b/.test(t)) { document.querySelectorAll("dialog[open]").forEach(d => d.close()); $("#settingsBtn").click(); return say("Instellingen geopend."); }

  // verwijderen, met codewoord ter bevestiging
  if (/^(verwijder|verwijderen|wis|schrap|haal|annuleer de afspraak|annuleer afspraak)\b/.test(tt)) return voiceDelete(raw, tt);

  // vragen
  let m;
  if ((m = t.match(/wanneer is (.+?) jarig/))) {
    const naam = m[1].trim();
    const mem = state.leden.find(x => x.naam.toLowerCase() === naam);
    const bd = mem?.geboortedatum ? { datum: mem.geboortedatum, n: mem.naam } :
      (() => { const e = state.afspraken.find(x => x.type === "verjaardag" && x.titel.toLowerCase().includes(naam)); return e && { datum: e.datum, n: e.titel, onb: e.jaarOnbekend }; })();
    if (!bd) return say(`Ik weet niet wanneer ${naam} jarig is.`);
    const b = parse(bd.datum), today = new Date(); let y = today.getFullYear();
    let next = new Date(y, b.getMonth(), b.getDate()); if (next < new Date(y, today.getMonth(), today.getDate())) next = new Date(++y, b.getMonth(), b.getDate());
    return say(`${cap(bd.n)} is jarig op ${fmt(next, { weekday: "long", day: "numeric", month: "long" })}${bd.onb ? "" : ` en wordt dan ${y - b.getFullYear()}`}.`);
  }
  if (/wie (is|zijn) er (binnenkort |als eerste )?jarig|komende verjaardagen/.test(t)) {
    const from = new Date(), to = addDays(from, 60);
    const map = expand(visibleEvents().filter(e => e.type === "verjaardag"), new Date(from.getFullYear(), from.getMonth(), from.getDate()), to);
    const list = [...map.entries()].sort().slice(0, 4).map(([k, os]) => `${os.map(o => labelOf(o)).join(" en ")} op ${fmt(parse(k), { weekday: "long", day: "numeric", month: "long" })}`);
    return say(list.length ? "Binnenkort jarig: " + list.join(", ") + "." : "De komende twee maanden is er niemand jarig.");
  }
  if (/wat (staat|is) er|wat heb(ben)? (ik|we)|wat moet(en)? (ik|we)|agenda (van|voor)/.test(t)) {
    const today = new Date(), t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (/(deze|volgende) week/.test(t)) {
      const s0 = addDays(startOfWeek(t0), /volgende week/.test(t) ? 7 : 0);
      go("week", s0);
      const parts = [];
      for (let i = 0; i < 7; i++) { const d = addDays(s0, i); const x = describeDay(d); if (x !== "niets gepland") parts.push(`${cap(fmt(d, { weekday: "long" }))}: ${x}`); }
      return say(parts.length ? parts.join(". ") + "." : "Er staat die week niets gepland.");
    }
    const w = parseWhen(raw);
    const d = w.datum ? parse(w.datum) : t0;
    go("dag", d);
    return say(`${dayName(d)}: ${describeDay(d)}.`);
  }

  // bladeren
  const V = { dag: "dag", week: "week", maand: "maand", jaar: "jaar" };
  if ((m = tt.match(/^(dag|week|maand|jaar)(overzicht)?$/))) { go(V[m[1]]); return say(cap(m[1]) + "overzicht."); }
  if (tt === "vandaag") { go(state.view, new Date()); return say("Vandaag."); }
  if (tt === "morgen") { go("dag", addDays(new Date(), 1)); return say("Morgen: " + describeDay(addDays(new Date(new Date().toDateString()), 1)) + "."); }
  if ((m = tt.match(/^(volgende|vorige) (dag|week|maand|jaar)$/))) { go(V[m[2]]); move(m[1] === "volgende" ? 1 : -1); return say(cap(m[1]) + " " + m[2] + "."); }
  if ((m = tt.match(/^(toon|laat|ga naar|kies|alleen)( zien)? (.+)$/))) {
    const naam = m[3].replace(/^de agenda van /, "").trim();
    if (/iedereen|alle|gezin/.test(naam)) { state.tab = "alle"; rememberUi(); render(); return say("Iedereen."); }
    const mem = state.leden.find(x => x.naam.toLowerCase() === naam) || state.leden.find(x => naam.includes(x.naam.toLowerCase()));
    if (mem) { state.tab = mem.id; rememberUi(); render(); return say(`De agenda van ${mem.naam}.`); }
  }

  // boodschappen en taken
  if ((m = tt.match(/^(?:zet |voeg )?(.+?) (?:op|aan|bij|toe aan) (?:de |het )?boodschappen(?:lijst|lijstje)?(?: toe)?$/)) || (m = tt.match(/^boodschappen(?:lijst)?:? (.+)$/))) {
    const dingen = m[1].split(/,| en /).map(x => x.trim()).filter(Boolean);
    for (const d of dingen) await addBoodschap({ naam: cap(d) });
    return say(`${dingen.map(cap).join(", ")} op de boodschappenlijst gezet.`);
  }
  if (/wat (staat er|moet ik|moeten we) (op de boodschappenlijst|halen|kopen)|^boodschappenlijst$|^boodschappen$/.test(tt)) {
    const open = state.boodschappen.filter(x => !x.klaar);
    go("boodschappen");
    return say(open.length ? `Op de lijst: ${open.map(x => (x.aantal > 1 ? x.aantal + " " : "") + x.naam).join(", ")}.` : "De boodschappenlijst is leeg.");
  }
  if (/^(welke taken|wat moet ik nog doen|wat zijn mijn taken|takenlijst|taken)$/.test(tt)) {
    const open = state.taken.filter(x => !x.klaar && voorMij(x));
    go("taken");
    return say(open.length ? `Open taken: ${open.map(x => x.titel).join(", ")}.` : "Er staan geen open taken.");
  }
  if ((m = tt.match(/^(?:nieuwe )?taak:? (.+)$/))) {
    const w = parseWhen(m[1]); const ms2 = membersIn(" " + m[1] + " ");
    const titel = cap(stripNames(w.rest, ms2)); if (!titel) return say("Welke taak? Zeg bijvoorbeeld: taak stofzuigen voor Jack zaterdag.");
    await store.saveTask({ titel, datum: w.datum || "", herhaling: "geen", leden: ms2.map(x => x.id), iedereen: !ms2.length, klaar: false, gemaakt: Date.now(), door: state.me, eigenaar: state.me });
    return say(`Taak ${titel}${ms2.length ? " voor " + ms2.map(x => x.naam).join(" en ") : ""}${w.datum ? " op " + fmt(parse(w.datum), { weekday: "long", day: "numeric", month: "long" }) : ""} toegevoegd.`);
  }

  // toevoegen
  const ms = membersIn(t);
  if (/\bverjaardag\b|\bjarig\b/.test(t)) {
    const w = parseWhen(raw);
    let naam = stripNames(w.rest.replace(/\b(nieuwe|zet|voeg toe|toevoegen|verjaardag|jarig|is|van|de|het)\b/g, " "), ms).trim();
    if (!naam) return say("Van wie is de verjaardag? Zeg bijvoorbeeld: verjaardag van oma 12 maart 1948.");
    prefill("verjaardag", w, naam, ms);
    return say(`Verjaardag van ${naam} klaargezet${w.datum ? " op " + fmt(parse(w.datum), { day: "numeric", month: "long" }) : ""}. Zeg opslaan, of tik op Opslaan.`).then(() => follow());
  }
  if (/\bvakantie\b/.test(t)) {
    const w = parseWhen(raw);
    let titel = stripNames(w.rest.replace(/\b(nieuwe|zet|vakantie|naar|we gaan|gaan)\b/g, " "), ms).trim() || "Vakantie";
    prefill("vakantie", w, titel, ms);
    return say(`Vakantie ${titel} klaargezet${w.datum ? " vanaf " + fmt(parse(w.datum), { day: "numeric", month: "long" }) : ""}. Zeg opslaan, of tik op Opslaan.`).then(() => follow());
  }
  const w = parseWhen(raw);
  if (w.datum || w.start || /^(afspraak|nieuwe afspraak|zet|plan|plannen)\b/.test(tt)) {
    let titel = stripNames(w.rest.replace(/^(nieuwe )?(afspraak|zet|plan)\b/, " ").replace(/\b(in de agenda|op|om|een afspraak|afspraak)\b/g, " "), ms).trim();
    if (!titel) return say("Wat voor afspraak? Zeg bijvoorbeeld: afspraak tandarts morgen om 10 uur.");
    prefill("afspraak", w, titel, ms);
    const wanneer = w.datum ? dayName(parse(w.datum)).toLowerCase() : "vandaag";
    return say(`${cap(titel)} ${wanneer}${w.start ? " om " + w.start : ""}${ms.length ? " voor " + ms.map(x => x.naam).join(" en ") : ""}. Zeg opslaan, of tik op Opslaan.`).then(() => follow());
  }
  return say("Dat heb ik niet begrepen. Zeg bijvoorbeeld: wat staat er vandaag, of afspraak tandarts morgen om 10 uur.");
}

// ------------------------------------------------------------ verwijderen met de stem
const CODE_KEY = "ga-codewoord";
const getCode = () => { try { return localStorage.getItem(CODE_KEY) || ""; } catch { return ""; } };
const normCode = t => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
/** Zoekt de afspraak die bedoeld wordt in "verwijder tandarts morgen". */
function findToDelete(raw) {
  const w = parseWhen(raw);
  const woorden = normCode(w.rest.replace(/\b(verwijder(en)?|wis|schrap|haal|weg|annuleer|de|het|een|afspraak|afspraken|van|op|om|uit|agenda|mijn|onze)\b/gi, " "))
    .split(" ").filter(x => x.length > 1);
  let kand = state.afspraken.filter(e => !e.virtual && canEdit(e) && !isBusy(e));
  if (woorden.length) kand = kand.filter(e => { const t = normCode(e.titel); return woorden.every(x => t.includes(x)); });
  // eerstvolgende keer (of de genoemde dag) per afspraak
  const vanaf = w.datum ? parse(w.datum) : new Date(new Date().toDateString());
  const tot = w.datum ? vanaf : addDays(vanaf, 400);
  const map = expand(kand, vanaf, tot);
  const hits = new Map();
  for (const [k, os] of [...map.entries()].sort()) for (const o of os) {
    if (w.start && o.ev.start !== w.start) continue;
    if (!hits.has(o.ev.id)) hits.set(o.ev.id, { ev: o.ev, datum: k });
  }
  // niets in de toekomst? dan ook verleden afspraken met precies die titel
  if (!hits.size && !w.datum && woorden.length) for (const e of kand) hits.set(e.id, { ev: e, datum: e.datum });
  return { hits: [...hits.values()], woorden };
}
const hitText = h => `${h.ev.titel} op ${fmt(parse(h.datum), { weekday: "long", day: "numeric", month: "long" })}${h.ev.heleDag || !h.ev.start ? "" : " om " + h.ev.start}`;
async function voiceDelete(raw, tt) {
  const code = getCode();
  if (!code) return say("Stel eerst een codewoord in, bij Instellingen, Stembediening. Daarna kun je met je stem afspraken verwijderen.");
  let hit;
  if ($("#eventDlg").open && editing && /^(verwijder|verwijderen|wis)( deze| dit| hem| die)?( afspraak)?$/.test(tt)) {
    if (!canEdit(editing)) return say(`Alleen ${ownerName(editing.eigenaar)} kan deze afspraak verwijderen.`);
    hit = { ev: editing, datum: editing.datum };
  } else {
    const { hits, woorden } = findToDelete(raw);
    if (!woorden.length && !parseWhen(raw).datum) return say("Welke afspraak? Zeg bijvoorbeeld: verwijder tandarts morgen.");
    if (!hits.length) return say("Die afspraak kan ik niet vinden. Of je mag hem niet verwijderen.");
    if (hits.length > 1) return say(`Ik vond ${hits.length} afspraken: ${hits.slice(0, 3).map(hitText).join("; ")}. Zeg het nog eens, met de dag erbij.`);
    hit = hits[0];
  }
  const ev = hit.ev, reeks = ev.herhaling && ev.herhaling !== "geen" && ev.type !== "verjaardag";
  if (ev.id) { state.cursor = parse(hit.datum); if (state.view === "jaar") state.view = "dag"; render(); }
  await say(`${cap(hitText(hit))}${reeks ? ", met alle herhalingen" : ""} verwijderen? Zeg je codewoord.`);
  voiceBox.classList.add("listening"); vState("Zeg je codewoord…", "");
  let heard = "";
  try { heard = await listen(() => vState("Zeg je codewoord…", "•••")); } catch { heard = ""; }
  voiceBox.classList.remove("listening");
  if (!heard) return say("Ik hoorde geen codewoord. Er is niets verwijderd.");
  if (!` ${normCode(heard)} `.includes(` ${normCode(code)} `)) return say("Dat is niet het juiste codewoord. Er is niets verwijderd.");
  try {
    await store.deleteEvent(ev.id);
    if ($("#eventDlg").open && editing?.id === ev.id) $("#eventDlg").close();
    return say(`${cap(ev.titel)} is verwijderd.`);
  } catch (err) { return say("Verwijderen lukte niet: " + err.message); }
}
$("#codeForm").onsubmit = e => {
  e.preventDefault();
  const v = normCode($("#codeInput").value);
  if (v && v.length < 3) return notify("Kies een codewoord van minstens 3 letters.");
  try { v ? localStorage.setItem(CODE_KEY, v) : localStorage.removeItem(CODE_KEY); } catch { }
  $("#codeInput").value = "";
  renderCode();
  notify(v ? `Codewoord ingesteld. Zeg bijvoorbeeld: "verwijder tandarts morgen", en daarna je codewoord.` : "Codewoord verwijderd. Verwijderen met de stem staat nu uit.");
};
const renderCode = () => { $("#codeState").textContent = getCode() ? "Er is een codewoord ingesteld op dit toestel." : "Nog geen codewoord: verwijderen met de stem staat uit."; };
$("#settingsBtn").addEventListener("click", () => setTimeout(renderCode, 0));

let followUp = false;
const follow = () => { if ($("#eventDlg").open) { followUp = true; startVoice(); } };

async function startVoice() {
  if (!canListen()) {
    return notify("Stembesturing werkt niet in deze browser. Gebruik Chrome op Android, of Safari op de iPhone (met Siri aan).");
  }
  stopSpeaking(); stopReading?.();
  voiceBox.classList.remove("hidden"); voiceBox.classList.add("listening"); $("#micBtn").classList.add("on");
  vState(followUp ? "Zeg opslaan of annuleren…" : "Luisteren…", followUp ? "" : "Zeg bijvoorbeeld: afspraak tandarts morgen om 10 uur");
  followUp = false;
  try {
    const text = await listen(p => vState("Luisteren…", p));
    voiceBox.classList.remove("listening");
    if (!text) { vState("Niets gehoord", "Tik op de microfoon en probeer het nog eens."); return voiceHide(2500); }
    vState("Je zei", text);
    await handleCommand(text);
    voiceHide(1800);
  } catch (err) {
    voiceBox.classList.remove("listening");
    const msg = /not-allowed|service-not-allowed/.test(err.message) ? "Geef de app toestemming voor de microfoon (in de browserinstellingen)."
      : /no-speech/.test(err.message) ? "Ik hoorde niets. Tik op de microfoon en probeer het nog eens."
      : /network/.test(err.message) ? "Voor spraakherkenning is internet nodig." : "Spraak lukte niet: " + err.message;
    vState("Oeps", msg); voiceHide(3500);
  }
}
$("#micBtn").onclick = () => voiceBox.classList.contains("listening") ? stopListening() : startVoice();
$("#voiceStop").onclick = () => { stopListening(); stopSpeaking(); voiceHide(); };

// ------------------------------------------------------------ start
// --- wachtwoord
$("#pwBtn").onclick = () => { $("#settingsDlg").close(); openPw(false); };
$("#pwDlg").querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); $("#pwDlg").close(); }));
$("#pwDlg").addEventListener("cancel", () => $("#pwDlg").close());
$("#pwLinkBtn").onclick = async () => {
  try {
    await store.sendConfirmLink();
    $("#pwMsg").textContent = "Bevestigingslink verstuurd naar " + state.me + ". Open de mail op dit toestel en tik op de link; daarna kun je direct je wachtwoord kiezen.";
    $("#pwMsg").classList.add("ok"); $("#pwLinkBtn").classList.add("hidden");
  } catch (err) { $("#pwMsg").textContent = "Versturen mislukt: " + (err.code || err.message); }
};
function openPw(welcome) {
  $("#pwIntro").textContent = welcome
    ? "Welkom in de gezinsagenda! Kies een wachtwoord, dan kun je ook inloggen in de app op je beginscherm en op andere toestellen."
    : "Met een wachtwoord kun je ook inloggen in de app op je beginscherm en op andere toestellen.";
  $("#pw0").value = $("#pw1").value = $("#pw2").value = ""; $("#pwMsg").textContent = ""; $("#pwMsg").classList.remove("ok");
  $("#pw0Wrap").classList.toggle("hidden", !!welcome);
  $("#pwLinkBtn").classList.add("hidden");
  $("#pwDlg").showModal();
}
$("#pwForm").onsubmit = async e => {
  e.preventDefault();
  if ($("#pw1").value.length < 6) { $("#pwMsg").textContent = "Kies een wachtwoord van minstens 6 tekens."; return; }
  if ($("#pw1").value !== $("#pw2").value) { $("#pwMsg").textContent = "De wachtwoorden zijn niet gelijk."; return; }
  $("#pwMsg").classList.remove("ok");
  try { await store.setPassword($("#pw1").value, $("#pw0").value); $("#pwDlg").close(); notify("Wachtwoord opgeslagen."); }
  catch (err) {
    const c = err.code || "";
    if (c === "auth/requires-recent-login") {
      $("#pw0Wrap").classList.remove("hidden");
      $("#pwLinkBtn").classList.remove("hidden");
      $("#pwMsg").textContent = "Firebase vraagt om te bevestigen dat jij het bent. Vul je huidige wachtwoord in, of laat je een bevestigingslink sturen als je nog geen wachtwoord hebt.";
    } else if (/wrong-password|invalid-credential|invalid-login/.test(c)) {
      $("#pwMsg").textContent = "Je huidige wachtwoord klopt niet. Heb je er nog geen, of weet je het niet meer? Laat je dan een bevestigingslink sturen.";
      $("#pwLinkBtn").classList.remove("hidden");
    } else if (c === "auth/weak-password") $("#pwMsg").textContent = "Kies een wachtwoord van minstens 6 tekens.";
    else if (c === "auth/too-many-requests") $("#pwMsg").textContent = "Te veel pogingen. Wacht even en probeer het opnieuw.";
    else $("#pwMsg").textContent = "Mislukt: " + (c || err.message);
  }
};

store.onData(d => { state.leden = d.leden; state.afspraken = d.afspraken; state.toegang = d.toegang || []; state.algemeen = d.algemeen || {}; state.taken = d.taken || []; state.boodschappen = d.boodschappen || []; state.feestdagen = d.feestdagen || null; state.koppelingen = d.koppelingen || []; state.labeltarieven = d.labeltarieven || []; if ($("#memberDlg").open) renderInvite(); if (!$("#app").classList.contains("hidden")) render(true); if ($("#settingsDlg").open) renderSettings(); });

const setSync = (s, msg) => {
  $("#syncDot").className = "sync " + (s || "");
  $("#syncDot").title = s === "on" ? "Gesynchroniseerd" : "Offline – wijzigingen worden later verstuurd";
  if (msg && !setSync.shown) { setSync.shown = true; notify(msg); }
};

$("#demoBadge").classList.toggle("hidden", !store.isDemo);
store.start((user, info = {}) => {
  state.me = store.normEmail(user?.email);
  if (!user && store.isLinkVisit()) setLinkMode(true);
  $("#login").classList.toggle("hidden", !!user);
  $("#app").classList.toggle("hidden", !user);
  $("#accountInfo").textContent = !user ? "" : store.isDemo ? "Demomodus: alles staat alleen op dit toestel" : "Ingelogd als " + user.email;
  $("#logoutBtn").classList.toggle("hidden", store.isDemo);
  $("#pwBtn").classList.toggle("hidden", store.isDemo);
  if (user) render();
  if (user && !store.isDemo) setTimeout(() => { store.migrateTaken(); store.migrateBoodschappen(); }, 4000); // oude taken en boodschappen krijgen een eigenaar
  let pwNaLink = false; try { pwNaLink = localStorage.getItem("ga-pw-na-link") === "1"; if (pwNaLink && info.viaLink) localStorage.removeItem("ga-pw-na-link"); } catch { }
  // welkomstvraag voor een wachtwoord: maar één keer per account op dit toestel
  const askKey = "ga-pw-gevraagd-" + state.me;
  let asked = false; try { asked = localStorage.getItem(askKey) === "1"; } catch { }
  if (user && !store.isDemo && (pwNaLink || ((info.viaLink || state.nieuw) && !asked))) {
    state.nieuw = false;
    try { localStorage.setItem(askKey, "1"); } catch { }
    setTimeout(() => { if (!$("#pwDlg").open) openPw(!pwNaLink); }, 400);
  }
}, setSync).catch(err => {
  console.error(err);
  $("#login").classList.remove("hidden");
  $("#loginMsg").textContent = "Kan Firebase niet laden. Controleer firebase-config.js en je internetverbinding.";
});

// elke minuut de 'nu'-lijn bijwerken en om middernacht verversen
setInterval(() => { if (!document.querySelector("dialog[open]")) render(true); }, 60000);

// ------------------------------------------------------------ update-melding
async function checkUpdate() {
  try {
    const t = await fetch("version.js?t=" + Date.now(), { cache: "no-store" }).then(r => r.text());
    const nieuw = +(t.match(/BUILD = (\d+)/) || [])[1];
    if (nieuw > BUILD) $("#updateBar").classList.remove("hidden");
  } catch { }
}
$("#updateBar").onclick = async () => {
  $("#updateBar").textContent = "Bijwerken…";
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
    await Promise.all(regs.map(r => r.update().catch(() => { })));
    const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k)));
  } catch { }
  location.reload();
};
checkUpdate();
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkUpdate(); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });
window.gaCommand = handleCommand; // voor testen


// ------------------------------------------------------------ agenda importeren
let imp = { events: [], niet: {}, naam: "", chosen: new Set(), vis: "alles", busy: false };
const impKey = e => `${e.titel}|${e.datum}|${e.start || ""}`;
const impFmt = e => `${fmt(parse(e.datum), { day: "numeric", month: "short", year: "numeric" })}${e.heleDag ? "" : " " + e.start}`;
function impRelevant() {
  const vandaag = key(new Date());
  return imp.events.filter(e => !$("#impFuture").checked || (e.einde || e.datum) >= vandaag || (e.herhaling !== "geen" && (!e.tot || e.tot >= vandaag)));
}
function impExisting() {
  const uids = new Set(state.afspraken.map(e => e.importUid).filter(Boolean));
  const keys = new Set(state.afspraken.map(impKey));
  return e => uids.has(e.importUid) || keys.has(impKey(e));
}
function renderImport() {
  $("#impPreview").classList.toggle("hidden", !imp.events.length);
  // eerdere imports van mij (om ongedaan te maken)
  const groups = new Map();
  for (const e of state.afspraken) if (e.importId && canEdit(e)) {
    const g = groups.get(e.importId) || { naam: e.importNaam || "Import", datum: e.importDatum || "", ids: [] };
    g.ids.push(e.id); groups.set(e.importId, g);
  }
  $("#impHistWrap").classList.toggle("hidden", !groups.size);
  $("#impHist").innerHTML = [...groups].map(([id, g]) => `<li><span class="li-main"><b>${esc(g.naam)}</b><small class="muted"> · ${g.ids.length} afspraken${g.datum ? " · " + fmt(parse(g.datum), { day: "numeric", month: "short" }) : ""}</small></span>
    <button type="button" class="btn small danger" data-undo="${esc(id)}">Verwijderen</button></li>`).join("");
  if (!imp.events.length) return;
  const rel = impRelevant(), dup = impExisting();
  const nieuw = rel.filter(e => !dup(e));
  const n = imp.niet;
  $("#impSummary").textContent = `${imp.naam}: ${imp.events.length} afspraken gevonden` + (rel.length !== imp.events.length ? `, ${rel.length} vanaf vandaag` : "") + `. ${nieuw.length} worden toegevoegd.`;
  const notes = [];
  if (rel.length - nieuw.length) notes.push(`${rel.length - nieuw.length} staan er al in en worden overgeslagen.`);
  if (n.herhalingVereenvoudigd) notes.push(`${n.herhalingVereenvoudigd} met een ingewikkelde herhaling (bijv. "elke 2e dinsdag") komen er één keer in.`);
  if (n.uitzondering) notes.push(`${n.uitzondering} losse wijzigingen of overgeslagen keren in herhalingen worden niet overgenomen.`);
  if (n.geannuleerd) notes.push(`${n.geannuleerd} geannuleerde afspraken overgeslagen.`);
  if (n.fout) notes.push(`${n.fout} konden niet gelezen worden.`);
  $("#impNote").textContent = notes.join(" ");
  const sorted = [...rel].sort((a, b) => (a.datum + (a.start || "")).localeCompare(b.datum + (b.start || "")));
  $("#impList").innerHTML = sorted.slice(0, 12).map(e => `<li class="${dup(e) ? "dup" : ""}"><span class="d">${esc(impFmt(e))}</span><span class="t">${esc(e.titel)}${e.herhaling !== "geen" ? " " + ic("repeat", "mini-ic") : ""}</span></li>`).join("")
    + (sorted.length > 12 ? `<li><span class="muted">… en nog ${sorted.length - 12}</span></li>` : "");
  $("#impLeden").innerHTML = sortedLeden().map(m => `<button type="button" class="chip ${imp.chosen.has(m.id) ? "on" : ""}" style="--c:${m.kleur}" data-id="${esc(m.id)}">${avHtml(m, "xs")}${esc(m.naam)}</button>`).join("");
  document.querySelectorAll("#impVis button").forEach(b => b.classList.toggle("on", b.dataset.vis === imp.vis));
  $("#impGo").disabled = !nieuw.length || imp.busy;
  $("#impGo").lastChild.textContent = nieuw.length ? `${nieuw.length} afspraken importeren` : "Niets nieuws om te importeren";
}
$("#importBtn").onclick = () => { imp = { events: [], niet: {}, naam: "", chosen: new Set(), vis: "alles", busy: false }; $("#impProgress").classList.add("hidden"); renderImport(); $("#importDlg").showModal(); };
$("#impPick").onclick = () => $("#impFile").click();
$("#impFile").onchange = async () => {
  const f = $("#impFile").files[0]; $("#impFile").value = "";
  if (!f) return;
  try {
    const files = await readCalendarFile(f);
    const all = [], niet = { geannuleerd: 0, uitzondering: 0, herhalingVereenvoudigd: 0, fout: 0 };
    for (const x of files) {
      const r = parseIcs(x.tekst, x.naam);
      all.push(...r.events);
      for (const k in niet) niet[k] += r.niet[k];
    }
    if (!all.length) return notify("Ik heb in dit bestand geen afspraken gevonden. Kies een .ics-bestand of de .zip-export van Google Agenda.");
    imp.events = all; imp.niet = niet;
    imp.naam = files.length > 1 ? `${f.name} (${files.length} agenda's)` : files[0].naam.replace(/\.(ics|ical)$/i, "");
    renderImport();
  } catch (err) { notify("Dit bestand kan ik niet lezen: " + err.message); }
};
$("#impFuture").onchange = renderImport;
$("#impLeden").onclick = e => {
  const b = e.target.closest("[data-id]"); if (!b) return;
  imp.chosen.has(b.dataset.id) ? imp.chosen.delete(b.dataset.id) : imp.chosen.add(b.dataset.id);
  renderImport();
};
$("#impVis").onclick = e => { const b = e.target.closest("[data-vis]"); if (b) { imp.vis = b.dataset.vis; renderImport(); } };
$("#impGo").onclick = async () => {
  if (imp.vis === "betrokkenen" && !imp.chosen.size) return notify("Kies bij \"Voor wie?\" wie er betrokken zijn.");
  const dup = impExisting();
  const todo = impRelevant().filter(e => !dup(e));
  if (!todo.length) return;
  if (todo.length > 300 && !await ask(`Je gaat ${todo.length} afspraken importeren. Doorgaan?`, { ok: "Importeren", danger: false })) return;
  imp.busy = true; renderImport();
  const importId = Date.now().toString(36), importDatum = key(new Date());
  const leden = [...imp.chosen], lezers = leden.map(id => lid(id)?.email).filter(Boolean);
  const bar = $("#impProgress span"); $("#impProgress").classList.remove("hidden");
  let ok = 0, mis = 0;
  await store.stil(async () => { for (let i = 0; i < todo.length; i += 10) {
    await Promise.all(todo.slice(i, i + 10).map(e => store.saveEvent({
      ...e, leden, zichtbaarheid: imp.vis, lezers, eigenaar: state.me,
      importId, importNaam: imp.naam, importDatum
    }).then(() => ok++, () => mis++)));
    bar.style.width = Math.round((i + 10) / todo.length * 100) + "%";
  } });
  store.log("geïmporteerd", "afspraak", `${ok} afspraken uit ${imp.naam || "agendabestand"}`, [`voor: ${leden.map(id => lid(id)?.naam).filter(Boolean).join(", ") || "hele gezin"}`, `wie mag zien: ${imp.vis}`, ...(mis ? [`${mis} mislukt`] : [])]);
  imp.busy = false; imp.events = [];
  renderImport();
  notify(`${ok} afspraken geïmporteerd.` + (mis ? ` ${mis} lukten niet.` : "") + ` Je kunt deze import later weer verwijderen via Instellingen → Agenda importeren.`);
};
$("#impHist").onclick = async e => {
  const b = e.target.closest("[data-undo]"); if (!b) return;
  const ids = state.afspraken.filter(x => x.importId === b.dataset.undo && canEdit(x)).map(x => x.id);
  if (!await ask(`Alle ${ids.length} afspraken van deze import verwijderen?`)) return;
  b.disabled = true;
  const naam = state.afspraken.find(x => x.importId === b.dataset.undo)?.importNaam || "agendabestand";
  await store.stil(async () => { for (let i = 0; i < ids.length; i += 10) await Promise.all(ids.slice(i, i + 10).map(id => store.deleteEvent(id).catch(() => { }))); });
  store.log("import verwijderd", "afspraak", `${ids.length} afspraken uit ${naam}`);
};
// ---- grijze imports en grijze gekoppelde agenda's in één keer aan iemand koppelen, met ongedaan maken
const GRIJS_UNDO = "ga-grijs-undo";
let grijsKeuze = "", grijsBezig = false;
/** Geïmporteerde losse afspraken die van niemand zijn. */
const grijzeImports = () => state.afspraken.filter(e => e.importId && !e.koppelingId && !(e.leden || []).length && e.type !== "verjaardag" && canEdit(e) && !isBusy(e));
/** Gekoppelde agenda's (iCal-link) die op "hele gezin" staan: hun afspraken zijn grijs. De afvalkalender hoort bij het gezin. */
const grijzeKoppelingen = () => state.koppelingen.filter(k => k.lidId === "gezin" && !k.afval && (isSuper() || store.normEmail(k.eigenaar) === state.me));
const grijsInKop = k => state.afspraken.filter(e => e.koppelingId === k.id).length;
function grijsUndoData() { try { return JSON.parse(localStorage.getItem(GRIJS_UNDO)) || null; } catch { return null; } }
function renderGrijs() {
  const imps = grijzeImports(), kops = grijzeKoppelingen();
  const nKop = kops.reduce((t, k) => t + grijsInKop(k), 0), n = imps.length + nKop;
  $("#grijsWrap").classList.toggle("hidden", !(imps.length || kops.length) && !grijsBezig);
  const delen = [];
  if (imps.length) delen.push(`${imps.length} geïmporteerde ${imps.length === 1 ? "afspraak" : "afspraken"}`);
  if (kops.length) delen.push(`${kops.length === 1 ? "de gekoppelde agenda" : kops.length + " gekoppelde agenda's"} ${kops.map(k => k.naam).join(", ")}${nKop ? ` (${nKop} afspraken)` : ""}`);
  $("#grijsTekst").textContent = `Grijs, dus nog van niemand: ${delen.join(" en ")}. Kies één gezinslid en koppel alles tegelijk.`;
  $("#grijsLeden").innerHTML = sortedLeden().map(m => `<button type="button" class="chip ${grijsKeuze === m.id ? "on" : ""}" style="--c:${m.kleur}" data-id="${esc(m.id)}">${avHtml(m, "xs")}${esc(m.naam)}</button>`).join("");
  const m = lid(grijsKeuze);
  $("#grijsGo").disabled = !m || !(imps.length || kops.length) || grijsBezig;
  $("#grijsGo").lastChild.textContent = m ? `${n} afspraken koppelen aan ${m.naam}` : "Kies eerst een gezinslid";
  const u = grijsUndoData();
  const nog = u ? state.afspraken.filter(e => (u.ids || []).includes(e.id)).length + (u.kops || []).filter(id => state.koppelingen.some(k => k.id === id)).length : 0;
  $("#grijsUndoWrap").classList.toggle("hidden", !nog || grijsBezig);
  if (nog) $("#grijsUndoTekst").textContent = `Laatst gekoppeld aan ${u.naam}: ${u.aantal || nog} afspraken (${fmt(new Date(u.wanneer), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}).`;
}
$("#grijsLeden").onclick = e => { const b = e.target.closest("[data-id]"); if (!b) return; grijsKeuze = grijsKeuze === b.dataset.id ? "" : b.dataset.id; renderGrijs(); };
function grijsVoortgang(deel) { $("#grijsProgress").classList.remove("hidden"); $("#grijsProgress span").style.width = Math.round(deel * 100) + "%"; }
/** Zet bij een lijst afspraken de gezinsleden (en wie bij 'betrokkenen' mag meekijken). */
async function zetLeden(evs, leden) {
  const lezers = leden.map(id => lid(id)?.email).filter(Boolean);
  let ok = 0;
  await store.stil(async () => { for (let i = 0; i < evs.length; i += 10) {
    await Promise.all(evs.slice(i, i + 10).map(ev => store.saveEvent({ ...ev, leden, lezers, _vorig: ev.zichtbaarheid }).then(() => ok++, () => { })));
    grijsVoortgang(Math.min(i + 10, evs.length) / Math.max(evs.length, 1) / 2);
  } });
  return ok;
}
/** Een gekoppelde agenda aan een gezinslid geven (of terug naar "gezin") en opnieuw ophalen. */
async function zetKoppelingLid(k, lidId) {
  const nk = { ...k, lidId, leden: lidId === "gezin" ? [] : [lidId], delen: (k.delen || []).filter(id => id !== lidId), laatst: 0 };
  await store.saveKoppeling(nk);
}
$("#grijsGo").onclick = async () => {
  const m = lid(grijsKeuze), kops = grijzeKoppelingen();
  const kopIds = new Set(kops.map(k => k.id));
  const evs = [...grijzeImports(), ...state.afspraken.filter(e => kopIds.has(e.koppelingId))];
  if (!m || !(evs.length || kops.length)) return;
  const aantal = evs.length;
  if (!await ask(`Alle ${aantal} grijze afspraken koppelen aan ${m.naam}?` + (kops.length ? ` De gekoppelde ${kops.length === 1 ? "agenda" : "agenda's"} ${kops.map(k => k.naam).join(", ")} ${kops.length === 1 ? "wordt" : "worden"} dan van ${m.naam}, ook bij het bijwerken.` : "") + " Je kunt dit daarna ongedaan maken.", { ok: "Koppelen", danger: false })) return;
  grijsBezig = true; renderGrijs(); grijsVoortgang(0);
  let ok = await zetLeden(evs, [m.id]);
  const kopsOk = [];
  for (const [i, k] of kops.entries()) {
    try { await zetKoppelingLid(k, m.id); kopsOk.push(k.id); } catch (err) { console.warn(err); }
    grijsVoortgang(0.5 + (i + 1) / kops.length / 2);
  }
  $("#grijsProgress").classList.add("hidden");
  try { localStorage.setItem(GRIJS_UNDO, JSON.stringify({ ids: evs.map(e => e.id), kops: kopsOk, naam: m.naam, aantal: ok, wanneer: Date.now() })); } catch { }
  store.log("gekoppeld", "afspraak", `${ok} grijze afspraken`, [`aan: ${m.naam}`, ...(kops.length ? [`gekoppelde agenda's: ${kops.map(k => k.naam).join(", ")}`] : [])]);
  grijsBezig = false; grijsKeuze = ""; renderGrijs();
  notify(`${ok} afspraken gekoppeld aan ${m.naam}. Met Ongedaan maken zet je ze terug.`);
};
$("#grijsUndo").onclick = async () => {
  const u = grijsUndoData(); if (!u) return;
  const evs = state.afspraken.filter(e => (u.ids || []).includes(e.id) && canEdit(e));
  const kops = state.koppelingen.filter(k => (u.kops || []).includes(k.id));
  if (!await ask(`De koppeling aan ${u.naam} ongedaan maken? De afspraken worden weer van niemand (grijs).`, { ok: "Ongedaan maken", danger: false })) return;
  grijsBezig = true; renderGrijs(); grijsVoortgang(0);
  await zetLeden(evs, []);
  for (const [i, k] of kops.entries()) { try { await zetKoppelingLid(k, "gezin"); } catch (err) { console.warn(err); } grijsVoortgang(0.5 + (i + 1) / kops.length / 2); }
  $("#grijsProgress").classList.add("hidden");
  try { localStorage.removeItem(GRIJS_UNDO); } catch { }
  store.log("koppeling ongedaan", "afspraak", "grijze afspraken", [`eerst gekoppeld aan: ${u.naam}`]);
  grijsBezig = false; renderGrijs();
  notify("De afspraken staan weer op niemand.");
};
store.onData(() => {
  if ($("#importDlg").open && !imp.busy) renderImport();
  if ($("#settingsDlg").open && !grijsBezig) renderGrijs();
});

// ------------------------------------------------------------ logboek (superbeheerder)
const LOG_IC = { aangemaakt: ["plus", "#1f9d55"], "account aangemaakt": ["user", "#1f9d55"], "toegang gegeven": ["key", "#1f9d55"], uitgenodigd: ["mail", "#1f9d55"],
  gewijzigd: ["pen", "#2f6fb5"], "rechten gewijzigd": ["key", "#2f6fb5"], "wachtwoord gewijzigd": ["key", "#b7791f"], afgevinkt: ["check", "#1f9d55"], "weer open gezet": ["undo", "#2f6fb5"],
  "in mandje": ["cart", "#1f9d55"], "uit mandje": ["cart", "#2f6fb5"], verwijderd: ["trash", "#d64545"], "toegang ingetrokken": ["lock", "#d64545"], "inlogaccount verwijderd": ["trash", "#d64545"],
  "import verwijderd": ["trash", "#d64545"], "geïmporteerd": ["calendar", "#1f9d55"], ingelogd: ["user", "#6b7280"], uitgelogd: ["logout", "#6b7280"] };
const SOORT_TXT = { afspraak: "afspraak", gezinslid: "gezinslid", taak: "taak", boodschap: "boodschap", account: "account", instelling: "instelling", inloggen: "" };
let logRegels = [], logEinde = false, logLaden = false;
function wieNaam(email) {
  email = store.normEmail(email);
  const m = state.leden.find(x => x.email && store.normEmail(x.email) === email) || lid(toegangOf(email)?.lidId);
  return m?.naam || toegangOf(email)?.naam || email || "onbekend";
}
function logZin(r) {
  const wie = `<b>${esc(wieNaam(r.wie))}</b>`;
  const wat = SOORT_TXT[r.soort] ?? r.soort;
  if (r.soort === "inloggen") return `${wie} is ${esc(r.actie)}${r.titel ? " " + esc(r.titel) : ""}`;
  if (r.actie === "wachtwoord gewijzigd") return r.titel === "eigen wachtwoord" ? `${wie} heeft het eigen wachtwoord gewijzigd` : `${wie} heeft het wachtwoord van <b>${esc(r.titel)}</b> gewijzigd`;
  if (r.actie === "in mandje" || r.actie === "uit mandje") return `${wie} heeft <b>${esc(r.titel)}</b> ${r.actie === "in mandje" ? "in het mandje gelegd" : "uit het mandje gehaald"}`;
  if (r.soort === "account") {
    const w = `<b>${esc(wieNaam(r.titel))}</b>${wieNaam(r.titel) !== r.titel ? ` (${esc(r.titel)})` : ""}`;
    const zin = { "account aangemaakt": `een account aangemaakt voor ${w}`, "toegang gegeven": `${w} toegang gegeven`, uitgenodigd: `${w} uitgenodigd`,
      "rechten gewijzigd": `de rechten van ${w} gewijzigd`, "toegang ingetrokken": `de toegang van ${w} ingetrokken`, "inlogaccount verwijderd": `het inlogaccount van ${w} verwijderd` }[r.actie];
    if (zin) return `${wie} heeft ${zin}`;
  }
  if (r.soort === "instelling") return `${wie} heeft ${r.titel === "logboek" ? "het logboek opgeschoond" : `de ${esc(r.titel)} gewijzigd`}`;
  if (r.actie === "geïmporteerd" || r.actie === "import verwijderd") return `${wie} heeft ${esc(r.titel)} ${r.actie === "geïmporteerd" ? "geïmporteerd" : "weer verwijderd"}`;
  return `${wie} heeft ${wat ? wat + " " : ""}<b>${esc(r.titel || "")}</b> ${esc(r.actie)}`;
}
function logGefilterd() {
  const z = $("#logZoek").value.trim().toLowerCase(), wie = $("#logWie").value, soort = $("#logSoort").value, actie = $("#logActie").value;
  return logRegels.filter(r => (!wie || r.wie === wie) && (!soort || r.soort === soort)
    && (!actie || (actie === "aangemaakt" ? /aangemaakt|gegeven|uitgenodigd|geïmporteerd/.test(r.actie) : actie === "verwijderd" ? /verwijderd|ingetrokken/.test(r.actie) : /gewijzigd|afgevinkt|open gezet|mandje/.test(r.actie)))
    && (!z || [wieNaam(r.wie), r.wie, r.titel, r.actie, r.soort, ...(r.details || [])].join(" ").toLowerCase().includes(z)));
}
function renderLog() {
  const wieSel = $("#logWie"), cur = wieSel.value;
  const mensen = [...new Set(logRegels.map(r => r.wie))].sort((a, b) => wieNaam(a).localeCompare(wieNaam(b)));
  wieSel.innerHTML = `<option value="">Iedereen</option>` + mensen.map(e => `<option value="${esc(e)}">${esc(wieNaam(e))}</option>`).join("");
  wieSel.value = mensen.includes(cur) ? cur : "";
  const lijst = logGefilterd();
  let html = "", dag = "";
  for (const r of lijst) {
    const d = new Date(r.ms), k = key(d);
    if (k !== dag) { dag = k; html += `<div class="log-day">${esc(fmt(d, { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) }))}</div>`; }
    const [icn, kl] = LOG_IC[r.actie] || ["pen", "#6b7280"];
    html += `<div class="log-row"><span class="lt">${pad(d.getHours())}:${pad(d.getMinutes())}</span><span class="la" style="--k:${kl}">${ic(icn)}</span>
      <span class="lm"><span class="lw">${logZin(r)}</span>${r.details?.length ? `<span class="ld">${r.details.map(esc).join("<br>")}</span>` : ""}<span class="lx">${esc(r.wie)}${r.toestel ? " · " + esc(r.toestel) : ""}</span></span></div>`;
  }
  $("#logBody").innerHTML = html || `<p class="log-leeg">${logRegels.length ? "Niets gevonden met deze filters." : logLaden ? "Laden…" : "Nog niets in het logboek."}</p>`;
  $("#logMeer").classList.toggle("hidden", logEinde || !logRegels.length);
}
async function laadLog(meer = false) {
  if (logLaden) return;
  logLaden = true; if (!meer) { logRegels = []; logEinde = false; } renderLog();
  try {
    const na = meer && logRegels.length ? logRegels[logRegels.length - 1].ms : 0;
    const nieuw = await store.loadLog({ na, aantal: 300 });
    logRegels = [...logRegels, ...nieuw]; logEinde = nieuw.length < 300;
  } catch (err) {
    notify("Logboek laden mislukt: " + (err.code === "permission-denied" ? "geen toegang. Alleen de superbeheerder kan het logboek lezen." : (err.code || err.message)));
  } finally { logLaden = false; renderLog(); }
}
$("#logBtn").onclick = () => { if (!isSuper()) return notify("Alleen de superbeheerder kan het logboek bekijken."); $("#settingsDlg").close(); $("#logDlg").showModal(); laadLog(); };
["#logZoek", "#logWie", "#logSoort", "#logActie"].forEach(s => $(s).addEventListener("input", renderLog));
$("#logMeer").onclick = () => laadLog(true);
$("#logWis").onclick = async () => {
  const grens = new Date(); grens.setFullYear(grens.getFullYear() - 1);
  if (!await ask(`Alle logregels van vóór ${fmt(grens, { day: "numeric", month: "long", year: "numeric" })} wissen?`, { ok: "Wissen" })) return;
  try { const n = await store.clearLog(grens.getTime()); store.log("logboek opgeschoond", "instelling", "logboek", [`${n || 0} regels ouder dan een jaar gewist`]); laadLog(); }
  catch (err) { notify("Wissen mislukt: " + (err.code || err.message)); }
};
$("#logCsv").onclick = () => {
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rijen = [["Datum", "Tijd", "Wie", "E-mail", "Actie", "Soort", "Wat", "Details", "Toestel"].join(";")]
    .concat(logGefilterd().map(r => { const d = new Date(r.ms); return [key(d), `${pad(d.getHours())}:${pad(d.getMinutes())}`, wieNaam(r.wie), r.wie, r.actie, r.soort, r.titel, (r.details || []).join(" | "), r.toestel].map(q).join(";"); }));
  const blob = new Blob(["\ufeff" + rijen.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `logboek-gezinsagenda-${key(new Date())}.csv`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
};

// ------------------------------------------------------------ tijdlijn: welke uren (per toestel)
function renderTlUren() {
  const opt = (n, max) => Array.from({ length: max + 1 }, (_, h) => h).map(h => `<option value="${h}" ${h === n ? "selected" : ""}>${pad(h)}:00</option>`).join("");
  $("#tlVan").innerHTML = opt(state.tlVan, 23);
  $("#tlTot").innerHTML = opt(state.tlTot, 24).replace(">24:00<", ">24:00 (middernacht)<");
  $("#tl24").checked = state.tlVan === 0 && state.tlTot === 24;
  $("#tlVan").disabled = $("#tlTot").disabled = $("#tl24").checked;
}
function zetTlUren(van, tot) {
  state.tlVan = van; state.tlTot = Math.max(van + 1, tot);
  rememberUi(); renderTlUren(); render(true);
}
$("#tlVan").onchange = () => zetTlUren(+$("#tlVan").value, Math.max(+$("#tlVan").value + 1, state.tlTot));
$("#tlTot").onchange = () => zetTlUren(Math.min(state.tlVan, +$("#tlTot").value - 1), +$("#tlTot").value);
$("#tl24").onchange = () => $("#tl24").checked ? zetTlUren(0, 24) : zetTlUren(7, 22);
renderTlUren();

// ------------------------------------------------------------ gekoppelde agenda's (iCal-link, bijv. Somtoday)
const KOP_TERUG = 14, KOP_VOORUIT = 400;    // dagen terug / vooruit die worden bijgehouden
const KOP_ELKE = 30 * 60 * 1000;           // automatisch bijwerken: elk half uur
let kopBezig = new Set(), kopEdit = null, kopChosen = new Set(), kopAfval = false;
/** Van welk gezinslid is deze gekoppelde agenda? (oude koppelingen: het gezinslid van wie hem maakte) */
const kopLid = k => k.lidId === "gezin" ? "" : k.lidId && lid(k.lidId) ? k.lidId
  : state.leden.find(m => m.email && store.normEmail(m.email) === store.normEmail(k.eigenaar))?.id || (k.leden || [])[0] || "";
/** Wie mag (bij "Betrokkenen") ook meekijken, naast de eigenaar. */
const kopDelen = k => (k.delen || k.leden || []).filter(id => id !== kopLid(k) && lid(id));
const kopUrl = u => String(u || "").trim().replace(/^webcal:\/\//i, "https://");
const KOP_VELDEN = ["titel", "datum", "einde", "start", "eind", "heleDag", "locatie", "notitie", "herhaling", "tot"];

/**
 * Agenda (ICS) ophalen. Sommige sites (zoals Mijn Kliko) staan rechtstreeks ophalen door een andere
 * website niet toe; dan gaat het via het eigen doorgeefluik (Google Apps Script van de hoofdbeheerder).
 */
async function haalAgenda(url) {
  const fout = r => r.status === 404 || r.status === 401 || r.status === 403 ? "de link werkt niet (meer). Kopieer hem opnieuw." : "de agenda gaf fout " + r.status;
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) throw new Error(fout(r));
    return await r.text();
  } catch (err) {
    if (!(err instanceof TypeError)) throw err;
    const p = state.algemeen?.icsProxy;
    if (!p?.url) throw new Error("de agenda kon niet worden opgehaald. Controleer de link en je internetverbinding.");
    let r;
    try { r = await fetch(`${p.url}?k=${encodeURIComponent(p.k || "")}&url=${encodeURIComponent(url)}`, { cache: "no-store" }); }
    catch { throw new Error("de agenda kon niet worden opgehaald, ook niet via het doorgeefluik. Controleer je internetverbinding."); }
    const t = await r.text();
    if (!r.ok || /^FOUT/.test(t)) throw new Error(/geen toegang/.test(t) ? "het doorgeefluik weigert (sleutel klopt niet)." : /\b(404|401|403)\b/.test(t) ? "de link werkt niet (meer). Kopieer hem opnieuw." : "de agenda kon niet worden opgehaald (" + (t.slice(0, 60) || r.status) + ").");
    return t;
  }
}
/** Haalt de agenda van een koppeling op en zet de afspraken bij: nieuwe erbij, gewijzigde bijwerken, verdwenen weg. */
async function syncKoppeling(k, { melden = false } = {}) {
  if (kopBezig.has(k.id)) return;
  kopBezig.add(k.id); renderKoppelingen();
  try {
    const tekst = await haalAgenda(kopUrl(k.url));
    if (!/BEGIN:VCALENDAR/i.test(tekst)) throw new Error("dit is geen iCal-agenda. Controleer de link.");
    let { events } = parseIcs(tekst, k.naam);
    // vuilnisbak buitenzetten: de ophaaldag wordt een herinnering op de avond ervoor
    if (k.buitenzetten) events = events.map(e => {
      if (!e.heleDag && e.start && e.start >= "12:00") return { ...e, titel: "Buitenzetten: " + e.titel };
      const d = addDays(parse(e.datum), -1);
      return { ...e, datum: key(d), einde: "", heleDag: false, start: "20:00", eind: "20:15", titel: "Buitenzetten: " + e.titel, notitie: [`Ophaaldag: ${fmt(parse(e.datum), { weekday: "long", day: "numeric", month: "long" })}`, e.notitie].filter(Boolean).join("\n") };
    });
    const van = key(addDays(new Date(), -KOP_TERUG)), tot = key(addDays(new Date(), KOP_VOORUIT));
    const nieuw = events.filter(e => (e.einde || e.datum) >= van && e.datum <= tot || (e.herhaling !== "geen" && (!e.tot || e.tot >= van)));
    const vanLid = kopLid(k);
    const lezers = [vanLid, ...kopDelen(k)].map(id => lid(id)?.email).filter(Boolean);
    const bestaand = new Map(state.afspraken.filter(e => e.koppelingId === k.id).map(e => [e.importUid, e]));
    let erbij = 0, gewijzigd = 0, weg = 0;
    await store.stil(async () => {
      const taken = [];
      const gezien = new Set();
      for (const e of nieuw) {
        if (gezien.has(e.importUid)) continue; gezien.add(e.importUid);
        const oud = bestaand.get(e.importUid);
        const basis = { leden: vanLid ? [vanLid] : [], zichtbaarheid: k.vis || "alles", lezers, eigenaar: k.eigenaar, koppelingId: k.id, koppelingNaam: k.naam };
        if (!oud) { taken.push(() => store.saveEvent({ ...e, ...basis })); erbij++; continue; }
        const anders = KOP_VELDEN.some(f => (oud[f] ?? "") !== (e[f] ?? ""))
          || (oud.zichtbaarheid || "alles") !== basis.zichtbaarheid || JSON.stringify(oud.leden || []) !== JSON.stringify(basis.leden);
        if (anders) { taken.push(() => store.saveEvent({ ...oud, ...e, ...basis, id: oud.id, _vorig: oud.zichtbaarheid, bijlagen: oud.bijlagen || [] })); gewijzigd++; }
      }
      for (const [uid, oud] of bestaand) if (!gezien.has(uid) && (oud.einde || oud.datum) >= van) { taken.push(() => store.deleteEvent(oud.id)); weg++; }
      for (let i = 0; i < taken.length; i += 10) await Promise.all(taken.slice(i, i + 10).map(f => f().catch(err => console.warn("koppeling", err))));
    });
    await store.koppelingStatus(k.id, { laatst: Date.now(), aantal: nieuw.length, fout: "" });
    if (erbij || gewijzigd || weg) store.log("bijgewerkt", "afspraak", `gekoppelde agenda ${k.naam}`, [`${erbij} erbij`, `${gewijzigd} gewijzigd`, `${weg} verwijderd`]);
    if (melden) notify(`${k.naam} is bijgewerkt: ${erbij} nieuw, ${gewijzigd} gewijzigd, ${weg} verwijderd. In totaal ${nieuw.length} afspraken.`);
  } catch (err) {
    await store.koppelingStatus(k.id, { laatst: Date.now(), fout: err.message }).catch(() => { });
    if (melden) notify(`${k.naam} bijwerken lukte niet: ${err.message}`);
  } finally { kopBezig.delete(k.id); renderKoppelingen(); }
}
/** Mijn koppelingen automatisch bijwerken (alleen op het toestel van de eigenaar). */
function autoKoppelingen() {
  if (!state.me) return;
  for (const k of state.koppelingen || []) {
    if (store.normEmail(k.eigenaar) !== state.me || kopBezig.has(k.id)) continue;
    if (!k.laatst || Date.now() - k.laatst > KOP_ELKE) syncKoppeling(k);
  }
}
setInterval(autoKoppelingen, 5 * 60 * 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) autoKoppelingen(); });

function renderKoppelingen() {
  const ul = $("#kopList"); if (!ul) return;
  const lijst = state.koppelingen || [];
  ul.innerHTML = lijst.map(k => {
    const voor = k.lidId === "gezin" ? "het hele gezin" : lid(kopLid(k))?.naam || "?";
    const st = kopBezig.has(k.id) ? "bezig met ophalen…" : k.fout ? "fout: " + k.fout : k.laatst ? `bijgewerkt ${fmt(new Date(k.laatst), { day: "numeric", month: "short" })} ${pad(new Date(k.laatst).getHours())}:${pad(new Date(k.laatst).getMinutes())} · ${k.aantal || 0} ${k.aantal === 1 ? "afspraak" : "afspraken"}` : "nog niet opgehaald";
    const vanAnder = store.normEmail(k.eigenaar) !== state.me;
    return `<li class="kop-row"><button type="button" class="li-main lnk-row" data-kop="${esc(k.id)}"><b>${esc(k.naam)}</b><small class="muted ${k.fout ? "kop-fout" : ""}">${k.lidId === "gezin" ? "voor" : "van"} ${esc(voor)}${vanAnder ? " · van " + esc(wieNaam(k.eigenaar)) : ""} · ${esc(st)}</small></button>
      <button type="button" class="icon-btn" data-kopsync="${esc(k.id)}" aria-label="Nu bijwerken" title="Nu bijwerken" ${kopBezig.has(k.id) ? "disabled" : ""}>${ic("repeat")}</button></li>`;
  }).join("") || `<li class="muted small">Nog geen gekoppelde agenda's.</li>`;
}
$("#kopList").onclick = e => {
  const s = e.target.closest("[data-kopsync]");
  if (s) { const k = state.koppelingen.find(x => x.id === s.dataset.kopsync); if (k) syncKoppeling(k, { melden: true }); return; }
  const b = e.target.closest("[data-kop]");
  if (b) openKoppeling(state.koppelingen.find(x => x.id === b.dataset.kop));
};
function renderKopChips() {
  const van = $("#kLid").value;
  $("#kLeden").innerHTML = sortedLeden().filter(m => m.id !== van).map(m => `<button type="button" class="chip ${kopChosen.has(m.id) ? "on" : ""}" style="--c:${m.kleur}" data-id="${esc(m.id)}">${avHtml(m, "xs")}${esc(m.naam)}</button>`).join("");
}
$("#kLeden").onclick = e => { const b = e.target.closest("[data-id]"); if (!b) return; kopChosen.has(b.dataset.id) ? kopChosen.delete(b.dataset.id) : kopChosen.add(b.dataset.id); renderKopChips(); };
function openKoppeling(k) {
  if (alleenLezen()) return notify("Met de rol Alleen lezen kun je geen agenda koppelen.");
  kopEdit = k || null;
  $("#kopTitle").textContent = k ? k.naam : "Agenda koppelen";
  $("#kNaam").value = k?.naam || ""; $("#kUrl").value = k?.url || "";
  $("#kVis").value = k?.vis || "alles";
  $("#kLabel").innerHTML = `<option value="">Geen label</option>` + alleLabels().map(l => `<option value="${esc(l.id)}">${esc(l.naam)}</option>`).join("");
  $("#kLabel").value = k?.label && labelById(k.label) ? k.label : "";
  const ik = ikZelf();
  kopAfval = !!k?.afval;
  $("#kBuiten").checked = !!k?.buitenzetten;
  $("#kLid").innerHTML = `<option value="">— kies het gezinslid —</option><option value="gezin">Hele gezin (bijv. afval)</option>` + sortedLeden().map(m => `<option value="${esc(m.id)}">${esc(m.naam)}</option>`).join("");
  $("#kLid").value = k ? (k.lidId === "gezin" ? "gezin" : kopLid(k)) : (state.tab !== "alle" ? state.tab : ik?.id || "");
  kopChosen = new Set(k ? kopDelen(k) : []); renderKopChips();
  $("#kStatus").textContent = k ? (k.fout ? "Laatste keer mislukt: " + k.fout : k.laatst ? `Laatst bijgewerkt ${fmt(new Date(k.laatst), { weekday: "short", day: "numeric", month: "short" })}, ${k.aantal || 0} afspraken.` : "") : "";
  $("#kDel").classList.toggle("hidden", !k);
  document.querySelectorAll("dialog[open]").forEach(d => d.close());
  $("#kopDlg").showModal();
}
$("#kopAddBtn").onclick = () => openKoppeling(null);
$("#kopForm").onsubmit = async e => {
  e.preventDefault();
  const naam = $("#kNaam").value.trim(), url = kopUrl($("#kUrl").value);
  if (!naam) return $("#kNaam").focus();
  if (!/^https:\/\/\S+$/i.test(url) && !/^http:\/\/localhost[:/]/.test(url)) return notify("Plak een geldige link die begint met https:// of webcal://.");
  if (/klikocontainermanager\.com\/download\.php/i.test(url) && !/wasteCalendarICS\/[^/]+\/[^/]+\/[^/]+/i.test(url)) return notify("Deze link is maar half gekopieerd: hij stopt na 'MyKliko/'. De hele link loopt door met wasteCalendarICS/, een nummer, je postcode, je huisnummer en de taal. Selecteer de link helemaal tot het einde (op de computer: drie keer klikken op de link) en kopieer hem opnieuw.");
  if (/\/#\//.test(url)) return notify("Dit is het adres van de webpagina, niet de link van het agenda-abonnement. Kopieer de lange link die onder 'abonneer url' (ICS-feed) staat; die bevat meestal 'ICS' of 'download'.");
  const btn = $("#kopForm button[type=submit]"); btn.disabled = true;
  try {
    const lidId = $("#kLid").value;
    if (!lidId) { btn.disabled = false; $("#kLid").focus(); return notify("Kies van welk gezinslid deze agenda is."); }
    const k = { ...(kopEdit || { eigenaar: state.me, gemaakt: Date.now() }), naam, url, lidId, delen: [...kopChosen].filter(id => id !== lidId), leden: lidId === "gezin" ? [] : [lidId], vis: $("#kVis").value, laatst: 0,
      buitenzetten: $("#kBuiten").checked, afval: kopAfval || !!kopEdit?.afval, label: $("#kLabel").value };
    k.id = await store.saveKoppeling(k);
    store.log(kopEdit ? "gewijzigd" : "aangemaakt", "instelling", `gekoppelde agenda ${naam}`, [`van: ${lid(k.lidId)?.naam || "?"}`, `mag meekijken: ${k.delen.map(id => lid(id)?.naam).filter(Boolean).join(", ") || "–"}`, `wie mag zien: ${k.vis}`]);
    $("#kopDlg").close();
    await syncKoppeling(k, { melden: true });
  } catch (err) { notify("Koppelen mislukt: " + (err.code || err.message)); }
  finally { btn.disabled = false; }
};
$("#kDel").onclick = async () => {
  const k = kopEdit; if (!k) return;
  const ids = state.afspraken.filter(x => x.koppelingId === k.id).map(x => x.id);
  if (!await ask(`${k.naam} ontkoppelen?\nDe ${ids.length} afspraken uit deze agenda worden uit de gezinsagenda verwijderd.`, { ok: "Ontkoppelen" })) return;
  try {
    await store.stil(async () => { for (let i = 0; i < ids.length; i += 10) await Promise.all(ids.slice(i, i + 10).map(id => store.deleteEvent(id).catch(() => { }))); });
    await store.deleteKoppeling(k.id);
    store.log("verwijderd", "instelling", `gekoppelde agenda ${k.naam}`, [`${ids.length} afspraken verwijderd`]);
    $("#kopDlg").close();
  } catch (err) { notify("Ontkoppelen mislukt: " + (err.code || err.message)); }
};
store.onData(() => { renderKoppelingen(); setTimeout(autoKoppelingen, 3000); });
$("#kLid").onchange = () => { kopChosen.delete($("#kLid").value); renderKopChips(); };

// ------------------------------------------------------------ zoeken in alles (voorscherm)
const zoekNorm = t => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
function zoekMark(tekst, q) {
  const t = String(tekst || ""), n = zoekNorm(t), i = n.indexOf(q);
  if (!q || i < 0) return esc(t);
  return esc(t.slice(0, i)) + "<mark>" + esc(t.slice(i, i + q.length)) + "</mark>" + esc(t.slice(i + q.length));
}
/** Stukje tekst rond de vondst, voor in de resultatenlijst. */
function zoekStukje(tekst, q) {
  const t = String(tekst || "").replace(/\s+/g, " "), i = zoekNorm(t).indexOf(q);
  if (i < 0) return "";
  const van = Math.max(0, i - 30), tot = Math.min(t.length, i + q.length + 50);
  return (van ? "…" : "") + zoekMark(t.slice(van, tot), q) + (tot < t.length ? "…" : "");
}
function zoekAlles(q) {
  const groepen = [];
  const vandaag = key(new Date());
  const past = (velden) => velden.some(v => zoekNorm(v).includes(q));
  // gezinsleden
  const leden = state.leden.filter(m => past([m.naam, m.telefoon, m.email]));
  if (leden.length) groepen.push(["Gezinsleden", leden.map(m => ({ k: "lid:" + m.id, icoon: avHtml(m, "xs"),
    titel: zoekMark(m.naam, q), sub: [m.geboortedatum ? "jarig " + fmt(parse(m.geboortedatum), { day: "numeric", month: "long" }) : "", m.telefoon ? zoekMark(m.telefoon, q) : ""].filter(Boolean).join(" · ") }))]);
  // afspraken en vakanties (afgeschermde afspraken van anderen: niet doorzoekbaar)
  const evs = state.afspraken.filter(e => e.type !== "verjaardag" && !isBusy(e)
    && past([e.titel, e.notitie, e.locatie, e.koppelingNaam, whoOf(e)]));
  const opDatum = e => e.datum || "";
  const komend = evs.filter(e => (e.einde || e.datum) >= vandaag || e.herhaling && e.herhaling !== "geen").sort((a, b) => opDatum(a).localeCompare(opDatum(b)) || (a.start || "").localeCompare(b.start || ""));
  const voorbij = evs.filter(e => !komend.includes(e)).sort((a, b) => opDatum(b).localeCompare(opDatum(a)));
  const evRij = e => ({ k: "ev:" + e.id, icoon: `<span class="zr-dot" style="--c:${colorOf(e)}"></span>`,
    titel: zoekMark(e.titel || "(zonder titel)", q),
    sub: [fmt(parse(e.datum), { weekday: "short", day: "numeric", month: "short", ...(e.datum.slice(0, 4) !== vandaag.slice(0, 4) ? { year: "numeric" } : {}) }) + (e.heleDag ? "" : e.start ? " " + e.start + (e.eind ? "–" + e.eind : "") : ""),
      e.type === "vakantie" ? "vakantie" : "", e.locatie ? zoekMark(e.locatie, q) : "", e.leden?.length ? esc(whoOf(e)) : "",
      !zoekNorm(e.titel).includes(q) && zoekNorm(e.notitie).includes(q) ? zoekStukje(e.notitie, q) : ""].filter(Boolean).join(" · "),
    oud: !komend.includes(e) });
  if (evs.length) groepen.push(["Afspraken", [...komend, ...voorbij].slice(0, 80).map(evRij), evs.length]);
  // verjaardagen (losse en van gezinsleden)
  const bd = [
    ...state.afspraken.filter(e => e.type === "verjaardag" && e.datum && past([e.titel, e.notitie, whoOf(e)])).map(e => ({ e, k: "ev:" + e.id })),
    ...state.leden.filter(m => m.geboortedatum && past([m.naam, "verjaardag", "jarig"]) && zoekNorm(m.naam).includes(q)).map(m => ({ e: { titel: m.naam, datum: m.geboortedatum }, k: "lid:" + m.id }))
  ].map(x => ({ ...x, n: nextBirthday(x.e.datum, x.e.jaarOnbekend) })).sort((a, b) => a.n.days - b.n.days);
  if (bd.length) groepen.push(["Verjaardagen", bd.slice(0, 80).map(({ e, k, n }) => ({ k, icoon: `<span class="zr-ic bd">${ic("cake")}</span>`,
    titel: zoekMark(e.titel, q), sub: [fmt(n.date, { day: "numeric", month: "long" }), n.age !== null ? "wordt " + n.age : "", whenText(n.days)].filter(Boolean).join(" · ") })), bd.length]);
  // taken
  const tk = state.taken.filter(t => past([t.titel, t.notitie]));
  if (tk.length) groepen.push(["Taken", tk.sort((a, b) => (a.klaar ? 1 : 0) - (b.klaar ? 1 : 0)).slice(0, 80).map(t => ({ k: "taak:" + t.id,
    icoon: `<span class="zr-ic">${ic(t.klaar ? "check" : "circle")}</span>`, titel: zoekMark(t.titel, q), oud: t.klaar,
    sub: [t.klaar ? "klaar" : "", t.datum ? fmt(parse(t.datum), { day: "numeric", month: "short" }) : "", (t.leden || []).map(lid).filter(Boolean).map(m => m.naam).join(", "),
      !zoekNorm(t.titel).includes(q) && zoekNorm(t.notitie).includes(q) ? zoekStukje(t.notitie, q) : ""].filter(Boolean).join(" · ") })), tk.length]);
  // boodschappen
  const bs = state.boodschappen.filter(b => past([b.naam, b.merk, b.notitie, b.inhoud]));
  if (bs.length) groepen.push(["Boodschappen", bs.slice(0, 80).map(b => ({ k: "item:" + b.id, icoon: `<span class="zr-ic">${ic("cart")}</span>`,
    titel: zoekMark(b.naam, q), oud: b.klaar, sub: [b.klaar ? "in het mandje" : "", b.merk ? zoekMark(b.merk, q) : "", b.aantal > 1 ? b.aantal + "×" : ""].filter(Boolean).join(" · ") })), bs.length]);
  // feestdagen (dit en volgend jaar)
  const y = new Date().getFullYear();
  const fd = [...holidaysOf(y, fdCfg()), ...holidaysOf(y + 1, fdCfg())].filter(h => !h.off && h.datum >= vandaag && zoekNorm(h.naam).includes(q));
  if (fd.length) groepen.push(["Feestdagen", fd.slice(0, 10).map(h => ({ k: "dag:" + h.datum, icoon: `<span class="zr-ic fd">${ic("flag")}</span>`,
    titel: zoekMark(h.naam, q), sub: fmt(parse(h.datum), { weekday: "long", day: "numeric", month: "long", year: "numeric" }) }))]);
  return groepen;
}
function renderZoek() {
  const q = zoekNorm($("#zoekIn").value.trim());
  const body = $("#zoekBody");
  if (q.length < 2) { body.innerHTML = `<p class="zoek-leeg">Typ minstens twee letters. Je zoekt in afspraken, notities, locaties, verjaardagen, taken, boodschappen, gezinsleden en feestdagen.</p>`; return; }
  const groepen = zoekAlles(q);
  const totaal = groepen.reduce((n, g) => n + (g[2] ?? g[1].length), 0);
  body.innerHTML = groepen.length ? `<p class="zoek-tel">${totaal} gevonden</p>` + groepen.map(([naam, rijen, n]) => `<section class="zoek-groep"><h3>${esc(naam)} <small>${n ?? rijen.length}</small></h3>
    ${rijen.map(r => `<button type="button" class="zoek-rij ${r.oud ? "oud" : ""}" data-zr="${esc(r.k)}">${r.icoon}<span class="zr-tekst"><b>${r.titel}</b>${r.sub ? `<small>${r.sub}</small>` : ""}</span></button>`).join("")}</section>`).join("")
    : `<p class="zoek-leeg">Niets gevonden voor "${esc($("#zoekIn").value.trim())}".</p>`;
}
/** Zoeken: het vergrootglas achter "Gezinsagenda" klapt uit tot een zoekveld; de resultaten komen eronder. */
function zetPaneel() {
  const kop = document.querySelector(".topbar").getBoundingClientRect();
  $("#zoekPaneel").style.top = Math.max(0, kop.bottom) + "px";
}
function openZoek() {
  document.querySelectorAll("dialog[open]").forEach(d => d.close());
  const kop = $("#zoekKop");
  if (kop.classList.contains("open")) { $("#zoekIn").focus(); return; }
  kop.classList.add("open"); kop.closest(".titlebar").classList.add("zoekt");
  $("#zoekIn").tabIndex = 0; $("#zoekDicht").tabIndex = 0;
  zetPaneel(); $("#zoekPaneel").classList.remove("hidden"); document.body.classList.add("zoekend");
  renderZoek();
  $("#zoekIn").focus();
}
function sluitZoek() {
  const kop = $("#zoekKop");
  kop.classList.remove("open"); kop.closest(".titlebar").classList.remove("zoekt");
  $("#zoekIn").tabIndex = -1; $("#zoekDicht").tabIndex = -1; $("#zoekIn").blur();
  $("#zoekPaneel").classList.add("hidden"); document.body.classList.remove("zoekend");
}
$("#zoekOpen").onclick = openZoek;
$("#zoekDicht").onclick = () => { if ($("#zoekIn").value) { $("#zoekIn").value = ""; renderZoek(); $("#zoekIn").focus(); } else sluitZoek(); };
$("#zoekIn").addEventListener("focus", () => { if (!$("#zoekKop").classList.contains("open")) openZoek(); });
$("#zoekIn").addEventListener("keydown", e => { if (e.key === "Escape") sluitZoek(); });
window.addEventListener("resize", () => { if (!$("#zoekPaneel").classList.contains("hidden")) zetPaneel(); });
$("#zoekIn").addEventListener("input", renderZoek);
$("#zoekBody").onclick = e => {
  const b = e.target.closest("[data-zr]"); if (!b) return;
  const [soort, id] = [b.dataset.zr.slice(0, b.dataset.zr.indexOf(":")), b.dataset.zr.slice(b.dataset.zr.indexOf(":") + 1)];
  sluitZoek();
  const naar = (view, datum) => { state.view = view; if (datum) state.cursor = parse(datum); rememberUi(); render(); };
  if (soort === "ev") {
    const ev = state.afspraken.find(x => x.id === id); if (!ev) return;
    if (ev.type !== "verjaardag") naar("dag", ev.datum);
    openEvent(ev);
  } else if (soort === "lid") { const m = lid(id); if (m) openMember(m); }
  else if (soort === "taak") { naar("taken"); const t = state.taken.find(x => x.id === id); if (t) openTask(t); }
  else if (soort === "item") { naar("boodschappen"); const it = state.boodschappen.find(x => x.id === id); if (it) openItem(it); }
  else if (soort === "dag") naar("dag", id);
};

// ------------------------------------------------------------ afvalkalender (ophaaldagen van de vuilnisbakken)
/** Huisnummer uit "Dorpsstraat 12a" → { nr: "12", toev: "a" } */
function huisnummer(adres) { const m = String(adres || "").match(/(\d+)\s*([a-zA-Z]{0,3})\s*$/); return m ? { nr: m[1], toev: m[2] || "" } : { nr: "", toev: "" }; }
/** Afvalkalender-site voor de plaats van het gezin (Maassluis: Kliko-portaal; anders Mijn Afvalwijzer of zoeken). */
function afvalSite(al) {
  const plaats = (al.plaats || "").toLowerCase(), pc = (al.postcode || "").replace(/\s+/g, ""), h = huisnummer(al.adres);
  if (plaats === "maassluis") return { url: "https://cp-maassluis.klikocontainermanager.com", naam: "Afvalkalender Maassluis" };
  if (pc && h.nr) return { url: `https://www.mijnafvalwijzer.nl/nl/${pc}/${h.nr}/${h.toev}`, naam: "Mijn Afvalwijzer" };
  return { url: `https://www.google.com/search?q=${encodeURIComponent("afvalkalender " + (al.plaats || ""))}`, naam: "Afvalkalender zoeken" };
}
function renderAfval() {
  const al = state.algemeen || {};
  const adres = [al.adres, [al.postcode, al.plaats].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  $("#afvalAdres").innerHTML = adres ? `${ic("home", "mini-ic")} ${esc(adres)}` : `<span class="muted">Nog geen adres ingevuld.</span>`;
  const site = afvalSite(al);
  $("#afvalSite").href = site.url;
  $("#afvalSite").lastChild.textContent = site.naam;
  const k = (state.koppelingen || []).find(x => x.afval);
  $("#afvalKoppel").lastChild.textContent = k ? "Afvalkalender aanpassen" : "Link plakken";
}
$("#afvalKoppel").onclick = () => {
  const k = (state.koppelingen || []).find(x => x.afval);
  if (k) return openKoppeling(k);
  openKoppeling(null);
  $("#kopTitle").textContent = "Afvalkalender koppelen";
  $("#kNaam").value = "Afval";
  $("#kLid").value = "gezin"; kopChosen = new Set(); renderKopChips();
  $("#kVis").value = "alles"; $("#kBuiten").checked = true;
  kopEdit = null; kopAfval = true;
  setTimeout(() => $("#kUrl").focus(), 50);
};


// ------------------------------------------------------------ afdrukken / PDF: week, maand of jaar, staand of liggend, op één A4
function pvRegel(o, kort = false) {
  const ev = o.ev, busy = isBusy(ev);
  const tijd = ev.heleDag || o.multi ? "" : `${ev.start || ""}${!kort && ev.eind ? "–" + ev.eind : ""}`;
  const soort = ev.type === "verjaardag" ? "🎂 " : ev.type === "feestdag" ? "⚑ " : ev.type === "vakantie" ? "☀ " : ev.type === "taak" ? "☐ " : "";
  return { tijd, soort, titel: busy ? "Bezet" : labelOf(o), busy, ev };
}
const pvWie = ev => (ev.leden || []).map(lid).filter(Boolean).map(m => `<span class="pv-wie" style="--c:${m.kleur}">${esc(m.naam)}</span>`).join("");
function pvKop(titel, sub) {
  const gezin = (state.algemeen?.gezinsnaam || "").trim();
  const filter = [state.tab !== "alle" ? "alleen " + (lid(state.tab)?.naam || "") : "",
    state.verborgen.some(id => lid(id)) ? "zonder " + state.verborgen.map(lid).filter(Boolean).map(m => m.naam).join(", ") : ""].filter(Boolean).join(" · ");
  return `<header class="pv-kop"><div><h1>${esc(titel)}<small> · Gezinsagenda${gezin ? " " + esc(gezin) : ""}</small></h1><p>${esc(sub)}${filter ? " · " + esc(filter) : ""}</p></div>
    <div class="pv-leden">${sortedLeden().map(m => `<span class="pv-wie" style="--c:${m.kleur}">${esc(m.naam)}</span>`).join("")}</div></header>`;
}
const pvVoet = () => `<footer class="pv-voet">Afgedrukt ${fmt(new Date(), { day: "numeric", month: "long", year: "numeric" })} · ${esc(VERSION_TEXT)}</footer>`;
function pvWeek(liggend) {
  const s = startOfWeek(state.cursor), e = addDays(s, 6), map = expand(visibleEvents(), s, e);
  let dagen = "";
  for (let i = 0; i < 7; i++) {
    const d = addDays(s, i), list = map.get(key(d)) || [];
    dagen += `<section class="pv-dag ${i >= 5 ? "weekend" : ""} ${list.length > 4 ? "vol" : ""} ${sameDay(d, new Date()) ? "vandaag" : ""}"><h2>${fmt(d, { weekday: "long", day: "numeric", month: "long" })}</h2><div class="pv-items">` +
      (list.length ? list.map(o => { const r = pvRegel(o); return `<div class="pv-item"><span class="pv-tijd">${esc(r.tijd || "hele dag")}</span><span class="pv-wat"><span class="pv-dot" style="background:${colorOf(r.ev)}"></span>${r.soort}<b>${esc(r.titel)}</b>${!r.busy && r.ev.locatie ? `<span class="pv-loc"> · ${esc(r.ev.locatie)}</span>` : ""}${!r.busy && r.ev.notitie && r.ev.type !== "verjaardag" ? `<span class="pv-not">${esc(r.ev.notitie.slice(0, 120))}</span>` : ""}</span><span class="pv-wiecol">${pvWie(r.ev)}</span></div>`; }).join("") : `<span class="pv-leeg">—</span>`) + `</div></section>`;
  }
  return pvKop(`Week ${isoWeek(s)}`, `${fmt(s, { day: "numeric", month: "long" })} – ${fmt(e, { day: "numeric", month: "long", year: "numeric" })}`) + `<div class="pv-week">${dagen}</div>` + pvVoet();
}
function pvMaand(liggend) {
  const c = state.cursor, y = c.getFullYear(), m = c.getMonth(), first = new Date(y, m, 1), gs = startOfWeek(first);
  const weken = Math.ceil((((first.getDay() + 6) % 7) + dim(y, m)) / 7), ge = addDays(gs, weken * 7 - 1);
  const map = expand(visibleEvents(), gs, ge);
  const max = liggend ? (weken > 5 ? 4 : 5) : (weken > 5 ? 6 : 7);
  let cellen = ["ma", "di", "wo", "do", "vr", "za", "zo"].map(d => `<div class="pv-mk">${d}</div>`).join("");
  for (let i = 0; i < weken * 7; i++) {
    const d = addDays(gs, i), list = map.get(key(d)) || [], anders = d.getMonth() !== m;
    cellen += `<div class="pv-mc ${anders ? "anders" : ""} ${i % 7 >= 5 ? "weekend" : ""} ${sameDay(d, new Date()) ? "vandaag" : ""}"><b class="pv-mdag">${d.getDate()}</b>` +
      list.slice(0, max).map(o => { const r = pvRegel(o, true); return `<span class="pv-mi" style="--c:${colorOf(r.ev)}">${r.tijd ? `<i>${esc(r.tijd)}</i> ` : ""}${r.soort}${esc(r.titel)}</span>`; }).join("") +
      (list.length > max ? `<span class="pv-meer">+${list.length - max} meer</span>` : "") + `</div>`;
  }
  return pvKop(fmt(first, { month: "long", year: "numeric" }), `${weken} weken`) + `<div class="pv-maand" style="--rijen:${weken}">${cellen}</div>` + pvVoet();
}
function pvJaar(liggend) {
  const y = state.cursor.getFullYear(), from = new Date(y, 0, 1), to = new Date(y, 11, 31);
  const map = expand(visibleEvents(), from, to), vandaag = new Date();
  let maanden = "";
  for (let m = 0; m < 12; m++) {
    const first = new Date(y, m, 1), off = (first.getDay() + 6) % 7;
    let cellen = ["m", "d", "w", "d", "v", "z", "z"].map(d => `<i class="kop">${d}</i>`).join("") + "<i></i>".repeat(off);
    const bijz = [];
    for (let d = 1; d <= dim(y, m); d++) {
      const dt = new Date(y, m, d), list = map.get(key(dt)) || [];
      const bd = list.find(o => o.ev.type === "verjaardag"), fd = list.find(o => o.ev.type === "feestdag"), vc = list.some(o => o.ev.type === "vakantie");
      const ander = list.some(o => !["verjaardag", "feestdag", "vakantie"].includes(o.ev.type));
      cellen += `<i class="${bd ? "bd" : ""} ${fd ? "fd" : ""} ${vc ? "vc" : ""} ${ander ? "has" : ""} ${(off + d - 1) % 7 >= 5 ? "we" : ""} ${sameDay(dt, vandaag) ? "td" : ""}">${d}</i>`;
      for (const o of list) if ((o.ev.type === "verjaardag" || o.ev.type === "feestdag") && o.first !== false) bijz.push(`<span class="${o.ev.type === "verjaardag" ? "bd" : "fd"}">${d} ${esc(o.ev.type === "verjaardag" ? o.ev.titel : o.ev.titel)}</span>`);
    }
    maanden += `<section class="pv-jm"><h2>${fmt(first, { month: "long" })}</h2><div class="pv-jg">${cellen}</div><div class="pv-jl">${bijz.slice(0, liggend ? 4 : 6).join("")}${bijz.length > (liggend ? 4 : 6) ? `<span>+${bijz.length - (liggend ? 4 : 6)}</span>` : ""}</div></section>`;
  }
  const leg = `<div class="pv-legenda"><span><i class="bd"></i>verjaardag</span><span><i class="fd"></i>feestdag</span><span><i class="vc"></i>vakantie</span><span><i class="has"></i>afspraak</span></div>`;
  return pvKop(String(y), "jaaroverzicht") + `<div class="pv-jaar ${liggend ? "liggend" : ""}">${maanden}</div>` + leg + pvVoet();
}
/** Zet het gekozen overzicht op het afdrukvel en opent het afdrukvenster (daar kies je ook Opslaan als PDF). */
function afdrukken(soort, liggend) {
  const html = soort === "uren" ? pvUren() : soort === "maand" ? pvMaand(liggend) : soort === "jaar" ? pvJaar(liggend) : pvWeek(liggend);
  const vel = $("#printVel");
  vel.className = `print-vel pv-${soort} ${liggend ? "liggend" : "staand"}`;
  vel.innerHTML = html;
  let st = document.getElementById("pvPagina");
  if (!st) { st = document.createElement("style"); st.id = "pvPagina"; document.head.appendChild(st); }
  st.textContent = `@page { size: A4 ${liggend ? "landscape" : "portrait"}; margin: 10mm; }`;
  document.body.classList.add("afdrukken");
  const klaar = () => { document.body.classList.remove("afdrukken"); window.removeEventListener("afterprint", klaar); };
  window.addEventListener("afterprint", klaar);
  setTimeout(() => { window.print(); setTimeout(klaar, 1500); }, 80);
}
// ------------------------------------------------------------ Labels
// Functies (geen const), zodat render() ze al bij de eerste weergave kan gebruiken.
function standaardLabels() { return [
  { id: "school", naam: "School", kleur: "#2f6fde", tarief: 0 },
  { id: "werk", naam: "Werk", kleur: "#0f9d74", tarief: 0 },
  { id: "sport", naam: "Sport", kleur: "#e0752b", tarief: 0 },
  { id: "relax", naam: "Relax", kleur: "#9b4dca", tarief: 0 },
  { id: "vakantie", naam: "Vakantie", kleur: "#e07b00", tarief: 0 }
]; }
function alleLabels() { return Array.isArray(state.algemeen?.labels) ? state.algemeen.labels : standaardLabels(); }
function labelById(id) { return id ? alleLabels().find(l => l.id === id) : undefined; }
/** Uurtarief: bij een privélabel alleen bekend voor de eigenaar en de beheerders (anders 0). */
function tariefVan(l) {
  if (!l) return 0;
  if (l.eigenaar) return state.labeltarieven.find(t => t.id === l.id)?.tarief || 0;
  return l.tarief || 0;
}
const lbEigenaarNaam = l => l?.eigenaar ? (lid(l.eigenaar)?.naam || "onbekend") : "";
/** E-mailadressen die het tarief van een privélabel mogen zien: de eigenaar en alle beheerders. */
function tariefLezers(lidId) {
  const m = lid(lidId);
  const beh = state.toegang.filter(t => (t.rol || "lid") === "beheerder").map(t => t.email || t.id);
  return [m?.email, state.me, ...beh].filter(Boolean);
}
/** Het label van een afspraak: eigen label, anders dat van de gekoppelde agenda, anders Vakantie bij een vakantie. */
function labelVan(ev) {
  if (!ev || ev.type === "verjaardag" || ev.type === "feestdag" || ev.type === "taak") return undefined;
  const id = ev.label || (ev.koppelingId && state.koppelingen.find(k => k.id === ev.koppelingId)?.label) || (ev.type === "vakantie" ? "vakantie" : "");
  return labelById(id);
}
function lbTag(ev) {
  if (isBusy(ev)) return "";
  const l = labelVan(ev);
  return l && !(ev.type === "vakantie" && !ev.label) ? `<span class="lb-tag" style="--lc:${esc(l.kleur)}">${esc(l.naam)}</span>` : "";
}
function urenTxt(min) { const h = Math.floor(min / 60), m = Math.round(min % 60); return `${h}:${pad(m)}`; }
function euroTxt(n) { return "€ " + n.toFixed(2).replace(".", ","); }
function renderLabelLijst() {
  const admin = isAdmin();
  $("#labelList").innerHTML = alleLabels().map(l => `<li><button type="button" data-lbedit="${esc(l.id)}" ${admin ? "" : "disabled"}><span class="lb-bol" style="background:${esc(l.kleur)}">${ic("tag")}</span><span class="grow"><b>${esc(l.naam)}</b>${l.eigenaar ? ` <span class="lb-prive">${ic("lock", "mini-ic")}privé · ${esc(lbEigenaarNaam(l))}</span>` : ""}${tariefVan(l) ? `<br><span class="muted small">${euroTxt(tariefVan(l))} per uur</span>` : l.eigenaar ? `<br><span class="muted small">uurtarief alleen zichtbaar voor ${esc(lbEigenaarNaam(l))} en de beheerder</span>` : ""}</span>${admin ? ic("pen", "mini-ic") : ""}</button></li>`).join("");
}
let lbEdit = null;
function openLabel(l) {
  lbEdit = l || null;
  $("#labelTitle").textContent = l ? "Label wijzigen" : "Label toevoegen";
  $("#lbNaam").value = l?.naam || "";
  $("#lbKleur").value = l?.kleur || APP_KLEUREN[alleLabels().length % APP_KLEUREN.length];
  $("#lbTarief").value = tariefVan(l) ? String(tariefVan(l)).replace(".", ",") : "";
  $("#lbEigenaar").innerHTML = `<option value="">Niemand: openbaar label</option>` + sortedLeden().map(m => `<option value="${esc(m.id)}">${esc(m.naam)}</option>`).join("");
  $("#lbEigenaar").value = l?.eigenaar && lid(l.eigenaar) ? l.eigenaar : "";
  $("#lbDel").classList.toggle("hidden", !l);
  $("#labelDlg").showModal();
}
$("#labelList").addEventListener("click", e => { const b = e.target.closest("[data-lbedit]"); if (b && isAdmin()) openLabel(labelById(b.dataset.lbedit)); });
$("#labelAddBtn").onclick = () => openLabel(null);
async function bewaarLabels(lijst) {
  try { await store.saveAlgemeen({ labels: lijst }); } catch (err) { notify("Opslaan mislukt: " + (err.code || err.message)); }
}
$("#labelForm").addEventListener("submit", async e => {
  e.preventDefault();
  const naam = $("#lbNaam").value.trim(); if (!naam) return;
  const t = $("#lbTarief").value.trim().replace(/\./g, "").replace(",", ".");
  const tarief = t ? Number(t) : 0;
  if (!Number.isFinite(tarief) || tarief < 0) return notify("Vul het uurtarief in als bedrag, bijvoorbeeld 25,00.");
  const lijst = alleLabels().map(x => ({ ...x }));
  const kleur = /^#[0-9a-f]{6}$/i.test($("#lbKleur").value) ? $("#lbKleur").value : "#2f6fde";
  const eigenaar = $("#lbEigenaar").value, bedrag = Math.round(tarief * 100) / 100;
  if (eigenaar && !lid(eigenaar)?.email) {
    if (!await ask(`${lid(eigenaar)?.naam || "Dit gezinslid"} heeft nog geen account. Dan ziet alleen de beheerder het uurtarief, totdat er een account aan gekoppeld is en je het label opnieuw opslaat. Toch opslaan?`, { ok: "Opslaan" })) return;
  }
  // bij een privélabel staat het tarief niet in de (voor iedereen leesbare) instellingen
  const velden = { naam, kleur, tarief: eigenaar ? 0 : bedrag, eigenaar };
  let id = lbEdit?.id;
  if (lbEdit) Object.assign(lijst.find(x => x.id === lbEdit.id), velden);
  else {
    id = naam.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "label";
    while (lijst.some(x => x.id === id)) id += "-2";
    lijst.push({ id, ...velden });
  }
  $("#labelDlg").close();
  try {
    if (eigenaar) await store.saveLabelTarief({ id, tarief: bedrag, lidId: eigenaar, lezers: tariefLezers(eigenaar) });
    else if (state.labeltarieven.some(t => t.id === id)) await store.deleteLabelTarief(id);
  } catch (err) { return notify("Opslaan mislukt: " + (err.code || err.message)); }
  await bewaarLabels(lijst);
});
$("#lbDel").onclick = async () => {
  if (!lbEdit) return;
  if (!await ask(`Label ${lbEdit.naam} verwijderen? Afspraken met dit label houden hun afspraak, alleen het label verdwijnt.`)) return;
  $("#labelDlg").close();
  if (state.labeltarieven.some(t => t.id === lbEdit.id)) await store.deleteLabelTarief(lbEdit.id).catch(() => { });
  await bewaarLabels(alleLabels().filter(x => x.id !== lbEdit.id));
};

// ------------------------------------------------------------ Urenoverzicht per label
/** Begin en eind van de gekozen periode rond state.cursor. */
function urenPeriode() {
  const c = state.cursor, p = state.uren.periode;
  if (p === "week") { const s = startOfWeek(c); return { van: s, tot: addDays(s, 6), titel: `Week ${isoWeek(s)}`, sub: `${fmt(s, { day: "numeric", month: "long" })} – ${fmt(addDays(s, 6), { day: "numeric", month: "long", year: "numeric" })}` }; }
  if (p === "jaar") { const y = c.getFullYear(); return { van: new Date(y, 0, 1), tot: new Date(y, 11, 31), titel: String(y), sub: "heel het jaar" }; }
  const y = c.getFullYear(), m = c.getMonth();
  return { van: new Date(y, m, 1), tot: new Date(y, m, dim(y, m)), titel: fmt(c, { month: "long", year: "numeric" }), sub: "" };
}
/** Alle regels (één per afspraak per dag) met een label in de periode. */
function urenRegels() {
  const { van, tot } = urenPeriode(), u = state.uren;
  const kies = new Set(u.labels);
  const evs = state.afspraken.filter(e => e.type !== "verjaardag" && !isBusy(e))
    .filter(e => { const l = labelVan(e); return l && (!kies.size || kies.has(l.id)); })
    .filter(e => u.lid === "alle" || (e.leden || []).includes(u.lid));
  const map = expand(evs, van, tot), out = [];
  for (const [dk, list] of map) for (const o of list) {
    const ev = o.ev, l = labelVan(ev);
    if (ev.heleDag || ev.type === "vakantie") { out.push({ dk, ev, l, min: 0, dag: 1, tijd: "hele dag" }); continue; }
    if (o.multi && !o.first) continue;
    let min = toMin(ev.eind) - toMin(ev.start);
    if (ev.einde && ev.einde > ev.datum) min += dayDiff(parse(ev.datum), parse(ev.einde)) * 1440;
    if (!(min > 0)) min = 0;
    out.push({ dk, ev, l, min, dag: 0, tijd: `${ev.start || ""}–${ev.eind || ""}` });
  }
  return out.sort((a, b) => a.dk.localeCompare(b.dk) || (a.ev.start || "").localeCompare(b.ev.start || ""));
}
/** Groepen: per label of per gezinslid, met subtotalen. */
function urenGroepen() {
  const regels = urenRegels(), groep = state.uren.groep, g = new Map();
  const add = (k, naam, kleur, r) => { if (!g.has(k)) g.set(k, { naam, kleur, regels: [], min: 0, dagen: 0, bedrag: 0 }); const x = g.get(k); x.regels.push(r); x.min += r.min; x.dagen += r.dag; x.bedrag += r.min / 60 * tariefVan(r.l); };
  for (const r of regels) {
    if (groep === "lid") {
      const ids = (r.ev.leden || []).filter(id => lid(id));
      if (!ids.length) add("gezin", "Hele gezin", GEZIN_KLEUR, r);
      for (const id of ids) if (state.uren.lid === "alle" || id === state.uren.lid) add(id, lid(id).naam, lid(id).kleur, r);
    } else add(r.l.id, r.l.naam, r.l.kleur, r);
  }
  const lijst = [...g.values()];
  if (groep === "label") lijst.sort((a, b) => alleLabels().findIndex(l => l.naam === a.naam) - alleLabels().findIndex(l => l.naam === b.naam));
  else lijst.sort((a, b) => a.naam.localeCompare(b.naam, "nl"));
  return lijst;
}
function urenSom(gs) { return gs.reduce((t, x) => ({ min: t.min + x.min, dagen: t.dagen + x.dagen, bedrag: t.bedrag + x.bedrag }), { min: 0, dagen: 0, bedrag: 0 }); }
function urenTot(x) { return `${x.min ? urenTxt(x.min) + " uur" : ""}${x.min && x.dagen ? " + " : ""}${x.dagen ? x.dagen + (x.dagen === 1 ? " dag" : " dagen") : ""}${!x.min && !x.dagen ? "0:00 uur" : ""}`; }
function renderUren() {
  const u = state.uren, per = urenPeriode();
  $("#periodTitle").textContent = "Uren";
  const groepen = urenGroepen(), som = urenSom(groepen), kies = new Set(u.labels);
  const regel = r => `<div class="uren-regel"><span class="ur-dag">${esc(fmt(parse(r.dk), { weekday: "short", day: "numeric", month: "short" }))}</span><span class="ur-tijd">${esc(r.tijd)}</span><span class="ur-wat">${esc(r.ev.titel)}${state.uren.groep === "lid" ? `<span class="lb-tag" style="--lc:${esc(r.l.kleur)}">${esc(r.l.naam)}</span>` : ""}<small>${esc(whoOf(r.ev))}</small></span><span class="ur-duur">${r.dag ? "1 dag" : urenTxt(r.min)}</span></div>`;
  $("#view").innerHTML = `<div class="uren">
    <div class="uren-nav"><button type="button" class="icon-btn" data-urnav="-1" aria-label="Vorige periode">${ic("prev")}</button>
      <div class="uren-per"><b>${esc(per.titel)}</b>${per.sub ? `<small>${esc(per.sub)}</small>` : ""}</div>
      <button type="button" class="icon-btn" data-urnav="1" aria-label="Volgende periode">${ic("next")}</button></div>
    <div class="seg seg3 uren-seg">${[["week", "Week"], ["maand", "Maand"], ["jaar", "Jaar"]].map(([k, t]) => `<button type="button" data-urper="${k}" class="${u.periode === k ? "on" : ""}">${t}</button>`).join("")}</div>
    <div class="uren-kies"><b>Labels</b><div class="chips">${`<button type="button" class="chip ${kies.size ? "" : "on"}" style="--c:var(--accent)" data-urlb="">Alle labels</button>` + alleLabels().map(l => `<button type="button" class="chip lb-chip ${kies.has(l.id) ? "on" : ""}" style="--c:${esc(l.kleur)}" data-urlb="${esc(l.id)}">${ic("tag", "mini-ic")}${esc(l.naam)}</button>`).join("")}</div></div>
    <div class="uren-rij"><label>Wie<select id="urLid"><option value="alle">Iedereen</option>${sortedLeden().map(m => `<option value="${esc(m.id)}" ${u.lid === m.id ? "selected" : ""}>${esc(m.naam)}</option>`).join("")}</select></label>
      <label>Groeperen per<select id="urGroep"><option value="label" ${u.groep === "label" ? "selected" : ""}>Label</option><option value="lid" ${u.groep === "lid" ? "selected" : ""}>Gezinslid</option></select></label>
      <button type="button" id="urPrint" class="btn">${ic("printer")}Afdrukken</button></div>
    <div class="uren-totaal"><span>Totaal</span><b>${urenTot(som)}</b>${som.bedrag ? `<b class="ur-euro">${euroTxt(som.bedrag)}</b>` : ""}</div>
    ${groepen.length ? groepen.map(x => `<details class="uren-groep" open style="--lc:${esc(x.kleur)}"><summary><span class="lb-bol" style="background:${esc(x.kleur)}">${state.uren.groep === "lid" ? ic("user") : ic("tag")}</span><b class="grow">${esc(x.naam)}</b><span class="ur-sub">${urenTot(x)}${x.bedrag ? ` · ${euroTxt(x.bedrag)}` : ""}</span></summary>${x.regels.map(regel).join("")}</details>`).join("")
      : `<p class="empty">${ic("tag", "empty-ic")}Geen afspraken met ${kies.size ? "dit label" : "een label"} in deze periode${u.lid !== "alle" ? ` voor ${esc(lid(u.lid)?.naam || "")}` : ""}.<br><small>Plak een label op een afspraak via het label-veld onderaan de afspraak.</small></p>`}
  </div>`;
}
$("#view").addEventListener("click", e => {
  if (state.view !== "uren") return;
  const nav = e.target.closest("[data-urnav]");
  if (nav) { const d = +nav.dataset.urnav, c = state.cursor, p = state.uren.periode;
    state.cursor = p === "week" ? addDays(c, 7 * d) : p === "jaar" ? new Date(c.getFullYear() + d, c.getMonth(), 1) : new Date(c.getFullYear(), c.getMonth() + d, 1); return render(); }
  const per = e.target.closest("[data-urper]");
  if (per) { state.uren.periode = per.dataset.urper; rememberUi(); return render(); }
  const lb = e.target.closest("[data-urlb]");
  if (lb) { const id = lb.dataset.urlb, s = new Set(state.uren.labels);
    if (!id) s.clear(); else s.has(id) ? s.delete(id) : s.add(id);
    state.uren.labels = [...s]; rememberUi(); return render(true); }
  if (e.target.closest("#urPrint")) afdrukken("uren", false);
});
$("#view").addEventListener("change", e => {
  if (state.view !== "uren") return;
  if (e.target.id === "urLid") { state.uren.lid = e.target.value; rememberUi(); render(true); }
  if (e.target.id === "urGroep") { state.uren.groep = e.target.value; rememberUi(); render(true); }
});
function pvUren() {
  const per = urenPeriode(), groepen = urenGroepen(), som = urenSom(groepen), u = state.uren;
  const kies = u.labels.map(labelById).filter(Boolean).map(l => l.naam);
  const sub = [per.sub, kies.length ? "labels: " + kies.join(", ") : "alle labels", u.lid !== "alle" ? "voor " + (lid(u.lid)?.naam || "") : ""].filter(Boolean).join(" · ");
  const rij = r => `<tr><td>${esc(fmt(parse(r.dk), { weekday: "short", day: "numeric", month: "short" }))}</td><td>${esc(r.tijd)}</td><td>${esc(r.ev.titel)}${u.groep === "lid" ? ` <span class="pvu-lb">${esc(r.l.naam)}</span>` : ""}</td><td>${esc(whoOf(r.ev))}</td><td class="r">${r.dag ? "1 dag" : urenTxt(r.min)}</td>${som.bedrag ? `<td class="r">${r.min && tariefVan(r.l) ? euroTxt(r.min / 60 * tariefVan(r.l)) : ""}</td>` : ""}</tr>`;
  const kol = som.bedrag ? 6 : 5;
  return pvKop(`Uren ${per.titel}`, sub) + `<table class="pvu"><thead><tr><th>Datum</th><th>Tijd</th><th>Wat</th><th>Wie</th><th class="r">Uren</th>${som.bedrag ? `<th class="r">Bedrag</th>` : ""}</tr></thead>` +
    groepen.map(x => `<tbody><tr class="pvu-groep"><td colspan="${kol - (som.bedrag ? 2 : 1)}"><span class="pv-dot" style="background:${esc(x.kleur)}"></span>${esc(x.naam)}</td><td class="r">${urenTot(x)}</td>${som.bedrag ? `<td class="r">${x.bedrag ? euroTxt(x.bedrag) : ""}</td>` : ""}</tr>${x.regels.map(rij).join("")}</tbody>`).join("") +
    `<tfoot><tr><td colspan="${kol - (som.bedrag ? 2 : 1)}">Totaal</td><td class="r">${urenTot(som)}</td>${som.bedrag ? `<td class="r">${euroTxt(som.bedrag)}</td>` : ""}</tr></tfoot></table>` +
    (groepen.length ? "" : `<p>Geen afspraken met een label in deze periode.</p>`) + pvVoet();
}

// ------------------------------------------------------------ Mijn apps (andere projecten)
// Functies (geen const), zodat render() ze al bij de eerste weergave kan gebruiken.
function standaardApps() { return [

  { afk: "UR", naam: "Urenregistratie", url: "", iedereen: false },
  { afk: "RC", naam: "Remote Control", url: "", iedereen: false },
  { afk: "FM", naam: "Fold Manager", url: "intent://open#Intent;scheme=foldmanager;package=com.meerservices.foldmanager;end", iedereen: false },
  { afk: "FR", naam: "Fuel Run", url: "https://meerservices.github.io/fuel-run/", iedereen: false },
  { afk: "DM", naam: "Dagelijkse mailsamenvatting", url: "https://github.com/MeerServices/F8M/blob/briefing/briefing/mail.txt", iedereen: false },
  { afk: "BB", naam: "Bonnenbak", url: "https://meerservices.github.io/BB/", iedereen: false },
  { afk: "VV", naam: "Video Viewer", url: "", iedereen: false }
]; }
const APP_KLEUREN = ["#2f6fde", "#0f9d74", "#e0752b", "#9b4dca", "#d23f6c", "#2a9bb5", "#7a8a1f", "#b5532a"];
function alleApps() { return Array.isArray(state.algemeen?.apps) ? state.algemeen.apps : standaardApps(); }
function mijnApps() { return alleApps().filter(a => isSuper() || a.iedereen); }
const isAndroid = /Android/i.test(navigator.userAgent);
/** Alleen veilige links: https of een Android-intent. */
const appUrlOk = u => /^https:\/\/[^\s]+$/i.test(u) || /^intent:\/\/[^\s]+#Intent;[^\s]*end$/i.test(u);
function appTegel(a, i) {
  const kleur = APP_KLEUREN[i % APP_KLEUREN.length];
  const intent = /^intent:/i.test(a.url || "");
  const badge = `<span class="app-badge" style="background:${kleur}">${esc(a.afk || "?")}</span><span class="app-naam">${esc(a.naam || "")}</span>`;
  if (!a.url || !appUrlOk(a.url)) return `<button type="button" class="app-tegel uit" data-appleeg="${i}">${badge}<span class="app-sub">${isSuper() ? "Nog geen link · tik om in te stellen" : "Nog geen link"}</span></button>`;
  if (intent && !isAndroid) return `<button type="button" class="app-tegel uit" data-appalleen="${i}">${badge}<span class="app-sub">Alleen op Android</span></button>`;
  return `<a class="app-tegel" href="${esc(a.url)}" ${intent ? "" : 'target="_blank" rel="noopener"'} data-appgo="${i}">${badge}<span class="app-sub">${intent ? "App op deze telefoon" : esc(a.url.replace(/^https:\/\//i, "").split("/")[0])}</span></a>`;
}
function renderAppsBtn() { $("#appsBtn").classList.toggle("hidden", !mijnApps().length); }
$("#appsBtn").onclick = () => {
  const lijst = alleApps();
  $("#appsGrid").innerHTML = lijst.map((a, i) => (isSuper() || a.iedereen) ? appTegel(a, i) : "").join("") || `<p class="muted">Er staan nog geen apps klaar.</p>`;
  $("#appsVoet").textContent = isSuper() ? "Apps toevoegen of wijzigen doe je bij Instellingen, Mijn apps." : "";
  $("#appsDlg").showModal();
};
$("#appsGrid").addEventListener("click", e => {
  const leeg = e.target.closest("[data-appleeg]");
  if (leeg) { if (isSuper()) { $("#appsDlg").close(); openApp(+leeg.dataset.appleeg); } return; }
  if (e.target.closest("[data-appalleen]")) return notify("Deze app staat op de Android-telefoon. Open de Gezinsagenda daar om hem te starten.");
  const go = e.target.closest("[data-appgo]");
  if (go) setTimeout(() => $("#appsDlg").open && $("#appsDlg").close(), 300);
});
function renderAppsLijst() {
  const eigen = Array.isArray(state.algemeen?.apps);
  $("#appUpBtn").classList.toggle("hidden", !eigen);
  $("#appsList").innerHTML = alleApps().map((a, i) => `<li><button type="button" data-appedit="${i}"><span class="app-badge klein" style="background:${APP_KLEUREN[i % APP_KLEUREN.length]}">${esc(a.afk)}</span><span class="grow"><b>${esc(a.naam)}</b><br><span class="muted small">${a.url ? esc(/^intent:/i.test(a.url) ? "App op Android" : a.url.replace(/^https:\/\//i, "")) : "nog geen link"}${a.iedereen ? " · voor iedereen" : ""}</span></span>${ic("pen", "mini-ic")}</button></li>`).join("");
}
let appIdx = -1;
function openApp(i) {
  appIdx = i;
  const a = i >= 0 ? alleApps()[i] : { afk: "", naam: "", url: "", iedereen: false };
  $("#appTitle").textContent = i >= 0 ? "App wijzigen" : "App toevoegen";
  $("#appAfk").value = a.afk || ""; $("#appNaam").value = a.naam || ""; $("#appUrl").value = a.url || ""; $("#appIedereen").checked = !!a.iedereen;
  $("#appDel").classList.toggle("hidden", i < 0);
  $("#appDlg").showModal();
}
$("#appsList").addEventListener("click", e => { const b = e.target.closest("[data-appedit]"); if (b) openApp(+b.dataset.appedit); });
$("#appAddBtn").onclick = () => openApp(-1);
async function bewaarApps(lijst) {
  try { await store.saveAlgemeen({ apps: lijst }); }
  catch (err) { notify("Opslaan mislukt: " + (err.code || err.message)); }
}
$("#appForm").addEventListener("submit", async e => {
  e.preventDefault();
  const url = $("#appUrl").value.trim();
  if (url && !appUrlOk(url)) return notify("Deze link werkt niet. Gebruik een adres dat begint met https://, of een intent-link voor een Android-app.");
  const a = { afk: $("#appAfk").value.trim().toUpperCase(), naam: $("#appNaam").value.trim(), url, iedereen: $("#appIedereen").checked };
  if (!a.afk || !a.naam) return notify("Vul een afkorting en een naam in.");
  const lijst = alleApps().map(x => ({ ...x }));
  if (appIdx >= 0) lijst[appIdx] = a; else lijst.push(a);
  $("#appDlg").close();
  await bewaarApps(lijst);
});
$("#appDel").onclick = async () => {
  const a = alleApps()[appIdx]; if (!a) return;
  if (!await ask(`${a.naam} weghalen uit Mijn apps?`)) return;
  $("#appDlg").close();
  await bewaarApps(alleApps().filter((_, i) => i !== appIdx));
};
$("#appUpBtn").onclick = async () => {
  if (!await ask("De standaardlijst terugzetten (UR, RC, FM, FR, DM, BB en VV)? Je eigen wijzigingen aan de lijst vervallen.", { ok: "Terugzetten" })) return;
  await bewaarApps(standaardApps());
};

$("#printBtn").onclick = () => {
  const s = startOfWeek(state.cursor);
  $("#printWat").textContent = `Week ${isoWeek(s)} · ${fmt(state.cursor, { month: "long", year: "numeric" })}`;
  $("#printDlg").showModal();
};
$("#printDlg").addEventListener("click", e => {
  const b = e.target.closest("[data-print]"); if (!b) return;
  const [soort, stand] = b.dataset.print.split(":");
  $("#printDlg").close();
  afdrukken(soort, stand === "liggend");
});
