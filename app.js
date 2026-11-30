import * as store from "./store.js";
import { key, parse, addDays, dim, sameDay, startOfWeek, toMin, pad, expand, ageOn } from "./dates.js";

// ------------------------------------------------------------ hulpjes
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (d, o) => d.toLocaleDateString("nl-NL", o);
const KLEUREN = ["#2f6fb5", "#c2416b", "#2e9e5b", "#e07b00", "#7b4fc9", "#0f9aa8", "#b5462f", "#6b8e23", "#d4a017", "#5f6b7a"];
const GEZIN_KLEUR = "#5f6b7a";
const BDAY_KLEUR = "#d6336c";
const HOUR = 56;

function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
}

// ------------------------------------------------------------ status
const saved = (() => { try { return JSON.parse(localStorage.getItem("ga-ui")) || {}; } catch { return {}; } })();
const state = {
  view: saved.view || "maand",
  tab: saved.tab || "alle",
  cursor: new Date(),
  leden: [],
  afspraken: []
};
const rememberUi = () => { try { localStorage.setItem("ga-ui", JSON.stringify({ view: state.view, tab: state.tab })); } catch { } };

const lid = id => state.leden.find(m => m.id === id);
const sortedLeden = () => [...state.leden].sort((a, b) => (a.volgorde ?? 99) - (b.volgorde ?? 99) || a.naam.localeCompare(b.naam));

/** Afspraken incl. automatische verjaardagen van gezinsleden, gefilterd op tabblad. */
function visibleEvents() {
  const virt = state.leden.filter(m => m.geboortedatum).map(m => ({
    id: "lid-" + m.id, lidId: m.id, virtual: true, type: "verjaardag", titel: m.naam,
    datum: m.geboortedatum, herhaling: "jaarlijks", heleDag: true, leden: [m.id]
  }));
  const all = [...state.afspraken, ...virt];
  if (state.tab === "alle") return all;
  return all.filter(e => !e.leden?.length || e.leden.includes(state.tab));
}

const colorOf = ev => ev.type === "verjaardag" ? BDAY_KLEUR : (lid(ev.leden?.[0])?.kleur || GEZIN_KLEUR);
const whoOf = ev => {
  const n = (ev.leden || []).map(id => lid(id)?.naam).filter(Boolean);
  return n.length ? n.join(", ") : "Hele gezin";
};
const labelOf = (o) => {
  const { ev, start } = o;
  if (ev.type === "verjaardag") {
    const a = ageOn(ev, start);
    return `🎂 ${ev.titel}${a !== null && a >= 0 ? ` (${a})` : ""}`;
  }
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
  return `<button class="item ${ev.type === "verjaardag" ? "bday" : ""}" style="--c:${colorOf(ev)}" data-ev="${esc(ev.id)}" data-occ="${key(o.start)}">
    <span class="time">${esc(timeOf(o))}${!ev.heleDag && ev.eind && ev.type !== "verjaardag" && !(o.multi && !o.first) ? `<br>${esc(ev.eind)}` : ""}</span>
    <span class="body"><span class="t">${esc(labelOf(o))}</span>
    <span class="who">${esc(whoOf(ev))}${ev.notitie ? " · " + esc(ev.notitie) : ""}${ev.herhaling && ev.herhaling !== "geen" && ev.type !== "verjaardag" ? " · 🔁" : ""}</span></span>
  </button>`;
}

// ------------------------------------------------------------ tabbladen
function renderTabs() {
  const tabs = [{ id: "alle", naam: "Iedereen", kleur: "var(--accent)" }, ...sortedLeden()];
  if (state.tab !== "alle" && !lid(state.tab)) state.tab = "alle";
  $("#memberTabs").innerHTML = tabs.map(t => `
    <button class="tab ${state.tab === t.id ? "on" : ""}" style="--tabc:${t.kleur}" data-tab="${esc(t.id)}" role="tab">
      ${t.id !== "alle" ? `<span class="dot" style="background:${t.kleur}"></span>` : ""}${esc(t.naam)}
    </button>`).join("") + `<button class="tab add" data-tab="+">+ Lid</button>`;
}

