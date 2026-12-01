// Nederlandse feestdagen (berekend, zoals in de Weekplanner) + eigen feestdagen.
import { pad } from "./dates.js";

const k = (y, m, d) => { const t = new Date(y, m, d); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };

/** Standaard Nederlandse feestdagen voor jaar y: [{datum, naam}] */
export function builtin(y) {
  // Paasdatum (Meeus/Jones/Butcher)
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
    f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4), kk = c % 4, l = (32 + 2 * e + 2 * i - h - kk) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const em = Math.floor((h + l - 7 * m + 114) / 31) - 1, ed = ((h + l - 7 * m + 114) % 31) + 1;
  const E = (n = 0) => k(y, em, ed + n);
  const koning = new Date(y, 3, 27).getDay() === 0 ? k(y, 3, 26) : k(y, 3, 27);
  const list = [
    [k(y, 0, 1), "Nieuwjaarsdag"], [E(-2), "Goede Vrijdag"], [E(0), "Eerste Paasdag"], [E(1), "Tweede Paasdag"],
    [koning, "Koningsdag"], [E(39), "Hemelvaartsdag"], [E(49), "Eerste Pinksterdag"], [E(50), "Tweede Pinksterdag"],
    [k(y, 11, 25), "Eerste Kerstdag"], [k(y, 11, 26), "Tweede Kerstdag"]
  ];
  // n-de zondag van een maand
  const nthSunday = (m, n) => { const first = new Date(y, m, 1).getDay(); return k(y, m, 1 + ((7 - first) % 7) + (n - 1) * 7); };
  list.push([k(y, 4, 5), y % 5 === 0 ? "Bevrijdingsdag (vrije dag)" : "Bevrijdingsdag"]);
  list.push([k(y, 4, 4), "Dodenherdenking"]);
  list.push([nthSunday(4, 2), "Moederdag"]);
  list.push([nthSunday(5, 3), "Vaderdag"]);
  return list.map(([datum, naam]) => ({ datum, naam }));
}

/** Instellingen zoals overgenomen uit de Weekplanner (eigen feestdagen). */
export const DEFAULT = {
  custom: [
    { id: "hmv5poosp", name: "Sinterklaas", day: 5, month: 12 },
    { id: "hmv5pn57v", name: "Oudejaarsavond", day: 31, month: 12 }
  ],
  hidden: [],
  renamed: {}
};

const leap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Alle zichtbare feestdagen van jaar y, met herkomst. */
export function holidaysOf(y, cfg = DEFAULT) {
  const hidden = cfg.hidden || [], renamed = cfg.renamed || {};
  const out = builtin(y).map(x => {
    const base = x.naam.replace(/ \(.*\)$/, "");
    return { ...x, orig: base, naam: renamed[base] || x.naam, builtin: true, off: hidden.includes(base) };
  });
  for (const c of cfg.custom || []) {
    if (c.year && c.year !== y) continue;
    if (c.month === 2 && c.day === 29 && !leap(y)) continue;
    out.push({ datum: k(y, c.month - 1, c.day), naam: c.name, custom: c });
  }
  return out.sort((p, q) => p.datum.localeCompare(q.datum));
}
