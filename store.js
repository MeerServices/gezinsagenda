// Opslaglaag: Firebase (Firestore + Auth) of lokale demomodus.
import { firebaseConfig, GEZIN_ID } from "./firebase-config.js";

const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
export const isDemo = !firebaseConfig.apiKey || firebaseConfig.apiKey === "VUL-IN";

let data = { leden: [], afspraken: [] };
let listeners = [];
const emit = () => listeners.forEach(fn => fn(data));
export const onData = fn => { listeners.push(fn); fn(data); };

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------------------------------------------------------------- DEMO
const LS = "ga-gezinsagenda-demo";
function demoLoad() {
  try { data = JSON.parse(localStorage.getItem(LS)) || data; } catch { /* leeg */ }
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
  for (const name of ["leden", "afspraken"]) {
    unsubs.push(fb.fs.onSnapshot(col(name), opts, snap => {
      data = { ...data, [name]: snap.docs.map(d => ({ id: d.id, ...d.data() })) };
      onStatus?.(snap.metadata.fromCache ? "off" : "on");
      emit();
    }, err => {
      console.error(err);
      onStatus?.("off", err.code === "permission-denied"
        ? "Geen toegang: staat jouw e-mailadres in de Firestore-regels?" : err.message);
    }));
  }
}

// ---------------------------------------------------------------- PUBLIEKE API
/** Start; roept onAuth(user|null) aan. In demomodus direct een nep-gebruiker. */
export async function start(onAuth, onStatus) {
  if (isDemo) { demoLoad(); emit(); onAuth({ email: "demomodus (alleen op dit toestel)" }); return; }
  await fbInit();
  fb.au.onAuthStateChanged(fb.auth, user => {
    if (user) fbSubscribe(onStatus);
    else { unsubs.forEach(u => u()); unsubs = []; data = { leden: [], afspraken: [] }; emit(); }
    onAuth(user);
  });
}

export async function login(email, pass) {
  return fb.au.signInWithEmailAndPassword(fb.auth, email, pass);
}
export async function resetPassword(email) {
  return fb.au.sendPasswordResetEmail(fb.auth, email);
}
export async function logout() {
  if (isDemo) return;
  return fb.au.signOut(fb.auth);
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
