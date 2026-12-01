// Importeren van agenda's uit iCalendar-bestanden (.ics), het standaardformaat van
// Google Agenda, Outlook, Apple Agenda en de meeste andere agenda-apps.
// Google levert bij "Exporteren" een .zip met per agenda een .ics; ook die wordt gelezen.

const pad = n => String(n).padStart(2, "0");
const dkey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Bestand (File) → lijst met { naam, tekst } van alle .ics-bestanden erin. */
export async function readCalendarFile(file) {
  const buf = await file.arrayBuffer();
  const b = new Uint8Array(buf);
  if (b[0] === 0x50 && b[1] === 0x4b) return unzipIcs(buf);
  return [{ naam: file.name, tekst: decode(b) }];
}
const decode = b => new TextDecoder("utf-8").decode(b);

/** Minimale zip-lezer (opgeslagen of deflate) voor de export van Google Agenda. */
async function unzipIcs(buf) {
  const v = new DataView(buf), b = new Uint8Array(buf);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Dit zip-bestand kan ik niet lezen.");
  const n = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = [];
  for (let k = 0; k < n; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    const off = v.getUint32(p + 42, true);
    const naam = decode(b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (!/\.(ics|ical)$/i.test(naam)) continue;
    const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
    const data = b.subarray(start, start + size);
    let raw;
    if (method === 0) raw = data;
    else if (method === 8) {
      if (typeof DecompressionStream === "undefined") throw new Error("Deze browser kan geen zip uitpakken. Pak het zip-bestand eerst uit en kies de .ics.");
      raw = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    } else continue;
    out.push({ naam: naam.split("/").pop(), tekst: decode(raw) });
  }
  if (!out.length) throw new Error("In dit zip-bestand zit geen agenda (.ics).");
  return out;
}

// ---------------------------------------------------------------- tijdzones
const WIN_TZ = {
  "W. Europe Standard Time": "Europe/Amsterdam", "Romance Standard Time": "Europe/Paris",
  "Central Europe Standard Time": "Europe/Budapest", "GMT Standard Time": "Europe/London",
  "UTC": "UTC", "Coordinated Universal Time": "UTC", "Eastern Standard Time": "America/New_York",
  "Pacific Standard Time": "America/Los_Angeles", "Central Standard Time": "America/Chicago"
};
function tzOffsetMin(tz, utcMs) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const o = Object.fromEntries(f.formatToParts(new Date(utcMs)).map(x => [x.type, x.value]));
  return (Date.UTC(+o.year, o.month - 1, +o.day, +o.hour % 24, +o.minute, +o.second) - utcMs) / 60000;
}
/** Klokwaarde in tijdzone tz → Date in de tijdzone van dit toestel. */
function wallToLocal(y, mo, d, h, mi, s, tz) {
  tz = WIN_TZ[tz] || tz?.replace(/^\/.*?\/(?=[A-Z])/, "");
  if (!tz) return new Date(y, mo, d, h, mi, s);
  try {
    const guess = Date.UTC(y, mo, d, h, mi, s);
    let ms = guess - tzOffsetMin(tz, guess) * 60000;
    ms = guess - tzOffsetMin(tz, ms) * 60000;
    return new Date(ms);
  } catch { return new Date(y, mo, d, h, mi, s); }
}

/** "20261201", "20261201T093000", "...Z" met parameters → { date: Date, allDay } */
function parseDT(value, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/.exec(value || "");
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (h === undefined || params.VALUE === "DATE") return { date: new Date(+y, mo - 1, +d), allDay: true };
  if (z) return { date: new Date(Date.UTC(+y, mo - 1, +d, +h, +mi, +(s || 0))), allDay: false };
  return { date: wallToLocal(+y, mo - 1, +d, +h, +mi, +(s || 0), params.TZID), allDay: false };
}
function parseDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v || "");
  if (!m) return 0;
  const [, sign, w, d, h, mi, s] = m;
  return (sign === "-" ? -1 : 1) * ((+w || 0) * 10080 + (+d || 0) * 1440 + (+h || 0) * 60 + (+mi || 0) + (+s || 0) / 60) * 60000;
}
const unescape = t => (t || "").replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();

