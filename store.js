// Opslaglaag: Firebase (Firestore + Auth) of lokale demomodus.
import { firebaseConfig, GEZIN_ID } from "./firebase-config.js";

const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
export const isDemo = !firebaseConfig.apiKey || firebaseConfig.apiKey === "VUL-IN";
const APP_URL = () => location.origin + location.pathname;
const LINK_MAIL = "ga-link-email";

let data = { leden: [], afspraken: [], toegang: [] };
let raw = { afspraken: [], prive: [] };   // Firestore-ruwe data; afspraken worden samengevoegd met eigen privé-details
let me = "";
const PRIV_FIELDS = ["titel", "notitie"];
function mergePrivate() {
  const p = new Map(raw.prive.map(x => [x.id, x]));
  data = { ...data, afspraken: raw.afspraken.map(e => {
    const d = p.get(e.id);
    return d ? { ...e, titel: d.titel ?? e.titel, notitie: d.notitie ?? "", bijlagen: d.bijlagen || [], locatie: d.locatie || "", _eigen: true } : e;
  }) };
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
  data.toegang ||= [];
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
  fb = { auth, db, fs, au };
}

const col = name => fb.fs.collection(fb.db, "gezinnen", GEZIN_ID, name);
let unsubs = [];

function fbSubscribe(onStatus) {
  unsubs.forEach(u => u()); unsubs = [];
  const opts = { includeMetadataChanges: true };
  me = normEmail(fb.auth.currentUser?.email);
  const sources = [
    ["leden", col("leden")], ["afspraken", col("afspraken")], ["toegang", col("toegang")],
    ["prive", fb.fs.query(col("prive"), fb.fs.where("eigenaar", "==", me))]
  ];
  unsubs.push(fb.fs.onSnapshot(fb.fs.doc(col("instellingen"), "feestdagen"), snap => {
    data = { ...data, feestdagen: snap.exists() ? snap.data() : null }; emit();
  }, err => console.warn(err)));
  for (const [name, ref] of sources) {
    unsubs.push(fb.fs.onSnapshot(ref, opts, snap => {
      const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (name === "afspraken" || name === "prive") { raw[name] = docs; mergePrivate(); }
      else data = { ...data, [name]: docs };
      onStatus?.(snap.metadata.fromCache ? "off" : "on");
      emit();
    }, err => {
      console.error(err);
      onStatus?.("off", err.code === "permission-denied"
        ? "Je hebt (nog) geen toegang tot deze gezinsagenda. Vraag een gezinslid om je uit te nodigen." : err.message);
    }));
  }
  // laat zien dat een uitgenodigde persoon de uitnodiging heeft geaccepteerd
  if (me) fb.fs.updateDoc(fb.fs.doc(col("toegang"), me), { actief: fb.fs.serverTimestamp() }).catch(() => { });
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
    else { unsubs.forEach(u => u()); unsubs = []; raw = { afspraken: [], prive: [] }; data = { leden: [], afspraken: [], toegang: [] }; emit(); }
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
 * Afspraak opslaan. Bij zichtbaarheid "bezet" gaan titel en notitie naar een
 * afgeschermd document (alleen de eigenaar kan dat lezen); de rest ziet "Bezet".
 */
export async function saveEvent(ev) {
  const { _eigen, ...e } = ev;
  e.eigenaar ||= me;
  if (isDemo || e.zichtbaarheid !== "bezet") {
    const id = await save("afspraken", e);
    if (!isDemo && _eigen) await fb.fs.deleteDoc(fb.fs.doc(col("prive"), id)).catch(() => { });
    return id;
  }
  const pub = { ...e, titel: "Bezet", notitie: "", bijlagen: [], locatie: "" };
  const id = await save("afspraken", pub);
  await fb.fs.setDoc(fb.fs.doc(col("prive"), id), {
    titel: e.titel, notitie: e.notitie || "", bijlagen: e.bijlagen || [], locatie: e.locatie || "", eigenaar: e.eigenaar
  });
  return id;
}
export async function deleteEvent(id) {
  const ev = data.afspraken.find(x => x.id === id);
  await remove("afspraken", id);
  if (!isDemo && ev?._eigen) await fb.fs.deleteDoc(fb.fs.doc(col("prive"), id)).catch(() => { });
}
export const myEmail = () => me;

/** Feestdagen-instellingen (eigen feestdagen, verborgen standaarddagen). */
export async function saveFeestdagen(cfg) {
  if (isDemo) { data = { ...data, feestdagen: cfg }; demoSave(); emit(); return; }
  await fb.fs.setDoc(fb.fs.doc(col("instellingen"), "feestdagen"), cfg);
}
export const saveMember = m => save("leden", m);
export const deleteMember = id => remove("leden", id);
