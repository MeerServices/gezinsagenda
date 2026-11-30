// Datumhulpjes en het uitrekenen van (herhalende) afspraken.

export const pad = n => String(n).padStart(2, "0");
export const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const dayDiff = (a, b) => Math.round((b - a) / 86400000); // b - a in dagen
export const dim = (y, m) => new Date(y, m + 1, 0).getDate();     // dagen in maand
export const sameDay = (a, b) => key(a) === key(b);
export const startOfWeek = d => addDays(d, -((d.getDay() + 6) % 7)); // maandag
export const toMin = t => { if (!t) return 0; const [h, m] = t.split(":").map(Number); return h * 60 + m; };

const clampDate = (y, m, d) => new Date(y, m, Math.min(d, dim(y, m)));

/** Alle startdata van een afspraak die overlappen met [from, to]. */
function occurrences(ev, from, to) {
  const start = parse(ev.datum);
  const dur = ev.einde && ev.einde > ev.datum ? dayDiff(start, parse(ev.einde)) : 0;
  const until = ev.tot ? parse(ev.tot) : null;
  const out = [];
  const push = s => {
    if (until && s > until) return false;
    if (s > to) return false;
    if (addDays(s, dur) >= from) out.push(s);
    return true;
  };
  const rep = ev.herhaling || "geen";

  if (rep === "geen") { push(start); return out; }

  if (rep === "dagelijks" || rep === "wekelijks" || rep === "tweewekelijks") {
    const step = rep === "dagelijks" ? 1 : rep === "wekelijks" ? 7 : 14;
    let k = Math.max(0, Math.ceil((dayDiff(start, from) - dur) / step));
    for (let i = 0; i < 500; i++, k++) if (!push(addDays(start, k * step))) break;
    return out;
  }

  if (rep === "maandelijks") {
    let k = Math.max(0, (from.getFullYear() - start.getFullYear()) * 12 + from.getMonth() - start.getMonth() - 1 - Math.ceil(dur / 28));
    for (let i = 0; i < 400; i++, k++) {
      if (!push(clampDate(start.getFullYear(), start.getMonth() + k, start.getDate()))) break;
    }
    return out;
  }

  if (rep === "jaarlijks") {
    let y = Math.max(start.getFullYear(), from.getFullYear() - 1);
    for (; y <= to.getFullYear(); y++) {
      if (!push(clampDate(y, start.getMonth(), start.getDate()))) break;
    }
    return out;
  }
  return out;
}

/**
 * Maakt een map dagKey -> [{ev, start, multi, first}] voor de periode [from, to].
 * Gesorteerd: verjaardagen, hele-dag, daarna op tijd.
 */
export function expand(events, from, to) {
  const map = new Map();
  for (const ev of events) {
    if (!ev.datum) continue;
    for (const s of occurrences(ev, from, to)) {
      const dur = ev.einde && ev.einde > ev.datum ? dayDiff(parse(ev.datum), parse(ev.einde)) : 0;
      for (let i = 0; i <= dur; i++) {
        const d = addDays(s, i);
        if (d < from || d > to) continue;
        const k = key(d);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push({ ev, start: s, multi: dur > 0, first: i === 0 });
      }
    }
  }
  const rank = o => o.ev.type === "verjaardag" ? 0 : (o.ev.heleDag || o.multi) ? 1 : 2;
  for (const list of map.values()) {
    list.sort((a, b) => rank(a) - rank(b) || toMin(a.ev.start) - toMin(b.ev.start) || a.ev.titel.localeCompare(b.ev.titel));
  }
  return map;
}

/** Leeftijd die iemand wordt op de verjaardag in occStart. */
export const ageOn = (ev, occStart) =>
  ev.type === "verjaardag" && !ev.jaarOnbekend ? occStart.getFullYear() - parse(ev.datum).getFullYear() : null;