// ---------------------------------------------------------------- parser
/** Regels uitvouwen en per VEVENT de eigenschappen verzamelen. */
function vevents(text) {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const list = []; let cur = null, depth = 0;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { cur = {}; depth = 0; continue; }
    if (!cur) continue;
    if (line.startsWith("BEGIN:")) { depth++; continue; }   // bijv. VALARM
    if (line.startsWith("END:")) { if (line === "END:VEVENT" && !depth) { list.push(cur); cur = null; } else depth--; continue; }
    if (depth) continue;
    const i = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    if (i < 0) continue;
    const [name, ...ps] = line.slice(0, i).split(";");
    const params = Object.fromEntries(ps.map(p => { const [k, ...v] = p.split("="); return [k.toUpperCase(), v.join("=").replace(/"/g, "")]; }));
    const key = name.toUpperCase();
    const val = { value: line.slice(i + 1), params };
    if (key === "EXDATE") (cur.EXDATE ||= []).push(val); else cur[key] ??= val;
  }
  return list;
}

const DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

/**
 * Tekst van een .ics → { events: [...], niet: { geannuleerd, uitzondering, herhalingVereenvoudigd, fout } }.
 * Afspraken krijgen de velden die de gezinsagenda gebruikt.
 */
export function parseIcs(text, bron = "") {
  const niet = { geannuleerd: 0, uitzondering: 0, herhalingVereenvoudigd: 0, fout: 0 };
  const events = [];
  for (const v of vevents(text)) {
    try {
      if ((v.STATUS?.value || "").toUpperCase() === "CANCELLED") { niet.geannuleerd++; continue; }
      if (v["RECURRENCE-ID"]) { niet.uitzondering++; continue; }   // gewijzigde losse keer van een reeks
      const s = parseDT(v.DTSTART?.value, v.DTSTART?.params || {});
      if (!s) { niet.fout++; continue; }
      let e = v.DTEND ? parseDT(v.DTEND.value, v.DTEND.params) : null;
      if (!e && v.DURATION) e = { date: new Date(s.date.getTime() + parseDuration(v.DURATION.value)), allDay: s.allDay };
      const ev = {
        type: "afspraak",
        titel: (unescape(v.SUMMARY?.value) || "(geen titel)").slice(0, 80),
        datum: dkey(s.date),
        notitie: unescape(v.DESCRIPTION?.value).slice(0, 2000),
        locatie: unescape(v.LOCATION?.value).slice(0, 200),
        herhaling: "geen",
        importUid: (v.UID?.value || "") || `${bron}|${v.SUMMARY?.value}|${v.DTSTART?.value}`
      };
      if (s.allDay) {
        ev.heleDag = true;
        if (e) { const last = new Date(e.date.getFullYear(), e.date.getMonth(), e.date.getDate() - 1); if (last > s.date) ev.einde = dkey(last); }
      } else {
        ev.heleDag = false;
        ev.start = hm(s.date);
        let end = e?.date && e.date > s.date ? e.date : new Date(s.date.getTime() + 3600000);
        const ek = dkey(end);
        if (ek !== ev.datum && hm(end) === "00:00" && end - s.date <= 86400000) { ev.eind = "23:59"; }
        else { ev.eind = hm(end); if (ek > ev.datum) ev.einde = ek; }
        if (!ev.einde && ev.eind <= ev.start) ev.eind = "23:59";
      }
      // herhaling
      const extra = [];
      if (v.RRULE) {
        const r = Object.fromEntries(v.RRULE.value.split(";").map(x => x.split("=")));
        const iv = +(r.INTERVAL || 1);
        const byday = (r.BYDAY || "").split(",").filter(Boolean);
        const simpleDay = byday.every(d => /^[A-Z]{2}$/.test(d));
        let h = null;
        if (r.FREQ === "DAILY" && iv === 1) h = "dagelijks";
        else if (r.FREQ === "WEEKLY" && simpleDay && (iv === 1 || iv === 2)) h = iv === 1 ? "wekelijks" : "tweewekelijks";
        else if (r.FREQ === "MONTHLY" && iv === 1 && !byday.length && !r.BYSETPOS) h = "maandelijks";
        else if (r.FREQ === "YEARLY" && iv === 1 && !byday.length) h = "jaarlijks";
        if (!h) niet.herhalingVereenvoudigd++;
        else {
          ev.herhaling = h;
          if (r.UNTIL) { const u = parseDT(r.UNTIL, {}); if (u) ev.tot = dkey(u.date); }
          else if (r.COUNT) {
            const c = +r.COUNT - 1, d0 = s.date;
            const step = { dagelijks: [0, 0, 1], wekelijks: [0, 0, 7], tweewekelijks: [0, 0, 14], maandelijks: [0, 1, 0], jaarlijks: [1, 0, 0] }[h];
            const days = h === "wekelijks" || h === "tweewekelijks" ? Math.ceil((c + 1) / Math.max(1, byday.length)) * step[2] : c * step[2];
            ev.tot = dkey(new Date(d0.getFullYear() + c * step[0], d0.getMonth() + c * step[1], d0.getDate() + days));
          }
          if (v.EXDATE) niet.uitzondering += v.EXDATE.length;
          // wekelijks op meerdere dagen (bijv. ma en wo): één reeks per dag
          if ((h === "wekelijks" || h === "tweewekelijks") && byday.length) {
            const dow = s.date.getDay();
            const dagen = byday.map(d => DAYS[d]).filter(d => d !== undefined);
            if (!(dagen.length === 1 && dagen[0] === dow)) {
              const first = dagen.includes(dow) ? dow : null;
              for (const d of dagen) {
                if (d === first) continue;
                const diff = (d - dow + 7) % 7;
                const dd = new Date(s.date.getFullYear(), s.date.getMonth(), s.date.getDate() + diff);
                extra.push({ ...ev, datum: dkey(dd), einde: undefined, importUid: ev.importUid + "#" + d });
              }
              if (first === null) { events.push(...extra); continue; }
            }
          }
        }
      }
      events.push(ev, ...extra);
    } catch { niet.fout++; }
  }
  return { events, niet };
}
