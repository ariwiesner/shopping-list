// Store catalogs: loading, product search and price estimates.
//
// Catalog files are built daily by scripts/build_catalog.py (GitHub Action) and
// published on the `catalog-data` branch. On localhost we read ./catalog/ instead,
// so you can test with files built locally.
//
// Item pricing, in order of precedence:
//   1. manual   - the user typed a price for the item
//   2. exact    - the item is linked to a product (barcode) found in this store
//   3. estimate - typical (median) price of products whose name starts with the item's name
//   4. none     - nothing similar in this store

const REMOTE = "https://raw.githubusercontent.com/ariwiesner/shopping-list/catalog-data/";
const LOCAL = "catalog/";
const BASE = ["localhost", "127.0.0.1"].includes(location.hostname) ? LOCAL : REMOTE;
const CACHE = "basket-catalog-v1";
const hasCaches = typeof caches !== "undefined";

export async function fetchJson(path) {
  const url = BASE + path;
  try {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    if (hasCaches) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(url, copy)).catch(() => {});
    }
    return await res.json();
  } catch (e) {
    // Offline: fall back to the last copy we saved.
    if (hasCaches) {
      const hit = await (await caches.open(CACHE)).match(url);
      if (hit) return hit.json();
    }
    throw e;
  }
}

// ---------- Hebrew-friendly text matching ----------
export const norm = (s) =>
  String(s || "").toLowerCase()
    .replace(/["'״׳`]/g, "")
    .replace(/[^\p{L}\p{N}%.]+/gu, " ")
    .trim();

// Rough Hebrew stem so singular/plural match: עגבניות/עגבניה → עגבני, ביצים/ביצה → ביצ
// Once a suffix is cut, the new last letter takes its final form, as it would in the
// singular: "מלפפונים" → "מלפפונ" → "מלפפון", the same as "מלפפון" itself.
const FINAL = { "נ": "ן", "מ": "ם", "צ": "ץ", "פ": "ף", "כ": "ך" };
const final = (w) => w.slice(0, -1) + (FINAL[w.slice(-1)] || w.slice(-1));
export function stem(w) {
  if (w.length >= 4 && /(ים|ות)$/.test(w)) return final(w.slice(0, -2));
  if (w.length >= 4 && /ה$/.test(w)) return final(w.slice(0, -1));
  if (w.length >= 5 && /ת$/.test(w)) return final(w.slice(0, -1)); // "גלידת" (construct) = "גלידה"
  return w;
}
const words = (s) => norm(s).split(" ").filter(Boolean);

// Words that don't change what a product *is*: "בננה מובחרת" is just a banana,
// "בצל יבש" is a regular onion, "גזר בתפזורת" is loose carrots.
const FILLER = new Set([
  "מובחר", "מובחרת", "מובחרים", "טרי", "טריה", "טריים", "טריות", "בתפזורת", "תפזורת",
  "רגיל", "רגילה", "רגילים", "רגילות", "יבש", "יבשה", "במשקל", "משקל", "לקג", "קג", "ק.ג", "ק", "יח", "יח.", "יחידה", "יחידות",
  "ארוז", "ארוזה", "ארוזים", "ארוזות", "גרם", "גר", "ג", "ליטר", "ל", "מל",
]);
// Packaging: "קופסאת גלידה" is ice cream, "תבנית ביצים" is eggs.
const PACKAGING = new Set([
  "קופסה", "קופסא", "קופסת", "קופסאת", "קופסאות", "תבנית", "תבניות", "חבילה", "חבילת", "חבילות", "בקבוק", "בקבוקי",
  "בקבוקים", "שקית", "שקיות", "מארז", "מארזי", "פחית", "פחיות", "קרטון", "קרטוני", "צנצנת", "גביע", "גביעי", "מגש",
  "אריזה", "אריזת", "שלישיית", "רביעיית", "שישיית",
]);
PACKAGING.forEach((w) => FILLER.add(w));

// Ways chains write the same detail: egg sizes as letters or words, spelling variants.
const SYNONYMS = {
  l: ["l", "גדול", "גדולה", "גדולות", "לארג"], m: ["m", "בינוני", "בינונית", "בינוניות", "מדיום"],
  xl: ["xl", "ענק", "ענקית", "ענקיות"], s: ["s", "קטן", "קטנה", "קטנות"],
  "פרווה": ["פרווה", "פרוה"], "פרוה": ["פרווה", "פרוה"],
  "מספר": ["מספר", "מס", "no"], "מס": ["מספר", "מס", "no"],
};
// Both ways: "בינוני" finds "M" as "M" finds "בינוני".
for (const list of Object.values({ ...SYNONYMS })) for (const w of list) if (!SYNONYMS[w]) SYNONYMS[w] = list;
// Query words the stemmer left alone ("חלב") must appear as-is in a product name:
// otherwise "חלב" would match "חלבה" (halva), whose stem is also "חלב".
const unstemmed = (s) => words(s).filter((w) => !FILLER.has(w) && stem(w) === w);
const hasWords = (name, need) => { if (!need.length) return true; const ws = words(name); return need.every((w) => ws.includes(w)); };
const coreOf = (s) => {
  const all = words(s);
  const core = all.filter((w) => !FILLER.has(w)).map(stem).sort();
  return { core, filler: all.length - core.length };
};

// ---------- Loading ----------
let indexPromise = null;
const chains = new Map(); // id -> Promise<catalog>

export function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetchJson("index.json").catch((e) => { indexPromise = null; throw e; });
  }
  return indexPromise;
}

