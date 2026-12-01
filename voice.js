// Spraak: voorlezen (speechSynthesis) en luisteren (SpeechRecognition), plus het
// uitlezen van Nederlandse datums en tijden uit een gesproken zin.
import { key, addDays } from "./dates.js";

// ---------------------------------------------------------------- voorlezen
let nlVoice = null;
function pickVoice() {
  const vs = window.speechSynthesis?.getVoices?.() || [];
  nlVoice = vs.find(v => /^nl[-_]NL/i.test(v.lang) && /google|neural|natural/i.test(v.name))
    || vs.find(v => /^nl[-_]NL/i.test(v.lang)) || vs.find(v => /^nl/i.test(v.lang)) || null;
}
if ("speechSynthesis" in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
export const canSpeak = () => "speechSynthesis" in window;

/** Leest tekst voor; resolve als klaar of gestopt. */
export function speak(text) {
  return new Promise(res => {
    if (!canSpeak() || !text) return res();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "nl-NL"; if (nlVoice) u.voice = nlVoice; u.rate = 1;
    u.onend = u.onerror = () => res();
    speechSynthesis.speak(u);
  });
}
export const stopSpeaking = () => { try { speechSynthesis.cancel(); } catch { } };

// ---------------------------------------------------------------- luisteren
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = () => !!SR;

/** Luistert één zin. onPartial(tekst) voor live weergave. */
export function listen(onPartial) {
  return new Promise((resolve, reject) => {
    if (!SR) return reject(new Error("geen-spraak"));
    const r = new SR();
    r.lang = "nl-NL"; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false;
    let final = "";
    r.onresult = e => {
      let t = "";
      for (const res of e.results) { t += res[0].transcript; if (res.isFinal) final = t; }
      onPartial?.(t);
    };
    r.onerror = e => reject(new Error(e.error || "fout"));
    r.onend = () => resolve(final.trim());
    listen.current = r;
    r.start();
  });
}
export const stopListening = () => { try { listen.current?.stop(); } catch { } };

// ---------------------------------------------------------------- datum/tijd uit tekst
const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const MKORT = { jan: 0, feb: 1, mrt: 2, maa: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, okt: 9, nov: 10, dec: 11 };
const DAGEN = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"];
const GETAL = { een: 1, "één": 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12 };
const MONTH_RE = "(" + MAANDEN.join("|") + "|" + Object.keys(MKORT).join("|") + ")";
const month = w => { const i = MAANDEN.indexOf(w); return i >= 0 ? i : MKORT[w]; };
const pad = n => String(n).padStart(2, "0");

/** Tekst normaliseren: kleine letters, telwoorden naar cijfers. */
export function norm(t) {
  return " " + t.toLowerCase().replace(/[.,!?]/g, " ")
    .replace(/\b(een|één|twee|drie|vier|vijf|zes|zeven|acht|negen|tien|elf|twaalf)\b(?= (uur|over|voor|januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december|dagen|weken))/g, w => GETAL[w])
    .replace(/\bhalf (een|één|twee|drie|vier|vijf|zes|zeven|acht|negen|tien|elf|twaalf)\b/g, (m, w) => "half " + GETAL[w])
    .replace(/(\d+)\s*(e|ste|de)\b/g, "$1")
    .replace(/\s+/g, " ") + " ";
}

const hourPm = h => (h >= 1 && h <= 6 ? h + 12 : h);

/**
 * Haalt datum(s) en tijd(en) uit een zin.
 * Geeft { datum, einde, start, eind, rest } (rest = overgebleven woorden).
 */
export function parseWhen(input, today = new Date()) {
  let t = norm(input);
  const out = {};
  const cut = re => { const m = t.match(re); if (m) t = t.replace(m[0], " "); return m; };
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const ymd = (d, m, y) => {
    let yy = y ?? t0.getFullYear();
    let dt = new Date(yy, m, d);
    if (y == null && dt < t0) dt = new Date(yy + 1, m, d); // datum zonder jaar ligt in de toekomst
    return key(dt);
  };

  // periode: "van 19 tot (en met) 26 december (2027)" of "van 19 december tot 3 januari"
  let m = cut(new RegExp(` van (\\d{1,2})(?: ${MONTH_RE})? tot(?: en met)? (\\d{1,2}) ${MONTH_RE}(?: (\\d{4}))? `));
  if (m) {
    const m2 = month(m[4]), y = m[5] ? +m[5] : undefined, m1 = m[2] ? month(m[2]) : m2;
    out.datum = ymd(+m[1], m1, y);
    let e = new Date(+out.datum.slice(0, 4), m2, +m[3]);
    if (key(e) < out.datum) e = new Date(e.getFullYear() + 1, m2, +m[3]);
    out.einde = key(e);
  }
  // losse datum: "12 december (2026)"
  if (!out.datum && (m = cut(new RegExp(` (?:op )?(?:de )?(\\d{1,2}) ${MONTH_RE}(?: (\\d{4}))? `)))) out.datum = ymd(+m[1], month(m[2]), m[3] ? +m[3] : undefined);
  if (!out.datum && (m = cut(/ (vandaag|morgen|overmorgen) /))) out.datum = key(addDays(t0, { vandaag: 0, morgen: 1, overmorgen: 2 }[m[1]]));
  if (!out.datum && (m = cut(new RegExp(` (?:op )?(volgende |aanstaande )?(${DAGEN.join("|")}) `)))) {
    const want = DAGEN.indexOf(m[2]); let diff = (want - t0.getDay() + 7) % 7;
    if (diff === 0 && m[1]?.trim() === "volgende") diff = 7;
    out.datum = key(addDays(t0, diff));
  }
  if (!out.datum && (m = cut(/ over (\d+) (dagen|weken) /))) out.datum = key(addDays(t0, +m[1] * (m[2] === "weken" ? 7 : 1)));

  // tijd
  const hm = (h, mi = 0) => `${pad(h)}:${pad(mi)}`;
  if ((m = cut(/ (?:om |van )?(\d{1,2})[:.](\d{2})(?: uur)? (?:tot|-) (\d{1,2})[:.]?(\d{2})?(?: uur)? /))) {
    out.start = hm(hourPm(+m[1]), +m[2]); out.eind = hm(hourPm(+m[3]), +(m[4] || 0));
  } else if ((m = cut(/ (?:om |van )(\d{1,2})(?: uur)? tot (\d{1,2})(?:[:.](\d{2}))?(?: uur)? /))) {
    out.start = hm(hourPm(+m[1])); out.eind = hm(hourPm(+m[2]), +(m[3] || 0));
  } else if ((m = cut(/ om (\d{1,2})[:.](\d{2})(?: uur)? /))) out.start = hm(hourPm(+m[1]), +m[2]);
  else if ((m = cut(/ om (\d{1,2}) uur(?: (\d{1,2}))? /))) out.start = hm(hourPm(+m[1]), +(m[2] || 0));
  else if ((m = cut(/ om half (\d{1,2}) /))) out.start = hm(hourPm(+m[1] - 1 || 12), 30);
  else if ((m = cut(/ om kwart over (\d{1,2}) /))) out.start = hm(hourPm(+m[1]), 15);
  else if ((m = cut(/ om kwart voor (\d{1,2}) /))) out.start = hm(hourPm(+m[1] - 1 || 12), 45);
  else if ((m = cut(/ om (\d{1,2}) /))) out.start = hm(hourPm(+m[1]));
  if (out.start && !out.eind) {
    const [h, mi] = out.start.split(":").map(Number);
    out.eind = hm(Math.min(23, h + 1), mi);
  }
  out.rest = t.replace(/\s+/g, " ").trim();
  return out;
}
