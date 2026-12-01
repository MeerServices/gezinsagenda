// Supermarktprijzen (open data van Checkjebon.nl) en productinfo (Open Food Facts).
const DATA_URL = "https://raw.githubusercontent.com/supermarkt/checkjebon/main/data/supermarkets.json";
const CACHE = "ga-prijzen";
const MAX_AGE = 3 * 864e5; // elke 3 dagen opnieuw ophalen

export const WINKELS = {
  ah: { naam: "AH", kleur: "#00a0e2", aanb: "https://www.ah.nl/bonus" },
  jumbo: { naam: "Jumbo", kleur: "#f7c600", aanb: "https://www.jumbo.com/aanbiedingen/nu" },
  lidl: { naam: "Lidl", kleur: "#0050aa", aanb: "https://www.lidl.nl/" },
  plus: { naam: "PLUS", kleur: "#68a51c", aanb: "https://www.plus.nl/aanbiedingen" },
  dirk: { naam: "Dirk", kleur: "#e30613", aanb: "https://www.dirk.nl/aanbiedingen" },
  hoogvliet: { naam: "Hoogvliet", kleur: "#e2001a", aanb: "https://www.hoogvliet.com/" },
  spar: { naam: "SPAR", kleur: "#00843d", aanb: "https://www.spar.nl/" },
  dekamarkt: { naam: "DekaMarkt", kleur: "#e3000b", aanb: "https://www.dekamarkt.nl/" },
  vomar: { naam: "Vomar", kleur: "#e30613", aanb: "https://www.vomar.nl/" },
  poiesz: { naam: "Poiesz", kleur: "#d6001c", aanb: "https://www.poiesz-supermarkten.nl/" }
};

export const norm = t => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9%]+/g, " ").trim();

let shops = null, loading = null, stamp = 0;
export const pricesDate = () => stamp ? new Date(stamp) : null;
export const pricesReady = () => !!shops;

function prepare(raw) {
  return raw.filter(s => s.d?.length && WINKELS[s.n]).map(s => ({
    id: s.n, naam: WINKELS[s.n].naam, url: s.u,
    p: s.d.filter(x => typeof x.p === "number" && x.p > 0).map(x => ({ n: x.n, l: x.l, p: x.p, s: x.s || "", k: " " + norm(x.n) + " " }))
  }));
}

/** Laadt de prijzen (uit de cache op het toestel, of eens per 3 dagen van internet). */
export function loadPrices(force = false) {
  if (shops && !force) return Promise.resolve(shops);
  if (loading) return loading;
  loading = (async () => {
    const cache = "caches" in window ? await caches.open(CACHE) : null;
    let saved = 0; try { saved = +localStorage.getItem("ga-prijzen-tijd") || 0; } catch { }
    let res = !force && cache ? await cache.match(DATA_URL) : null;
    if (!res || Date.now() - saved > MAX_AGE) {
      try {
        const fresh = await fetch(DATA_URL, { cache: "no-store" });
        if (fresh.ok) {
          if (cache) await cache.put(DATA_URL, fresh.clone());
          saved = Date.now(); try { localStorage.setItem("ga-prijzen-tijd", String(saved)); } catch { }
          res = fresh;
        }
      } catch (e) { if (!res) throw e; } // offline: oude cache gebruiken
    }
    shops = prepare(await res.json());
    stamp = saved;
    return shops;
  })().finally(() => { loading = null; });
  return loading;
}

/** Inhoud omzetten naar gram/ml/stuks, bv. "0,75 l" → {n:750, u:"ml"}. */
export function parseSize(t) {
  const m = norm(String(t).replace(",", ".")).replace(/(\d) (\d)/, "$1.$2").match(/(\d+(?:\.\d+)?)\s*(kg|kilo|g|gr|gram|l|liter|ltr|ml|cl|stuks|st|stuk)\b/);
  if (!m) return null;
  let n = parseFloat(m[1]); const u = m[2];
  if (u === "kg" || u === "kilo") return { n: n * 1000, u: "g" };
  if (/^(g|gr|gram)$/.test(u)) return { n, u: "g" };
  if (/^(l|liter|ltr)$/.test(u)) return { n: n * 1000, u: "ml" };
  if (u === "cl") return { n: n * 10, u: "ml" };
  if (u === "ml") return { n, u: "ml" };
  return { n, u: "st" };
}