// A chain file → a searchable catalog. (loadChain caches it; the price-comparison
// worker calls this directly so each chain can be dropped from memory after use.)
export function parseChain(doc) {
  const byCode = new Map();
  const entries = doc.items.map(([code, name, price, brand, weighted]) => {
    const it = { code, name, price, brand, weighted: !!weighted };
    byCode.set(code, it);
    const { core, filler } = coreOf(name);
    return { it, stems: words(name).map(stem), coreKey: core.join(" "), filler };
  });
  // Deals: { code: [minQty, total, promoIdx, basketMin?] } for everyone, and club-only.
  const deals = new Map(Object.entries(doc.deals || {}));
  const club = new Map(Object.entries(doc.club || {}));
  return { ...doc, byCode, entries, deals, club, promos: doc.promos || [], estimates: new Map(), resolved: new Map() };
}

export function loadChain(id) {
  if (!chains.has(id)) {
    const p = fetchJson(`${encodeURIComponent(id)}.json`).then(parseChain);
    p.catch(() => chains.delete(id));
    chains.set(id, p);
  }
  return chains.get(id);
}

// Products sold at two chains or more (common.json, built daily), for choosing a product
// while typing an item, whichever store is selected. A searchable catalog whose products
// also carry chains (the chain ids that sell it) and price (the lowest price anywhere).
let commonPromise = null;
export function loadCommon() {
  if (!commonPromise) {
    commonPromise = fetchJson("common.json").then((doc) => {
      const cat = parseChain({ items: doc.items.map(([code, name, , price]) => [code, name, price, "", 0]) });
      doc.items.forEach(([code, , mask]) => {
        cat.byCode.get(code).chains = doc.chains.filter((_, k) => mask & (1 << k));
      });
      return cat;
    }).catch((e) => { commonPromise = null; throw e; });
  }
  return commonPromise;
}

// ---------- Branches ----------
// Chain files carry each product's *common* price; a branch file lists only the
// prices that differ in that branch. withBranch() returns a catalog with those applied.
// Rows: [id, name, city, itemCount, address, lat?, lon?, precision?]
// precision "a" = located by street address, "c" = only the city is known.
export const parseStores = (d) =>
  d.stores.map(([id, name, city, count, address, lat, lon, prec]) => ({
    id, name, city: city || "", count, address: address || "",
    ...(typeof lat === "number" ? { lat, lon, prec } : {}),
  }));

const storeLists = new Map();
export function loadStores(chainId) {
  if (!storeLists.has(chainId)) {
    const p = fetchJson(`${encodeURIComponent(chainId)}/stores.json`).then(parseStores);
    p.catch(() => storeLists.delete(chainId));
    storeLists.set(chainId, p);
  }
  return storeLists.get(chainId);
}

// The chain catalog with one branch's differing prices applied.
// The chain catalog with one branch's differing prices (and deals) applied.
// dealDiff / clubDiff: { code: deal | 0 } (0 = this branch doesn't run the chain's deal).
export function applyBranch(cat, storeId, diff, dealDiff = {}, clubDiff = {}) {
  const withDiff = (base, d) => {
    if (!d || !Object.keys(d).length) return base;
    const m = new Map(base);
    for (const [code, v] of Object.entries(d)) if (v) m.set(code, v); else m.delete(code);
    return m;
  };
  const deals = withDiff(cat.deals || new Map(), dealDiff);
  const club = withDiff(cat.club || new Map(), clubDiff);
  const byCode = new Map();
  const entries = cat.entries.map((e) => {
    const price = diff[e.it.code];
    const it = price === undefined ? e.it : { ...e.it, price };
    byCode.set(it.code, it);
    return it === e.it ? e : { ...e, it };
  });
  return { ...cat, branch: storeId, byCode, entries, deals, club, estimates: new Map(), resolved: new Map() };
}

const branchCats = new Map(); // `${chain}/${store}` -> Promise<catalog>
export function loadBranch(cat, storeId) {
  const key = `${cat.id}/${storeId}`;
  if (!branchCats.has(key)) {
    const p = fetchJson(`${encodeURIComponent(cat.id)}/${encodeURIComponent(storeId)}.json`)
      .then(({ p: diff, d, c }) => applyBranch(cat, storeId, diff, d, c));
    p.catch(() => branchCats.delete(key));
    branchCats.set(key, p);
  }
  return branchCats.get(key);
}

