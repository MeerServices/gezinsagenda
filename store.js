// Opslaglaag: Firebase (Firestore + Auth) of lokale demomodus.
import { firebaseConfig, GEZIN_ID, BEHEERDERS } from "./firebase-config.js";

const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
export const isDemo = !firebaseConfig.apiKey || firebaseConfig.apiKey === "VUL-IN";
const APP_URL = () => location.origin + location.pathname;
const LINK_MAIL = "ga-link-email";

let data = { leden: [], afspraken: [], toegang: [], taken: [], boodschappen: [], koppelingen: [], labeltarieven: [] };
let raw = { afspraken: [], prive: [], gedeeld: [] };   // Firestore-ruwe data; afspraken worden samengevoegd met afgeschermde details
let me = "";
const PRIV_FIELDS = ["titel", "notitie"];
/**
 * Zichtbaarheid van een afspraak:
 *  "alles"       – hele gezin ziet alles
 *  "betrokkenen" – de gekozen gezinsleden zien alles, de rest ziet "Bezet"
 *  "bezet"       – alleen de maker ziet alles, de rest ziet "Bezet"
 *  "prive"       – alleen de maker ziet de afspraak; voor de rest bestaat hij niet
 * Afgeschermde details staan in /prive/<id> met een lijst 'lezers'.
 */
function mergePrivate() {
  const eigen = new Map(raw.prive.map(x => [x.id, x]));
  const gedeeld = new Map(raw.gedeeld.map(x => [x.id, x]));
  const details = (e, d, extra) => ({ ...e, titel: d.titel ?? e.titel, notitie: d.notitie ?? "", bijlagen: d.bijlagen || [], locatie: d.locatie || "", ...extra });
  const lijst = raw.afspraken.map(e => {
    if (eigen.has(e.id)) return details(e, eigen.get(e.id), { _eigen: true, lezers: eigen.get(e.id).lezers || [] });
    if (gedeeld.has(e.id)) return details(e, gedeeld.get(e.id), isSuper() ? { _eigen: true, _super: true, lezers: gedeeld.get(e.id).lezers || [] } : { _lezer: true });
    return e;
  });
  // helemaal privé: staat alleen in /prive (de hoofdbeheerder ziet ook die van anderen)
  for (const d of [...raw.prive, ...(isSuper() ? raw.gedeeld.filter(x => !eigen.has(x.id)) : [])]) if (d.alleen) {
    const { alleen, lezers, ...ev } = d;
    lijst.push({ ...ev, zichtbaarheid: "prive", _eigen: true, ...(normEmail(ev.eigenaar) !== me ? { _super: true } : {}) });
  }
  data = { ...data, afspraken: lijst };
}
let listeners = [];
const emit = () => listeners.forEach(fn => fn(data));
export const onData = fn => { listeners.push(fn); fn(data); };

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const normEmail = e => String(e || "").trim().toLowerCase();
/** Hoofdbeheerder (het vaste beheeraccount uit firebase-config.js): ziet en beheert alles, ook privé-afspraken en taken van anderen. */
export const isSuper = () => isDemo || (BEHEERDERS || []).map(normEmail).includes(me);

// ---------------------------------------------------------------- DEMO
const LS = "ga-gezinsagenda-demo";
function demoLoad() {
  try { data = { ...data, ...JSON.parse(localStorage.getItem(LS)) }; } catch { /* leeg */ }
  data.toegang ||= []; data.taken ||= []; data.boodschappen ||= []; data.koppelingen ||= []; data.labeltarieven ||= [];
  if (!data.leden.length) {
    data.leden = [
      { id: uid(), naam: "Papa", kleur: "#2f6fb5", geboortedatum: "" },
      { id: uid(), naam: "Mama", kleur: "#c2416b", geboortedatum: "" }
    ];
    demoSave();
  }
}
function demoSave() { try { localStorage.setItem(LS, JSON.stringify(data)); } catch { /* vol */ } }

// ---------------------------------------------------------------- FIREBASE
let fb = null; // { auth, db, fs, au }

async function fbInit() {
  const [{ initializeApp }, au, fs] = await Promise.all([
    import(FB + "firebase-app.js"),
    import(FB + "firebase-auth.js"),
    import(FB + "firebase-firestore.js")
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = au.getAuth(app);
  auth.languageCode = "nl";
  await au.setPersistence(auth, au.browserLocalPersistence);
  let db;
  try {
    db = fs.initializeFirestore(app, {
      localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() })
    });
  } catch { db = fs.getFirestore(app); }
  fb = { auth, db, fs, au, initializeApp };
}

const col = name => fb.fs.collection(fb.db, "gezinnen", GEZIN_ID, name);
let unsubs = [];
let takenBron = { takenMijn: [], takenAllen: [] };
let bsBron = { bsMijn: [], bsAllen: [] };
let actiefGezet = false;

