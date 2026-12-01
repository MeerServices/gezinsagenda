// Opslaglaag: Firebase (Firestore + Auth) of lokale demomodus.
import { firebaseConfig, GEZIN_ID } from "./firebase-config.js";

const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
export const isDemo = !firebaseConfig.apiKey || firebaseConfig.apiKey === "VUL-IN";
const APP_URL = () => location.origin + location.pathname;
const LINK_MAIL = "ga-link-email";

let data = { leden: [], afspraken: [], toegang: [], taken: [], boodschappen: [] };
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
    if (gedeeld.has(e.id)) return details(e, gedeeld.get(e.id), { _lezer: true });
    return e;
  });
  // helemaal privé: staat alleen in /prive
  for (const d of raw.prive) if (d.alleen) {
    const { alleen, lezers, ...ev } = d;
    lijst.push({ ...ev, zichtbaarheid: "prive", _eigen: true });
  }
  data = { ...data, afspraken: lijst };
}
let listeners = [];
const emit = () => listeners.forEach(fn => fn(data));
export const onData = fn => { listeners.push(fn); fn(data); };

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const normEmail = e => String(e || "").trim().toLowerCase();

// ---------------------------------------------------------------- DEMO
const LS = "ga-gezinsagenda-demo";
function demoLoad() {
  try { data = { ...data, ...JSON.parse(localStorage.getItem(LS)) }; } catch { /* leeg */ }
  data.toegang ||= []; data.taken ||= []; data.boodschappen ||= [];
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
let actiefGezet = false;

function fbSubscribe(onStatus) {
  unsubs.forEach(u => u()); unsubs = [];
  const opts = { includeMetadataChanges: true };
  me = normEmail(fb.auth.currentUser?.email);
  const sources = [
    ["leden", col("leden")], ["afspraken", col("afspraken")], ["toegang", col("toegang")],
    ["taken", col("taken")], ["boodschappen", col("boodschappen")],
    ["prive", fb.fs.query(col("prive"), fb.fs.where("eigenaar", "==", me))],
    ["gedeeld", fb.fs.query(col("prive"), fb.fs.where("lezers", "array-contains", me))]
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
    else { unsubs.forEach(u => u()); unsubs = []; raw = { afspraken: [], prive: [], gedeeld: [] }; data = { leden: [], afspraken: [], toegang: [], taken: [], boodschappen: [] }; emit(); }
    onAuth(user, { viaLink });
    viaLink = false;
  });
}

export async function login(email, pass) {
  return fb.au.signInWithEmailAndPassword(fb.auth, normEmail(email), pass);
}
/** Inloggen met een Google-account (pop-up; als die geblokkeerd wordt: doorsturen). */
export async function loginGoogle() {
  const p = new fb.au.GoogleAuthProvider();
  p.setCustomParameters({ prompt: "select_account" });
  try { return await fb.au.signInWithPopup(fb.auth, p); }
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
  await fb.au.signInWithEmailLink(fb.auth, normEmail(email), location.href);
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
  return fb.au.updatePassword(u, pw);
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
  await setAccess(email, { ...info, account: true });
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
}
/** Beheerder verwijdert een account helemaal (inloggen kan daarna niet meer). */
export async function adminDeleteAccount(email) {
  if (isDemo) return false;
  const uid = await uidVan(email);
  if (!uid) return false;
  await idt("accounts:delete", { localId: uid });
  return true;
}

/** Toegang/rol voor een e-mailadres zetten of wijzigen. */
export async function setAccess(email, obj) {
  email = normEmail(email);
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
  if (isDemo) { data = { ...data, toegang: data.toegang.filter(t => t.id !== email) }; demoSave(); emit(); return; }
  await fb.fs.deleteDoc(fb.fs.doc(col("toegang"), email));
}

async function save(name, obj) {
  const clean = Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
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

async function remove(name, id) {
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
  const { _eigen, _lezer, _vorig, lezers: lz, ...e } = ev;
  e.eigenaar ||= me;
  const vis = e.zichtbaarheid || "alles";
  if (isDemo) return save("afspraken", e);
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
    const id = await save("afspraken", e);
    if (_eigen) await fb.fs.deleteDoc(priveDoc(id)).catch(() => { });
    return id;
  }
  // "betrokkenen" of "bezet"
  const pub = { ...e, titel: "Bezet", notitie: "", bijlagen: [], locatie: "" };
  const id = await save("afspraken", pub);
  await fb.fs.setDoc(priveDoc(id), {
    titel: e.titel, notitie: e.notitie || "", bijlagen: e.bijlagen || [], locatie: e.locatie || "",
    eigenaar: e.eigenaar, lezers
  });
  return id;
}
export async function deleteEvent(id) {
  const ev = data.afspraken.find(x => x.id === id);
  if (!isDemo && ev?.zichtbaarheid === "prive") return fb.fs.deleteDoc(fb.fs.doc(col("prive"), id));
  await remove("afspraken", id);
  if (!isDemo && ev?._eigen) await fb.fs.deleteDoc(fb.fs.doc(col("prive"), id)).catch(() => { });
}
export const myEmail = () => me;

/** Feestdagen-instellingen (eigen feestdagen, verborgen standaarddagen). */
/** Algemene instellingen, zoals de naam van het gezin. */
export async function saveAlgemeen(obj) {
  const cur = data.algemeen || {};
  if (isDemo) { data = { ...data, algemeen: { ...cur, ...obj } }; demoSave(); emit(); return; }
  await fb.fs.setDoc(fb.fs.doc(col("instellingen"), "algemeen"), obj, { merge: true });
}
export async function saveFeestdagen(cfg) {
  if (isDemo) { data = { ...data, feestdagen: cfg }; demoSave(); emit(); return; }
  await fb.fs.setDoc(fb.fs.doc(col("instellingen"), "feestdagen"), cfg);
}
export const saveMember = m => save("leden", m);
export const deleteMember = id => remove("leden", id);
export const saveTask = t => save("taken", t);
export const deleteTask = id => remove("taken", id);
export const saveItem = b => save("boodschappen", b);
export const deleteItem = id => remove("boodschappen", id);