// ---------- Search ----------
// Every query word must match the start of some word in the product name.
// Exact word matches score higher, and a match on the product's first word highest.
// Packaging words are ignored ("תבנית ביצים" = "ביצים") and egg sizes etc. are equivalent
// (SYNONYMS). If no product has every word, the closest ones are shown: those with the
// first word and as many of the others as possible.
export function search(cat, query, limit = 40) {
  let qw = words(query);
  const content = qw.filter((w) => !PACKAGING.has(w));
  if (content.length) qw = content;
  if (!qw.length) return [];
  const q = qw.map((w) => (SYNONYMS[w] || [w]).map(stem));
  const scan = (allowMissing) => {
    const out = [];
    for (const e of cat.entries) {
      let score = 0, missing = 0;
      for (const [k, variants] of q.entries()) {
        let best = 0;
        for (let i = 0; i < e.stems.length; i++) {
          const w = e.stems[i];
          for (const t of variants) {
            const s = w === t ? 3 : w.startsWith(t) && !(/^\d/.test(t) && /[\d.]/.test(w.charAt(t.length))) ? 1 : 0;
            if (s) best = Math.max(best, s + (i === 0 ? 2 : 0));
          }
        }
        if (!best) {
          if (allowMissing && k > 0) { missing++; continue; }
          score = 0; break;
        }
        score += best;
      }
      if (score) out.push({ e, score: score - missing * 10 });
    }
    return out;
  };
  let out = scan(false);
  if (!out.length && q.length > 1) out = scan(true);
  // Best match first; packaged products before sold-by-weight (per-kg) ones; then shorter names.
  out.sort((a, b) => b.score - a.score || a.e.it.weighted - b.e.it.weighted
    || a.e.it.name.length - b.e.it.name.length || a.e.it.price - b.e.it.price);
  return out.slice(0, limit).map((x) => x.e.it);
}

// Basic products: what a plain word means when nobody says more. "חלב" is ordinary 3% milk
// in a litre, not goat's milk or vanilla milk; "עגבניות" are loose tomatoes, not canned or
// cherry; "לחם" is the regular sliced bread. For each word: the product's first words (head),
// what it can't be (not), and what to prefer if there is any (prefer, in order). Among what's
// left, the middle price, the same way at every chain.
const BASICS = [
  { keys: ["חלב"], head: /^חלב /, not: /עזים|סויה|שקד|שיבולת|אורז|קוקוס|עמיד|לקט|מועשר|וניל|קפה|שוקו|בטעם|אבקה|מרוכז|נטו|הקצפה|אורגני|טבעי|3\.8|קרמל|תות|בננה/, prefer: [/3%/, /(^|[^\d.])1 ?(ל|ליטר)(\s|$)/] },
  { keys: ["לחם"], head: /^לחם /, not: /שום|גלוטן| קל|מלא|קפוא|כוסמין|שיפון|דגנים|בריאות|מחמצת|שחור/, prefer: [/אחיד/, /פרוס/] },
  { keys: ["עגבניות", "עגבניה", "עגבנייה"], weighted: true, head: /^עגבני/, not: /שרי|תמר|אורגני|ארוז|קרטון|ירדן|מגי|אשכול|בייבי/, prefer: [/^עגבני(ה|יה|ות)$/] },
  { keys: ["מלפפונים", "מלפפון"], weighted: true, head: /^מלפפו/, not: /בייבי|מיני|ארוז|אורגני|חמוצ|כבוש/, prefer: [/^מלפפו(ן|נים)$/] },
  { keys: ["בצל", "בצלים"], weighted: true, head: /^בצל/, not: /ירוק|סגול|שאלוט|אורגני|ארוז|מטוגן|אבקה/, prefer: [/^בצל( יבש)?$/] },
  { keys: ["גזר"], weighted: true, head: /^גזר/, not: /בייבי|גמדי|ארוז|אורגני|מגורר|דק|מקלות|קלוף|שטראוס/, prefer: [/^גזר$/] },
  { keys: ["תפוחי אדמה", "תפוח אדמה", "תפוא"], weighted: true, head: /^תפו?ח(י)? אדמה/, not: /אורגני|ארוז|בייבי|מיני|קפוא|צ.יפס|פירה/, prefer: [/^תפו?ח(י)? אדמה$/] },
  { keys: ["בננות", "בננה"], weighted: true, head: /^בננ/, not: /אורגני|ארוז|מיובש|צ.יפס/, prefer: [/^בננ(ה|ות)$/] },
  { keys: ["ביצים"], head: /^ביצ(ים|י משק)/, not: /שוקו|קינדר|הפתעה|בון|אומגה|חופש|אורגני|שליו/, prefer: [/(^|\s)L(\s|$)/, /(^|\D)12(\D|$)/] },
  { keys: ["קוטג", "קוטג׳", "קוטג'"], head: /^קוטג/, not: /עזים|זית|בטעם|עם /, prefer: [/5%/, /250/] },
  { keys: ["גבינה לבנה"], head: /^גבינה לבנה/, not: /עזים|כבשים|בטעם|עם /, prefer: [/5%/, /250/] },
  { keys: ["חמאה"], head: /^חמאה/, not: /מלוחה|שום|תבלינ|עזים|צמחית|נמרחת/, prefer: [/200/] },
  { keys: ["סוכר"], head: /^סוכר/, not: /חום|דמרה|אבק|קנים|ונילי|ללא|ממתיק|מוסקובדו|קוביות/, prefer: [/לבן/, /1 ?ק/] },
  { keys: ["קמח"], head: /^קמח/, not: /מלא|כוסמין|תופח|תירס|אורז|ללא|שקדים|מצה|תפוח|שיבולת/, prefer: [/לבן|חיטה/, /1 ?ק/] },
  { keys: ["אורז"], head: /^אורז/, not: /מלא|פריך|פציח|קפוא|תערובת|פראי|סושי|ציפוי|מוכן/, prefer: [/פרסי/, /1 ?ק/] },
  { keys: ["חזה עוף"], head: /חזה עוף/, not: /פרוס|נקניק|מעושן|שניצל|מתובל|ממולא|צלוי|קבב|מבושל/, prefer: [/^חזה עוף/, /טרי/] },
  { keys: ["במבה"], head: /^במבה/, not: /ביסלי|בסלי|מילוי|נוגט|מאנצ|חמוץ|חריף|מתוק|יום הולדת|מיקס|מארז|\*|חלו?בה|חלוה|שמש|פרו|PRO|אייס|קפה|תות|בננה|ספייסי|מסיבמבה|ברביקיו|צ.דר|הפתעה|וופל|קרם|אוורירית|אורירית/i, prefer: [/(^|\D)80 ?(ג|גר|גרם)/] },
  { keys: ["שמן"], head: /^שמן (קנולה|סויה|חמניות)/, not: /תרסיס|ספריי/, prefer: [/קנולה/, /(^|[^\d.])1 ?(ל|ליטר)(\s|$)/] },
];
const BASIC_BY_KEY = new Map(BASICS.flatMap((b) => b.keys.map((k) => [norm(k), b])));
export const basicWords = () => BASICS.map((b) => b.keys[0]);
// Loose produce: not a sack or a pack of some size, nor cooked/canned/frozen ("גזר 10 ק"ג", "תפוחי אדמה 200 גרם").
const PACKED = /\d+(\.\d+)? ?(גרם|גר|ג'|ג׳|ק"ג|ק״ג|קג|קילו)|שקית|מארז|רשת|מבושל|פרוס|חמוצ|כבוש|שימור|קפוא|מרוסק|קצוצ|מיובש|רסק|מבושל/;
function basicPool(cat, rule) {
  const fits = (p) => rule.head.test(p.name) && !rule.not?.test(p.name) && !(rule.weighted && PACKED.test(p.name));
  let pool = cat.entries.map((e) => e.it).filter((p) => fits(p) && (rule.weighted === undefined || !!p.weighted === rule.weighted));
  if (!pool.length && rule.weighted) pool = cat.entries.map((e) => e.it).filter(fits);
  for (const want of rule.prefer || []) {
    const better = pool.filter((p) => want.test(p.name));
    if (better.length) pool = better;
  }
  return pool.sort((a, b) => a.price - b.price);
}
function basicProduct(cat, rule) {
  const pool = basicPool(cat, rule);
  return pool.length ? pool[Math.floor((pool.length - 1) / 2)] : null;
}

// The product an item name clearly means, or null if it's ambiguous.
// "בננה" → the store's product named "בננה" (or "בננה מובחרת"); "גבינה" → null (dozens of kinds).
// A basic word ("חלב") → its ordinary product (above).
export function resolve(cat, name) {
  const key = norm(name);
  if (cat.resolved.has(key)) return cat.resolved.get(key);
  const basic = BASIC_BY_KEY.get(key);
  if (basic) {
    const p = basicProduct(cat, basic);
    if (p) { cat.resolved.set(key, p); return p; }
  }
  const { core } = coreOf(name);
  let product = null;
  if (core.length) {
    const coreKey = core.join(" ");
    const need = unstemmed(name);
    const cands = cat.entries.filter((e) => e.coreKey === coreKey && hasWords(e.it.name, need));
    if (cands.length) {
      // Prefer the plainest name ("בננה" over "בננה ארוזה"), then loose produce, then the middle price.
      const minFiller = Math.min(...cands.map((c) => c.filler));
      const plain = cands.filter((c) => c.filler === minFiller).map((c) => c.it);
      const loose = plain.filter((p) => p.weighted);
      const pool = (loose.length ? loose : plain).sort((a, b) => a.price - b.price);
      product = pool[Math.floor((pool.length - 1) / 2)];
      // A per-kg product far pricier than the packaged ones of that name is a bulk or deli
      // item (coffee beans at ₪120/kg vs ₪20 jars), not what a plain "קפה" means.
      if (product.weighted) {
        const packed = estimatePool(cat, name).filter((p) => !p.weighted).map((p) => p.price).sort((a, b) => a - b);
        if (packed.length >= 3 && product.price > 3 * packed[packed.length >> 1]) product = null;
      }
    }
  }
  cat.resolved.set(key, product);
  return product;
}

// The products a vague item name like "גבינה" could mean.
// Prefers packaged products; per-kg prices only if that's all there is (e.g. produce).
//
// Matching is strict about WHAT the product is and flexible about the details, since
// every chain words (and shortens) names differently: "קופסאת גלידה פרווה וניל" is sold
// as "גלידה לה קרמריה וניל", "תבנית ביצים 12 L" as "ביצים 12 יח גדולות".
//   - Packaging words are ignored; egg sizes and spelling variants are equivalent.
//   - The product word (the first word, "גלידה") must match.
//   - The details ("פרווה", "וניל") are scored: the products matching the most of them win.
// The pool says how good the match was: fit "all" (every detail), "partial" (some), or
// "general" (just the product word), and which details were not found (missing).
// A number must match as a whole number: "5" is not "500".
const has = (e, w) => (SYNONYMS[w] || [w]).map(stem).some((v) => /^\d/.test(v)
  ? e.stems.some((s) => s.startsWith(v) && !/[\d.]/.test(s.charAt(v.length)))
  : e.stems.some((s) => s.startsWith(v)));

export function estimatePool(cat, name) {
  const all = words(name).filter((w) => !FILLER.has(w));
  if (!all.length) return [];
  const head = all[0], headStem = stem(head), rest = all.slice(1);
  const exact = headStem === head ? head : null; // unstemmed ("חלב"): must appear as-is, not "חלבה"
  const prefer = (list) => { const packaged = list.filter((p) => !p.weighted); return packaged.length ? packaged : list; };
  const pick = (cands) => {
    if (!cands.length) return null;
    const scored = cands.map((e) => ({ e, hits: rest.filter((w) => has(e, w)) }));
    const best = Math.max(...scored.map((x) => x.hits.length));
    const top = scored.filter((x) => x.hits.length === best);
    const pool = prefer(top.map((x) => x.e.it));
    pool.fit = best === rest.length ? "all" : best > 0 ? "partial" : "general";
    pool.missing = rest.filter((w) => !top[0].hits.includes(w));
    return pool;
  };
  // Names that start with the product word, then (brand first: "תנובה חלב") contain it anywhere.
  return pick(cat.entries.filter((e) => e.stems[0] === headStem && (!exact || words(e.it.name)[0] === exact)))
    || pick(cat.entries.filter((e) => e.stems.includes(headStem) && (!exact || words(e.it.name).includes(exact))))
    || Object.assign(prefer(search(cat, all.join(" "), 15)), { fit: "all", missing: [] });
}

// The same product at every chain, for a general item ("קוקה קולה", "שמן").
// Each chain sells a different mix of products, so the typical price of "whatever
// matches" isn't comparable between chains (one has more premium oils, another prices a
// six-pack). Instead: the products (real barcodes) that match the item at most chains;
// the most widely sold, and among those a typical one, comes first. Each chain is then
// priced on the first of them it has, so stores are compared on the very same product.
// Returns [] when no product is sold at enough chains (fresh produce, deli: in-store codes).
const realBarcode = (code) => /^\d{12,14}$/.test(code) && !/^0*2/.test(code); // 2…: in-store codes
// How far a product is from the plain thing: its words beyond the item's own, the brand,
// sizes and packaging. "במבה אסם 80 גרם" → 0, "במבה במילוי נוגט" → 2.
// Brand words come from every chain's brand field (some chains leave it empty).
// Words that just say "the regular kind" don't count either.
const PLAIN = new Set(["קלאסי", "קלאסית", "קלאסיק", "מקורי", "מקורית", "בודד", "בודדת"]);
function extraStems(name, query, brands) {
  const q = words(query).map(stem);
  return words(name).filter((w) => !FILLER.has(w) && !PLAIN.has(w) && !/\d/.test(w) && w.length > 1)
    .map(stem).filter((s) => !brands.has(s) && !q.some((t) => s.startsWith(t)));
}
const extraWords = (name, query, brands) => extraStems(name, query, brands).length;
function likeName(names, brands) {
  const counts = new Map();
  for (const n of names) new Set(words(n).map(stem)).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1));
  const fullest = names.reduce((a, b) => (b.length > a.length ? b : a));
  return words(fullest).filter((w) => !brands.has(stem(w)) && counts.get(stem(w)) >= Math.max(2, names.length / 2)).join(" ");
}
// What one chain offers for a general item, kept small so the comparison can gather it
// chain by chain without holding every catalog in memory at once.
// A basic word ("לחם", "חלב") offers only its ordinary products (regular bread, 3% milk), so
// the comparison is on one of those and never on rye bread or lactose-free milk.
export function chainOffer(cat, name) {
  const plain = resolve(cat, name);
  const rule = BASIC_BY_KEY.get(norm(name));
  const pool = rule ? Object.assign(basicPool(cat, rule), { fit: "all" }) : estimatePool(cat, name);
  return {
    plain: plain ? { loose: plain.weighted || !realBarcode(plain.code) } : null,
    products: !pool.length || pool.fit === "general" ? [] // only the product word matched
      : pool.filter((p) => !p.weighted && realBarcode(p.code)).map((p) => [p.code, p.name, p.price, p.brand || ""]),
  };
}
export const referenceProducts = (cats, name) => referencesFrom(cats.map((cat) => chainOffer(cat, name)), name);

export function referencesFrom(offers, name) {
  if (offers.length < 2) return [];
  // Fresh produce and the like: the plain product is sold loose, by weight, under
  // in-store codes. There, each chain's own plain product is the right comparison.
  const plain = offers.map((o) => o.plain).filter(Boolean);
  if (plain.length && plain.filter((p) => p.loose).length >= plain.length / 2) return [];
  const byCode = new Map(); // code -> { code, name, n, prices, names }
  const brands = new Set();
  for (const o of offers) {
    for (const [code, pname, price, brand] of o.products) {
      const r = byCode.get(code) || { code, name: pname, n: 0, prices: [], names: [] };
      r.n++; r.prices.push(price); r.names.push(pname);
      words(brand).forEach((w) => brands.add(stem(w)));
      byCode.set(code, r);
    }
  }
  const need = Math.max(2, Math.ceil(offers.length / 2));
  const wide = [...byCode.values()].filter((r) => r.n >= need);
  if (!wide.length) return [];
  // How common each describing word is among everything matching the item: many brands
  // sell "סוכר לבן", few sell "סוכר דמררה", so white sugar is the usual kind.
  const freq = new Map();
  for (const r of byCode.values()) new Set(r.names.flatMap((n) => extraStems(n, name, brands))).forEach((t) => freq.set(t, (freq.get(t) || 0) + 1));
  for (const r of wide) {
    r.typical = r.prices.sort((a, b) => a - b)[r.prices.length >> 1];
    // Chains shorten names differently ("קפה נמס עלית טעם וני"): the plainest wording counts.
    r.extra = Math.min(...r.names.map((n) => extraWords(n, name, brands)));
    const st = extraStems(r.names.reduce((a, b) => (b.length > a.length ? b : a)), name, brands);
    r.usual = st.length ? Math.min(...st.map((t) => freq.get(t) || 0)) : Infinity;
  }
  // The most widely sold products (allowing one chain less, so there's a choice), so
  // nearly every store is priced on the very same product; among them the plain ones
  // (one describing word more than the plainest is fine: "קמח לבן מנופה" is plain flour,
  // "קמח שקדים" is not, yet each has a word or two) and of those the cheapest: someone
  // who writes "שמן" or "קמח" means the everyday one.
  const maxN = Math.max(...wide.map((r) => r.n));
  const widest = wide.filter((r) => r.n >= maxN - 1);
  const minExtra = Math.min(...widest.map((r) => r.extra));
  const score = (r) => (r.n >= maxN - 1 ? (r.extra <= minExtra + 1 ? 0 : 1) : 2);
  // Not the cheapest (that's the smallest pack: 100 g cottage cheese) nor a premium one:
  // the middle price (median) of the plain ones.
  const top = wide.filter((r) => score(r) === 0).sort((a, b) => a.typical - b.typical);
  const target = top[Math.floor((top.length - 1) / 2)].typical;
  // Among the plain ones, the usual kind first (its rarest describing word is the most common).
  const usualTop = Math.max(...top.map((r) => r.usual));
  const kind = (r) => (score(r) === 0 && r.usual >= usualTop / 2 ? 0 : 1);
  return wide.sort((a, b) => score(a) - score(b) || kind(a) - kind(b)
    || Math.abs(a.typical - target) - Math.abs(b.typical - target) || b.n - a.n)
    .map((r) => ({ code: r.code, name: r.name, n: r.n, top: score(r) === 0, price: r.typical,
      // What it is, for finding the closest stand-in: words without brand and packaging.
      desc: [...new Set(r.names.flatMap((n) => words(n)).filter((w) => !FILLER.has(w) && !PLAIN.has(w) && !brands.has(stem(w)) && w.length > 1).map(stem))],
      // What it is without the brand ("סוכר לבן 1 קג"), to find the same thing under
      // another brand where this one isn't sold: the words most chains' names share
      // (chains cut names short, "ביצים M רגילות 12 י"), in the fullest name's order.
      like: likeName(r.names, brands) }));
}

// A general item priced at one store against the reference product: that very product
// when the store sells it; else this store's product matching every detail of it (its own
// brand of the same thing); else the usual estimate.
export function priceByReference(cat, item, refs, opts = {}) {
  if (!refs.length) return priceItem(cat, item, null, opts);
  const main = refs[0];
  if (cat.byCode.has(main.code)) {
    return { ...priceItem(cat, { ...item, barcode: main.code }, null, opts), reference: true };
  }
  // The closest widely sold product this store has: same description and size, at least
  // mostly ("ביצים M 12 רגילות" for "ביצים M רגילות 12 יח"), and not a far price.
  const sim = (r) => {
    const a = new Set(main.desc), b = new Set(r.desc);
    const both = [...a].filter((x) => b.has(x)).length;
    return both / (a.size + b.size - both || 1);
  };
  const marks = kashrut(main.name);
  const keeps = (name) => marks.every((m) => kashrut(name).includes(m));
  const near = refs.slice(1).filter((r) => cat.byCode.has(r.code) && keeps(r.name) && r.price <= main.price * 1.6 && r.price >= main.price / 1.6)
    .map((r) => ({ r, s: sim(r) })).filter((x) => x.s >= 0.5)
    .sort((a, b) => b.s - a.s || Math.abs(a.r.price - main.price) - Math.abs(b.r.price - main.price))[0];
  if (near) return { ...priceItem(cat, { ...item, barcode: near.r.code }, null, opts), reference: true, similar: true };
  if (main.like) {
    const qty = item.qty || 1, like = [main.like, ...marks.filter((m) => !kashrut(main.like).includes(m))].join(" ");
    const auto = resolve(cat, like);
    if (auto) {
      const deal = dealFor(cat, auto, qty, opts);
      return { kind: "exact", unit: auto.price, total: deal?.applied ? deal.total : round(auto.price * qty), regular: round(auto.price * qty),
        deal, product: auto, weighted: auto.weighted, auto: true, similar: true };
    }
    const est = estimate(cat, like);
    if (est && est.fit === "all") return { kind: "estimate", unit: est.price, total: round(est.price * qty), ...est, similar: true };
  }
  return priceItem(cat, item, null, opts);
}