function fbSubscribe(onStatus) {
  unsubs.forEach(u => u()); unsubs = [];
  const opts = { includeMetadataChanges: true };
  me = normEmail(fb.auth.currentUser?.email);
  const sources = [
    ["leden", col("leden")], ["afspraken", col("afspraken")], ["toegang", col("toegang")],
    // taken: alleen die van mij, waar ik aan gekoppeld ben, of die voor het hele gezin zijn (hoofdbeheerder: alles)
    ...(isSuper() ? [["takenMijn", col("taken")]] : [
      ["takenMijn", fb.fs.query(col("taken"), fb.fs.where("lezers", "array-contains", me))],
      ["takenAllen", fb.fs.query(col("taken"), fb.fs.where("iedereen", "==", true))]]),
    // boodschappen: net als taken van de maker; zichtbaar voor de maker, gekoppelden of het hele gezin (hoofdbeheerder: alles)
    ...(isSuper() ? [["bsMijn", col("boodschappen")]] : [
      ["bsMijn", fb.fs.query(col("boodschappen"), fb.fs.where("lezers", "array-contains", me))],
      ["bsAllen", fb.fs.query(col("boodschappen"), fb.fs.where("iedereen", "==", true))]]),
    // gekoppelde agenda's (iCal-link): de link is geheim, dus alleen de eigenaar (en de hoofdbeheerder)
    ["koppelingen", isSuper() ? col("koppelingen") : fb.fs.query(col("koppelingen"), fb.fs.where("eigenaar", "==", me))],
    // uurtarief van een privélabel: alleen voor de eigenaar van het label en de beheerders (lezers)
    ["labeltarieven", isSuper() ? col("labeltarieven") : fb.fs.query(col("labeltarieven"), fb.fs.where("lezers", "array-contains", me))],
    ["prive", fb.fs.query(col("prive"), fb.fs.where("eigenaar", "==", me))],
    ["gedeeld", isSuper() ? col("prive") : fb.fs.query(col("prive"), fb.fs.where("lezers", "array-contains", me))]
  ];
  unsubs.push(fb.fs.onSnapshot(fb.fs.doc(col("instellingen"), "feestdagen"), snap => {
    data = { ...data, feestdagen: snap.exists() ? snap.data() : null }; emit();
  }, err => console.warn(err)));
  unsubs.push(fb.fs.onSnapshot(fb.fs.doc(col("instellingen"), "algemeen"), snap => {
    data = { ...data, algemeen: snap.exists() ? snap.data() : {} }; emit();
  }, err => console.warn(err)));
  for (const [name, ref] of sources) {
    unsubs.push(fb.fs.onSnapshot(ref, opts, snap => {
      const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (name in raw) { raw[name] = docs; mergePrivate(); }
      else if (name.startsWith("bs")) { bsBron[name] = docs; data = { ...data, boodschappen: [...new Map([...bsBron.bsMijn, ...bsBron.bsAllen].map(t => [t.id, t])).values()] }; }
      else if (name.startsWith("taken")) { takenBron[name] = docs; data = { ...data, taken: [...new Map([...takenBron.takenMijn, ...takenBron.takenAllen].map(t => [t.id, t])).values()] }; }
      else data = { ...data, [name]: docs };
      if (name === "toegang" && !actiefGezet && me && docs.some(d => d.id === me)) {
        actiefGezet = true;
        fb.fs.updateDoc(fb.fs.doc(col("toegang"), me), { actief: fb.fs.serverTimestamp() }).catch(() => { });
      }
      onStatus?.(snap.metadata.fromCache ? "off" : "on");
      emit();
    }, err => {
      console.error(err);
      onStatus?.("off", err.code === "permission-denied"
        ? "Je hebt (nog) geen toegang tot deze gezinsagenda. Vraag een gezinslid om je uit te nodigen." : err.message);
    }));
  }
  // laat zien dat een uitgenodigde persoon de uitnodiging heeft geaccepteerd
  // 'actief' alleen bijwerken als er voor dit adres een uitnodiging bestaat (zie toegang-listener)
  actiefGezet = false;
}