/**
 * Zoekt per supermarkt het best passende product. Alle woorden van de zoekterm moeten
 * in de productnaam voorkomen; kortere namen (dichter bij de zoekterm) winnen, daarna de prijs.
 * Is de gewenste inhoud bekend, dan wordt de prijs omgerekend naar die inhoud.
 */
export function matchItem(query, wantSize) {
  if (!shops) return [];
  const words = norm(query).split(" ").filter(w => w.length > 1 || /\d/.test(w));
  if (!words.length) return [];
  const want = wantSize ? parseSize(wantSize) : null;
  const out = [];
  for (const s of shops) {
    let best = null, bestScore = Infinity;
    for (const x of s.p) {
      if (!words.every(w => x.k.includes(" " + w))) continue;
      const extra = x.k.length - words.join(" ").length;
      let price = x.p, omgerekend = false;
      if (want) {
        const sz = parseSize(x.s || x.n);
        if (sz && sz.u === want.u && sz.n > 0) { price = x.p * want.n / sz.n; omgerekend = Math.abs(sz.n - want.n) > 0.01; }
      }
      const score = extra * 0.08 + price; // korte naam en lage prijs
      if (score < bestScore) { bestScore = score; best = { winkel: s.id, naam: s.naam, product: x.n, inhoud: x.s, prijs: price, stukprijs: x.p, omgerekend, link: s.url + x.l }; }
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => a.prijs - b.prijs);
}

/** Productinfo bij een barcode (Open Food Facts). */
export async function lookupBarcode(code) {
  const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_nl,brands,quantity,image_front_small_url`);
  if (!r.ok) return null;
  const j = await r.json();
  if (j.status !== 1 || !j.product) return null;
  const p = j.product;
  return {
    naam: (p.product_name_nl || p.product_name || "").trim(),
    merk: (p.brands || "").split(",")[0].trim(),
    inhoud: (p.quantity || "").trim(),
    foto: p.image_front_small_url || "",
    barcode: code
  };
}

// ---------------------------------------------------------------- barcode scannen
let zxing = null;
async function loadZxing() {
  if (zxing) return zxing;
  await new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js";
    s.onload = res; s.onerror = () => rej(new Error("De scanner kon niet worden geladen."));
    document.head.appendChild(s);
  });
  zxing = window.ZXing;
  return zxing;
}

/** Start de camera in <video> en geeft de eerste gevonden barcode terug. stop() beëindigt. */
export function startScan(video) {
  let stopped = false, stream = null, reader = null;
  const stop = () => {
    stopped = true;
    try { reader?.reset(); } catch { }
    stream?.getTracks().forEach(t => t.stop());
    video.srcObject = null;
  };
  const result = (async () => {
    if ("BarcodeDetector" in window) {
      const det = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] });
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      video.srcObject = stream; await video.play();
      while (!stopped) {
        try { const c = await det.detect(video); if (c.length) { const v = c[0].rawValue; stop(); return v; } } catch { }
        await new Promise(r => setTimeout(r, 200));
      }
      return null;
    }
    const Z = await loadZxing();
    reader = new Z.BrowserMultiFormatReader();
    return await new Promise((res, rej) => {
      reader.decodeFromConstraints({ video: { facingMode: "environment" } }, video, (r, err) => {
        if (stopped) return;
        if (r) { const v = r.getText(); stop(); res(v); }
      }).catch(rej);
    });
  })();
  return { result, stop };
}
