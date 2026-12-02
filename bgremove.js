// Achtergrond van een portretfoto weghalen, op het toestel zelf (MediaPipe selfie-segmentatie).
// De foto wordt nergens heen gestuurd; alleen het model wordt eenmalig gedownload (~250 kB + wasm).
const VER = "0.10.14";
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

let segmenter = null;
async function getSegmenter() {
  if (segmenter) return segmenter;
  const vision = await import(`${BASE}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
  segmenter = await vision.ImageSegmenter.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate: "CPU" },
    runningMode: "IMAGE", outputCategoryMask: false, outputConfidenceMasks: true
  });
  return segmenter;
}

/**
 * Geeft het masker (0..1 = persoon) voor een afbeelding, op maximaal `max` pixels breed/hoog.
 * Resultaat: { canvas (verkleinde foto), mask: Float32Array, w, h }
 */
export async function personMask(img, max = 1024) {
  const seg = await getSegmenter();
  const r = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const w = Math.round((img.naturalWidth || img.width) * r), h = Math.round((img.naturalHeight || img.height) * r);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d").drawImage(img, 0, 0, w, h);
  const res = seg.segment(c);
  const m = res.confidenceMasks[0];
  let mask = m.getAsFloat32Array().slice();
  const mw = m.width, mh = m.height;
  m.close?.();
  // Richting controleren: de persoon staat meestal in het midden, de achtergrond aan de randen.
  let mid = 0, nm = 0, rand = 0, nr = 0;
  for (let y = 0; y < mh; y += 4) for (let x = 0; x < mw; x += 4) {
    const v = mask[y * mw + x];
    const inMid = x > mw * 0.35 && x < mw * 0.65 && y > mh * 0.25 && y < mh * 0.75;
    const opRand = x < mw * 0.08 || x > mw * 0.92 || y < mh * 0.06;
    if (inMid) { mid += v; nm++; } else if (opRand) { rand += v; nr++; }
  }
  if (nm && nr && rand / nr > mid / nm) for (let i = 0; i < mask.length; i++) mask[i] = 1 - mask[i];
  return { canvas: c, mask, w: mw, h: mh };
}

/** Zet de persoon op een effen achtergrondkleur. Geeft een canvas terug. */
export function composite({ canvas, mask, w, h }, kleur = "#ffffff", sterkte = 50) {
  // sterkte 0..100: hoe meer, hoe meer er als achtergrond wordt weggehaald (de grens schuift op)
  const mid = 0.15 + 0.7 * (Math.max(0, Math.min(100, sterkte)) / 100), lo = mid - 0.2;
  const out = document.createElement("canvas"); out.width = w; out.height = h;
  const g = out.getContext("2d");
  // persoon met zachte rand (masker als alfa, iets aangescherpt)
  const p = document.createElement("canvas"); p.width = w; p.height = h;
  const pg = p.getContext("2d");
  pg.drawImage(canvas, 0, 0, w, h);
  const d = pg.getImageData(0, 0, w, h);
  for (let i = 0; i < mask.length; i++) {
    let a = (mask[i] - lo) / 0.4; // zachte rand rond de gekozen grens
    a = a < 0 ? 0 : a > 1 ? 1 : a;
    d.data[i * 4 + 3] = Math.round(a * 255);
  }
  pg.putImageData(d, 0, 0);
  g.fillStyle = kleur; g.fillRect(0, 0, w, h);
  g.drawImage(p, 0, 0);
  return out;
}
