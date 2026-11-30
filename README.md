# GA Gezinsagenda

Gedeelde gezinsagenda als webapp (PWA) voor iPhone en Android.
Tabbladen per gezinslid, dag/week/maand/jaar-overzicht, verjaardagen (met leeftijd),
herhalende afspraken en realtime synchronisatie via Firebase.

Zonder Firebase-instellingen draait de app in **demomodus** (alleen lokaal opgeslagen).

---

## 1. Op GitHub Pages zetten

1. Maak op GitHub een nieuwe repository, bijv. `gezinsagenda`.
2. Upload alle bestanden uit deze map (inclusief de map `icons` en het bestand `.nojekyll`).
3. Repository → **Settings → Pages** → Source: *Deploy from a branch* → `main` / `/ (root)` → Save.
4. Na ±1 minuut staat de app op `https://<gebruikersnaam>.github.io/gezinsagenda/`.

## 2. Firebase koppelen

1. Ga naar <https://console.firebase.google.com> → **Project toevoegen** (bijv. `GA-Gezinsagenda`).
2. **Build → Firestore Database → Database maken** → locatie `eur3 (europe-west)` → *productiemodus*.
3. **Build → Authentication → Aan de slag → E-mail/wachtwoord** inschakelen.
4. Tabblad **Users → Gebruiker toevoegen**: maak een account per gezinslid dat mag inloggen.
5. **Authentication → Settings → Geautoriseerde domeinen** → voeg `<gebruikersnaam>.github.io` toe.
6. **Firestore → Regels**: plak de inhoud van `firestore.rules`, zet jullie eigen e-mailadressen
   in de lijst en klik **Publiceren**.
7. **Projectinstellingen (tandwiel) → Je apps → Web (`</>`)** → app registreren →
   kopieer de waarden van `firebaseConfig` naar `firebase-config.js` en upload dat bestand opnieuw.

> De `apiKey` van Firebase is geen geheim; de beveiliging zit in de Firestore-regels
> (alleen de e-mailadressen in de lijst kunnen lezen en schrijven).

## 3. Installeren op de telefoon

- **iPhone (Safari):** open de link → deelknop → *Zet op beginscherm*.
- **Android (Chrome):** open de link → menu ⋮ → *App installeren* / *Toevoegen aan startscherm*.

## Gebruik

- **Tabbladen bovenaan:** *Iedereen* of één gezinslid. Tik nogmaals op een actief tabblad om dat lid te bewerken. `+ Lid` voegt iemand toe.
- **Onderaan:** Dag / Week / Maand / Jaar. Vegen naar links/rechts = volgende/vorige periode. Tik op de titel = vandaag.
- **+ knop:** nieuwe afspraak of verjaardag. Geen gezinslid kiezen = afspraak voor het hele gezin.
- **Verjaardagen:** vul bij een gezinslid de geboortedatum in, of voeg via + → *Verjaardag* iemand anders toe (opa, oma, vriendjes). De leeftijd verschijnt automatisch.
- Tik in maand- of weekoverzicht op een dag voor het dagoverzicht; in jaaroverzicht op een maand.
- Werkt offline; wijzigingen worden gesynchroniseerd zodra er weer internet is (groen bolletje = verbonden).

## Updates

Pas na wijzigingen in `sw.js` de regel `const VERSIE = "ga-v1"` aan (bijv. `ga-v2`),
zodat telefoons de nieuwe versie ophalen.

## Bestanden

| Bestand | Inhoud |
|---|---|
| `index.html` | Opbouw van de app |
| `styles.css` | Opmaak (licht/donker) |
| `app.js` | Weergaven en formulieren |
| `dates.js` | Datumberekening en herhalingen |
| `store.js` | Firebase / demomodus |
| `firebase-config.js` | **Jouw Firebase-gegevens** |
| `firestore.rules` | Beveiligingsregels voor Firestore |
| `sw.js`, `manifest.json`, `icons/` | Installeerbaar + offline |