// Kashrut marks in a product name (normalized): a stand-in must carry the same ones, so a
// kosher product is never replaced by one that isn't (or by a lower certification).
const KASHRUT = { "מהדרין": "מהדרין", "בדצ": "בדצ", "בדץ": "בדצ", "גלאט": "גלאט", "עדח": "עדח", "לנדא": "לנדא", "לפסח": "לפסח", "כשלפ": "לפסח", "רובין": "רובין" };
export function kashrut(name) {
  return [...new Set(words(name || "").map((w) => KASHRUT[w]).filter(Boolean))];
}

// Typical price for a vague item name like "גבינה".
export function estimate(cat, name) {
  const key = norm(name);
  if (cat.estimates.has(key)) return cat.estimates.get(key);
  const pool = estimatePool(cat, name);
  let result = null;
  if (pool.length) {
    const prices = pool.map((p) => p.price).sort((a, b) => a - b);
    const at = (f) => prices[Math.min(prices.length - 1, Math.floor(f * prices.length))];
    result = { price: at(0.5), low: at(0.1), high: at(0.9), count: pool.length, weighted: pool.every((p) => p.weighted),
      fit: pool.fit || "all", missing: pool.missing || [] };
  }
  cat.estimates.set(key, result);
  return result;
}

// Price info for one list item in a loaded catalog (cat may be null).
// choice: a remembered product for this item name ({ code, name }) or null.
// The deal for a product, worked out for the amount on the list.
// opts.club: the shopper is a club member here; opts.basket: the list's total, for deals
// that need a minimum basket ("מעל ₪75"). Returns null when there's no deal, else
// { m, t, desc, club, basket, applied, total, saving, clubHint } where total is the price
// for qty with the deal (or without it when it doesn't apply), and clubHint is a better
// club-only deal the shopper could get by being a member.
export function dealFor(cat, product, qty, opts = {}) {
  if (!cat || !product) return null;
  const pick = (e, isClub) => e && { m: e[0], t: e[1], desc: cat.promos?.[e[2]] || "", basket: e[3] || 0, club: isClub };
  const all = pick(cat.deals?.get(product.code), false);
  const club = pick(cat.club?.get(product.code), true);
  const per = (d) => d.t / d.m;
  let best = all;
  if (club && opts.club && (!best || per(club) < per(best))) best = club;
  const clubHint = club && !opts.club && (!all || per(club) < per(all)) ? club : null;
  const unit = product.price;
  if (!best) return clubHint ? { ...clubHint, applied: false, total: round(unit * qty), saving: 0, clubHint } : null;
  const basketOk = !best.basket || (opts.basket ?? Infinity) >= best.basket;
  const bundles = Math.floor(qty / best.m + 1e-9);
  const applied = basketOk && bundles > 0;
  const total = applied ? round(bundles * best.t + (qty - bundles * best.m) * unit) : round(unit * qty);
  return { ...best, applied, total, saving: round(unit * qty - total), clubHint };
}

// Produce sold by weight but counted in units on a list ("2 עגבניות" = two tomatoes, not
// 2 kg): a typical weight per unit, in kg. Names not listed here keep counting in kg.
const UNIT_KG = [
  ["תפוחי אדמה", 0.2], ["תפוח אדמה", 0.2], ["תפוחי עץ", 0.18], ["תפוח עץ", 0.18],
  ["עגבני", 0.15], ["מלפפו", 0.13], ["בצל", 0.18], ["תפוח", 0.18], ["גזר", 0.1], ["פלפל", 0.2],
  ["חציל", 0.35], ["קישוא", 0.25], ["בטט", 0.3], ["אבוקדו", 0.25], ["לימו", 0.12], ["תפוז", 0.25],
  ["קלמנטינ", 0.1], ["אשכולי", 0.35], ["בננ", 0.18], ["אגס", 0.2], ["אפרסק", 0.15], ["נקטרינ", 0.15],
  ["שזיף", 0.07], ["מנגו", 0.35], ["קיווי", 0.08], ["רימו", 0.3], ["כרובי", 1.0], ["כרוב", 1.2],
  ["ברוקולי", 0.4], ["סלק", 0.2], ["צנו", 0.1], ["קולרבי", 0.3], ["דלעת", 1.5], ["אבטיח", 6],
  ["מלו", 1.5], ["אננס", 1.2], ["פומל", 1], ["חס", 0.4], ["שום", 0.05], ["אפרסמו", 0.2], ["פפאיה", 0.8],
  // Fish and meat bought in pieces ("19 פילה אמנון", "4 שניצלים"): a typical piece.
  ["עוף שלם", 1.6], ["פילה", 0.2], ["שניצל", 0.15], ["חזה", 0.25], ["שוקי עוף", 0.15], ["שוקיים", 0.15],
  ["כנפיים", 0.1], ["כרעיים", 0.3], ["פרגי", 0.12], ["סטייק", 0.3], ["אנטריקוט", 0.3], ["המבורגר", 0.12],
  ["קבב", 0.08], ["קציצ", 0.06], ["צלעות", 0.3], ["סלמון", 0.2], ["אמנון", 0.4], ["דניס", 0.4],
  ["לברק", 0.4], ["מושט", 0.4], ["בורי", 0.4], ["טונה טרי", 0.25],
];
export function unitKg(name) {
  const n = norm(name);
  for (const [k, kg] of UNIT_KG) {
    if (k.includes(" ") ? n.includes(k) : words(n).some((w) => w.startsWith(k))) return kg;
  }
  return null;
}

// A replacement the user approved for this chain (item.alts[chain] = { code, name }): priced
// instead of the chosen product here only; the item keeps its own product everywhere else.
export function withAlt(cat, item) {
  const alt = cat && item.alts?.[cat.id];
  return alt && cat.byCode.has(alt.code) && !(item.barcode && cat.byCode.has(item.barcode))
    ? { ...item, barcode: alt.code, productName: alt.name, _alt: true } : item;
}

// An item's price, with weighed produce counted in units unless the item says kg.
export function priceItem(cat, item, choice, opts = {}) {
  const it2 = withAlt(cat, item);
  if (it2 !== item) return { ...priceItem(cat, it2, null, opts), alt: true };
  let p = priceItemByKg(cat, item, choice, opts);
  // A chosen product this store doesn't sell: no automatic stand-in. It's "not sold here"
  // (and left out of the total); the closest product is kept as `nearest`, offered first
  // when the user picks one for this store. (Loose produce found by name isn't missing.)
  if (p.missingProduct && p.kind !== "none") p = { kind: "none", total: 0, missingProduct: true, nearest: p.product || null };
  if (!p.weighted || p.kind === "manual" || p.kind === "none") return p;
  const per = item.unit === "kg" ? null : unitKg(item.name) || unitKg(p.product?.name || "");
  if (!per) return { ...p, byKg: true, kg: item.qty || 1 };
  const k = per, sc = (v) => (typeof v === "number" ? round(v * k) : v);
  return { ...p, total: sc(p.total), regular: sc(p.regular), unitKg: per, kg: round((item.qty || 1) * per),
    deal: p.deal ? { ...p.deal, total: sc(p.deal.total), saving: sc(p.deal.saving) } : p.deal };
}

function priceItemByKg(cat, item, choice, opts = {}) {
  const qty = item.qty || 1;
  if (typeof item.price === "number" && item.price > 0) {
    return { kind: "manual", unit: item.price, total: round(item.price * qty) };
  }
  if (!cat) return { kind: "none", total: 0 };
  const code = item.barcode || choice?.code;
  const p = code && cat.byCode.get(code);
  if (p) {
    const deal = dealFor(cat, p, qty, opts);
    return { kind: "exact", unit: p.price, total: deal?.applied ? deal.total : round(p.price * qty), regular: round(p.price * qty),
      deal, product: p, weighted: p.weighted, learned: !item.barcode };
  }
  // Not linked to a product here (or the chosen product isn't sold in this store):
  // first by the chosen product's name, then by the item's own, plainer name, since
  // chains word product names differently ("ביצים L 12 רגיל" may not exist, "ביצים" will).
  // When a specific product was chosen and this store doesn't sell it, only a product
  // with every detail of the name stands in for it: "חלב עמיד 3%" (long-life) isn't sold
  // at every chain, and fresh milk is not the same thing. Otherwise it's "not sold here".
  // Kashrut is kept: a stand-in for a מהדרין / בד"צ product must say so too.
  const missingProduct = !!code;
  // Loose produce: every chain gives it its own code, so the tomatoes chosen at one chain
  // never exist at another. Found here by name, sold by weight, and the chosen name gives no
  // package size: it's the same thing (as the comparison treats it), not a substitute.
  const loose = (auto) => !!auto.weighted && !/\d/.test(item.productName || "");
  const marks = kashrut(item.productName);
  const withMarks = (n) => (marks.length ? [n, ...marks.filter((m) => !kashrut(n).includes(m))].join(" ") : n);
  for (const n of [...new Set([item.productName, item.name].filter(Boolean).map(withMarks))]) {
    // Only kashrut marks and packaging words left ("אריזת בד"צ"): nothing to match by.
    if (!words(n).some((w) => !FILLER.has(w) && !KASHRUT[w])) continue;
    const auto = resolve(cat, n);
    if (auto) {
      const deal = dealFor(cat, auto, qty, opts);
      return { kind: "exact", unit: auto.price, total: deal?.applied ? deal.total : round(auto.price * qty), regular: round(auto.price * qty),
        deal, product: auto, weighted: auto.weighted, auto: true, missingProduct: missingProduct && !loose(auto), matchedBy: n };
    }
    const est = estimate(cat, n);
    if (est && missingProduct && est.fit === "all") {
      // A chosen product isn't sold here: name one real product instead of an estimate
      // (the typical one of those matching every detail), so the list can say what it is
      // and offer to switch to it.
      const pool = estimatePool(cat, n).filter((p) => !p.weighted === !est.weighted);
      const near = pool.sort((a, b) => Math.abs(a.price - est.price) - Math.abs(b.price - est.price))[0];
      if (near) {
        const deal = dealFor(cat, near, qty, opts);
        return { kind: "exact", unit: near.price, total: deal?.applied ? deal.total : round(near.price * qty), regular: round(near.price * qty),
          deal, product: near, weighted: near.weighted, auto: true, missingProduct, matchedBy: n };
      }
    }
    if (est && (!missingProduct || est.fit === "all")) {
      return { kind: "estimate", unit: est.price, total: round(est.price * qty), ...est, missingProduct };
    }
  }
  return { kind: "none", total: 0, missingProduct };
}

export const round = (n) => Math.round(n * 100) / 100;
export const money = (n) => "₪" + (Math.round(n * 100) / 100).toLocaleString("he-IL", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