$("#memberTabs").addEventListener("click", e => {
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
  renderTabs();
  document.querySelectorAll(".viewbar button").forEach(b => b.classList.toggle("on", b.dataset.view === state.view));
  const y = $("#view").scrollTop;
  ({ dag: renderDay, week: renderWeek, maand: renderMonth, jaar: renderYear })[state.view]();
  if (keep) $("#view").scrollTop = y;
}

function renderDay() {
  const d = state.cursor;
  $("#periodTitle").textContent = fmt(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const list = expand(visibleEvents(), d, d).get(key(d)) || [];
  const allDay = list.filter(o => o.ev.type === "verjaardag" || o.ev.heleDag || o.multi);
  const timed = list.filter(o => !allDay.includes(o));

  let h0 = 7, h1 = 22;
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

  let html = allDay.length ? `<div class="allday">${allDay.map(itemHtml).join("")}</div>` : "";
  html += `<div class="timeline" style="height:${(h1 - h0) * HOUR}px">`;
  for (let h = h0; h < h1; h++) html += `<div class="hour"><span>${pad(h)}:00</span></div>`;
  for (const b of blocks) {
    const top = (b.s - h0 * 60) / 60 * HOUR;
    const height = Math.max(26, (b.e - b.s) / 60 * HOUR - 2);
    const w = 100 / b.cols;
    html += `<button class="block" data-ev="${esc(b.o.ev.id)}" data-occ="${key(b.o.start)}"
      style="--c:${colorOf(b.o.ev)};top:${top}px;height:${height}px;left:calc(${b.col * w}% + 3px);width:calc(${w}% - 6px)">
      <b>${esc(b.o.ev.titel)}</b>${esc(b.o.ev.start)}–${esc(b.o.ev.eind || "")} · ${esc(whoOf(b.o.ev))}</button>`;
  }
  const now = new Date();
  if (sameDay(now, d)) {
    const m = now.getHours() * 60 + now.getMinutes();
    if (m >= h0 * 60 && m <= h1 * 60) html += `<div class="nowline" style="top:${(m - h0 * 60) / 60 * HOUR}px"></div>`;
  }
  html += `</div>`;
  if (!list.length) html = `<p class="empty">Niets gepland 🎉</p>` + html;
  $("#view").innerHTML = html;
  // scroll naar 'nu' of eerste afspraak
  if (keepScroll) return;
  const first = $("#view .block, #view .nowline");
  $("#view").scrollTop = first ? Math.max(0, first.offsetTop - 120) : 0;
}

function renderWeek() {
  const s = startOfWeek(state.cursor), e = addDays(s, 6);
  const sameMonth = s.getMonth() === e.getMonth();
  $("#periodTitle").textContent = `Week ${isoWeek(s)} · ${s.getDate()}${sameMonth ? "" : " " + fmt(s, { month: "short" })} – ${fmt(e, { day: "numeric", month: "short" })}`;
  const map = expand(visibleEvents(), s, e);
  const today = new Date();
  let html = `<div class="week">`;
  for (let i = 0; i < 7; i++) {
    const d = addDays(s, i), list = map.get(key(d)) || [];
    html += `<section class="wday ${sameDay(d, today) ? "today" : ""}">
      <h3 data-day="${key(d)}"><span>${fmt(d, { weekday: "long", day: "numeric", month: "short" })}</span><span class="muted">›</span></h3>
      ${list.length ? list.map(itemHtml).join("") : `<div class="none">—</div>`}
    </section>`;
  }
  $("#view").innerHTML = html + `</div>`;
  if (!keepScroll) $("#view").scrollTop = 0;
}

function renderMonth() {
  const c = state.cursor, y = c.getFullYear(), m = c.getMonth();
  $("#periodTitle").textContent = fmt(c, { month: "long", year: "numeric" });
  const first = new Date(y, m, 1);
  const gridStart = startOfWeek(first);
  const weeks = Math.ceil((((first.getDay() + 6) % 7) + dim(y, m)) / 7);
  const gridEnd = addDays(gridStart, weeks * 7 - 1);
  const map = expand(visibleEvents(), gridStart, gridEnd);
  const today = new Date();
  const max = window.innerWidth >= 700 ? 4 : 3;
  let html = `<div class="month">` + ["ma", "di", "wo", "do", "vr", "za", "zo"].map(d => `<div class="dow">${d}</div>`).join("");
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(gridStart, i), list = map.get(key(d)) || [];
    html += `<button class="mcell ${d.getMonth() !== m ? "other" : ""} ${sameDay(d, today) ? "today" : ""}" data-day="${key(d)}">
      <span class="n">${d.getDate()}</span>
      ${list.slice(0, max).map(o => `<span class="bar" style="--c:${colorOf(o.ev)}">${esc(o.ev.type === "verjaardag" ? labelOf(o) : (o.ev.heleDag || o.multi || max < 4 ? "" : (o.ev.start || "") + " ") + o.ev.titel)}</span>`).join("")}
      ${list.length > max ? `<span class="more">+${list.length - max} meer</span>` : ""}
    </button>`;
  }
  $("#view").innerHTML = html + `</div>`;
  if (!keepScroll) $("#view").scrollTop = 0;
}

function renderYear() {
  const y = state.cursor.getFullYear();
  $("#periodTitle").textContent = String(y);
  const from = new Date(y, 0, 1), to = new Date(y, 11, 31);
  const map = expand(visibleEvents(), from, to);
  const today = new Date();
  let html = `<div class="year">`;
  for (let m = 0; m < 12; m++) {
    const first = new Date(y, m, 1), off = (first.getDay() + 6) % 7;
    let cells = "";
    for (let i = 0; i < off; i++) cells += `<span></span>`;
    for (let d = 1; d <= dim(y, m); d++) {
      const dt = new Date(y, m, d), list = map.get(key(dt)) || [];
      const bd = list.some(o => o.ev.type === "verjaardag");
      const cls = [bd ? "bd" : list.length ? "has" : "", sameDay(dt, today) ? "td" : ""].join(" ");
      cells += `<span class="${cls}">${d}</span>`;
    }
    html += `<button class="mini" data-month="${m}"><h4>${fmt(first, { month: "long" })}</h4><div class="g">${cells}</div></button>`;
  }
  html += `</div>`;

  // verjaardagenlijst van dit jaar
  const bdays = [];
  for (const [k, list] of map) for (const o of list) if (o.ev.type === "verjaardag" && o.first) bdays.push({ k, o });
  bdays.sort((a, b) => a.k.localeCompare(b.k));
  if (bdays.length) {
    html += `<div class="bdlist"><h3>🎂 Verjaardagen in ${y}</h3>` +
      bdays.map(({ k, o }) => itemHtml({ ...o, start: parse(k) }).replace(`<span class="time">hele dag`, `<span class="time">${fmt(parse(k), { day: "numeric", month: "short" })}`)).join("") +
      `</div>`;
  }
  $("#view").innerHTML = html;
  if (!keepScroll) $("#view").scrollTop = 0;
}

// ------------------------------------------------------------ navigatie
function move(dir) {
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
$("#view").addEventListener("touchstart", e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
$("#view").addEventListener("touchend", e => {
  const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
  if (Math.abs(dx) > 70 && Math.abs(dy) < 50) move(dx < 0 ? 1 : -1);
}, { passive: true });

// klikken in de weergave
$("#view").addEventListener("click", e => {
  const ev = e.target.closest("[data-ev]");
  if (ev) {
    const id = ev.dataset.ev;
    if (id.startsWith("lid-")) return openMember(lid(id.slice(4)));
    return openEvent(state.afspraken.find(x => x.id === id));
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
  document.querySelectorAll("#typeSeg button").forEach(b => b.classList.toggle("on", b.dataset.type === t));
  $("#titelLabel").textContent = t === "verjaardag" ? "Naam" : "Titel";
  $("#datumLabel").textContent = t === "verjaardag" ? "Geboortedatum" : "Datum";
};
document.querySelectorAll("#typeSeg button").forEach(b => b.onclick = () => setType(b.dataset.type));
$("#fHeleDag").onchange = () => $("#timeRow").classList.toggle("hidden", $("#fHeleDag").checked);
$("#fHerhaling").onchange = () => $("#totLabel").classList.toggle("hidden", $("#fHerhaling").value === "geen");

function renderChips() {
  $("#fLeden").innerHTML = sortedLeden().map(m =>
    `<button type="button" class="chip ${chosen.has(m.id) ? "on" : ""}" style="--c:${m.kleur}" data-id="${esc(m.id)}">${esc(m.naam)}</button>`
  ).join("") || `<span class="muted">Voeg eerst gezinsleden toe via ⚙︎</span>`;
}
$("#fLeden").onclick = e => {
  const b = e.target.closest("[data-id]"); if (!b) return;
  chosen.has(b.dataset.id) ? chosen.delete(b.dataset.id) : chosen.add(b.dataset.id);
  renderChips();
};

function openEvent(ev, dateKey) {
  editing = ev || null;
  const d = dateKey || key(state.view === "dag" || state.view === "week" ? state.cursor : new Date());
  $("#eventDlgTitle").textContent = ev ? (ev.type === "verjaardag" ? "Verjaardag" : "Afspraak") : "Nieuw";
  setType(ev?.type || "afspraak");
  $("#fTitel").value = ev?.titel || "";
  $("#fDatum").value = ev?.datum || d;
  $("#fEinde").value = ev?.einde || "";
  $("#fJaarOnbekend").checked = !!ev?.jaarOnbekend;
  $("#fHeleDag").checked = !!ev?.heleDag;
  $("#fStart").value = ev?.start || "09:00";
  $("#fEind").value = ev?.eind || "10:00";
  $("#fHerhaling").value = ev?.herhaling && ev.type !== "verjaardag" ? ev.herhaling : "geen";
  $("#fTot").value = ev?.tot || "";
  $("#fNotitie").value = ev?.notitie || "";
  chosen = new Set(ev ? ev.leden || [] : state.tab !== "alle" ? [state.tab] : []);
  renderChips();
  $("#fHeleDag").onchange(); $("#fHerhaling").onchange();
  $("#deleteEventBtn").classList.toggle("hidden", !ev);
  $("#eventDlg").showModal();
  if (!ev) setTimeout(() => $("#fTitel").focus(), 50);
}
$("#addBtn").onclick = () => openEvent(null);

$("#eventForm").onsubmit = async e => {
  e.preventDefault();
  const bday = evType === "verjaardag";
  const ev = {
    id: editing?.id,
    type: evType,
    titel: $("#fTitel").value.trim(),
    datum: $("#fDatum").value,
    leden: [...chosen],
    notitie: $("#fNotitie").value.trim()
  };
  if (bday) {
    Object.assign(ev, { herhaling: "jaarlijks", heleDag: true, jaarOnbekend: $("#fJaarOnbekend").checked });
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
      if (!ev.einde && ev.eind && ev.eind <= ev.start) return alert("De eindtijd moet na de begintijd liggen.");
    }
  }
  if (!ev.titel || !ev.datum) return;
  try { await store.saveEvent(ev); $("#eventDlg").close(); }
  catch (err) { alert("Opslaan mislukt: " + err.message); }
};
$("#deleteEventBtn").onclick = async () => {
  if (!editing) return;
  const msg = editing.herhaling && editing.herhaling !== "geen" && editing.type !== "verjaardag"
    ? `"${editing.titel}" en alle herhalingen verwijderen?` : `"${editing.titel}" verwijderen?`;
  if (!confirm(msg)) return;
  try { await store.deleteEvent(editing.id); $("#eventDlg").close(); }
  catch (err) { alert("Verwijderen mislukt: " + err.message); }
};

// --- gezinslid
let editingMember = null, memberColor = KLEUREN[0];
function renderColors() {
  $("#mKleuren").innerHTML = KLEUREN.map(k => `<button type="button" style="--c:${k}" class="${k === memberColor ? "on" : ""}" data-k="${k}" aria-label="kleur ${k}"></button>`).join("");
}
$("#mKleuren").onclick = e => { const b = e.target.closest("[data-k]"); if (b) { memberColor = b.dataset.k; renderColors(); } };

function openMember(m) {
  editingMember = m || null;
  $("#memberDlgTitle").textContent = m ? m.naam : "Nieuw gezinslid";
  $("#mNaam").value = m?.naam || "";
  $("#mGeboorte").value = m?.geboortedatum || "";
  const used = new Set(state.leden.map(x => x.kleur));
  memberColor = m?.kleur || KLEUREN.find(k => !used.has(k)) || KLEUREN[0];
  renderColors();
  $("#deleteMemberBtn").classList.toggle("hidden", !m);
  if ($("#settingsDlg").open) $("#settingsDlg").close();
  $("#memberDlg").showModal();
}
$("#memberForm").onsubmit = async e => {
  e.preventDefault();
  const m = {
    id: editingMember?.id,
    naam: $("#mNaam").value.trim(),
    geboortedatum: $("#mGeboorte").value || "",
    kleur: memberColor,
    volgorde: editingMember?.volgorde ?? state.leden.length
  };
  if (!m.naam) return;
  try { await store.saveMember(m); $("#memberDlg").close(); }
  catch (err) { alert("Opslaan mislukt: " + err.message); }
};
$("#deleteMemberBtn").onclick = async () => {
  const m = editingMember; if (!m) return;
  if (!confirm(`${m.naam} verwijderen?\nAfspraken die alleen voor ${m.naam} waren, worden ook verwijderd.`)) return;
  try {
    for (const ev of state.afspraken.filter(x => x.leden?.includes(m.id))) {
      const rest = ev.leden.filter(id => id !== m.id);
      if (rest.length) await store.saveEvent({ ...ev, leden: rest });
      else await store.deleteEvent(ev.id);
    }
    await store.deleteMember(m.id);
    if (state.tab === m.id) state.tab = "alle";
    $("#memberDlg").close();
  } catch (err) { alert("Verwijderen mislukt: " + err.message); }
};

// --- instellingen
$("#settingsBtn").onclick = () => {
  $("#memberList").innerHTML = sortedLeden().map(m =>
    `<li><button data-id="${esc(m.id)}"><span class="dot" style="background:${m.kleur}"></span>${esc(m.naam)}
     <span class="spacer"></span><span class="muted">${m.geboortedatum ? "🎂 " + fmt(parse(m.geboortedatum), { day: "numeric", month: "short" }) : ""}</span></button></li>`
  ).join("") || `<li class="muted">Nog geen gezinsleden</li>`;
  $("#settingsDlg").showModal();
};
$("#memberList").onclick = e => { const b = e.target.closest("[data-id]"); if (b) openMember(lid(b.dataset.id)); };
$("#addMemberBtn").onclick = () => openMember(null);
$("#logoutBtn").onclick = async () => { await store.logout(); $("#settingsDlg").close(); };

// ------------------------------------------------------------ inloggen
$("#loginForm").onsubmit = async e => {
  e.preventDefault();
  $("#loginMsg").textContent = "";
  try { await store.login($("#loginEmail").value.trim(), $("#loginPass").value); }
  catch (err) {
    $("#loginMsg").textContent = /invalid|wrong|not-found|credential/.test(err.code || "")
      ? "E-mail of wachtwoord klopt niet." : "Inloggen mislukt: " + (err.code || err.message);
  }
};
$("#forgotBtn").onclick = async () => {
  const email = $("#loginEmail").value.trim();
  if (!email) { $("#loginMsg").textContent = "Vul eerst je e-mailadres in."; return; }
  try { await store.resetPassword(email); $("#loginMsg").textContent = "Herstelmail verstuurd (kijk ook in spam)."; }
  catch (err) { $("#loginMsg").textContent = "Mislukt: " + (err.code || err.message); }
};

// ------------------------------------------------------------ start
store.onData(d => { state.leden = d.leden; state.afspraken = d.afspraken; if (!$("#app").classList.contains("hidden")) render(true); });

const setSync = (s, msg) => {
  $("#syncDot").className = "sync " + (s || "");
  $("#syncDot").title = s === "on" ? "Gesynchroniseerd" : "Offline – wijzigingen worden later verstuurd";
  if (msg) alert(msg);
};

$("#demoBadge").classList.toggle("hidden", !store.isDemo);
store.start(user => {
  $("#login").classList.toggle("hidden", !!user);
  $("#app").classList.toggle("hidden", !user);
  $("#accountInfo").textContent = user ? "Ingelogd als " + user.email : "";
  $("#logoutBtn").classList.toggle("hidden", store.isDemo);
  if (user) render();
}, setSync).catch(err => {
  console.error(err);
  $("#login").classList.remove("hidden");
  $("#loginMsg").textContent = "Kan Firebase niet laden. Controleer firebase-config.js en je internetverbinding.";
});

// elke minuut de 'nu'-lijn bijwerken en om middernacht verversen
setInterval(() => { if (!document.querySelector("dialog[open]")) render(true); }, 60000);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });
