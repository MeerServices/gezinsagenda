// ===================================================================
//  GA Gezinsagenda – Firebase-instellingen
// ===================================================================
//  1. Maak in https://console.firebase.google.com een project aan
//     (bijv. "GA-Gezinsagenda").
//  2. Projectinstellingen → "Je apps" → Web-app (</>) toevoegen.
//  3. Kopieer de waarden uit "firebaseConfig" hieronder.
//
//  Zolang apiKey "VUL-IN" is, draait de app in DEMOMODUS:
//  alles wordt dan alleen lokaal op dit toestel bewaard.
// ===================================================================

export const firebaseConfig = {
  apiKey: "VUL-IN",
  authDomain: "VUL-IN.firebaseapp.com",
  projectId: "VUL-IN",
  storageBucket: "VUL-IN.appspot.com",
  messagingSenderId: "VUL-IN",
  appId: "VUL-IN"
};

// Naam van jullie gezin in de database. Mag je zo laten.
export const GEZIN_ID = "ons-gezin";