// ---------------------------------------------------------------- LOGBOEK
// Elke wijziging komt in /logboek (alleen-toevoegen). Alleen de superbeheerder kan het lezen.
const SOORT = { afspraken: "afspraak", leden: "gezinslid", taken: "taak", boodschappen: "boodschap", toegang: "account", instellingen: "instelling", inloggen: "inloggen" };
const VELD = {
  titel: "titel", naam: "naam", datum: "datum", tot: "t/m", start: "begin", eind: "eind", heleDag: "hele dag", locatie: "locatie",
  notitie: "notitie", herhaling: "herhalen", herhaalTot: "herhalen tot", leden: "voor wie", zichtbaarheid: "wie mag zien",
  bijlagen: "foto's/krabbels", foto: "foto", kleur: "kleur", geboortedatum: "verjaardag", email: "e-mailadres", telefoon: "telefoon",
  klaar: "klaar", aantal: "aantal", merk: "merk", inhoud: "inhoud", barcode: "barcode", rol: "rol", volgorde: "volgorde",
  jaar: "geboortejaar", vanWie: "hoort bij", onbekendJaar: "jaar onbekend"
};
const STIL_VELD = new Set(["gewijzigd", "fotoBron", "id", "eigenaar", "door", "gemaakt", "afgerond", "laatstGedaan", "lezers", "importId", "importNaam", "importDatum", "uid", "type", "_vorig", "_eigen", "_lezer", "actief", "uitgenodigd", "volgorde", "prijsCache", "prijzen"]);
let logStil = 0;
const kort = (v, n = 70) => { const t = String(v ?? ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const naamVanLid = id => data.leden.find(m => m.id === id)?.naam || id;
function waarde(k, v) {
  if (v === undefined || v === null || v === "") return "–";
  if (k === "leden") return Array.isArray(v) && v.length ? v.map(naamVanLid).join(", ") : "hele gezin";
  if (k === "bijlagen") return `${(v || []).length}`;
  if (k === "foto") return v ? "ja" : "–";
  if (typeof v === "boolean") return v ? "ja" : "nee";
  if (typeof v === "object") return kort(JSON.stringify(v));
  return kort(v);
}
/** Wat is er veranderd tussen oud en nieuw? Geeft regels als "begin: 10:00 → 11:00". */
function verschil(oud, nieuw) {
  const uit = [];
  for (const k of new Set([...Object.keys(oud || {}), ...Object.keys(nieuw || {})])) {
    if (STIL_VELD.has(k) || k.startsWith("_")) continue;
    const a = oud?.[k], b = nieuw?.[k];
    if (JSON.stringify(a ?? "") === JSON.stringify(b ?? "")) continue;
    if (k === "fotoBron") continue;
    if (k === "foto") { uit.push(b ? (a ? "foto vervangen" : "foto toegevoegd") : "foto verwijderd"); continue; }
    uit.push(`${VELD[k] || k}: ${waarde(k, a)} → ${waarde(k, b)}`);
  }
  return uit;
}
/** Velden van iets nieuws, als "naam: Oma". */
function velden(o, overslaan = []) {
  const uit = [];
  for (const [k, v] of Object.entries(o || {})) {
    if (STIL_VELD.has(k) || k.startsWith("_") || overslaan.includes(k)) continue;
    if (v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && !v.length && k !== "leden")) continue;
    if (k === "klaar" || k === "aantal" && v === 1) continue;
    uit.push(k === "foto" ? "met foto" : `${VELD[k] || k}: ${waarde(k, v)}`);
  }
  return uit;
}
const datumTxt = d => { try { const [y, m, dd] = String(d).split("-").map(Number); const x = new Date(y, m - 1, dd); return x.toLocaleDateString("nl-NL", { weekday: "short", day: "numeric", month: "short", ...(y !== new Date().getFullYear() ? { year: "numeric" } : {}) }); } catch { return d; } };
const toestel = () => {
  const u = navigator.userAgent;
  const os = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Mac/.test(u) ? "Mac" : "Overig";
  const br = /SamsungBrowser/.test(u) ? "Samsung Internet" : /Edg\//.test(u) ? "Edge" : /CriOS|Chrome/.test(u) ? "Chrome" : /Safari/.test(u) ? "Safari" : /Firefox/.test(u) ? "Firefox" : "";
  const app = matchMedia("(display-mode: standalone)").matches || navigator.standalone ? "app" : "browser";
  return [os, br, app].filter(Boolean).join(" · ");
};
/** Schrijft een regel in het logboek. Faalt stil: het logboek mag nooit het werk tegenhouden. */
export function log(actie, soort, titel, details = []) {
  if (logStil && !/import/.test(actie)) return;
  const entry = { ms: Date.now(), wie: me || normEmail(fb?.auth?.currentUser?.email), actie, soort, titel: kort(titel, 120), details: details.slice(0, 30).map(d => kort(d, 160)), toestel: toestel() };
  if (!entry.wie) return;
  if (isDemo) {
    data.logboek = [{ id: uid(), ...entry }, ...(data.logboek || [])].slice(0, 1000);
    demoSave(); return;
  }
  try { fb.fs.addDoc(col("logboek"), { ...entry, tijd: fb.fs.serverTimestamp() }).catch(e => console.warn("logboek", e.code || e)); }
  catch (e) { console.warn("logboek", e); }
}
/** Voert fn uit zonder losse logregels (bijv. bij importeren) en schrijft daarna één samenvatting. */
export async function stil(fn) { logStil++; try { return await fn(); } finally { logStil--; } }
/** Logboek lezen (alleen superbeheerder). Nieuwste eerst; geef 'na' (ms) mee om verder te bladeren. */
export async function loadLog({ na = 0, aantal = 200 } = {}) {
  if (isDemo) return (data.logboek || []).filter(x => !na || x.ms < na).slice(0, aantal);
  const q = [fb.fs.orderBy("ms", "desc")];
  if (na) q.push(fb.fs.where("ms", "<", na));
  q.push(fb.fs.limit(aantal));
  const snap = await fb.fs.getDocs(fb.fs.query(col("logboek"), ...q));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
/** Logregels ouder dan een datum (ms) verwijderen (alleen superbeheerder). */
export async function clearLog(voor) {
  if (isDemo) { data.logboek = (data.logboek || []).filter(x => x.ms >= voor); demoSave(); return; }
  let n = 0;
  for (;;) {
    const snap = await fb.fs.getDocs(fb.fs.query(col("logboek"), fb.fs.where("ms", "<", voor), fb.fs.limit(200)));
    if (snap.empty) return n;
    await Promise.all(snap.docs.map(d => fb.fs.deleteDoc(d.ref)));
    n += snap.size;
  }
}
const titelVan = (name, o) => o?.titel || o?.naam || o?.email || o?.id || "";
const afgeschermd = e => e && e.zichtbaarheid && e.zichtbaarheid !== "alles";
/** Logtekst voor een afspraak: bij afgeschermde afspraken van iemand anders geen inhoud. */
function evTitel(e) {
  const wanneer = [e.datum && datumTxt(e.datum), e.heleDag ? "hele dag" : [e.start, e.eind].filter(Boolean).join("–")].filter(Boolean).join(" ");
  const soort = e.type === "verjaardag" ? "verjaardag " : e.type === "vakantie" ? "vakantie " : "";
  const t = e.titel || "(zonder titel)";
  return `${soort}${t}${wanneer ? " · " + wanneer : ""}${afgeschermd(e) ? ` · ${{ betrokkenen: "alleen betrokkenen", bezet: "alleen bezet", prive: "privé" }[e.zichtbaarheid] || e.zichtbaarheid}` : ""}`;
}

// ---------------------------------------------------------------- PUBLIEKE API
/** Is deze pagina geopend via een inlog-/uitnodigingslink? */
export const isLinkVisit = () => !isDemo && !!fb && fb.au.isSignInWithEmailLink(fb.auth, location.href);
/** E-mailadres dat op dit toestel de link aanvroeg (dan hoeft het niet opnieuw ingetypt). */
export const storedLinkEmail = () => { try { return localStorage.getItem(LINK_MAIL) || ""; } catch { return ""; } };

/** Start; roept onAuth(user|null, {viaLink}) aan. In demomodus direct een nep-gebruiker. */
export async function start(onAuth, onStatus) {
  if (isDemo) { demoLoad(); me = "demo@demo"; emit(); onAuth({ email: "demo@demo" }, {}); return; }
  await fbInit();
  let viaLink = false;
  if (isLinkVisit() && storedLinkEmail()) {
    try { await completeLink(storedLinkEmail()); viaLink = true; } catch (e) { console.warn(e); }
  }
  fb.au.onAuthStateChanged(fb.auth, user => {
    if (user) fbSubscribe(onStatus);
    else { unsubs.forEach(u => u()); unsubs = []; raw = { afspraken: [], prive: [], gedeeld: [] }; data = { leden: [], afspraken: [], toegang: [], taken: [], boodschappen: [], koppelingen: [], labeltarieven: [] }; emit(); }
    onAuth(user, { viaLink });
    viaLink = false;
  });
}

export async function login(email, pass) {
  const r = await fb.au.signInWithEmailAndPassword(fb.auth, normEmail(email), pass);
  me = normEmail(r.user?.email); log("ingelogd", "inloggen", "met e-mail en wachtwoord");
  return r;
}
/** Inloggen met een Google-account (pop-up; als die geblokkeerd wordt: doorsturen). */
export async function loginGoogle() {
  const p = new fb.au.GoogleAuthProvider();
  p.setCustomParameters({ prompt: "select_account" });
  try { const r = await fb.au.signInWithPopup(fb.auth, p); me = normEmail(r.user?.email); log("ingelogd", "inloggen", "met Google"); return r; }
  catch (e) {
    if (/popup-blocked|operation-not-supported|popup-closed-by-browser/.test(e.code || "")) return fb.au.signInWithRedirect(fb.auth, p);
    throw e;
  }
}
export async function resetPassword(email) {
  return fb.au.sendPasswordResetEmail(fb.auth, normEmail(email));
}
export async function logout() {
  if (isDemo) return;
  log("uitgelogd", "inloggen", "");
  return fb.au.signOut(fb.auth);
}

/** Stuurt een inloglink naar dit adres (inloggen zonder wachtwoord). */
export async function sendLoginLink(email) {
  email = normEmail(email);
  try { localStorage.setItem(LINK_MAIL, email); } catch { }
  return fb.au.sendSignInLinkToEmail(fb.auth, email, { url: APP_URL(), handleCodeInApp: true });
}
/** Rondt het inloggen via een link af. */
export async function completeLink(email) {
  const r = await fb.au.signInWithEmailLink(fb.auth, normEmail(email), location.href);
  me = normEmail(r.user?.email); log("ingelogd", "inloggen", "met inloglink");
  try { localStorage.removeItem(LINK_MAIL); } catch { }
  history.replaceState(null, "", APP_URL());
}
/** Wachtwoord instellen/wijzigen voor de ingelogde gebruiker. */
export async function setPassword(pw, current) {
  if (isDemo) return;
  const u = fb.auth.currentUser;
  if (current) {
    const cred = fb.au.EmailAuthProvider.credential(u.email, current);
    await fb.au.reauthenticateWithCredential(u, cred);
  }
  await fb.au.updatePassword(u, pw);
  log("wachtwoord gewijzigd", "account", "eigen wachtwoord");
}
/** Stuurt een link waarmee je opnieuw bevestigt wie je bent; daarna opent het wachtwoordvenster. */
export async function sendConfirmLink() {
  const email = fb.auth.currentUser?.email;
  try { localStorage.setItem(LINK_MAIL, normEmail(email)); localStorage.setItem("ga-pw-na-link", "1"); } catch { }
  return fb.au.sendSignInLinkToEmail(fb.auth, email, { url: APP_URL(), handleCodeInApp: true });
}

/** Geeft een gezinslid toegang en mailt een uitnodigingslink. */
export async function invite(email, info, { mail = true } = {}) {
  email = normEmail(email);
  if (isDemo) {
    data = { ...data, toegang: [...data.toegang.filter(t => t.id !== email), { id: email, email, ...info, uitgenodigd: new Date().toISOString() }] };
    demoSave(); emit(); return;
  }
  await fb.fs.setDoc(fb.fs.doc(col("toegang"), email), {
    ...info, email, uitgenodigd: fb.fs.serverTimestamp(), door: fb.auth.currentUser?.email || ""
  }, { merge: true });
  log("uitgenodigd", "account", email, [`rol: ${info?.rol || "lid"}`]);
  if (mail) await fb.au.sendSignInLinkToEmail(fb.auth, email, { url: APP_URL(), handleCodeInApp: true });
}
/**
 * Beheerder maakt zelf een account aan (e-mail + wachtwoord) en geeft toegang met een rol.
 * Gebeurt via een tweede, losse Firebase-app, zodat de beheerder zelf ingelogd blijft.
 * Bestaat het account al (bijv. een Google-account), dan wordt alleen de toegang gezet.
 */
export async function createAccount(email, password, info) {
  email = normEmail(email);
  let nieuw = true;
  if (!isDemo) {
    const app2 = fb.initializeApp(firebaseConfig, "maker-" + Date.now());
    const auth2 = fb.au.getAuth(app2);
    try {
      await fb.au.createUserWithEmailAndPassword(auth2, email, password);
      await fb.au.signOut(auth2);
    } catch (e) {
      if (e.code === "auth/email-already-in-use") nieuw = false;
      else throw e;
    }
  }
  await setAccess(email, { ...info, account: true }, { stil: true });
  log(nieuw ? "account aangemaakt" : "toegang gegeven", "account", email, [`rol: ${info?.rol || "lid"}`, ...(info?.naam ? [`gezinslid: ${info.naam}`] : []), ...(nieuw ? [] : ["account bestond al"])]);
  return nieuw;
}
// ---------------------------------------------------------------- beheer van accounts (wachtwoord, verwijderen)
// Firebase laat dit in de app normaal niet toe. Met een Google-toestemming van de beheerder
// (de eigenaar van het Firebase-project) roept de app de beheer-API van Firebase Authentication aan.
let beheerToken = null, beheerTokenTot = 0;
async function getBeheerToken() {
  if (beheerToken && Date.now() < beheerTokenTot) return beheerToken;
  const app2 = fb.initializeApp(firebaseConfig, "beheer-" + Date.now());
  const auth2 = fb.au.getAuth(app2);
  const p = new fb.au.GoogleAuthProvider();
  p.addScope("https://www.googleapis.com/auth/cloud-platform");
  p.setCustomParameters({ login_hint: fb.auth.currentUser?.email || "", prompt: "consent" });
  const res = await fb.au.signInWithPopup(auth2, p);
  const cred = fb.au.GoogleAuthProvider.credentialFromResult(res);
  await fb.au.signOut(auth2).catch(() => { });
  if (!cred?.accessToken) throw new Error("Geen toestemming gekregen.");
  beheerToken = cred.accessToken; beheerTokenTot = Date.now() + 50 * 60 * 1000;
  return beheerToken;
}
async function idt(pad, body) {
  const token = await getBeheerToken();
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${firebaseConfig.projectId}/${pad}`, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) { beheerToken = null; }
    throw new Error(j.error?.message || ("Fout " + r.status));
  }
  return j;
}
async function uidVan(email) {
  const j = await idt("accounts:lookup", { email: [normEmail(email)] });
  return j.users?.[0]?.localId || null;
}
/** Beheerder zet een nieuw wachtwoord voor een account. */
export async function adminSetPassword(email, password) {
  if (isDemo) return;
  const uid = await uidVan(email);
  if (!uid) throw new Error("Er bestaat (nog) geen account met dit e-mailadres.");
  await idt("accounts:update", { localId: uid, password });
  log("wachtwoord gewijzigd", "account", email, ["door de beheerder"]);
}
/** Beheerder verwijdert een account helemaal (inloggen kan daarna niet meer). */
export async function adminDeleteAccount(email) {
  if (isDemo) return false;
  const uid = await uidVan(email);
  if (!uid) return false;
  await idt("accounts:delete", { localId: uid });
  log("inlogaccount verwijderd", "account", email);
  return true;
}

/** Toegang/rol voor een e-mailadres zetten of wijzigen. */
export async function setAccess(email, obj, { stil: zonderLog = false } = {}) {
  email = normEmail(email);
  if (!zonderLog) { const oud = data.toegang.find(t => t.id === email); const d = verschil(oud ? { rol: oud.rol || "lid" } : {}, "rol" in obj ? { rol: obj.rol } : {}); if (d.length || !oud) log(oud ? "rechten gewijzigd" : "toegang gegeven", "account", email, d); }
  if (isDemo) {
    const cur = data.toegang.find(t => t.id === email) || { id: email, email };
    data = { ...data, toegang: [...data.toegang.filter(t => t.id !== email), { ...cur, ...obj }] };
    demoSave(); emit(); return;
  }
  await fb.fs.setDoc(fb.fs.doc(col("toegang"), email), { email, ...obj, gewijzigd: fb.fs.serverTimestamp(), door: fb.auth.currentUser?.email || "" }, { merge: true });
}
/** Trekt toegang voor dit e-mailadres in. */
export async function revoke(email) {
  email = normEmail(email);
  if (!email) return;
  log("toegang ingetrokken", "account", email);
  if (isDemo) { data = { ...data, toegang: data.toegang.filter(t => t.id !== email) }; demoSave(); emit(); return; }
  await fb.fs.deleteDoc(fb.fs.doc(col("toegang"), email));
}

async function save(name, obj, { zonderLog = false } = {}) {
  const clean = Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
  if (!zonderLog) {
    const oud = clean.id && data[name]?.find(x => x.id === clean.id);
    if (oud) { const d = verschil(oud, clean); if (d.length) log(name === "taken" && oud.klaar !== clean.klaar ? (clean.klaar ? "afgevinkt" : "weer open gezet") : name === "boodschappen" && oud.klaar !== clean.klaar && d.length === 1 ? (clean.klaar ? "in mandje" : "uit mandje") : "gewijzigd", SOORT[name] || name, titelVan(name, clean), d); }
    else log("aangemaakt", SOORT[name] || name, titelVan(name, clean), velden(clean, ["titel", "naam"]));
  }
  if (isDemo) {
    const list = data[name];
    if (!clean.id) clean.id = uid();
    const i = list.findIndex(x => x.id === clean.id);
    if (i >= 0) list[i] = clean; else list.push(clean);
    data = { ...data, [name]: [...list] };
    demoSave(); emit(); return clean.id;
  }
  const { id, ...rest } = clean;
  rest.gewijzigd = fb.fs.serverTimestamp();
  if (id) { await fb.fs.setDoc(fb.fs.doc(col(name), id), rest); return id; }
  const ref = await fb.fs.addDoc(col(name), rest);
  return ref.id;
}

async function remove(name, id, { zonderLog = false } = {}) {
  if (!zonderLog) { const oud = data[name]?.find(x => x.id === id); log("verwijderd", SOORT[name] || name, titelVan(name, oud) || id); }
  if (isDemo) {
    data = { ...data, [name]: data[name].filter(x => x.id !== id) };
    demoSave(); emit(); return;
  }
  await fb.fs.deleteDoc(fb.fs.doc(col(name), id));
}

/**
 * Afspraak opslaan. Bij "betrokkenen" en "bezet" gaan titel, notitie, locatie en
 * bijlagen naar /prive (alleen leesbaar voor de lezers); de rest ziet "Bezet".
 * Bij "prive" staat de hele afspraak alleen in /prive.
 * ev.lezers: e-mailadressen van de betrokkenen (alleen bij "betrokkenen").
 */
export async function saveEvent(ev) {
  const { _eigen, _lezer, _super: _s, _vorig, lezers: lz, ...e0 } = ev;
  // Firestore accepteert geen 'undefined' (bijv. foto bij een gewone afspraak): die velden weglaten
  const e = Object.fromEntries(Object.entries(e0).filter(([, v]) => v !== undefined));
  e.eigenaar ||= me;
  const vis = e.zichtbaarheid || "alles";
  { const oud = e.id && data.afspraken.find(x => x.id === e.id);
    const geheim = () => true; // het logboek is alleen voor de hoofdbeheerder, die alles mag zien
    if (oud) { const d = verschil(oud, e).filter(geheim); if (d.length) log("gewijzigd", "afspraak", evTitel(e), d); }
    else log("aangemaakt", "afspraak", evTitel(e), velden(e, ["titel", "datum", "start", "eind", "heleDag"]).filter(geheim)); }
  if (isDemo) return save("afspraken", e, { zonderLog: true });
  const lezers = [...new Set([normEmail(e.eigenaar), ...(vis === "betrokkenen" ? (lz || []).map(normEmail) : [])].filter(Boolean))];
  const priveDoc = id => fb.fs.doc(col("prive"), id);
  const wasPrive = _vorig === "prive";

  if (vis === "prive") {
    const id = e.id || fb.fs.doc(col("prive")).id;
    const { id: _, ...rest } = e;
    await fb.fs.setDoc(priveDoc(id), { ...rest, alleen: true, lezers, gewijzigd: fb.fs.serverTimestamp() });
    if (e.id && !wasPrive) await fb.fs.deleteDoc(fb.fs.doc(col("afspraken"), id)).catch(() => { });
    return id;
  }
  if (vis === "alles") {
    const id = await save("afspraken", e, { zonderLog: true });
    if (_eigen) await fb.fs.deleteDoc(priveDoc(id)).catch(() => { });
    return id;
  }
  // "betrokkenen" of "bezet"
  const pub = { ...e, titel: "Bezet", notitie: "", bijlagen: [], locatie: "" };
  const id = await save("afspraken", pub, { zonderLog: true });
  await fb.fs.setDoc(priveDoc(id), {
    titel: e.titel, notitie: e.notitie || "", bijlagen: e.bijlagen || [], locatie: e.locatie || "",
    eigenaar: e.eigenaar, lezers
  });
  return id;
}
export async function deleteEvent(id) {
  const ev = data.afspraken.find(x => x.id === id);
  log("verwijderd", "afspraak", ev ? evTitel(ev) : id);
  if (!isDemo && ev?.zichtbaarheid === "prive") return fb.fs.deleteDoc(fb.fs.doc(col("prive"), id));
  await remove("afspraken", id, { zonderLog: true });
  if (!isDemo && ev?._eigen) await fb.fs.deleteDoc(fb.fs.doc(col("prive"), id)).catch(() => { });
}
export const myEmail = () => me;

/** Feestdagen-instellingen (eigen feestdagen, verborgen standaarddagen). */
/** Algemene instellingen, zoals de naam van het gezin. */
export async function saveAlgemeen(obj) {
  const cur = data.algemeen || {};
  { const d = verschil(Object.fromEntries(Object.keys(obj).map(k => [k, cur[k]])), obj); if (d.length) log("gewijzigd", "instelling", "algemene instellingen", d.map(x => x.replace(/^gezinsnaam/, "naam van het gezin"))); }
  if (isDemo) { data = { ...data, algemeen: { ...cur, ...obj } }; demoSave(); emit(); return; }
  await fb.fs.setDoc(fb.fs.doc(col("instellingen"), "algemeen"), obj, { merge: true });
}
export async function saveFeestdagen(cfg) {
  log("gewijzigd", "instelling", "feestdagen", verschil(data.feestdagen || {}, cfg).map(x => x.replace(/^verborgen/, "verborgen feestdagen").replace(/^eigen/, "eigen feestdagen")));
  if (isDemo) { data = { ...data, feestdagen: cfg }; demoSave(); emit(); return; }
  await fb.fs.setDoc(fb.fs.doc(col("instellingen"), "feestdagen"), cfg);
}
export const saveMember = m => save("leden", m);
export const deleteMember = id => remove("leden", id);
/**
 * Taken zijn van degene die ze aanmaakt (eigenaar). De eigenaar koppelt gezinsleden;
 * die zien de taak en mogen hem afvinken. 'iedereen' = zichtbaar voor het hele gezin.
 */
const ledenMail = ids => (ids || []).map(id => normEmail(data.leden.find(m => m.id === id)?.email)).filter(Boolean);
export const saveTask = t => {
  const eigenaar = normEmail(t.eigenaar || t.door || me);
  return save("taken", { ...t, eigenaar, iedereen: !!t.iedereen, lezers: [...new Set([eigenaar, ...ledenMail(t.leden)])] });
};
/** Alleen de status van een taak bijwerken (afvinken, doorschuiven); mag ook wie aan de taak gekoppeld is. */
export async function taskStatus(id, velden) {
  const oud = data.taken.find(x => x.id === id);
  if (oud) { const d = verschil(Object.fromEntries(Object.keys(velden).map(k => [k, oud[k]])), velden); if (d.length) log("klaar" in velden ? (velden.klaar ? "afgevinkt" : "weer open gezet") : "gewijzigd", "taak", oud.titel, d); }
  if (isDemo) { data = { ...data, taken: data.taken.map(x => x.id === id ? { ...x, ...velden } : x) }; demoSave(); emit(); return; }
  await fb.fs.updateDoc(fb.fs.doc(col("taken"), id), { ...velden, gewijzigd: fb.fs.serverTimestamp() });
}
/** Oude taken (van vóór 'eigenaar') eenmalig omzetten: eigenaar = wie hem maakte, zichtbaarheid blijft gelijk. */
export async function migrateTaken() {
  if (isDemo || !fb) return 0;
  let n = 0;
  try {
    const snap = await fb.fs.getDocs(col("taken"));
    for (const d of snap.docs) {
      const t = d.data(); if (t.eigenaar) continue;
      const eigenaar = normEmail(t.door) || me;
      await fb.fs.updateDoc(d.ref, { eigenaar, iedereen: !(t.leden || []).length, lezers: [...new Set([eigenaar, ...ledenMail(t.leden)])] });
      n++;
    }
  } catch (e) { /* met de nieuwe regels mag dit niet meer; dan is alles al omgezet */ }
  return n;
}
export const deleteTask = id => remove("taken", id);
/** Boodschap: van de maker (eigenaar); gekoppelde gezinsleden of het hele gezin zien hem en mogen hem in het mandje leggen. */
export const saveItem = b => {
  const eigenaar = normEmail(b.eigenaar || b.door || me);
  return save("boodschappen", { ...b, eigenaar, leden: b.leden || [], iedereen: !!b.iedereen, lezers: [...new Set([eigenaar, ...ledenMail(b.leden)])] });
};
/** Alleen 'in het mandje' wijzigen; mag ook wie de boodschap ziet. */
export async function itemStatus(id, velden) {
  const oud = data.boodschappen.find(x => x.id === id);
  if (oud && "klaar" in velden && oud.klaar !== velden.klaar) log(velden.klaar ? "in mandje" : "uit mandje", "boodschap", oud.naam);
  if (isDemo) { data = { ...data, boodschappen: data.boodschappen.map(x => x.id === id ? { ...x, ...velden } : x) }; demoSave(); emit(); return; }
  await fb.fs.updateDoc(fb.fs.doc(col("boodschappen"), id), { ...velden, gewijzigd: fb.fs.serverTimestamp() });
}
/** Oude boodschappen (van vóór 'eigenaar') eenmalig omzetten: blijven zichtbaar voor het hele gezin. */
export async function migrateBoodschappen() {
  if (isDemo || !fb) return 0;
  let n = 0;
  try {
    const snap = await fb.fs.getDocs(col("boodschappen"));
    for (const d of snap.docs) {
      const b = d.data(); if (b.eigenaar) continue;
      const eigenaar = normEmail(b.door) || me;
      await fb.fs.updateDoc(d.ref, { eigenaar, leden: b.leden || [], iedereen: true, lezers: [eigenaar] });
      n++;
    }
  } catch (e) { /* met de nieuwe regels mag dit niet meer; dan is alles al omgezet */ }
  return n;
}
/** Gekoppelde agenda (iCal-link, bijv. Somtoday). */
/** Uurtarief van een privélabel bewaren buiten de instellingen, zodat alleen de lezers het zien. */
export const saveLabelTarief = t => save("labeltarieven", { ...t, lezers: [...new Set((t.lezers || []).map(normEmail).filter(Boolean))] }, { zonderLog: true });
export const deleteLabelTarief = id => remove("labeltarieven", id, { zonderLog: true });
export const saveKoppeling = k => save("koppelingen", { ...k, eigenaar: normEmail(k.eigenaar || me) }, { zonderLog: true });
export const deleteKoppeling = id => remove("koppelingen", id, { zonderLog: true });
/** Alleen de stand van het ophalen bijwerken (zonder logregel). */
export async function koppelingStatus(id, velden) {
  if (isDemo) { data = { ...data, koppelingen: data.koppelingen.map(k => k.id === id ? { ...k, ...velden } : k) }; demoSave(); emit(); return; }
  await fb.fs.updateDoc(fb.fs.doc(col("koppelingen"), id), velden);
}
export const deleteItem = id => remove("boodschappen", id);
