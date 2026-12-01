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
  apiKey: "AIzaSyBrecuk9sM54WcmF6cNlCzymtREpl8BoHk",
  authDomain: "ga-gezins-agenda.firebaseapp.com",
  projectId: "ga-gezins-agenda",
  storageBucket: "ga-gezins-agenda.firebasestorage.app",
  messagingSenderId: "392633500792",
  appId: "1:392633500792:web:0b27627d255425a37f598d"
};

// Naam van jullie gezin in de database. Mag je zo laten.
export const GEZIN_ID = "ons-gezin";

// Beheerder(s): alleen zij mogen gezinsleden toevoegen/verwijderen, verjaardagen en
// e-mailadressen van gezinsleden wijzigen, uitnodigen en feestdagen aanpassen.
// Staat ook in firestore.rules (functie admin()).
export const BEHEERDERS = ["meersamsung@gmail.com"];
