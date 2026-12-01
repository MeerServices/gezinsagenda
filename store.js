// Opslaglaag: Firebase (Firestore + Auth) of lokale demomodus.
import { firebaseConfig, GEZIN_ID } from "./firebase-config.js";

const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
export const isDemo = !firebaseConfig.apiKey || firebaseConfig.apiKey === "VUL-IN";
const APP_URL = () => location.origin + location.pathname;
const LINK_MAIL = "ga-link-email";

let data = { leden: [], afspraken: [], toegang: [] };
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
  for (const name of ["leden", "afspraken", "toegang"]) {
    unsubs.push(fb.fs.onSnapshot(col(name), opts, snap => {
      data = { ...data, [name]: snap.docs.map(d => ({ id: d.id, ...d.data() })) };
      onStatus?.(snap.metadata.fromCache ? "off" : "on");
      emit();
    }, err => {
      console.error(err);
      onStatus?.("off", err.code === "permission-denied"
        ? "Je hebt (nog) geen toegang tot deze gezinsagenda. Vraag een gezinslid om je uit te nodigen." : err.message);
    }));
  }
  // laat zien dat een uitgenodigde persoon de uitnodiging heeft geaccepteerd
  const me = normEmail(fb.auth.currentUser?.email);
  if (me) fb.fs.updateDoc(fb.fs.doc(col("toegang"), me), { actief: fb.fs.serverTimestamp() }).catch(() => { });
}

// ---------------------------------------------------------------- PUBLIEKE API
/** Is deze pagina geopend via een inlog-/uitnodigingslink? */
export const isLinkVisit = () => !isDemo && !!fb && fb.au.isSignInWithEmailLink(fb.auth, location.href);
/** E-mailadres dat op dit toestel de link aanvroeg (dan hoeft het niet opnieuw ingetypt). */
export const storedLinkEmail = () => { try { return localStorage.getItem(LINK_MAIL) || ""; } catch { return ""; } };

/** Start; roept onAuth(user|null, {viaLink}) aan. In demomodus direct een nep-gebruiker. */
export async function start(onAuth, onStatus) {
  if (isDemo) { demoLoad(); emit(); onAuth({ email: "demomodus (alleen op dit toestel)" }, {}); return; }
  await fbInit();
  let viaLink = false;
  if (isLinkVisit() && storedLinkEmail()) {
    try { await completeLink(storedLinkEmail()); viaLink = true; } catch (e) { console.warn(e); }
  }
  fb.au.onAuthStateChanged(fb.auth, user => {
    if (user) fbSubscribe(onStatus);
    else { unsubs.forEach(u => u()); unsubs = []; data = { leden: [], afspraken: [], toegang: [] }; emit(); }
    onAuth(user, { viaLink });
    viaLink = false;
  });
}

export async function login(email, pass) {
  return fb.au.signInWithEmailAndPassword(fb.auth, normEmail(email), pass);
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
export async function setPassword(pw) {
  if (isDemo) return;
  return fb.au.updatePassword(fb.auth.currentUser, pw);
}

/** Geeft een gezinslid toegang en mailt een uitnodigingslink. */
export async function invite(email, info) {
  email = normEmail(email);
  if (isDemo) {
    data = { ...data, toegang: [...data.toegang.filter(t => t.id !== email), { id: email, email, ...info, uitgenodigd: new Date().toISOString() }] };
    demoSave(); emit(); return;
  }
  await fb.fs.setDoc(fb.fs.doc(col("toegang"), email), {
    ...info, email, uitgenodigd: fb.fs.serverTimestamp(), door: fb.auth.currentUser?.email || ""
  }, { merge: true });
  await fb.au.sendSignInLinkToEmail(fb.auth, email, { url: APP_URL(), handleCodeInApp: true });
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

export const saveEvent = ev => save("afspraken", ev);
export const deleteEvent = id => remove("afspraken", id);
export const saveMember = m => save("leden", m);
export const deleteMember = id => remove("leden", id);
