import { firebaseConfig } from "./firebase-config.js";
import { loadIndex, loadChain, loadStores, loadBranch, loadCommon, fetchJson, search, resolve, estimate, priceItem, priceByReference, unitKg, kashrut, stem, dealFor, norm, money } from "./catalog.js";
import { parseList, cleanItems, looksLikeMessage } from "./import-parse.js";
import { PHOTO_URL } from "./photo-config.js";

const LOCAL_KEY = "basket.v1";
const PREFS_KEY = "basket.prefs";
const JOIN_KEY = "basket.pendingJoin";

// ---------- Small utils ----------
const $ = (id) => document.getElementById(id);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const buzz = (ms = 10) => { try { navigator.vibrate && navigator.vibrate(ms); } catch (_) {} };
const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https:\/\//.test(u || "") ? u : "");
const store = {
  get(k, fallback) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch (_) { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
};
// Usage statistics: count an action (does nothing when Analytics is off).
const track = (name, params) => { try { cloud?.track?.(name, params); } catch (_) {} };
const plural = (n, one, many) => (n === 1 ? `${one} אחד` : `${n} ${many}`);
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- Emoji + parsing ----------
const EMOJI = [
  [/potato|תפוחי אדמה|תפו"א/i, "🥔"], // before "apple" so תפוחי אדמה isn't matched as תפוח
  [/milk|חלב/i, "🥛"], [/egg|ביצ/i, "🥚"], [/bread|לחם|פית/i, "🍞"], [/cheese|גבינ/i, "🧀"],
  [/butter|חמא/i, "🧈"], [/yog|יוגורט/i, "🥣"], [/apple|תפוח/i, "🍎"], [/banana|בננ/i, "🍌"],
  [/tomato|עגבני/i, "🍅"], [/cucumber|מלפפון/i, "🥒"],
  [/onion|בצל/i, "🧅"], [/garlic|שום/i, "🧄"], [/carrot|גזר/i, "🥕"], [/lemon|לימון/i, "🍋"],
  [/orange|תפוז/i, "🍊"], [/grape|ענב/i, "🍇"], [/strawberr|תות/i, "🍓"], [/avocado|אבוקדו/i, "🥑"],
  [/pepper|פלפל/i, "🫑"], [/lettuce|salad|חסה|סלט/i, "🥬"], [/chicken|עוף|שניצל/i, "🍗"],
  [/meat|beef|steak|בשר/i, "🥩"], [/fish|salmon|tuna|דג|טונה/i, "🐟"], [/rice|אורז/i, "🍚"],
  [/pasta|spaghetti|פסטה/i, "🍝"], [/coffee|קפה/i, "☕"], [/\btea\b|^תה$/i, "🍵"],
  [/water|מים/i, "💧"], [/juice|מיץ/i, "🧃"], [/wine|יין/i, "🍷"], [/beer|בירה/i, "🍺"],
  [/chocolate|שוקולד/i, "🍫"], [/cookie|עוגי/i, "🍪"], [/cake|עוג/i, "🍰"], [/sugar|סוכר/i, "🍬"],
  [/salt|מלח/i, "🧂"], [/honey|דבש/i, "🍯"], [/oil|שמן/i, "🫒"], [/flour|קמח/i, "🌾"],
  [/corn|תירס/i, "🌽"], [/soap|סבון/i, "🧼"], [/shampoo|שמפו/i, "🧴"], [/tissue|toilet|נייר/i, "🧻"],
  [/sponge|ספוג/i, "🧽"], [/diaper|חיתול/i, "👶"], [/ice cream|גלידה/i, "🍦"], [/pizza|פיצה/i, "🍕"],
];
const emojiFor = (name) => (EMOJI.find(([re]) => re.test(name)) || [, "🛒"])[1];

// "2 חלב", "חלב x3", "חלב 3" → { name, qty }
// "1.5 ק״ג עגבניות", "עגבניות 2 קילו", "קילו בננות": an amount in kg.
const KG = String.raw`(?:ק"ג|ק״ג|קג|קילו|ק\.ג|kg)`;
const KG_FIRST = new RegExp(String.raw`^(\d+(?:[.,]\d+)?)\s*${KG}\s+(.+)$`, "i");
const KG_LAST = new RegExp(String.raw`^(.+?)\s+(\d+(?:[.,]\d+)?)\s*${KG}$`, "i");
const KG_ONLY = new RegExp(String.raw`^${KG}\s+(.+)$`, "i");
// Amounts written as Hebrew words: "חמש עוגיות", "שתי חלות", "עוגיות חמש", "שני קילו
// עגבניות", "שתים עשרה ביצים", "עשרים ושלוש". They become digits before parsing.
const NUM_UNITS = {
  אחד: 1, אחת: 1, שניים: 2, שנים: 2, שני: 2, שתיים: 2, שתים: 2, שתי: 2,
  שלוש: 3, שלש: 3, שלושה: 3, שלשה: 3, שלושת: 3, שלשת: 3, ארבע: 4, ארבעה: 4, ארבעת: 4,
  חמש: 5, חמישה: 5, חמשה: 5, חמשת: 5, חמישת: 5, שש: 6, שישה: 6, ששה: 6, ששת: 6, שישת: 6,
  שבע: 7, שבעה: 7, שבעת: 7, שמונה: 8, שמונת: 8, תשע: 9, תשעה: 9, תשעת: 9, עשר: 10, עשרה: 10, עשרת: 10,
};
const NUM_TENS = { עשרים: 20, שלושים: 30, שלשים: 30, ארבעים: 40, חמישים: 50, שישים: 60, שבעים: 70, שמונים: 80, תשעים: 90, מאה: 100 };
// A number from words[i]: { value, len } (how many words it took), or null.
function numberAt(words, i) {
  const w = words[i];
  if (w in NUM_TENS) {
    const and = words[i + 1]?.startsWith("ו") ? words[i + 1].slice(1) : null; // "עשרים ושלוש"
    if (and && and in NUM_UNITS && NUM_UNITS[and] < 10) return { value: NUM_TENS[w] + NUM_UNITS[and], len: 2 };
    return { value: NUM_TENS[w], len: 1 };
  }
  if (w in NUM_UNITS) {
    const v = NUM_UNITS[w];
    if (v < 10 && (words[i + 1] === "עשר" || words[i + 1] === "עשרה")) return { value: 10 + v, len: 2 }; // "חמש עשרה"
    return { value: v, len: 1 };
  }
  return null;
}
// Halves of a kilo: "חצי קילו" → 0.5 קילו, "קילו וחצי" → 1.5 קילו, "2 קילו וחצי" → 2.5 קילו.
function halfKilos(s) {
  const kg = String.raw`(ק"ג|ק״ג|קג|קילו)`;
  return s
    .replace(new RegExp(String.raw`(^|\s)חצי\s+${kg}(?=\s|$)`), "$10.5 $2")
    .replace(new RegExp(String.raw`(^|\s)(\d+(?:[.,]\d+)?)\s*${kg}\s+וחצי(?=\s|$)`), (m, a, n, k) => `${a}${parseFloat(n.replace(",", ".")) + 0.5} ${k}`)
    .replace(new RegExp(String.raw`(^|\s)${kg}\s+וחצי(?=\s|$)`), "$11.5 $2");
}
function numberWordsToDigits(s) {
  const words = s.split(" ");
  if (words.length < 2) return s;
  const first = numberAt(words, 0);
  if (first && first.len < words.length) return [String(first.value), ...words.slice(first.len)].join(" ");
  // At the end ("עוגיות חמש"), or just before a kg word ("עגבניות שני קילו").
  const kgAt = words.length >= 3 && new RegExp(String.raw`^${KG}$`, "i").test(words[words.length - 1]) ? words.length - 1 : words.length;
  for (let k = Math.max(1, kgAt - 2); k < kgAt; k++) {
    const n = numberAt(words, k);
    if (n && k + n.len === kgAt) return [...words.slice(0, k), String(n.value), ...words.slice(kgAt)].join(" ");
  }
  return s;
}

// What a plain amount means, the way people say it.
// Always by weight: meat and poultry cuts. "חזה עוף" is a kilo, "2 חזה עוף" two kilos.
// (Pieces only when said: "3 יח׳ חזה עוף".)
const ALWAYS_KG = ["חזה עוף", "חזה הודו", "בשר טחון", "עוף טחון", "הודו טחון", "טחון", "כרעיים", "שוקיים", "שוקי עוף",
  "כנפיים", "כנפי עוף", "פרגיות", "פרגית", "אנטריקוט", "צלעות", "כבד עוף", "כבדי עוף", "לבבות עוף", "קורקבנים",
  "גולש", "אסאדו", "שייטל", "סינטה", "צלי בקר", "בשר בקר", "בשר לבן", "כתף בקר"];
const NOT_BY_WEIGHT = /פרוס|נקניק|מעושן|קבב|ממולא|צלוי|מבושל|שניצל/;
// By weight when no amount is given: "עגבניות" is a kilo of tomatoes, "3 עגבניות" three tomatoes.
const KG_IF_NO_AMOUNT = ["עגבניות", "מלפפונים", "בצל", "בצלים", "גזר", "תפוחי אדמה", "תפוחים", "תפוחי עץ", "בננות",
  "תפוזים", "קלמנטינות", "לימונים", "פלפלים", "קישואים", "חצילים", "בטטות", "אגסים", "אפרסקים", "נקטרינות",
  "שזיפים", "ענבים", "סלק", "שניצל", "שניצלים"];
function defaultUnit(p) {
  if (p.unit || p.pieces) return p;
  const n = norm(p.name);
  if (ALWAYS_KG.some((k) => n === k || n.startsWith(k + " ")) && !NOT_BY_WEIGHT.test(n)) return { ...p, unit: "kg" };
  if (!p.counted && KG_IF_NO_AMOUNT.includes(n)) return { ...p, unit: "kg", qty: 1 };
  return p;
}
// Pieces said outright: "3 יח׳ חזה עוף", "חזה עוף 3 יחידות".
const PIECES = String.raw`(?:יח׳|יח'|יח|יחידות|יחידה)`;
const PIECES_FIRST = new RegExp(String.raw`^(\d{1,3})\s*${PIECES}\s+(.+)$`);
const PIECES_LAST = new RegExp(String.raw`^(.+?)\s+(\d{1,3})\s*${PIECES}$`);

function parseInput(text) {
  let s = halfKilos(numberWordsToDigits(text.trim().replace(/\s+/g, " ")));
  let pm = s.match(PIECES_FIRST);
  if (pm) return { name: capitalize(pm[2]), qty: Math.min(Math.max(+pm[1], 1), 999), counted: true, pieces: true };
  if ((pm = s.match(PIECES_LAST))) return { name: capitalize(pm[1]), qty: Math.min(Math.max(+pm[2], 1), 999), counted: true, pieces: true };
  let km = s.match(KG_FIRST);
  if (km || (km = s.match(KG_LAST))) {
    const [num, rest] = s.match(KG_FIRST) ? [km[1], km[2]] : [km[2], km[1]];
    const qty = Math.min(Math.max(Math.round(parseFloat(num.replace(",", ".")) * 10) / 10, 0.1), 999);
    return { name: capitalize(rest), qty, unit: "kg" };
  }
  if ((km = s.match(KG_ONLY))) return { name: capitalize(km[1]), qty: 1, unit: "kg" };
  let qty = 1;
  let m = s.match(/^(\d{1,3})\s*[x×]?\s+(.+)$/i);
  let counted = false;
  if (m) { qty = +m[1]; s = m[2]; counted = true; }
  else if ((m = s.match(/^(.+?)\s*[x×]\s*(\d{1,3})$/i)) || (m = s.match(/^(.+?)\s+(\d{1,3})$/))) {
    s = m[1]; qty = +m[2]; counted = true;
  }
  qty = Math.min(Math.max(qty || 1, 1), 999);
  return { name: capitalize(s), qty, counted };
}

// ---------- Backends ----------
// Both backends share one interface: put(items), patch(ids, fields), del(ids).
// The UI never mutates items directly; it calls the backend and re-renders on its callback.
function createLocalBackend() {
  const saved = store.get(LOCAL_KEY, null);
  let items = (saved && Array.isArray(saved.items) ? saved.items : []).map((it, i) => ({
    price: null, createdAt: Date.now(), ...it, sortKey: it.sortKey ?? Date.now() - i,
  }));
  let listener = () => {};
  const emit = () => { store.set(LOCAL_KEY, { items }); listener(items.slice()); };
  return {
    get items() { return items.slice(); },
    subscribe(cb) { listener = cb; cb(items.slice()); },
    async put(list) {
      list.forEach((it) => {
        const i = items.findIndex((x) => x.id === it.id);
        if (i >= 0) items[i] = { ...it }; else items.push({ ...it });
      });
      emit();
    },
    async patch(ids, fields) { items = items.map((it) => (ids.includes(it.id) ? { ...it, ...fields } : it)); emit(); },
    async del(ids) { items = items.filter((it) => !ids.includes(it.id)); emit(); },
    clear() { items = []; emit(); },
  };
}

const local = createLocalBackend();
let cloud = null;        // set when Firebase is configured
let backend = local;     // where the current list lives

const prefs = store.get(PREFS_KEY, {});
const ui = {
  items: [],
  doneOpen: prefs.doneOpen ?? store.get(LOCAL_KEY, {})?.doneOpen ?? true,
  chains: [],        // available stores from the catalog index
  refs: prefs.refs || {}, // general item name → the products the price comparison matched it to
  cat: null,         // loaded catalog of the selected store
  catId: null,       // chain id of the catalog in ui.cat (or being loaded)
  catKey: null,      // "chain|branch" being shown
  storeLists: {},    // chain id -> [{ id, name, city, count }] branches
  catError: false,
  choices: prefs.choices || {}, // remembered product per item name: { [norm(name)]: { code, name } }
  list: null,       // cloud list doc { id, name, ownerId, inviteCode }
  members: [],
  userLists: {},    // { listId: name }
  flash: new Set(), // ids changed by someone else, highlighted briefly
};

// ---------- DOM ----------
const todoList = $("todoList"), doneList = $("doneList");
const doneSection = $("doneSection"), doneToggle = $("doneToggle"), doneCount = $("doneCount");
const emptyState = $("emptyState");
const composer = $("composer"), input = $("itemInput");
const backdrop = $("sheetBackdrop"), menuSheet = $("sheet"), editSheet = $("editSheet"), shareSheet = $("shareSheet");
const toast = $("toast"), toastText = $("toastText"), toastUndo = $("toastUndo");

function greeting() {
  const h = new Date().getHours();
  const name = cloud?.user?.displayName?.split(" ")[0];
  const base = h < 5 ? "קניות בלילה?" : h < 12 ? "בוקר טוב" : h < 18 ? "צהריים טובים" : "ערב טוב";
  $("greeting").textContent = name ? `${base}, ${name}` : base;
}

function avatarHtml(m, cls = "avatar") {
  const photo = safeUrl(m.photo);
  const initial = escapeHtml((m.name || m.email || "?").trim().charAt(0).toUpperCase());
  return photo
    ? `<img class="${cls}" src="${escapeHtml(photo)}" alt="" referrerpolicy="no-referrer" />`
    : `<span class="${cls} avatar-letter">${initial}</span>`;
}

// ---------- Render ----------
const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

// Money inside Hebrew text: keep ~₪12.90 in left-to-right order.
const amt = (s) => `<bdi dir="ltr">${s}</bdi>`;
// The same for plain text: "~₪141.02" stays in one piece inside Hebrew text.
const ltr = (s) => `\u2066${s}\u2069`;

// ---------- Deals on the card ----------
// Applied: "<s>₪29.80</s> ₪24 · 🏷️ 2 ב־₪24". Not (yet) applied: a short hint under the price.
const dealText = (d) => (d.m > 1 ? `${d.m} ב־${ltr(money(d.t))}` : ltr(money(d.t)));
function dealPrice(p, perKg = "") {
  const d = p.deal;
  if (d?.applied && d.saving > 0) return `<s class="was">${amt(money(p.regular))}</s> ${amt(money(p.total))}${perKg}`;
  return `${amt(money(p.total))}${perKg}`;
}
function dealLine(p) {
  const d = p.deal;
  if (!d) return "";
  const title = d.desc ? ` title="${escapeHtml(d.desc)}"` : "";
  if (d.applied && d.saving > 0) {
    return `<div class="deal-tag${d.club ? " club" : ""}"${title}>${d.club ? "💳 מועדון" : "🏷️ מבצע"}: ${escapeHtml(dealText(d))} · חוסכים ${amt(money(d.saving))}</div>`;
  }
  if (d.clubHint && !d.applied) {
    return `<div class="deal-tag hint club"${title}>💳 ${escapeHtml(dealText(d.clubHint))} לחברי מועדון</div>`;
  }
  if (d.basket && (ui.lastBasket || 0) < d.basket) {
    return `<div class="deal-tag hint"${title}>🏷️ ${escapeHtml(dealText(d))} בקנייה מעל ${money(d.basket)}</div>`;
  }
  if (d.m > 1) return `<div class="deal-tag hint"${title}>🏷️ מבצע: ${escapeHtml(dealText(d))}</div>`;
  return "";
}

const fmtKg = (kg) => (Math.round(kg * 100) / 100).toLocaleString("he-IL", { maximumFractionDigits: 2 });

const pricesLoading = () => !!ui.catId && !ui.cat && !ui.catError;

function priceLine(it) {
  const p = it._price;
  // Switching chain: a placeholder where the price will be, until its prices arrive.
  if (pricesLoading() && p?.kind !== "manual") return `<div class="item-price skel" aria-label="טוען מחיר"></div>`;
  // No store chosen: still show which product was chosen, as a quiet second line.
  if (!ui.cat && p?.kind !== "manual") {
    // The product's name, unless the title already is that name.
    const pn = it.productName && norm(it.productName), n = norm(it.name);
    const named = pn && !pn.startsWith(n) && !n.startsWith(pn) ? `<div class="item-alt">🏷️ ${escapeHtml(it.productName)}</div>` : "";
    // A product chosen for it: its price, small, at the store it's compared at.
    const cat = it.barcode && listPriceCat();
    const lp = cat && priceItem(cat, it, choiceOf(kindKey(it)), { club: isClubMember(cat.id) });
    const price = lp && lp.kind === "exact" && !lp.missingProduct
      ? `<div class="item-price list-price" title="ב${escapeHtml(cat.name)}">${amt(money(lp.total))}</div>` : "";
    return price + named;
  }
  if (!p) return "";
  // Weighed produce: counted in units (≈ kg by a typical weight) or in kg.
  const qtyNote = p.unitKg ? ` <span class="muted">(≈${fmtKg(p.kg)} ק״ג · ${amt(money(p.unit))} לק״ג)</span>`
    : p.byKg && (it.qty !== 1 || it.unit === "kg") ? ` <span class="muted">(${fmtKg(p.kg)} ק״ג · ${amt(money(p.unit))} לק״ג)</span>`
    : it.qty > 1 ? ` <span class="muted">(${amt(money(p.unit))} ליח׳)</span>` : "";
  if (p.kind === "manual") return `<div class="item-price">${amt(money(p.total))}${qtyNote} <span class="tag">ידני</span></div>`;
  if (p.kind === "exact") {
    const perKg = p.weighted && p.byKg && it.qty === 1 && it.unit !== "kg" ? " לק״ג" : "";
    // Same barcode = same product in every chain, but chains word names differently;
    // show the name the user picked so it doesn't look like a different product.
    // The chosen product isn't sold here: say so, and name the product priced instead.
    // A replacement the user approved for this chain: say so, with a way to undo it.
    if (p.alt) {
      return `<div class="item-price">${dealPrice(p, perKg)}${qtyNote} <span class="alt-tag">תחליף שבחרת</span></div>` +
        `<div class="item-alt">ב${escapeHtml(ui.cat.name)}: ${escapeHtml(p.product.name)} <span class="alt-swap" role="button" tabindex="0" data-act="unalt">לבטל</span></div>`;
    }
    // Quietly: a "דומה" tag, the product priced here, and a tap to switch to it.
    if (p.missingProduct) {
      const ch = choiceOf(kindKey(it));
      const chosen = it.productName || ch?.name || it.name;
      const was = ch?.at && ch.price > 0 ? ch.price : null; // its price where it was chosen
      const d = was == null ? 0 : Math.round((p.unit - was) * 100) / 100;
      const diff = was == null ? ""
        : norm(chosen) === norm(p.product.name) ? ` · ${amt(money(was))} ← ${amt(money(p.unit))}` // same name, other price
        : !d ? " · אותו מחיר" : ` · <span class="${d > 0 ? "alt-up" : "alt-down"}">${amt((d > 0 ? "+" : "−") + money(Math.abs(d)))}</span>`;
      return `<div class="item-price">${dealPrice(p, perKg)}${qtyNote} <span class="like-tag">דומה</span></div>` +
        `<div class="item-alt alt-two"><span>במקום: ${escapeHtml(chosen)}${ch?.at ? ` <span class="alt-at">(${escapeHtml(ch.at)})</span>` : ""}</span>` +
        `<span>כאן: ${escapeHtml(p.product.name)}${diff}</span>` +
        `<span class="alt-swap btn-like" role="button" tabindex="0" data-act="swap">להחליף לזה</span></div>`;
    }
    const label = it.productName || choiceOf(kindKey(it))?.name || p.product.name;
    // The title is already the product's name: don't say it twice.
    const same = it.barcode && (norm(label).startsWith(norm(it.name)) || norm(it.name).startsWith(norm(label).split(" ").slice(0, -1).join(" ")));
    return `<div class="item-price">${dealPrice(p, perKg)}${qtyNote}${same ? "" : ` <span class="muted">· ${escapeHtml(label)}</span>`}</div>${dealLine(p)}`;
  }
  if (p.kind === "estimate") {
    // One short, quiet line: the typical price, then how close the match is ("בלי: פרווה",
    // "מחיר כללי") or how many kinds there are. Tapping the item opens the product choice.
    if (p.missingProduct) {
      return `<div class="item-price est">${amt("~" + money(p.total))}${p.weighted && p.byKg && it.qty === 1 && it.unit !== "kg" ? " לק״ג" : ""}${qtyNote} <span class="like-tag">דומה</span></div>` +
        `<div class="item-alt alt-two"><span>במקום: ${escapeHtml(it.productName || choiceOf(kindKey(it))?.name || it.name)}</span><span>לא נמכר כאן · מחיר משוער לפי מוצרים דומים</span></div>`;
    }
    const note = p.fit === "partial" ? `<span class="warn">· בלי: ${escapeHtml(p.missing.join(" "))}</span>`
      : p.fit === "general" ? `<span class="warn">· מחיר כללי</span>`
      : p.count > 1 ? `<span class="muted">·&nbsp;${p.count}&nbsp;סוגים</span>` : "";
    return `<div class="item-price est">${amt("~" + money(p.total))}${p.weighted && p.byKg && it.qty === 1 && it.unit !== "kg" ? " לק״ג" : ""}${qtyNote} ${note}</div>`;
  }
  if (p.missingProduct) {
    return `<div class="item-price none">לא נמכר ב${escapeHtml(ui.cat.name)}</div>` +
      `<div class="item-alt">הקישו כדי לבחור מוצר אחר ב${escapeHtml(ui.cat.name)}</div>`;
  }
  return `<div class="item-price none">${it.barcode ? "לא נמכר" : "לא נמצא"} ב${escapeHtml(ui.cat.name)}</div>`;
}

// On a list shared by several people: who added the item, and who edited it if that was
// someone else, in tiny words stacked at the card's edge beside the checkbox
// ("נוסף / ארי / נערך / מיכל"). Ticking it into the cart isn't an edit.
function byLine(it) {
  if (ui.members.length < 2) return "";
  const reqs = requestsOf(it);
  if (reqs) {
    const label = "ביקשו: " + reqs.map((r) => `${r.name} ${r.qty}`).join(", ");
    return `<div class="item-who asked" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}"><span>ביקשו</span>` +
      reqs.map((r) => `<b>${escapeHtml(r.name)} ${r.qty}</b>`).join("") + `</div>`;
  }
  const parts = [];
  if (it.createdByName) parts.push(["נוסף", it.createdByName]);
  if (it.editedByName && it.editedBy !== it.createdBy) parts.push(["נערך", it.editedByName]);
  if (!parts.length) return "";
  const label = parts.map(([verb, who]) => `${verb} ע״י ${who}`).join(", ");
  return `<div class="item-who" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">` +
    parts.map(([verb, who]) => `<span>${verb} ע״י</span><b>${escapeHtml(who)}</b>`).join("") + `</div>`;
}

function itemHtml(it) {
  const name = escapeHtml(it.name);
  return `
    <li class="item${it.done ? " done" : ""}${ui.flash.has(it.id) ? " flash" : ""}" data-id="${escapeHtml(it.id)}">
      <div class="item-delete-hint" aria-hidden="true">מחיקה</div>
      <div class="item-body">
        ${byLine(it)}
        <button class="check" data-act="toggle" aria-label="${it.done ? "החזרה לרשימה" : "סימון כנמצא בעגלה"}: ${name}">
          <span class="check-box">${CHECK_SVG}</span>
        </button>
        <button class="item-main" data-act="edit" aria-label="עריכת ${name}">
          <div class="item-name"><span class="item-emoji" aria-hidden="true">${emojiFor(it.kind || it.name)}</span>${name}</div>
          ${priceLine(it)}
          ${ui.flash.has(it.id) && it.updatedByName ? `<div class="item-by">${escapeHtml(it.updatedByName)} עדכן/ה עכשיו</div>` : ""}
          ${it.importNote && Date.now() - it.importNote.at < 864e5 ? `<div class="item-by import-note">📥 שימו לב: ${it.importNote.added === 1 ? "נוסף 1" : `נוספו ${it.importNote.added}`} מהרשימה המיובאת</div>` : ""}
        </button>
        <div class="stepper" role="group" aria-label="כמות">
          <button data-act="inc" aria-label="הגדלת כמות">+</button>
          <label class="qty-field"><input class="qty-input" data-act="qty" type="text" inputmode="decimal" enterkeyhint="done"
            maxlength="5" value="${it.qty}" aria-label="כמות של ${name}${it.unit === "kg" ? " בק״ג" : ""}"${askedByOthers(it) ? " readonly" : ""} />${unitTag(it)}</label>
          <button data-act="dec" aria-label="הקטנת כמות">−</button>
        </div>
        ${it.unit === "kg" ? `<span class="qty-badge">${it.qty} ק״ג</span>` : it.qty > 1 ? `<span class="qty-badge">×${it.qty}</span>` : ""}
        <button class="item-del" data-act="del" aria-label="מחיקת ${name}">${TRASH_SVG}</button>
      </div>
    </li>`;
}

// An item's price in the selected store. A general item ("לחם") that the price comparison
// matched to a product is priced on that same product, so the list and the comparison
// show the same amount.
function listPrice(it, opts, cat = ui.cat) {
  const choice = choiceOf(kindKey(it));
  const refs = !it.barcode && !choice && !(it.price > 0) && cat ? ui.refs[kindKey(it)] : null;
  return refs ? priceByReference(cat, it, refs, opts) : priceItem(cat, it, choice, opts);
}

function render() {
  const items0 = ui.items.slice().sort((a, b) => (b.sortKey || 0) - (a.sortKey || 0));
  const dealOpts = { club: isClubMember(ui.cat?.id) };
  const basket = items0.reduce((a, it) => a + listPrice(it, { ...dealOpts, basket: 0 }).total, 0);
  ui.lastBasket = basket;
  const items = items0.map((it) => ({ ...it, _price: listPrice(it, { ...dealOpts, basket }) }));
  // To buy: oldest first, so a new item goes to the end. In the cart: the latest on top.
  const todo = items.filter((i) => !i.done).reverse();
  const done = items.filter((i) => i.done);
  const total = items.length;

  todoList.innerHTML = todo.map(itemHtml).join("");
  // Chosen products this store doesn't sell: said in the total's box, with the button to
  // choose replacements (no separate box above the list).
  const gaps = storeGaps(todo);
  $("storeGap").hidden = true;
  $("totalGap").hidden = !gaps.length || pricesLoading();
  $("totalGap").innerHTML = !gaps.length ? ""
    : `${gaps.length === 1 ? "מוצר אחד לא נמכר" : `${gaps.length} מוצרים לא נמכרים`} ב${escapeHtml(ui.cat.name)} ` +
      `${gaps.length === 1 ? "ולא נכלל" : "ולא נכללים"} בסכום הכולל - <button type="button" class="line-btn gap-btn" id="gapChoose">לבחור תחליפים</button>`;
  $("todoHead").hidden = !total;
  const locked = backend === cloud && isLockedNow();
  document.body.classList.toggle("locked", lockedForMe());
  $("lockBanner").hidden = !locked;
  $("lockBanner").textContent = !locked ? ""
    : lockedForMe() ? `🔒 הרשימה נעולה על ידי ${ownerFirstName()}. אפשר לסמן מה בעגלה, אבל לא לשנות את הרשימה.`
    : ui.list.ownerId !== cloud?.user?.uid ? `🔒 הרשימה נעולה, אבל ${ownerFirstName()} נתן/ה לך הרשאת עריכה.`
    : (ui.list.editors || []).length ? "🔒 הרשימה נעולה: רק את/ה ומי שקיבל הרשאה יכולים לשנות פריטים. השאר יכולים לסמן מה בעגלה."
    : "🔒 הרשימה נעולה: רק את/ה יכול/ה לשנות פריטים. השאר יכולים לסמן מה בעגלה.";
  $("todoCount").textContent = todo.length;
  doneList.innerHTML = done.map(itemHtml).join("");
  renderHome();

  emptyState.hidden = total > 0;
  doneSection.hidden = done.length === 0;
  doneCount.textContent = done.length;
  doneToggle.setAttribute("aria-expanded", String(ui.doneOpen));
  doneList.hidden = !ui.doneOpen;

  renderTotal(items);
  renderMode();
  renderHomePrice(items);
  renderStores();
  $("dealsBtn").hidden = !total || !ui.chains.length;

  // Header: list name + who's in it
  $("listTitle").innerHTML = `<span class="title-text">${escapeHtml(listName())}</span>`;
  $("listTitle").setAttribute("aria-label", `${listName()} — שינוי שם הרשימה`);
  const others = ui.members.filter((m) => m.id !== cloud?.user?.uid);
  $("shareBtn").setAttribute("aria-label", "שיתוף הרשימה");

  // Shared list: participants and (for the owner) the lock, under the total.
  const cloudList = backend === cloud && !!ui.list && !!cloud?.user;
  const shared = cloudList && ui.members.length > 1;
  const iOwn = cloudList && ui.list.ownerId === cloud.user.uid;
  $("peopleBtn").hidden = !shared;
  $("titleSub").hidden = !cloudList || (!iOwn && !isLockedNow());
  if (cloudList) {
    $("peopleAvatars").innerHTML = ui.members.slice(0, 3).map((m) => avatarHtml(m, "avatar xs")).join("");
    $("peopleCount").textContent = ui.members.length;
    $("peopleBtn").setAttribute("aria-label", `${ui.members.length} משתתפים ברשימה`);
    $("lockBtn").hidden = !iOwn;
    $("lockBtn").setAttribute("aria-checked", String(isLockedNow()));
    $("lockBtn").classList.toggle("on", isLockedNow());
    $("lockState").hidden = iOwn || !isLockedNow();
    $("planBtn").hidden = !iOwn;
  }
  $("progressCard").hidden = $("totalBox").hidden;
  renderPlanLine(cloudList, iOwn);
}

function renderTotal(items) {
  const box = $("totalBox");
  const anyManual = items.some((i) => i._price.kind === "manual");
  box.hidden = !items.length || (!ui.cat && !anyManual && !pricesLoading());
  if (box.hidden) return;
  box.classList.toggle("loading", pricesLoading());
  if (pricesLoading()) {
    $("totalStore").textContent = ui.chains.find((c) => c.id === ui.catId)?.name || "החנות";
    $("totalAmount").innerHTML = `<span class="skel skel-total"></span>`;
    $("totalNote").textContent = "טוענים מחירים…";
    $("subsTag").hidden = $("subsList").hidden = $("totalGeneral").hidden = true;
    return;
  }
  let sum = 0, inCart = 0, estCount = 0, noneCount = 0, saved = 0, missCount = 0;
  for (const it of items) {
    sum += it._price.total;
    if (it._price.deal?.applied) saved += it._price.deal.saving;
    if (it.done) inCart += it._price.total;
    if (it._price.kind === "estimate" && !it._price.missingProduct) estCount++;
    if (it._price.missingProduct) missCount++;
    if (it._price.kind === "none") noneCount++;
  }
  const general = ui.cat ? generalItems().length : 0;
  // General items: one line in the total's box, the button right after its text.
  $("totalGeneral").hidden = !general;
  $("totalGeneralText").textContent = general === 1 ? "פריט אחד כללי במחיר משוער -" : `${general} פריטים כלליים במחיר משוער -`;
  ui.listSum = { total: sum, est: estCount, club: items.some((i) => i._price.deal?.applied && i._price.deal.club) };
  $("totalStore").textContent = ui.cat ? ui.cat.name : "רשימה";
  $("totalAmount").textContent = (estCount ? "~" : "") + money(sum);
  const notes = [];
  if (saved >= 0.5) notes.push(`🏷️ כולל מבצעים: חוסכים ${ltr(money(saved))}`);
  if (inCart) notes.push(`בעגלה: ${ltr(money(inCart))}`);
  // Chosen products this store doesn't sell are not "general": say what they are.
  // Substitutes: a tag by the total (not a grey note), tap it for what replaced what.
  const subs = items.filter((i) => i._price.missingProduct && i._price.kind !== "none");
  $("subsTag").hidden = !subs.length;
  $("subsTag").textContent = subs.length ? `כולל ${subs.length === 1 ? "תחליף אחד" : `${subs.length} תחליפים`} ${ui.subsOpen ? "▴" : "▾"}` : "";
  $("subsTag").setAttribute("aria-expanded", String(!!ui.subsOpen));
  $("subsList").hidden = !subs.length || !ui.subsOpen;
  $("subsList").innerHTML = subs.map((i) => `<li><span>${escapeHtml(i.productName || choiceOf(kindKey(i))?.name || i.name)}</span>` +
    ` <span class="muted">←</span> <span>${escapeHtml(i._price.kind === "exact" ? i._price.product.name : "מחיר משוער")}</span> <strong>${amt((i._price.kind === "exact" ? "" : "~") + money(i._price.total))}</strong></li>`).join("");
  const notSold = items.filter((i) => i._price.kind === "none" && i._price.missingProduct).length;
  if (noneCount - notSold) notes.push(`${noneCount - notSold === 1 ? "פריט אחד" : `${noneCount - notSold} פריטים`} בלי מחיר`);
  $("totalNote").textContent = notes.join(" · ");
}

$("subsTag").addEventListener("click", () => { ui.subsOpen = !ui.subsOpen; render(); });

// ---------- Stores ----------
// The store choice: a chain id, NO_STORE ("none": a plain list, no prices) or null (never chosen).
// A shared list's choice wins over this device's, so everyone on the list sees the same thing.
const NO_STORE = "none";
// A shared list its owner has locked: others can only tick items (and pick their own store view).
const isEditor = (uid) => (ui.list?.editors || []).includes(uid);
// Firestore timestamps, Dates or epoch ms -> epoch ms (or null).
const msOf = (v) => (v == null ? null : typeof v === "number" ? v : v.toMillis ? v.toMillis() : +new Date(v));
const lockAtMs = () => msOf(ui.list?.lockAt);
const shopAtMs = () => msOf(ui.list?.shopAt);
const isLockedNow = () => !!ui.list && (!!ui.list.locked || (lockAtMs() != null && Date.now() >= lockAtMs()));
const lockedForMe = () => backend === cloud && isLockedNow() && !!cloud?.user
  && ui.list.ownerId !== cloud.user.uid && !isEditor(cloud.user.uid);
const canWriteList = () => backend === cloud && !!ui.list && !lockedForMe();
const ownerFirstName = () => (ui.members.find((m) => m.id === ui.list?.ownerId)?.name || "").split(" ")[0] || "יוצר/ת הרשימה";
function lockedNotice() { buzz(20); showToast(`🔒 הרשימה נעולה. רק ${ownerFirstName()} יכול/ה לשנות אותה`, false); }
const storeChoice = () => (lockedForMe() ? prefs.store || ui.list?.store : (backend === cloud && ui.list?.store) || prefs.store) || null;
// The view mode is this device's own: "list" (a plain list, no prices) or "compare" (the store
// wheel, prices, totals and "where is it cheapest"). Before the switch existed, the mode followed
// the store picked on this device: a chain meant comparing, "no store" (or nothing) a plain list.
const MODE_LIST = "list", MODE_COMPARE = "compare";
// The app opens on the shopping list; a refresh keeps what was shown (this tab's session).
const sessionGet = (k) => { try { return sessionStorage.getItem(k); } catch (_) { return null; } };
const sessionSet = (k, v) => { try { sessionStorage.setItem(k, v); } catch (_) {} };
let sessionMode = sessionGet("basket.mode") === MODE_COMPARE ? MODE_COMPARE : MODE_LIST;
const viewMode = () => sessionMode;
const knownChain = (id) => !!id && id !== NO_STORE && (!ui.chains.length || ui.chains.some((c) => c.id === id));
// When comparing there's always a store: the list's (or this device's) choice, else the last
// chain used here, else the first chain.
const currentStoreId = () => (viewMode() === MODE_LIST ? null
  : [storeChoice(), prefs.lastChain].find(knownChain) || ui.chains[0]?.id || null);

function setMode(mode) {
  if (mode === viewMode()) return;
  track("view_mode", { mode });
  sessionMode = mode;
  sessionSet("basket.mode", mode);
  buzz(8);
  // A short fade, so the change of page is seen.
  const c = $("content");
  c.classList.remove("mode-enter"); void c.offsetWidth; c.classList.add("mode-enter");
  // Comparing opens on the usual store (chain and branch), when one is set.
  const home = mode === MODE_COMPARE ? homeStore() : null;
  if (home && (currentStoreId() !== home.chain || (currentBranchId(home.chain) || null) !== (home.branch || null))) {
    chooseStore(home.chain, home.branch || null);
  }
  const chain = currentStoreId();
  loadStore(chain); // re-renders (no store = no prices)
  if (chain) { requestAnimationFrame(layoutWheel); nearestBranch(chain, false); }
}
$("modeSwitch").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mode]");
  if (b) setMode(b.dataset.mode);
});
// Samsung Internet makes its own app package for the site, which Google Play Protect blocks
// as "built for an older version of Android". Chrome's is fine: offer to open the app there.
(function installHint() {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (!/SamsungBrowser/i.test(navigator.userAgent) || standalone || prefs.samsungHintOff) return;
  $("installHint").hidden = false;
  $("openChrome").href = `intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.android.chrome;end`;
  $("installHintClose").addEventListener("click", () => {
    $("installHint").hidden = true;
    prefs.samsungHintOff = true;
    store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), samsungHintOff: true });
  });
})();
function renderMode() {
  const mode = viewMode();
  $("modeSwitch").querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === mode)));
  $("storesSection").hidden = mode === MODE_LIST;
  document.body.classList.toggle("mode-list", mode === MODE_LIST);
}
const rememberChain = (id) => {
  if (!id || prefs.lastChain === id) return;
  prefs.lastChain = id;
  store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), lastChain: id });
};

function renderStores() {
  const sel = currentStoreId();
  if (!ui.chains.length) {
    wheel.el.innerHTML = ""; wheel.key = "";
    $("storeNote").textContent = ui.catError ? "לא הצלחנו לטעון את רשימת החנויות. בדקו את החיבור לאינטרנט." : "טוען חנויות…";
    return;
  }
  buildWheel();
  updateWheelBadges();
  $("chainsBtn").hidden = false;
  $("chainsBtn").textContent = `☰ כל הרשתות (${ui.chains.length})`;
  // Someone else on a shared list picked a store: turn the wheel to it.
  const k = wheelItems().findIndex((x) => x.id === (sel || ""));
  if (k >= 0 && !wheel.dragging && !wheel.anim && wheelIndex() !== k) spinToChain(k, false);
  const c = ui.chains.find((x) => x.id === sel);
  const b = currentBranchId(sel);
  const branch = b && ui.storeLists[sel]?.find((s) => s.id === b);
  $("branchBtn").hidden = !sel || !c?.branches;
  $("branchName").textContent = !b ? "כל הסניפים — מחיר נפוץ ברשת"
    : (branch ? `סניף ${branch.name}${branch.city && !branch.name.includes(branch.city) ? `, ${branch.city}` : ""}` : `סניף ${b}`)
      + (isAutoBranch(sel) && !userPickedBranch(sel) ? " · הקרוב אליך" : "");
  // Switching store: a spinner under the wheel and the prices dimmed until the new ones are in.
  const loading = !!sel && !ui.catError && ui.catId === sel && (!ui.cat || ui.cat.id !== sel || (ui.cat.branch || null) !== b);
  document.body.classList.toggle("prices-loading", loading);
  $("storeNote").innerHTML = !sel ? ""
    : ui.catError ? "לא הצלחנו לטעון את המחירים. נסו שוב."
    : loading ? `<span class="spinner small" aria-hidden="true"></span>טוענים מחירים ב${escapeHtml(c?.name || "רשת")}…`
    : c ? `המחירים עודכנו ב־${new Date(c.updated).toLocaleDateString("he-IL")}` : "";
  if (!wheel.dragging && !wheel.anim) requestAnimationFrame(layoutWheel); // keep the wheel drawn after every change
}

// The branch picked for a chain: the shared list's choice, else this device's last choice.
const currentBranchId = (chain = currentStoreId()) =>
  (lockedForMe() && prefs.branches && Object.prototype.hasOwnProperty.call(prefs.branches, chain) ? prefs.branches[chain] : null)
  || (backend === cloud && ui.list?.store === chain && ui.list?.branch) || prefs.branches?.[chain] || null;

async function loadStore(id) {
  if (!id) { ui.cat = null; ui.catId = null; ui.catKey = null; render(); return; }
  const branch = currentBranchId(id);
  const key = `${id}|${branch || ""}`;
  if (ui.catKey === key && (ui.cat || !ui.catError)) return;
  if (ui.catId !== id) ui.cat = null; // switching chain; same chain keeps old prices while the branch loads
  ui.catId = id; ui.catKey = key; ui.catError = false;
  render();
  loadStores(id).then((list) => { ui.storeLists[id] = list; render(); }).catch(() => {});
  try {
    let cat = await loadChain(id);
    if (branch) {
      try { cat = await loadBranch(cat, branch); }
      catch (e) { console.warn("Branch prices unavailable, using chain prices", e); }
    }
    if (ui.catKey === key) { ui.cat = cat; render(); }
  } catch (e) {
    console.error(e);
    if (ui.catKey === key) { ui.catError = true; render(); }
  }
}

// id: a chain id, or null for a plain list with no store (no prices).
function selectStore(id) {
  if (id) track("select_store", { store: id });
  rememberChain(id);
  requestAnimationFrame(layoutWheel);
  const choice = id || NO_STORE;
  if (choice === storeChoice()) return loadStore(id || null);
  prefs.store = choice;
  store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), store: choice });
  // (A branch picked automatically as the nearest is this device's only; don't share it.)
  if (canWriteList()) cloud.setListStore(choice, id && !isAutoBranch(id) ? prefs.branches?.[id] || null : null).catch(fail);
  loadStore(id || null);
  if (id) nearestBranch(id, true);
}

// ---------- Club prices ----------
// Club-only deals always count (marked "💳 מועדון"); there's no membership switch.
const isClubMember = (chain) => !!chain;

function selectBranch(branchId) {
  const chain = currentStoreId();
  if (!chain) return;
  saveBranch(chain, branchId || null, false);
  if (canWriteList()) cloud.setListStore(chain, branchId || null).catch(fail);
  buzz(8);
  loadStore(chain);
}

function saveBranch(chain, branchId, auto) {
  prefs.branches = { ...(prefs.branches || {}), [chain]: branchId };
  prefs.autoBranches = { ...(prefs.autoBranches || {}), [chain]: auto };
  store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), branches: prefs.branches, autoBranches: prefs.autoBranches });
}

// ---------- Nearest branch by default ----------
// A chain the user never picked a branch for gets the branch nearest them, and keeps
// following them while that's an automatic choice. A branch the user picks (even
// "all branches") stays, and so does one set on a shared list.
const isAutoBranch = (chain) => !!prefs.autoBranches?.[chain];
const userPickedBranch = (chain) =>
  (prefs.branches && Object.prototype.hasOwnProperty.call(prefs.branches, chain) && !isAutoBranch(chain)) ||
  (backend === cloud && ui.list?.store === chain && !!ui.list?.branch);
function kmBetween(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
// mayAsk: whether a location prompt may appear (yes when the user just picked a chain;
// not on app launch, where we only use a permission they already gave).
async function nearestBranch(chain, mayAsk) {
  if (!chain || userPickedBranch(chain)) return;
  let perm = "prompt";
  try { perm = (await navigator.permissions.query({ name: "geolocation" })).state; } catch (_) {}
  if (perm === "denied" || (!mayAsk && perm !== "granted")) return;
  const here = await getLocation();
  if (!here) return;
  let list;
  try { list = ui.storeLists[chain] = await loadStores(chain); } catch (_) { return; }
  let best = null, bestKm = Infinity;
  for (const s of list) {
    if (s.lat === undefined) continue;
    const d = kmBetween(here, s);
    if (d < bestKm) { best = s; bestKm = d; }
  }
  // Still on this chain, and the user didn't pick a branch while we were looking?
  if (!best || currentStoreId() !== chain || userPickedBranch(chain)) return;
  if (prefs.branches?.[chain] === best.id) return;
  saveBranch(chain, best.id, true);
  loadStore(chain);
}

// ---------- Chain and branch pickers, and the usual store ----------
// Both sheets serve two purposes: where to shop now ("shop", from the wheel) or which store
// is the usual one ("home", from the menu). In both, the star beside a chain or branch makes
// it the usual store.
const branchSheet = $("branchSheet");
let chainPurpose = "shop";
let branchCtx = { chain: null, purpose: "shop" };

// The usual store: this device's own { chain, branch (null = all branches), branchName }, or null.
const homeStore = () => (prefs.home?.chain && (!ui.chains.length || ui.chains.some((c) => c.id === prefs.home.chain)) ? prefs.home : null);
const homeLabel = (h = homeStore()) => (h ? chainName(h.chain) + (h.branch ? ` · סניף ${h.branchName || h.branch}` : "") : "");
const TRASH_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
const STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>';
const starBtn = (on, data, what) => `<button type="button" class="star-btn${on ? " on" : ""}" data-star="${escapeHtml(String(data))}"
  aria-pressed="${on}" aria-label="${on ? `הסרת ${escapeHtml(what)} מהחנות הקבועה` : `קביעת ${escapeHtml(what)} כחנות הקבועה`}">${STAR_SVG}</button>`;

function setHome(chain, branch, quiet = false) {
  const b = chain && branch ? ui.storeLists[chain]?.find((s) => s.id === branch) : null;
  prefs.home = chain ? { chain, branch: branch || null, branchName: b?.name || null } : null;
  store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), home: prefs.home });
  track("home_store", { store: chain || "none" });
  buzz(12);
  if (!quiet) showToast(chain ? `⭐ ${homeLabel()} נקבעה כחנות הקבועה שלך` : "החנות הקבועה הוסרה", false);
  render();
}

// All chains as a plain list, for whoever prefers it to spinning the wheel.
function openChainSheet(purpose = "shop") {
  chainPurpose = purpose;
  $("chainTitle").textContent = purpose === "home" ? "איפה קונים בדרך כלל?" : "איפה קונים היום?";
  $("chainSearch").value = "";
  // Changing the usual store: it can also be removed from here.
  $("homeClear").hidden = !(purpose === "home" && homeStore());
  renderChainList();
  openSheet($("chainSheet"));
}
$("homeClear").addEventListener("click", () => { setHome(null); closeSheets(); });
function renderChainList() {
  const h = homeStore();
  const sel = chainPurpose === "home" ? h?.chain || "" : currentStoreId() || "";
  const q = norm($("chainSearch").value);
  let shown = 0;
  $("chainList").innerHTML = wheelItems().map((c, k) => {
    const hit = !q || norm(c.name).includes(q);
    if (hit) shown++;
    return `
    <div class="chain-row"${hit ? "" : " hidden"}>
      <button type="button" class="sheet-item chain-item${c.id === sel ? " current" : ""}" data-k="${k}">
        <span class="chain-logo">${STORE_LOGOS.has(c.id) ? `<img src="stores/${c.id}.png" alt="" />` : escapeHtml(c.name.slice(0, 2))}</span>
        <span>${escapeHtml(c.name)}</span>
        ${c.id === sel ? "<span class=\"chain-check\">✓</span>" : ""}
      </button>
      ${starBtn(h?.chain === c.id, k, c.name)}
    </div>`;
  }).join("");
  $("chainEmpty").hidden = shown > 0;
}
$("chainsBtn").addEventListener("click", () => openChainSheet("shop"));
// Search the chains by name (any part of it; "פארם" finds both pharmacies).
$("chainSearch").addEventListener("input", () => {
  const q = norm($("chainSearch").value);
  let shown = 0;
  $("chainList").querySelectorAll(".chain-row").forEach((r) => {
    const hit = !q || norm(r.querySelector(".chain-item").textContent).includes(q);
    r.hidden = !hit;
    if (hit) shown++;
  });
  $("chainEmpty").hidden = shown > 0;
});
$("chainSearch").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  $("chainList").querySelector(".chain-row:not([hidden]) .chain-item")?.click(); // Enter picks the first match
});
$("chainList").addEventListener("click", (e) => {
  const star = e.target.closest("[data-star]");
  if (star) {
    const c = wheelItems()[Number(star.dataset.star)];
    if (!c) return;
    // A chain's star: the whole chain, or the branch already picked for it when it's the one shown now.
    if (homeStore()?.chain === c.id) setHome(null);
    else setHome(c.id, c.id === currentStoreId() ? currentBranchId(c.id) : null);
    renderChainList();
    return;
  }
  const b = e.target.closest("[data-k]");
  if (!b) return;
  const k = Number(b.dataset.k);
  if (chainPurpose === "home") {
    const c = wheelItems()[k];
    if (!c) return;
    if (c.branches) { setHome(c.id, null, true); openBranchSheet(c.id, "home"); } // then which branch
    else { setHome(c.id, null); closeSheets(); }
    return;
  }
  closeSheets();
  spinToChain(k); // the wheel turns to it and selects it
});

async function openBranchSheet(chain, purpose = "shop") {
  if (!chain) return;
  branchCtx = { chain, purpose };
  $("branchTitle").textContent = purpose === "home" ? `באיזה סניף של ${chainName(chain)} קונים בדרך כלל?` : `באיזה סניף של ${chainName(chain)}?`;
  $("branchSearch").value = "";
  openSheet(branchSheet);
  renderBranches();
  try { ui.storeLists[chain] = await loadStores(chain); if (branchCtx.chain === chain) renderBranches(); }
  catch (e) { console.error(e); $("branchList").innerHTML = `<li class="products-empty">לא הצלחנו לטעון את רשימת הסניפים</li>`; }
}
$("branchBtn").addEventListener("click", () => openBranchSheet(currentStoreId(), "shop"));
$("branchSearch").addEventListener("input", () => renderBranches());
$("branchSearch").addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });

function renderBranches() {
  const { chain, purpose } = branchCtx;
  const list = ui.storeLists[chain];
  const h = homeStore();
  const homeHere = h?.chain === chain ? h.branch || "" : null; // the usual branch at this chain ("" = all)
  const sel = purpose === "home" ? homeHere : currentBranchId(chain) || "";
  if (!list) { $("branchList").innerHTML = `<li class="products-empty">טוען סניפים…</li>`; return; }
  const q = norm($("branchSearch").value);
  const shown = q ? list.filter((s) => norm(`${s.name} ${s.city} ${s.address}`).includes(q)) : list;
  const where = (s) => [s.city, s.address].filter(Boolean).join(" · ");
  const row = (id, title, sub) => `
    <li class="branch-row"><button type="button" class="product${id === sel ? " selected" : ""}" data-branch="${escapeHtml(id)}" role="option" aria-selected="${id === sel}">
      <span class="product-name">${title}${sub ? `<small>${sub}</small>` : ""}</span>
    </button>${starBtn(id === homeHere, id, id ? "הסניף" : "הרשת")}</li>`;
  $("branchList").innerHTML =
    (q ? "" : row("", "כל הסניפים", "המחיר הנפוץ ברוב הסניפים של הרשת")) +
    shown.map((s) => row(s.id, escapeHtml(s.name), escapeHtml(where(s)))).join("") +
    (q && !shown.length ? `<li class="products-empty">לא מצאנו סניף כזה</li>` : "");
}

$("branchList").addEventListener("click", (e) => {
  const { chain, purpose } = branchCtx;
  const star = e.target.closest("[data-star]");
  if (star) {
    const id = star.dataset.star || null;
    const h = homeStore();
    setHome(h && h.chain === chain && (h.branch || null) === id ? null : chain, id);
    renderBranches();
    return;
  }
  const b = e.target.closest("[data-branch]");
  if (!b) return;
  if (purpose === "home") setHome(chain, b.dataset.branch || null);
  else selectBranch(b.dataset.branch || null);
  closeSheets();
});

// The store the plain list's chosen products are priced at: the usual store, else the one
// last compared at (its branch too). Loaded quietly, like the usual store's total.
function listPriceStore() {
  const h = homeStore();
  if (h) return h;
  const chain = [storeChoice(), prefs.lastChain].find(knownChain) || ui.chains[0]?.id; // as comparing starts
  return chain ? { chain, branch: currentBranchId(chain) } : null;
}
function listPriceCat() {
  const s = listPriceStore();
  if (!s) return null;
  if (ui.homeCat?.key === homeKey(s)) return ui.homeCat.cat;
  loadHome(s);
  return null;
}

// "In your usual store: ₪X", above the list in the plain list mode. Prices the list at the
// usual store (its branch prices when one is set), loaded on its own beside the store shown.
const homeKey = (h) => `${h.chain}|${h.branch || ""}`;
let homeLoading = null;
async function loadHome(h) {
  const key = homeKey(h);
  if (ui.homeCat?.key === key || homeLoading === key) return;
  homeLoading = key;
  let cat = null;
  try {
    cat = await loadChain(h.chain);
    if (h.branch) {
      try { cat = await loadBranch(cat, h.branch); }
      catch (e) { console.warn("Branch prices unavailable, using chain prices", e); }
    }
  } catch (e) { console.error(e); }
  if (homeLoading !== key) return;
  homeLoading = null;
  ui.homeCat = { key, cat };
  render();
}
function renderHomePrice(items) {
  const el = $("homePrice");
  const h = homeStore();
  const show = !!h && viewMode() === MODE_LIST && items.length > 0;
  const ready = show && ui.homeCat?.key === homeKey(h);
  el.hidden = !show || (ready && !ui.homeCat.cat); // couldn't load its prices: say nothing
  if (!show) return;
  if (!ready) loadHome(h);
  let amount = "…", note = "";
  if (ready && ui.homeCat.cat) {
    const cat = ui.homeCat.cat, opts = { club: isClubMember(cat.id) };
    const basket = items.reduce((a, it) => a + listPrice(it, { ...opts, basket: 0 }, cat).total, 0);
    let sum = 0, est = 0, none = 0;
    for (const it of items) {
      const p = listPrice(it, { ...opts, basket }, cat);
      sum += p.total;
      if (p.kind === "estimate") est++;
      if (p.kind === "none") none++;
    }
    amount = (est ? "~" : "") + money(sum);
    if (none) note = `${none === 1 ? "פריט אחד" : `${none} פריטים`} בלי מחיר שם`;
  }
  // One small line: the store and the price (tap to compare).
  el.innerHTML = `<span class="home-price-name">⭐ ${escapeHtml(homeLabel(h))}</span><strong dir="ltr">${amount}</strong>`;
  el.title = [note, "לחצו כדי להשוות לחנויות אחרות"].filter(Boolean).join(" · ");
  el.setAttribute("aria-label", `המחיר ב${homeLabel(h)}: ${amount}. ${el.title}`);
}
// Tap: compare, starting from the usual store.
$("homePrice").addEventListener("click", () => {
  const h = homeStore();
  if (!h) return;
  chooseStore(h.chain, h.branch);
  setMode(MODE_COMPARE);
});

// ---------- Where is it cheapest? ----------
// Prices the list in every chain (common price) and in the branches nearest the user,
// in a background worker. Distances are straight-line; the Waze button gives the route.
const dealsSheet = $("dealsSheet");
const RADII = [10, 20, 35, 0];     // km the user can choose; 0 = any distance (35+)
const deals = { worker: null, runId: 0, key: "", result: null, stage: null, progress: null, error: false, here: null, hereAt: 0, locError: null };
const dealRadius = () => (RADII.includes(prefs.dealKm) ? prefs.dealKm : 20);
const kmText = (km) => (km < 1 ? "פחות מק״מ" : `${km < 10 ? km.toFixed(1) : Math.round(km)} ק״מ`);
const wazeUrl = (b) => `https://waze.com/ul?ll=${b.lat},${b.lon}&navigate=yes`;

$("dealsBtn").addEventListener("click", () => {
  track("compare_open");
  // Items written without a product ("חלב"): offer to match them once first (asked once a
  // session; the choices are kept on the list, so it's rarely needed again).
  if (!matchAsked && generalItems().length && ui.cat) return openMatchSheet(true);
  continueToCompare();
});
function continueToCompare() {
  // Products from another chain this store doesn't sell: offer to choose replacements first,
  // so the comparison is as accurate as it can be (it can also go ahead without).
  if (storeGaps().length) return openAltSheet(true);
  openSheet(dealsSheet); runDeals();
}
$("dealsRadius").addEventListener("click", (e) => {
  const b = e.target.closest("[data-km]");
  if (!b) return;
  prefs.dealKm = Number(b.dataset.km);
  store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), dealKm: prefs.dealKm });
  buzz(8);
  renderDeals(); // the nearest branches of every chain are already priced
});
$("dealsBody").addEventListener("click", (e) => {
  const pick = e.target.closest("[data-pick]");
  if (pick) {
    const [chain, branch] = JSON.parse(pick.dataset.pick);
    chooseStore(chain, branch);
    closeSheets();
    showToast(`עברנו ל${ui.chains.find((c) => c.id === chain)?.name || "חנות"}`);
    return;
  }
  if (e.target.closest("[data-act='deals-retry']")) { deals.hereAt = 0; runDeals(true); }
  if (e.target.closest("[data-act='city-change']")) { deals.pickingCity = true; renderDeals(); }
  if (e.target.closest("[data-act='city-go']")) pickCity($("dealsCity")?.value, true);
  if (e.target.closest("[data-act='city-clear']")) {
    prefs.dealCity = null; store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), dealCity: null });
    deals.where = null; runDeals(true);
  }
});
// Choosing a city (typed with suggestions from the cities that have branches). Typing the
// full name is enough (no need to pick a suggestion); Enter or "חיפוש" also accept the one
// city that starts with what was typed ("חול" → חולון).
const cityKey = (s) => s.trim().replace(/\s+/g, " ").replace(/["'״׳`-]/g, "").replace(/^ה(?=\S{3})/, "");
async function pickCity(raw, final) {
  const q = cityKey(raw || "");
  if (!q) return;
  const list = await loadCities().catch(() => []);
  let city = list.find((c) => cityKey(c.name) === q);
  if (!city && final) {
    const starts = list.filter((c) => cityKey(c.name).startsWith(q));
    const within = starts.length ? starts : list.filter((c) => cityKey(c.name).includes(q));
    if (within.length === 1) city = within[0];
    else if (within.length > 1) { showToast(`יש כמה ערים: ${within.slice(0, 4).map((c) => c.name).join(", ")}. בחרו אחת.`, false); return; }
  }
  if (!city) { if (final) showToast("לא מצאנו סניפים בעיר הזו. נסו עיר קרובה.", false); return; }
  if (deals.stage) return; // already comparing
  prefs.dealCity = city;
  store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), dealCity: city });
  deals.pickingCity = false;
  track("compare_city");
  runDeals(true);
}
$("dealsBody").addEventListener("input", (e) => { if (e.target.id === "dealsCity") pickCity(e.target.value, false); });
$("dealsBody").addEventListener("change", (e) => { if (e.target.id === "dealsCity") pickCity(e.target.value, true); });
$("dealsBody").addEventListener("keydown", (e) => {
  if (e.target.id === "dealsCity" && e.key === "Enter") { e.preventDefault(); pickCity(e.target.value, true); }
});
function cityPicker() {
  loadCities().then((list) => {
    const dl = $("dealsCities");
    if (dl && !dl.childElementCount) dl.innerHTML = list.map((c) => `<option value="${escapeHtml(c.name)}"></option>`).join("");
  }).catch(() => {});
  return `<div class="city-pick"><input id="dealsCity" list="dealsCities" placeholder="למשל: חולון" autocomplete="off" enterkeyhint="search" />
    <button type="button" class="btn primary" data-act="city-go">חיפוש</button>
    <datalist id="dealsCities"></datalist></div>`;
}

function chooseStore(chain, branch) {
  track("compare_pick_store", { store: chain });
  rememberChain(chain);
  prefs.store = chain;
  saveBranch(chain, branch || null, false);
  store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), store: chain });
  if (canWriteList()) cloud.setListStore(chain, branch || null).catch(fail);
  buzz(8);
  loadStore(chain);
}

// Without location (blocked, or no GPS): the user can pick a city instead; its centre
// stands in for "here". Remembered on this device only.
const cityHere = () => (prefs.dealCity?.lat != null ? { lat: prefs.dealCity.lat, lon: prefs.dealCity.lon, city: prefs.dealCity.name } : null);
let citiesPromise = null;
const loadCities = () => (citiesPromise ||= fetchJson("geo.json").then((g) =>
  Object.entries(g).filter(([k, v]) => k.startsWith("|") && v).map(([k, v]) => ({ name: k.slice(1), lat: v[0], lon: v[1] }))
    .sort((a, b) => a.name.localeCompare(b.name, "he"))).catch((e) => { citiesPromise = null; throw e; }));

// One location reading per comparison (reused for 10 minutes); never tracked.
// A city the user picked wins (they chose it on purpose); else the phone's location.
function getLocation() {
  if (cityHere()) return Promise.resolve(cityHere());
  if (deals.here && Date.now() - deals.hereAt < 10 * 60e3) return Promise.resolve(deals.here);
  return new Promise((resolve) => {
    if (!navigator.geolocation) { deals.locError = "unsupported"; resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        deals.here = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        deals.hereAt = Date.now(); deals.locError = null;
        resolve(deals.here);
      },
      (err) => { deals.locError = err.code === 1 ? "denied" : "failed"; resolve(deals.here); },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60e3 });
  });
}

async function runDeals(force = false) {
  if (deals.stage) return; // already running
  const items = ui.items.map(({ name, kind, qty, barcode, productName, price, unit, alts }) => ({ name, kind, qty, barcode, productName, price, unit, alts }));
  if (!items.length) { renderDeals(); return; }
  const current = currentStoreId() ? { chain: currentStoreId(), branch: currentBranchId() } : null;
  deals.error = false; deals.stage = "locating"; renderDeals();
  const here = await getLocation();
  deals.where = here;
  const key = JSON.stringify([items, allChoices(), current, here && [here.lat.toFixed(2), here.lon.toFixed(2)]]);
  if (!force && key === deals.key && deals.result) { deals.stage = null; renderDeals(); return; }

  deals.stage = "pricing"; deals.progress = null; renderDeals();
  const id = ++deals.runId;
  const w = deals.worker = new Worker(new URL("./compare-worker.js", import.meta.url), { type: "module" });
  const finish = (result) => {
    w.terminate(); // frees all the catalogs it loaded
    if (deals.runId !== id) return;
    deals.worker = null; deals.stage = null;
    if (result) {
      deals.result = result; deals.key = key;
      // Remember which product each general item was compared on, for the list too.
      ui.refs = Object.fromEntries((result.refs || []).map((r) => [norm(r.item), r.refs]));
      store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), refs: ui.refs });
      render();
    } else deals.error = true;
    renderDeals();
  };
  w.onmessage = ({ data }) => {
    if (data.id !== id) return;
    if (data.type === "progress") { deals.progress = data; renderDeals(); }
    else if (data.type === "result") finish(data.result);
    else { console.error(data.message); finish(null); }
  };
  w.onerror = (e) => { console.error(e); finish(null); };
  w.postMessage({ id, items, choices: allChoices(), clubs: false, here, maxKm: Infinity, current });
}

function renderDeals() {
  const r = dealRadius(), maxKm = r || Infinity;
  const within = r ? `עד ${r} ק״מ` : "בכל מרחק";
  $("dealsRadius").querySelectorAll("[data-km]").forEach((b) => b.setAttribute("aria-checked", String(Number(b.dataset.km) === r)));
  const body = $("dealsBody");
  const msg = (text, retry) => `<p class="deals-msg">${text}</p>` +
    (retry ? `<button type="button" class="btn ghost deals-retry" data-act="deals-retry">${retry}</button>` : "");
  const loading = (text) => `<div class="deals-loading"><span class="spinner" aria-hidden="true"></span>${text}</div>`;

  if (!ui.items.length) { body.innerHTML = msg("הוסיפו פריטים לרשימה כדי להשוות מחירים."); return; }
  if (deals.stage === "locating") { body.innerHTML = loading("מאתרים איפה אתם…"); return; }
  if (deals.stage === "pricing") {
    const p = deals.progress;
    body.innerHTML = loading(!p ? "טוענים מחירים…"
      : p.phase === "match" ? `מתאימים מוצרים בין הרשתות… (${p.done + 1}/${p.total})`
      : `בודקים מחירים ב${escapeHtml(p.name)}… (${p.done + 1}/${p.total})`);
    return;
  }
  const res = deals.result;
  if (deals.error || !res) { body.innerHTML = msg("לא הצלחנו להשוות מחירים. בדקו את החיבור לאינטרנט.", "לנסות שוב"); return; }
  if (!res.counted) { body.innerHTML = msg("לא מצאנו מחירים לפריטים ברשימה באף רשת."); return; }

  // A store is shown if it sells any of the list (what it lacks is listed under "פרטים");
  // only a store covering 85% of the list can be called the cheapest.
  const ok = (x) => x.total > 0 && x.same > 0;
  const cur = res.current;
  // A chain's logo, or its initials when there's no logo file for it.
  const logo = (id) => STORE_LOGOS.has(id) ? `<img class="deal-logo" src="stores/${escapeHtml(id)}.png" alt="" />`
    : `<span class="deal-logo initials">${escapeHtml((ui.chains.find((c) => c.id === id)?.name || "").split(" ").map((w) => w[0]).join("").slice(0, 2))}</span>`;
  const est = (x) => (x.est ? "~" : "");
  const where = (b) => [b.name, b.city && !b.name.includes(b.city) ? b.city : ""].filter(Boolean).join(", ");
  const fromWhere = deals.where?.city ? `ממרכז ${deals.where.city}` : "ממך";
  const trip = (b) => b.km == null ? "" : `${kmText(b.km)} ${fromWhere}${b.prec === "c" ? " · משוער לפי העיר" : ""}`;
  const isCur = (b) => cur?.kind === "branch" && cur.chain === b.chain && cur.id === b.id;
  // Honest comparison: savings count only identical products (the same barcode in both
  // stores); the rest are listed, not counted. A store with too few identical products
  // can't be "the cheapest".
  const counted = res.counted || 1;
  const listN = res.itemCount || counted; // the whole list, for "מבוסס על 4 מתוך 6"
  const unc = res.uncounted || [];
  // Like CHP's basket survey: a store must have at least 85% of the list's products to be
  // ranked; below that it "doesn't cover the list".
  // Two groups, each by price: the stores that have everything on the list (at exact prices
  // where any store has them all), then the ones missing products or priced by estimate.
  const covers = (x) => !x.missing;
  const byTotal = (a, b) => a.total - b.total || (a.km ?? 1e9) - (b.km ?? 1e9);
  const groups = (list) => {
    const exact = list.filter((x) => covers(x) && !x.est);
    const full = (exact.length ? exact : list.filter(covers)).sort(byTotal);
    return [full, list.filter((x) => !full.includes(x)).sort(byTotal)];
  };
  const enough = (x) => covers(x) && x.same >= Math.max(1, Math.ceil(counted * 0.5));
  const rank = (a, b) => enough(b) - enough(a) || a.total - b.total || (a.km ?? 1e9) - (b.km ?? 1e9);
  const lacks = (x) => [x.missing && (x.missing === 1 ? "חסר מוצר אחד" : `חסרים ${x.missing} מוצרים`),
    x.est && (x.est === 1 ? "מוצר אחד במחיר משוער" : `${x.est} במחיר משוער`)].filter(Boolean).join(" · ");
  const cheapest = `<span class="cheapest-tag">הכי זול</span>`;
  const groupHtml = (title, list, row) => list.length
    ? `<p class="deal-group">${title}</p><ul class="deal-list">${list.map(row).join("")}</ul>` : "";
  const vs = cur ? `לעומת ${escapeHtml(cur.chainName)}` : "מהמחיר הנפוץ";
  const matchLine = (x) => `<span class="match${x.same === listN ? " full" : ""}">מבוסס על ${x.same} מתוך ${listN} מוצרים</span>` +
    (enough(x) ? "" : ` <span class="match low">· לא מכסה את הסל</span>`);
  const saveText = (x) => x.sameSave >= 1 ? `חוסכים ${amt(money(x.sameSave))} ${vs}`
    : x.sameSave <= -1 ? `יקר ב־${amt(money(-x.sameSave))} ${vs}` : `אותו מחיר ${vs}`;
  const saveLine = (x) => isCur(x) || (cur?.kind === "chain" && !x.id && x.chain === cur.chain) ? "" :
    `<p class="deal-save${x.sameSave >= 1 ? "" : " flat"}">${saveText(x)}${x.same < counted ? ` <small>· על ${x.same} המוצרים הזהים</small>` : ""}</p>`;
  // The items that aren't identical here: what was priced instead, or that it's missing.
  // Also the products not compared at all (the user's store doesn't sell them).
  const diffNote = (x) => {
    const n = (x.diff?.length || 0) + unc.length;
    if (!n || isCur(x)) return "";
    return `<details class="deal-diff"><summary>${n === 1 ? "מוצר אחד לא נכלל" : `${n} מוצרים לא נכללו`} <span class="more">פרטים</span></summary><ul>` +
      x.diff.map((d) => `<li><b>${escapeHtml(d.item)}${d.qty > 1 ? ` ×${d.qty}` : ""}</b> ` +
        (d.missing ? "לא נמכר כאן" : d.est ? `מחיר משוער ${amt("~" + money(d.total))}`
          : `כאן: ${escapeHtml(d.name || "")} <strong>${amt(money(d.total))}</strong>`) + `</li>`).join("") +
      unc.map((d) => `<li><b>${escapeHtml(d.item)}${d.qty > 1 ? ` ×${d.qty}` : ""}</b> ` +
        (d.nowhere ? "לא נמצא באף רשת" : cur ? `לא נמכר ב${escapeHtml(cur.chainName)}, אז לא הושווה` : "לא הושווה") + `</li>`).join("") +
      `</ul><p>לא נכללים בחישוב החיסכון.</p></details>`;
  };
  const actions = (chain, b) => `<div class="deal-actions">
      <button type="button" class="btn primary" data-pick='${escapeHtml(JSON.stringify([chain, b?.id || null]))}'>לקנות כאן</button>
      ${b?.lat !== undefined ? `<a class="btn ghost" href="${wazeUrl(b)}" target="_blank" rel="noopener">ניווט ב-Waze</a>` : ""}
    </div>`;

  let html = "";
  if (cur) {
    const label = cur.kind === "branch" ? `${escapeHtml(cur.chainName)}, ${escapeHtml(where(cur))}` : `${escapeHtml(cur.chainName)} (מחיר נפוץ ברשת)`;
    html += `<p class="deals-current">הקנייה שלך ב${label}: <strong>${amt(est(cur) + money(cur.total))}</strong></p>`;
    // The list can show a different amount: say why, so it's clear which to trust.
    const ls = ui.listSum;
    if (ls && ui.catId === cur.chain && Math.abs(ls.total - cur.total) >= 0.5) {
      const why = [ls.club && "כוללת מחירי מועדון (כאן משווים בלי)", res.excluded.length && "כוללת פריטים שלא נכללו בהשוואה", ls.est && !ls.club && "מתמחרת פריטים כלליים במחיר משוער"].filter(Boolean);
      html += `<p class="deals-diffnote">ברשימה מוצג ${amt((ls.est ? "~" : "") + money(ls.total))}${why.length ? ` כי היא ${why.join(" ו")}` : ""}.</p>`;
    }
    // Items the current store lacks are left out for every store, so the totals compare like for like.
    if (res.excluded.length) {
      html += `<p class="deal-warn deals-excluded">אין ב${escapeHtml(cur.chainName)}: ${res.excluded.map(escapeHtml).join(", ")}. ` +
        `כדי להשוות הוגן, ${res.excluded.length === 1 ? "הפריט הזה לא נכלל" : "הפריטים האלה לא נכללו"} בסכומים כאן.</p>`;
    }
  }

  // The user's own branch came first. If that's only because it has everything on the list
  // while another store is cheaper on the products both sell, say both.
  const curBestNote = () => {
    const cheaper = nearby.filter((b) => !isCur(b) && b.sameSave >= 1).sort((a, b) => b.sameSave - a.sameSave)[0];
    if (!cheaper) return `<p class="deal-save">🎉 הסניף שלך הוא הכי זול באזור</p>`;
    return `<p class="deal-save flat">🧺 הסניף שלך הוא היחיד באזור שיש בו את כל המוצרים ברשימה.</p>` +
      `<p class="deal-tip">על ${cheaper.same} המוצרים שיש גם ב${escapeHtml(cheaper.chainName)}, שם זול יותר ב־${amt(money(cheaper.sameSave))}. ` +
      `אפשר לקנות שם את רובם, ואת השאר כאן.</p>`;
  };
  // The best branch within the chosen distance: most saved on identical products.
  const nearby = res.branches.filter((b) => b.km != null && b.km <= maxKm && ok(b)).sort(rank);
  { const [full, rest] = groups(nearby); nearby.splice(0, nearby.length, ...full, ...rest); } // the cheapest complete one first
  const best = nearby[0];
  const box = (kicker, inner, cls = "") => `<section class="deal${cls}"><p class="deal-kicker">${kicker}</p>${inner}</section>`;
  const head = (id, name, sub, total) => `<div class="deal-head">${logo(id)}
      <div class="deal-name"><strong>${escapeHtml(name)}</strong>${sub ? `<small>${escapeHtml(sub)}</small>` : ""}</div>
      <strong class="deal-total">${amt(total)}</strong></div>`;
  let nearHtml;
  if (best) {
    nearHtml = head(best.chain, best.chainName, where(best), est(best) + money(best.total)) +
      `<p class="deal-meta">${trip(best)} · ${matchLine(best)}</p>` +
      (isCur(best) ? curBestNote() : saveLine(best) + diffNote(best) + actions(best.chain, best));
  } else if (!deals.where) {
    // No location: pick a city instead (or allow location), and meanwhile the chains are
    // ranked by their common prices below.
    nearHtml = `<p class="deals-msg">${deals.locError === "denied" ? "המיקום חסום, אז אין לנו איך לדעת מה קרוב אליך." : "כדי למצוא סניפים קרובים צריך לדעת איפה אתם."} בחרו עיר:</p>` +
      cityPicker() +
      (deals.locError === "denied" ? "" : `<button type="button" class="link-btn deals-loc" data-act="deals-retry">📍 או לאפשר מיקום</button>`);
  } else {
    nearHtml = msg(r ? "לא מצאנו סניף עם כל הפריטים במרחק הזה. נסו מרחק גדול יותר." : "לא מצאנו סניף עם כל הפריטים.");
  }
  // Comparing around a chosen city: say so, with a way to change it.
  if (deals.pickingCity) {
    html += `<div class="deals-city"><p>באיזו עיר לחפש?</p>${cityPicker()}</div>`;
  } else if (deals.where?.city) {
    html += `<p class="deals-city">📍 לפי העיר <strong>${escapeHtml(deals.where.city)}</strong> · <button type="button" class="link-btn" data-act="city-change">שינוי</button> · <button type="button" class="link-btn" data-act="city-clear">לפי המיקום שלי</button></p>`;
  }
  // Nothing nearby is cheaper on the same products than the user's own store: say so, and
  // show the next best option instead of calling it "the cheapest".
  const mineWins = cur && cur.total > 0 && best && enough(best) && !isCur(best) && best.sameSave < 1;
  if (mineWins) html += `<p class="deal-win">🎉 ${escapeHtml(cur.chainName)} זולה יותר מכל הסניפים ${deals.where?.city ? `ב${escapeHtml(deals.where.city)} והסביבה` : "לידך"} על אותם מוצרים</p>`;
  const area = deals.where?.city ? `ב${escapeHtml(deals.where.city)} והסביבה` : "לידך";
  // No store nearby covers most of the list: don't call any of them the cheapest.
  if (best && !enough(best)) html += `<p class="deal-warn deals-excluded">אף סניף ${area} לא מוכר את רוב המוצרים שברשימה, אז ההשוואה חלקית. הסניפים מסודרים לפי כמה מהמוצרים יש בהם.</p>`;
  const curOnlyByCoverage = best && isCur(best) && nearby.some((b) => !isCur(b) && b.sameSave >= 1);
  html += box(`📍 ${!best || !enough(best) ? `הכי קרוב לרשימה ${area}` : curOnlyByCoverage ? "הסניף שלך" : mineWins ? `האפשרות הבאה ${area}` : `הכי זול ${area}`} · ${within}`, nearHtml, mineWins || (best && !enough(best)) ? "" : " main");
  // No location at all: the chains by their common prices (no branches needed).
  if (!deals.where) {
    const [full, rest] = groups(res.chains.filter(ok));
    const row = (c, k, top) => `
        <li><button type="button" class="deal-row${top && k === 0 ? " cheapest" : ""}" data-pick='${escapeHtml(JSON.stringify([c.id, null]))}'>
          ${logo(c.id)}
          <span class="deal-name"><strong>${escapeHtml(c.name)}${top && k === 0 ? cheapest : ""}</strong><small>מחיר נפוץ ברשת${top ? "" : ` · ${lacks(c)}`}</small></span>
          <strong class="deal-total">${amt(est(c) + money(c.total))}</strong>
        </button></li>`;
    if (full.length || rest.length) {
      html += `<p class="sheet-label">הרשתות לפי מחיר נפוץ ברשת</p>` +
        groupHtml("✅ יש בהן את כל הסל", full.slice(0, 10), (c, k) => row(c, k, true)) +
        groupHtml("⚠️ חסרים מוצרים", rest.slice(0, 8), (c, k) => row(c, k, false));
    }
  }

  // Other chains nearby: the best branch of each.
  const more = nearby.filter((b, k) => b.chain !== best?.chain && b.chain !== cur?.chain
    && nearby.findIndex((x) => x.chain === b.chain) === k).slice(0, 8);
  if (more.length) {
    const [full, rest] = groups(more);
    const row = (b, top) => `
      <li><button type="button" class="deal-row" data-pick='${escapeHtml(JSON.stringify([b.chain, b.id]))}'>
        ${logo(b.chain)}
        <span class="deal-name"><strong>${escapeHtml(b.chainName)}</strong><small>${escapeHtml(where(b))} · ${kmText(b.km)}</small>
          <small class="row-save${b.sameSave >= 1 && top ? "" : " flat"}">${top ? "" : `${lacks(b)} · `}${saveText(b)}</small></span>
        <strong class="deal-total">${amt(est(b) + money(b.total))}</strong>
      </button>${diffNote(b)}</li>`;
    html += `<p class="sheet-label">רשתות אחרות לידך</p>` +
      groupHtml("✅ יש בהן את כל הסל", full, (b) => row(b, true)) +
      groupHtml("⚠️ חסרים מוצרים", rest, (b) => row(b, false));
  }

  // General items ("חלב") are compared on one product, the same at every chain: say which.
  if (res.refs?.length) {
    html += `<details class="deal-refs"><summary>⚖️ פריטים כלליים הושוו לפי אותו מוצר בכל הרשתות <span class="more">פרטים</span></summary><ul>` +
      res.refs.map((x) => `<li><b>${escapeHtml(x.item)}</b> ← ${escapeHtml(x.product)}</li>`).join("") +
      `</ul><p>רוצים מוצר אחר? הקישו על הפריט ברשימה ובחרו.</p></details>`;
  }
  const notes = [`החיסכון מחושב רק על מוצרים זהים (אותו ברקוד)`, `המחירים כאן הם בדיוק מה שהרשימה תראה אחרי מעבר לחנות`];
  const general = Math.max(cur?.est || 0, best?.est || 0);
  if (general) notes.push(`${general === 1 ? "פריט אחד כללי" : `${general} פריטים כלליים`} (כמו "גבינה") מתומחרים לפי מחיר טיפוסי, אז ההשוואה משוערת. להשוואה מדויקת, הקישו על פריט ברשימה ובחרו מוצר`);
  // Chains left out because they lack something on the list.
  // (Stores lacking products are shown, with what they lack under "פרטים".)
  notes.push("המרחק בקו אווירי", "נבדקו 4 הסניפים הקרובים מכל רשת");
  html += `<p class="deals-foot">${notes.join(" · ")}</p>`;
  body.innerHTML = html;
}

// ---------- Store wheel ----------
// Stores sit on the rim of a big circle. Drag to spin it; when it stops, the store
// at the top is enlarged and its prices are shown. The ring repeats the stores so
// it can spin endlessly even with only a few chains.
const RTL = document.documentElement.dir === "rtl";
const WHEEL = { step: (34 * Math.PI) / 180, radius: 250, top: 50, pxPerStep: 110, minSlots: 9 };
const wheel = { el: $("storeRow"), btns: [], key: "", slots: 0, rot: 0, dragging: false, anim: 0, lastTick: null };

// Chains with a logo in /stores (others show their initials).
const STORE_LOGOS = new Set(["shufersal", "carrefour", "hazi-hinam", "rami-levy", "yochananof", "osher-ad", "tiv-taam",
  "victory", "mahsanei-hashuk", "freshmarket", "keshet", "stop-market", "salach-dabach",
  "zol-vebegadol", "shuk-hair", "bareket", "king-store", "super-sapir",
  "politzer", "het-cohen", "maayan-2000", "shefa-birkat-hashem", "city-market", "alonit", "super-pharm", "good-pharm", "netiv-hesed"]);

const mod = (a, n) => ((a % n) + n) % n;
const wrapDist = (d, n) => { d = mod(d, n); return d > n / 2 ? d - n : d; };
// The wheel holds the chains only: a plain list without prices is the "list" mode.
const wheelItems = () => ui.chains;
const wheelIndex = () => { const n = wheelItems().length; return n ? mod(Math.round(wheel.rot), wheel.slots) % n : -1; };

function buildWheel() {
  const items = wheelItems();
  const key = items.map((c) => c.id + c.color).join("|");
  if (key === wheel.key) return;
  wheel.key = key;
  const n = items.length;
  wheel.slots = n * Math.ceil(WHEEL.minSlots / n);
  const slots = Array.from({ length: wheel.slots }, (_, s) => items[s % n]);
  wheel.el.innerHTML = `<div class="wheel-arc" aria-hidden="true"></div><div class="wheel-marker" aria-hidden="true"></div>` +
    slots.map((c, s) => `
      <button class="store" data-slot="${s}" tabindex="-1" aria-hidden="${s >= n}"
              style="--store-color:${/^#[0-9a-f]{6}$/i.test(c.color) ? c.color : "#2f9e6b"}">
        <span class="store-circle">${STORE_LOGOS.has(c.id) ? `<img src="stores/${c.id}.png" alt="" draggable="false" />`
          : escapeHtml(c.name.split(" ").map((w) => w[0]).join("").slice(0, 2))}</span>
        <span class="store-name">${escapeHtml(c.name)}</span>
      </button>`).join("");
  wheel.btns = [...wheel.el.querySelectorAll(".store")];
  wheel.el.querySelectorAll(".store-circle img").forEach((img) => img.addEventListener("error", () => {
    const c = items[+img.closest(".store").dataset.slot % n];
    img.replaceWith(document.createTextNode(c.name.split(" ").map((w) => w[0]).join("").slice(0, 2)));
  }, { once: true }));
  const k = items.findIndex((c) => c.id === (currentStoreId() || ""));
  wheel.rot = k >= 0 ? k : 0;
  wheel.lastTick = Math.round(wheel.rot);
  layoutWheel();
}

function layoutWheel() {
  // Not on screen yet (e.g. behind the splash): the ResizeObserver lays it out once visible.
  if (!wheel.btns.length || !wheel.el.clientWidth) return;
  // Self-repair: a lost position (NaN) or circles no longer in the wheel → rebuild.
  if (!Number.isFinite(wheel.rot) || !wheel.btns[0].isConnected) {
    wheel.key = ""; buildWheel(); return;
  }
  const cx = wheel.el.clientWidth / 2;
  const dir = RTL ? -1 : 1; // in Hebrew the next store sits to the left
  const top = wheelIndex();
  wheel.btns.forEach((el, s) => {
    const d = wrapDist(s - wheel.rot, wheel.slots);   // distance from the top, in stores
    const a = d * WHEEL.step * dir;
    const x = cx + WHEEL.radius * Math.sin(a);
    const y = WHEEL.top + WHEEL.radius * (1 - Math.cos(a));
    const near = Math.max(0, 1 - Math.abs(d));       // 1 at the top, 0 one step away
    const scale = 0.72 + 0.5 * near;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    // Every store that fits in the wheel is shown in full (wide screens show more of them);
    // the edges fade out (the mask), so it's clear the wheel goes on.
    const edge = Math.min(x, wheel.el.clientWidth - x);
    el.style.opacity = Math.abs(a) > Math.PI / 2 ? "0" : // (the far side of the circle is never shown)
       String(Math.max(0, Math.min(1, (edge + 20) / 50)));
    el.style.zIndex = String(100 - Math.round(Math.abs(d) * 10));
    el.classList.toggle("top", Math.abs(d) < 0.5);
  });
  const c = wheelItems()[top];
  wheel.el.setAttribute("aria-valuetext", c ? c.name : "");
  checkWheelSoon();
  // A little tick each time a store passes the top.
  const r = Math.round(wheel.rot);
  if (r !== wheel.lastTick) { wheel.lastTick = r; buzz(4); }
}

// "חסר 2" on a chain in the wheel: how many of the products chosen on the list it doesn't
// sell, known from the cross-chain product file without loading any chain.
let badgeCommon = null, badgeLoading = false;
function updateWheelBadges() {
  // Real barcodes only: loose produce (in-store codes, 2…) is matched by name at every chain.
  // Chosen products only, not loose produce: it's matched by name at every chain (each
  // chain has its own code for tomatoes).
  const loose = (i) => { const p = ui.cat?.byCode.get(i.barcode); return (!!p?.weighted || /^0*2/.test(i.barcode)) && !/\d/.test(i.productName || ""); };
  const coded = ui.items.filter((i) => !i.done && i.barcode && !loose(i));
  if (coded.length && !badgeCommon && !badgeLoading) {
    badgeLoading = true;
    loadCommon().then((c) => { badgeCommon = c; badgeLoading = false; updateWheelBadges(); }).catch(() => { badgeLoading = false; });
    return;
  }
  const items = wheelItems();
  wheel.btns.forEach((b) => {
    const c = items[+b.dataset.slot % items.length];
    const current = !!c?.id && ui.cat?.id === c.id;
    const miss = current ? coded.filter((i) => !i.alts?.[c.id] && priceItem(ui.cat, i, choiceOf(kindKey(i)), {}).missingProduct).length
      : !c?.id || !badgeCommon ? 0
      : coded.filter((i) => {
        if (i.alts?.[c.id]) return false; // a replacement was approved there
        const p = badgeCommon.byCode.get(i.barcode);
        if (p) return !p.chains.includes(c.id);
        // Not in the file = sold at one chain at most. If the store shown now sells it, it's
        // that one (missing everywhere else); if not, we only know it's missing here.
        if (!ui.cat) return false;
        return ui.cat.byCode.has(i.barcode) ? c.id !== ui.cat.id : c.id === ui.cat.id;
      }).length;
    let el = b.querySelector(".store-miss");
    const ok = !miss && current && coded.length > 0; // everything chosen is sold here
    if (!miss && !ok) { el?.remove(); b.title = ""; return; }
    if (!el) { el = document.createElement("span"); el.className = "store-miss"; b.querySelector(".store-circle").after(el); }
    el.classList.toggle("ok", ok);
    el.textContent = ok ? "✓" : `חסר ${miss}`;
    if (ok) { b.title = `כל המוצרים שבחרת נמכרים ב${c.name}`; return; }
    b.title = `${miss === 1 ? "מוצר אחד שבחרת לא נמכר" : `${miss} מוצרים שבחרת לא נמכרים`} ב${c.name}`;
  });
}

// Some phone browsers occasionally stop drawing the store circles (only the dashed arc is
// left). After each change, check that the store at the top is really drawn where it
// should be; if not, rebuild the wheel from scratch.
let wheelCheck = 0;
function checkWheelSoon() {
  if (wheelCheck || wheel.dragging || wheel.anim) return;
  wheelCheck = setTimeout(() => {
    wheelCheck = 0;
    if (wheel.dragging || wheel.anim || !wheel.el.clientWidth) return;
    const box = wheel.el.getBoundingClientRect();
    const ok = wheel.btns.some((b) => {
      const r = b.getBoundingClientRect();
      return b.isConnected && +getComputedStyle(b).opacity > 0.5 && r.width > 0 && r.right > box.left && r.left < box.right;
    });
    if (!ok) { console.warn("Store wheel lost its circles: rebuilding"); wheel.key = ""; buildWheel(); }
  }, 400);
}
// Coming back to the app (another app, screen off, back navigation): draw the wheel again.
document.addEventListener("visibilitychange", () => { if (!document.hidden) requestAnimationFrame(layoutWheel); });
window.addEventListener("pageshow", () => requestAnimationFrame(layoutWheel));

function spinTo(target, animate = true) {
  cancelAnimationFrame(wheel.anim);
  wheel.anim = 0;
  if (!animate) { wheel.rot = target; settleWheel(); return; }
  const from = wheel.rot, dist = target - from;
  const dur = Math.min(650, 220 + Math.abs(dist) * 140);
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur);
    wheel.rot = from + dist * (1 - Math.pow(1 - p, 3)); // ease-out
    layoutWheel();
    if (p < 1) wheel.anim = requestAnimationFrame(step);
    else { wheel.anim = 0; wheel.rot = target; settleWheel(); }
  };
  wheel.anim = requestAnimationFrame(step);
}

// Spin to the nearest copy of wheel item k on the ring.
function spinToChain(k, animate = true) {
  let best = null;
  for (let s = k; s < wheel.slots; s += wheelItems().length) {
    const d = wrapDist(s - wheel.rot, wheel.slots);
    if (best === null || Math.abs(d) < Math.abs(best)) best = d;
  }
  spinTo(wheel.rot + best, animate);
}

function settleWheel() {
  wheel.rot = mod(Math.round(wheel.rot), wheel.slots);
  layoutWheel();
  const c = wheelItems()[wheelIndex()];
  if (c && (c.id || null) !== currentStoreId()) { buzz(12); selectStore(c.id || null); }
}

(function wheelInput() {
  const el = wheel.el;
  let startX = 0, startRot = 0, moved = false, downSlot = null, samples = [];
  const sign = RTL ? 1 : -1;

  // The arrows beside the wheel: one store at a time (and a sign there are more).
  document.querySelectorAll(".wheel-nav").forEach((b) => b.addEventListener("click", () => {
    if (!wheel.btns.length) return;
    spinTo(Math.round(wheel.rot) + Number(b.dataset.step));
  }));
  el.addEventListener("pointerdown", (e) => {
    if (!wheel.btns.length || (e.pointerType === "mouse" && e.button !== 0)) return;
    cancelAnimationFrame(wheel.anim); wheel.anim = 0;
    wheel.dragging = true; moved = false;
    startX = e.clientX; startRot = wheel.rot;
    downSlot = e.target.closest(".store")?.dataset.slot ?? null;
    samples = [{ x: e.clientX, t: e.timeStamp }];
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
  });
  el.addEventListener("pointermove", (e) => {
    if (!wheel.dragging) return;
    const dx = e.clientX - startX;
    if (Math.abs(dx) > 6) moved = true;
    if (!moved) return;
    wheel.rot = startRot + (sign * dx) / WHEEL.pxPerStep;
    samples.push({ x: e.clientX, t: e.timeStamp });
    if (samples.length > 6) samples.shift();
    layoutWheel();
  });
  const end = () => {
    if (!wheel.dragging) return;
    wheel.dragging = false;
    if (!moved) {
      // A tap: bring the tapped store to the top.
      if (downSlot !== null) spinTo(wheel.rot + wrapDist(+downSlot - wheel.rot, wheel.slots));
      return;
    }
    // Fling: keep spinning a bit in the direction of the swipe, then snap to a store.
    const a = samples[0], b = samples[samples.length - 1];
    const v = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0; // px per ms
    const coast = Math.max(-3, Math.min(3, (sign * v * 220) / WHEEL.pxPerStep));
    spinTo(Math.round(wheel.rot + coast));
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const towardNext = (e.key === "ArrowLeft") === RTL;
    spinTo(Math.round(wheel.rot) + (towardNext ? 1 : -1));
  });
  // Re-center whenever the wheel appears or changes width (app shown, rotation, wider screens).
  if ("ResizeObserver" in window) new ResizeObserver(() => layoutWheel()).observe(el);
  else window.addEventListener("resize", layoutWheel);
})();

async function initStores() {
  try {
    const idx = await loadIndex();
    ui.chains = idx.chains || [];
    ui.catError = false;
  } catch (e) {
    console.error(e);
    ui.catError = true;
  }
  render();
  // New users start in the plain list mode. When comparing, a store that no longer exists
  // falls back to another chain (see currentStoreId).
  loadStore(currentStoreId());
  nearestBranch(currentStoreId(), false); // follow the user if their branch was picked as the nearest
}

// ---------- Import a list (paste text or read a photo) ----------
// Paste: parsed in the app (import-parse.js). Photo: shrunk in the app, read by the
// Cloudflare Worker (worker/) with Google Gemini. Either way the user checks and edits
// the items before anything is added. Signed in: they become a new list; on a phone-only
// list (one list): they're added to it.
const importSheet = $("importSheet");
const imp = { step: "start", text: "", items: [], name: "", error: "", photo: "", busy: false };
// Importing from the home screen makes a new list (signed in); from inside a list, the items
// are added to that list.
let importFrom = "home";
const intoNewList = () => backend === cloud && !!cloud?.user && importFrom === "home";
const commitLabel = (n) => (intoNewList() ? `יצירת רשימה (${n})` : `הוספה לרשימה (${n})`);

function openImport() {
  importFrom = view;
  Object.assign(imp, { step: "start", items: [], name: "", error: "", busy: false, retry: false, lastFile: null, fallback: false });
  openSheet(importSheet);
  renderImport();
}
$("emptyImport").addEventListener("click", openImport);
$("importBtn").addEventListener("click", openImport);

// On a phone-only list, imported items merge into what's there: the item already on the list.
const existingFor = (name) => !intoNewList() && name.trim()
  ? ui.items.find((i) => !i.done && i.name.toLowerCase() === capitalize(name.trim().replace(/\s+/g, " ")).toLowerCase())
  : null;

// Under a preview row: the original line when it was shortened, and whether the item
// is already on the list (its quantity will grow instead of adding it twice).
function importHints(it) {
  const hints = [];
  if (it.source && it.source.split(" ").length - it.name.split(" ").length >= 2) {
    hints.push(`<span>מהשורה: "${escapeHtml(it.source)}"</span>`);
  }
  const ex = !it.done && existingFor(it.name);
  if (ex) hints.push(`<span class="import-merge">כבר ברשימה (×${ex.qty}) · יעודכן ל־×${Math.min(ex.qty + it.qty, 999)}</span>`);
  return hints.length ? `<div class="import-hints">${hints.join("")}</div>` : "";
}

function renderImport() {
  const body = $("importBody");
  const err = imp.error ? `<p class="deal-warn import-error" role="alert">${escapeHtml(imp.error)}</p>` : "";
  if (imp.step === "reading") {
    body.innerHTML = `${imp.photo ? `<img class="import-photo" src="${imp.photo}" alt="" />` : ""}
      <div class="deals-loading"><span class="spinner" aria-hidden="true"></span>${imp.photo ? "קוראים את הרשימה מהתמונה…" : "קוראים את ההודעה…"}</div>`;
    return;
  }
  if (imp.step === "preview") {
    const n = imp.items.filter((it) => it.name.trim()).length;
    body.innerHTML = `<p class="sheet-note">מצאנו ${plural(n, "פריט", "פריטים")}. אפשר לתקן, למחוק או להוסיף לפני שממשיכים.</p>
      ${imp.fallback ? `<p class="deal-warn import-error">הקריאה החכמה לא הייתה זמינה, אז פענחנו את ההודעה לבד. כדאי לעבור על הרשימה.</p>` : ""}
      ${intoNewList() ? `<label class="field import-name"><span>שם הרשימה החדשה</span>
        <input id="importName" type="text" maxlength="80" value="${escapeHtml(imp.name)}" placeholder="רשימה מיובאת" /></label>` : ""}
      <ul class="import-items">${imp.items.map((it, k) => `
        <li data-k="${k}">
          <input class="import-qty" type="number" inputmode="numeric" min="1" max="999" value="${it.qty}" aria-label="כמות" />
          <input class="import-item-name" type="text" maxlength="60" value="${escapeHtml(it.name)}" aria-label="שם הפריט" />
          ${it.done ? `<span class="tag">בעגלה</span>` : ""}
          <button type="button" class="import-del" data-imp="del" aria-label="מחיקת ${escapeHtml(it.name)}">✕</button>
          ${importHints(it)}
        </li>`).join("")}</ul>
      <button type="button" class="link-btn" data-imp="add-row">＋ הוספת פריט</button>
      ${err}
      <div class="import-actions">
        <button type="button" class="btn ghost" data-imp="back">חזרה</button>
        <button type="button" class="btn primary" data-imp="commit" ${n && !imp.busy ? "" : "disabled"}>${imp.busy ? "רגע…" : commitLabel(n)}</button>
      </div>`;
    return;
  }
  const canPaste = !!navigator.clipboard?.readText;
  body.innerHTML = `<p class="sheet-note">הדביקו רשימה מוואטסאפ, מהפתקים או מכל מקום. כל שורה (או פסיק) היא פריט, וכמויות כמו "2 חלב" או "חלב x2" נקלטות.</p>
    <textarea id="importText" class="import-text" rows="6" placeholder="למשל:&#10;2 חלב&#10;לחם&#10;ביצים x2">${escapeHtml(imp.text)}</textarea>
    <div class="import-actions">
      ${canPaste ? `<button type="button" class="btn ghost" data-imp="paste">📋 הדבקה</button>` : ""}
      <button type="button" class="btn primary" data-imp="parse">המשך</button>
    </div>
    <p class="import-or">או מתמונה של רשימה, גם בכתב יד</p>
    <div class="import-actions">
      <button type="button" class="btn ghost" data-imp="camera">📷 צילום</button>
      <button type="button" class="btn ghost" data-imp="gallery">🖼️ מהגלריה</button>
    </div>
    ${err}
    ${imp.retry ? `<button type="button" class="btn primary import-retry" data-imp="retry-photo">לנסות שוב עם אותה תמונה</button>` : ""}`;
}

importSheet.addEventListener("input", (e) => {
  if (e.target.id === "importText") { imp.text = e.target.value; return; }
  if (e.target.id === "importName") { imp.name = e.target.value; return; }
  const li = e.target.closest("li[data-k]");
  if (!li) return;
  const it = imp.items[+li.dataset.k];
  if (e.target.classList.contains("import-item-name")) it.name = e.target.value;
  if (e.target.classList.contains("import-qty")) it.qty = Math.min(Math.max(parseInt(e.target.value, 10) || 1, 1), 999);
  // Keep the count on the button current without re-rendering (which would drop focus).
  const n = imp.items.filter((x) => x.name.trim()).length;
  const btn = importSheet.querySelector("[data-imp='commit']");
  if (btn) { btn.disabled = !n; btn.textContent = commitLabel(n); }
});

importSheet.addEventListener("click", async (e) => {
  const act = e.target.closest("[data-imp]")?.dataset.imp;
  if (!act) return;
  imp.error = "";
  if (act === "paste") {
    try { imp.text = await navigator.clipboard.readText(); }
    catch (_) { imp.error = "לא הצלחנו לקרוא מהלוח. לחצו לחיצה ארוכה בתיבה ובחרו 'הדבקה'."; }
    renderImport();
  } else if (act === "parse") {
    imp.fallback = false;
    if (PHOTO_URL && looksLikeMessage(imp.text)) {
      if (imp.photo) { URL.revokeObjectURL(imp.photo); imp.photo = ""; }
      imp.step = "reading";
      renderImport();
      try {
        const res = await fetch(PHOTO_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: imp.text }) });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || "failed");
        imp.items = cleanItems(out.items);
        if (!imp.items.length) imp.items = parseList(imp.text); // the AI found nothing: let the rules try
      } catch (err) {
        console.warn("Smart reading unavailable, using the rules", err);
        imp.items = parseList(imp.text);
        imp.fallback = imp.items.length > 0;
      }
      imp.step = "start";
    } else imp.items = parseList(imp.text);
    if (!imp.items.length) imp.error = imp.text.trim() ? "לא מצאנו פריטים בטקסט הזה." : "הדביקו קודם את הרשימה בתיבה.";
    else imp.step = "preview";
    renderImport();
  } else if (act === "camera" || act === "gallery") {
    if (!PHOTO_URL) { imp.error = "קריאת רשימות מתמונה עוד לא הופעלה. בינתיים אפשר להדביק את הרשימה כטקסט."; renderImport(); return; }
    $(act === "camera" ? "importCamera" : "importGallery").click();
  } else if (act === "del") {
    imp.items.splice(+e.target.closest("li").dataset.k, 1);
    if (!imp.items.length) imp.step = "start";
    renderImport();
  } else if (act === "add-row") {
    imp.items.push({ name: "", qty: 1, done: false });
    renderImport();
    importSheet.querySelector("li:last-child .import-item-name")?.focus();
  } else if (act === "back") {
    imp.step = "start";
    renderImport();
  } else if (act === "commit") {
    commitImport();
  } else if (act === "retry-photo") {
    if (imp.lastFile) readPhoto(imp.lastFile);
  }
});

for (const id of ["importCamera", "importGallery"]) {
  $(id).addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the same photo can be picked again
    if (file) readPhoto(file);
  });
}

// Photos from phones are large: shrink to at most 1600px on the long side, as JPEG.
async function shrinkImage(file) {
  let src, w, h;
  try {
    src = await createImageBitmap(file, { imageOrientation: "from-image" });
    w = src.width; h = src.height;
  } catch (_) {
    src = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
    w = src.naturalWidth; h = src.naturalHeight;
  }
  const scale = Math.min(1, 1600 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d").drawImage(src, 0, 0, canvas.width, canvas.height);
  src.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
  return { data, mime: "image/jpeg" };
}

async function readPhoto(file) {
  if (imp.photo) URL.revokeObjectURL(imp.photo);
  imp.photo = URL.createObjectURL(file);
  imp.lastFile = file;
  imp.retry = false;
  imp.step = "reading";
  imp.error = "";
  renderImport();
  try {
    const { data, mime } = await shrinkImage(file);
    const res = await fetch(PHOTO_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: data, mime }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || "failed");
    imp.items = cleanItems(out.items);
    if (imp.items.length) imp.step = "preview";
    else { imp.step = "start"; imp.error = "לא מצאנו פריטים בתמונה. נסו לצלם מקרוב, ישר ובאור טוב."; }
  } catch (e) {
    console.error(e);
    imp.step = "start";
    imp.retry = e.message !== "too_big" && e.message !== "quota";
    imp.error = e.message === "busy" ? "שירות קריאת התמונות עמוס כרגע. נסו שוב בעוד רגע."
      : e.message === "quota" ? "נגמרה המכסה היומית החינמית לקריאת תמונות. נסו שוב מחר, או הדביקו את הרשימה כטקסט."
      : e.message === "too_big" ? "התמונה גדולה מדי. נסו תמונה אחרת."
      : "לא הצלחנו לקרוא את התמונה. בדקו את החיבור לאינטרנט ונסו שוב.";
  }
  renderImport();
}

async function commitImport() {
  const rows = imp.items
    .map((it) => ({ ...it, name: capitalize(it.name.trim().replace(/\s+/g, " ")) }))
    .filter((it) => it.name);
  if (!rows.length || imp.busy) return;
  const now = Date.now();
  // In their order: the list shows the lowest sortKey first (new items go to the end).
  const make = (it, k) => ({ id: uid(), name: it.name, qty: it.qty, done: !!it.done, price: null, createdAt: now, sortKey: now + k });
  track("import_list", { source: imp.photo ? "photo" : "text", items: rows.length });
  if (intoNewList()) {
    imp.busy = true;
    renderImport();
    try {
      const id = await cloud.createList(rows.map(make), imp.name.trim() || "רשימה מיובאת");
      closeSheets();
      openCloudList(id);
      setView("list");
      showToast(`נוצרה רשימה חדשה עם ${plural(rows.length, "פריט", "פריטים")}`, false);
    } catch (e) {
      console.error(e);
      imp.error = "לא הצלחנו ליצור את הרשימה. נסו שוב.";
    } finally {
      imp.busy = false;
      if (!importSheet.hidden) renderImport();
    }
    return;
  }
  // One list on this phone: add to it; an item already on the list gets the quantity added.
  const fresh = [];
  let merged = 0;
  rows.forEach((it, k) => {
    const existing = !it.done && existingFor(it.name);
    if (existing) {
      merged++;
      const added = it.qty + (existing.importNote?.added || 0);
      backend.patch([existing.id], { qty: Math.min(existing.qty + it.qty, 999), importNote: { added, at: now } }).catch(fail);
    } else fresh.push(make(it, k));
  });
  if (fresh.length) backend.put(fresh).catch(fail);
  closeSheets();
  buzz();
  showToast(merged
    ? `נוספו ${plural(fresh.length, "פריט חדש", "פריטים חדשים")}, ול־${merged === 1 ? "פריט אחד" : `${merged} פריטים`} שכבר היו ברשימה הכמות גדלה`
    : `נוספו ${plural(rows.length, "פריט", "פריטים")} לרשימה`, false);
}

// ---------- Item actions ----------
const find = (id) => ui.items.find((i) => i.id === id);
const fail = (e) => { console.error(e); showToast("משהו השתבש — נסו שוב", false); };

// An item's kind: what the user typed ("חלב"). When a product is chosen, the item's title
// becomes the product's name, and the kind stays behind it for the emoji, for merging the
// same thing added twice, and for remembering which product "חלב" means.
const kindKey = (it) => norm(it.kind || it.name);

// ---------- Remembered products ----------
// "חלב" → the product it means. On a shared list the choices live on the list itself, so
// whoever just writes "חלב" gets the product the shopper chose once, and the comparison is
// exact without anyone picking from a list. This device's own choices fill in the rest.
const listChoices = () => (backend === cloud && ui.list?.choices) || {};
const choiceOf = (key) => listChoices()[key] || ui.choices[key] || null;
const allChoices = () => ({ ...ui.choices, ...listChoices() });
function setChoice(key, product) {
  if (!key) return;
  const v = product ? { code: product.code, name: product.name,
    ...(ui.cat && product.price > 0 && ui.cat.byCode?.get(product.code) ? { price: product.price, at: ui.cat.name } : {}) } : null;
  if (v) ui.choices[key] = v; else delete ui.choices[key];
  store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), choices: ui.choices });
  if (canWriteList()) {
    const shared = { ...(ui.list.choices || {}) };
    if (v) shared[key] = v; else delete shared[key];
    ui.list.choices = shared; // shown at once; the list's update follows
    cloud.setListChoice(key, v).catch(fail);
  }
}

// Names this device added before ("חלב", "לחם"): typing offers them again in the plain list.
const HISTORY_MAX = 300;
function rememberName(name) {
  const n = String(name || "").trim();
  if (!n) return;
  const k = norm(n);
  prefs.history = [n, ...(prefs.history || []).filter((x) => norm(x) !== k)].slice(0, HISTORY_MAX);
  store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), history: prefs.history });
}

// A product's name as a title: the fullest wording any chain uses (chains cut names short),
// without stray dots, stars and internal codes.
function productTitle(product) {
  let n = product.name || "";
  const full = (typeof commonCat !== "undefined" && commonCat?.byCode.get(product.code)?.name) || badgeCommon?.byCode.get(product.code)?.name;
  const head = norm(n).split(" ").slice(0, -1).join(" ");
  if (full && full.length > n.length && head && norm(full).startsWith(head)) n = full;
  // A chain's name cut off mid-word ("חלב תנובה 1% 1 לי"): drop the fragment, and a number
  // it leaves hanging.
  if (n.length >= 15) {
    const ws = n.trim().split(/\s+/);
    if (ws.length > 2 && ws[ws.length - 1].length <= 2 && !/\d/.test(ws[ws.length - 1])) {
      ws.pop();
      if (ws.length > 2 && /^\d+$/.test(ws[ws.length - 1])) ws.pop();
      n = ws.join(" ");
    }
  }
  n = n.replace(/קוד פנימי\s*\d+/g, "").replace(/\*+/g, " ").replace(/[.,\-–\s]+$/g, "").replace(/^[.,\-–\s]+/, "").replace(/\s+/g, " ").trim();
  return capitalize(n.slice(0, 60)) || product.name;
}

function addItem(text, product = null) {
  const { name: typed, qty, unit } = defaultUnit(parseInput(text));
  if (!typed) return;
  // A chosen product: its name is the title, what was typed is the kind.
  const name = product ? productTitle(product) : typed;
  const kind = product ? typed : null;
  if (product) {
    // Chosen while typing: this exact product (its barcode is the same at every chain),
    // and "חלב" means it next time too, as when choosing it in the item's sheet.
    setChoice(norm(typed), product);
  } else rememberName(typed);
  track("add_item", { shared: ui.members.length > 1 ? 1 : 0 });
  // The same thing again: the same product, or the same kind/title as typed.
  const existing = ui.items.find((i) => !i.done && ((product && i.barcode === product.code)
    || norm(i.kind || i.name) === norm(typed) || norm(i.name) === norm(name)));
  // Shared list, and someone else asked for it: ask whether to add for me too.
  if (existing && askedByOthers(existing)) return askDuplicate(existing, qty);
  if (existing) {
    const next = Math.min(existing.qty + qty, 999);
    backend.patch([existing.id], { qty: next, ...(product ? { barcode: product.code, productName: product.name, name, kind: existing.kind || kind, weighted: !!product.weighted } : {}) }).catch(fail);
    showToast(`${existing.name} כבר ברשימה — עכשיו ×${next}`, false);
  } else {
    const now = Date.now(), id = uid();
    backend.put([{ id, name, kind, qty, done: false, price: null, createdAt: now, sortKey: now, unit: unit || null,
      ...(product ? { barcode: product.code, productName: product.name, weighted: !!product.weighted } : {}) }]).catch(fail);
    showNewItem(id);
  }
  buzz();
}
// New items go to the end of the list: bring one into view if it's hidden (below the screen,
// or behind the input box at the bottom).
function showNewItem(id, tries = 10) {
  requestAnimationFrame(() => {
    const li = todoList.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!li) { if (tries > 0) setTimeout(() => showNewItem(id, tries - 1), 60); return; }
    const r = li.getBoundingClientRect(), bottom = composer.getBoundingClientRect().top - 8;
    if (r.bottom > bottom || r.top < 0) window.scrollBy({ top: r.bottom - bottom, behavior: "smooth" });
  });
}

// ---------- The same item, asked for by several people (shared lists) ----------
// One item keeps the total amount, and askedBy remembers who asked for how much
// ({ uid: { name, qty } }); whoever added it first asked for the rest.
const myUid = () => cloud?.user?.uid;
const askedByOthers = (it) => backend === cloud && ui.members.length > 1 && !!myUid()
  && ((it.createdBy && it.createdBy !== myUid()) || Object.keys(it.askedBy || {}).some((u) => u !== myUid()));
// [{ uid, name, qty }] in order: the first adder, then the others; null when nobody else asked.
function requestsOf(it) {
  const extra = Object.entries(it.askedBy || {}).map(([uid, r]) => ({ uid, name: r.name, qty: r.qty }));
  if (!extra.length) return null;
  const firstQty = it.qty - extra.filter((r) => r.uid !== it.createdBy).reduce((a, r) => a + r.qty, 0);
  const list = extra.filter((r) => r.uid !== it.createdBy);
  if (it.createdByName && firstQty > 0) list.unshift({ uid: it.createdBy, name: it.createdByName, qty: firstQty });
  return list;
}

let dup = null; // { id, qty } waiting for an answer
const dupSheet = $("dupSheet");
function askDuplicate(it, qty) {
  dup = { id: it.id, qty };
  const reqs = requestsOf(it);
  const who = reqs ? reqs.map((r) => `${r.name} (${r.qty})`).join(", ")
    : `${it.createdByName || "מישהו אחר"}`;
  $("dupTitle").textContent = `${it.name} כבר ברשימה`;
  $("dupText").textContent = reqs
    ? `כבר ביקשו: ${who}. סה״כ עכשיו ×${it.qty}.`
    : `${who} כבר הוסיף/ה ${it.name} (×${it.qty}). אפשר להוסיף גם בשבילך, וכך מי שקונה יידע מי ביקש כמה.`;
  $("dupYes").textContent = `להוסיף גם בשבילי (+${qty})`;
  buzz(12);
  openSheet(dupSheet);
}
$("dupNo").addEventListener("click", () => { dup = null; closeSheets(); });
$("dupYes").addEventListener("click", () => {
  const it = dup && find(dup.id);
  const add = dup?.qty || 1;
  dup = null;
  closeSheets();
  if (!it) return;
  const me = myUid();
  const myName = (cloud.user.displayName || "").split(" ")[0] || "אני";
  const askedBy = { ...(it.askedBy || {}) };
  // The first adder's share is "the rest", so it grows by itself; others are recorded.
  if (it.createdBy !== me) askedBy[me] = { name: myName, qty: (askedBy[me]?.qty || 0) + add };
  const next = Math.min(it.qty + add, 999);
  backend.patch([it.id], { qty: next, askedBy }).catch(fail);
  buzz();
  showToast(`נוסף בשבילך: ${it.name} — עכשיו ×${next}`, false);
});

// +/- on an item others asked for: whose share does it change?
let whoFor = null; // { id, delta }
const whoSheet = $("whoSheet");
const myFirstName = () => (cloud?.user?.displayName || "").split(" ")[0] || "אני";
function askWho(it, delta) {
  whoFor = { id: it.id, delta };
  const me = myUid();
  const people = requestsOf(it) || [{ uid: it.createdBy, name: it.createdByName || "מי שהוסיף", qty: it.qty }];
  const options = delta > 0 ? [...people] : people.filter((p) => p.qty > 0);
  if (delta > 0 && !options.some((p) => p.uid === me)) options.push({ uid: me, name: "בשבילי", qty: 0, mine: true });
  $("whoTitle").textContent = delta > 0 ? `+1 ${it.name} — בשביל מי?` : `−1 ${it.name} — ממי להוריד?`;
  $("whoList").innerHTML = options.map((p) => `
    <button type="button" class="sheet-item who-opt" data-uid="${escapeHtml(p.uid)}">
      <span>${p.mine ? "🙋 בשבילי" : escapeHtml(p.uid === me ? `${p.name} (אני)` : p.name)}</span>
      ${p.mine ? "" : `<span class="who-qty">${p.qty} ${delta > 0 ? "→" : "→"} ${p.qty + delta}</span>`}
    </button>`).join("");
  buzz(8);
  openSheet(whoSheet);
}
$("whoCancel").addEventListener("click", () => { whoFor = null; closeSheets(); });
$("whoList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-uid]");
  const it = b && whoFor && find(whoFor.id);
  const delta = whoFor?.delta || 0;
  whoFor = null;
  closeSheets();
  if (!it || !delta) return;
  const uid = b.dataset.uid;
  const next = it.qty + delta;
  if (next < 1) return removeItems([it.id]);
  // The first adder's share is "the rest" (it moves with the total); everyone else's is recorded.
  const askedBy = { ...(it.askedBy || {}) };
  if (uid !== it.createdBy) {
    const n = (askedBy[uid]?.qty || 0) + delta;
    if (n > 0) askedBy[uid] = { name: askedBy[uid]?.name || myFirstName(), qty: n };
    else delete askedBy[uid];
  }
  buzz(5);
  backend.patch([it.id], { qty: Math.min(next, 999), askedBy }).catch(fail);
});

function toggle(id) {
  const it = find(id);
  if (!it) return;
  buzz(it.done ? 8 : 15);
  backend.patch([id], { done: !it.done, sortKey: Date.now(), ...(it.importNote ? { importNote: null } : {}) }).catch(fail);
}

function changeQty(id, delta) {
  const it = find(id);
  if (!it) return;
  // Shared item that others asked for: ask whose amount this changes.
  if (askedByOthers(it)) return askWho(it, delta);
  const next = Math.round((it.qty + delta * (it.unit === "kg" ? 0.5 : 1)) * 10) / 10; // kg go in half kilos
  if (next < (it.unit === "kg" ? 0.1 : 1)) return removeItems([id]);
  buzz(5);
  backend.patch([id], { qty: Math.min(next, 999), ...(it.importNote ? { importNote: null } : {}) }).catch(fail);
}

// ---------- Units or kg ----------
// Produce can be counted (3 cucumbers) or weighed (0.4 kg). Not a packaged product
// that was chosen ("עגבניה שרי 400 גרם"), unless it is itself sold by weight.
function canWeigh(it) {
  if (!it) return false;
  if (it.barcode) {
    const p = ui.cat?.byCode.get(it.barcode);
    return p ? !!p.weighted : it.weighted ?? it.unit === "kg";
  }
  return !!(unitKg(it.kind || it.name) || it.unit === "kg");
}
// The same amount the other way, by the typical weight of one (a cucumber ≈ 0.13 kg):
// 3 cucumbers ⇄ 0.4 kg. Without a typical weight, the number stays.
function convertQty(it, qty, toUnit) {
  const per = it && unitKg(it.kind || it.name);
  if (toUnit === "kg") return per ? Math.min(Math.max(Math.round(qty * per * 10) / 10, 0.1), 999) : qty;
  return Math.min(Math.max(per ? Math.round(qty / per) : Math.round(qty), 1), 999);
}
// The unit, small inside the amount box: ק״ג when bought (or priced) by weight; nothing for
// pieces. Changed in the item's sheet.
function unitTag(it) {
  return it.unit === "kg" || it._price?.byKg ? "<small>ק״ג</small>" : ""; // pieces: nothing written
}

let lastRemoved = null;
function removeItems(ids, message) {
  const items = ui.items.filter((it) => ids.includes(it.id));
  if (!items.length) return;
  lastRemoved = { items, backend };
  backend.del(ids).catch(fail);
  showToast(message || (items.length === 1 ? `${items[0].name} הוסר` : `הוסרו ${items.length} פריטים`), true);
}

function undo() {
  if (!lastRemoved) return;
  if (lastRemoved.backend === backend) backend.put(lastRemoved.items).catch(fail);
  lastRemoved = null;
  hideToast();
}

// ---------- Toast ----------
let toastTimer;
function showToast(text, undoable) {
  toastText.textContent = text;
  toastUndo.hidden = !undoable;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undoable ? 5000 : 3000);
}
function hideToast() { toast.hidden = true; }
toastUndo.addEventListener("click", undo);

// ---------- Sheets ----------
let editingId = null, editQty = 1, editUnit = null, editPicked = false;
// The phone's back gesture/button closes an open sheet instead of leaving the app:
// opening a sheet adds a history entry, and "back" (popstate) closes it. Closing a
// sheet any other way removes that entry again. Switching straight from one sheet to
// another (menu -> share) reuses the entry, so back still takes one step.
let sheetEntry = false;   // our history entry is on top
let pendingBack = 0;      // a scheduled history.back() for a sheet that was just closed
function openSheet(el) {
  hideSheets();
  backdrop.hidden = false;
  el.hidden = false;
  if (pendingBack) { clearTimeout(pendingBack); pendingBack = 0; sheetEntry = true; } // reuse the entry
  else if (!sheetEntry) { history.pushState({ sheet: true, view }, ""); sheetEntry = true; }
}
function hideSheets() {
  backdrop.hidden = true;
  document.querySelectorAll(".sheet").forEach((s) => (s.hidden = true));
  editingId = null;
}
function closeSheets() {
  hideSheets();
  // Drop our history entry, unless another sheet opens right away (it then reuses it).
  if (sheetEntry && !pendingBack) {
    sheetEntry = false;
    pendingBack = setTimeout(() => { pendingBack = 0; history.back(); }, 0);
  }
}
window.addEventListener("popstate", () => {
  if (!sheetEntry) return; // our own history.back() after closing a sheet
  sheetEntry = false;
  hideSheets();
});
backdrop.addEventListener("click", () => closeSheets());
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheets(); });

// Pull a sheet down anywhere on it to close it.
// The top (handle and title) drags right away. Elsewhere the first movement decides:
// a downward pull drags the sheet, unless it starts inside a list that is scrolled down
// (then the list scrolls back up first, as on any phone); anything else scrolls/taps as usual.
// Dragging up only gives a little stretch, since sheets already show everything.
const GRAB_ZONE = 64; // px from the top of the sheet that always drags
const SLOP = 8;       // px of movement before deciding what a touch is
document.querySelectorAll(".sheet").forEach((sheet) => {
  let startX = 0, startY = 0, lastY = 0, lastT = 0, velocity = 0, dragging = false, deciding = false, scroller = null;

  // The scrollable element the touch started in (or the sheet itself on short screens).
  const scrollerOf = (el) => {
    for (let n = el; n && n !== sheet.parentNode; n = n.parentElement) {
      const oy = getComputedStyle(n).overflowY;
      if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) return n;
      if (n === sheet) break;
    }
    return null;
  };
  const startDrag = (y, t) => {
    dragging = true; deciding = false;
    startY = lastY = y; lastT = t; velocity = 0;
    sheet.style.transition = backdrop.style.transition = "none";
  };

  const setOffset = (dy) => {
    const y = dy > 0 ? dy : -Math.sqrt(-dy) * 3; // resistance when pulling up
    sheet.style.transform = `translateY(${y}px)`;
    backdrop.style.opacity = String(Math.max(0, 1 - Math.max(0, dy) / sheet.offsetHeight));
  };
  const reset = () => {
    sheet.style.transition = sheet.style.transform = backdrop.style.transition = backdrop.style.opacity = "";
  };

  sheet.addEventListener("touchstart", (e) => {
    dragging = deciding = false;
    if (e.touches.length !== 1 || e.target.closest("textarea, select")) return;
    const t = e.touches[0];
    if (t.clientY - sheet.getBoundingClientRect().top < GRAB_ZONE && !e.target.closest("input")) {
      startDrag(t.clientY, e.timeStamp);
      return;
    }
    deciding = true;
    startX = t.clientX; startY = t.clientY;
    scroller = scrollerOf(e.target);
  }, { passive: true });

  sheet.addEventListener("touchmove", (e) => {
    if (deciding) {
      const t = e.touches[0], dx = t.clientX - startX, dy = t.clientY - startY;
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      deciding = false;
      // A downward pull, not sideways, and not while a list can still scroll up.
      if (dy > 0 && Math.abs(dy) > Math.abs(dx) && !(scroller && scroller.scrollTop > 0)) {
        startDrag(t.clientY, e.timeStamp);
        document.activeElement?.blur?.(); // a field being dragged shouldn't keep the keyboard up
      } else return;
    }
    if (!dragging) return;
    e.preventDefault(); // keep the page behind from scrolling
    const y = e.touches[0].clientY, dt = e.timeStamp - lastT;
    if (dt > 0) velocity = (y - lastY) / dt;
    lastY = y; lastT = e.timeStamp;
    setOffset(y - startY);
  }, { passive: false });

  const end = () => {
    if (!dragging) return;
    dragging = false;
    const dy = lastY - startY;
    const ease = "transform .22s cubic-bezier(.2, .8, .2, 1)";
    if (dy > sheet.offsetHeight * 0.25 || (dy > 20 && velocity > 0.5)) {
      sheet.style.transition = ease;
      backdrop.style.transition = "opacity .22s";
      sheet.style.transform = "translateY(100%)";
      backdrop.style.opacity = "0";
      setTimeout(() => { closeSheets(); reset(); }, 220);
    } else {
      sheet.style.transition = ease;
      backdrop.style.transition = "opacity .22s";
      sheet.style.transform = "";
      backdrop.style.opacity = "";
      setTimeout(() => { reset(); }, 220);
    }
  };
  sheet.addEventListener("touchend", end);
  sheet.addEventListener("touchcancel", end);
});

// Menu
$("menuBtn").addEventListener("click", () => { renderMenu(); openSheet(menuSheet); });

function renderMenu() {
  const lists = Object.entries(ui.userLists);
  $("listSwitcher").innerHTML = cloud?.user
    ? `<p class="sheet-label">הרשימות שלי</p>` + lists.map(([id, name]) => `
        <div class="list-row">
          <button class="sheet-item${id === cloud.listId ? " current" : ""}" data-action="switch" data-list="${escapeHtml(id)}">
            ${id === cloud.listId ? "✅" : "📝"} <span>${escapeHtml(name)}</span></button>
          <button type="button" class="list-del" data-action="delete-list" data-list="${escapeHtml(id)}" aria-label="מחיקת ${escapeHtml(name)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
          </button>
        </div>`).join("") +
      `<button class="sheet-item" data-action="new-list">➕ <span>רשימה חדשה</span></button>`
    : "";
  const u = cloud?.user;
  $("accountRow").innerHTML = u
    ? `<hr class="sheet-sep" />
       <div class="account">
         ${avatarHtml({ name: u.displayName, email: u.email, photo: u.photoURL })}
         <div class="account-text"><strong>${escapeHtml(u.displayName || "")}</strong><span>${escapeHtml(u.email || "")}</span></div>
         <button class="link-btn" data-action="sign-out">התנתקות</button>
       </div>`
    : cloud
      ? `<hr class="sheet-sep" />
         <button class="sheet-item" data-action="sign-in">👤 <span>התחברות עם Google — לשיתוף ולגיבוי הרשימה</span></button>`
      : "";
  const h = homeStore();
  $("homeRow").innerHTML = !ui.chains.length ? "" : `<hr class="sheet-sep" />
    <div class="list-row">
      <button class="sheet-item" data-action="home-store">⭐ <span>${h ? `החנות הקבועה שלי: ${escapeHtml(homeLabel(h))}` : "לבחור חנות קבועה"}</span></button>
      ${h ? `<button type="button" class="link-btn" data-action="home-store">שינוי</button>` : ""}
    </div>`;
}

// "Are you sure?" for destructive actions.
const confirmSheet = $("confirmSheet");
let onConfirm = null;
function askConfirm(title, text, yes, action) {
  $("confirmTitle").textContent = title;
  $("confirmText").textContent = text;
  $("confirmYes").textContent = yes;
  onConfirm = action;
  openSheet(confirmSheet);
}
$("confirmNo").addEventListener("click", () => { onConfirm = null; closeSheets(); });
$("confirmYes").addEventListener("click", () => {
  const action = onConfirm;
  onConfirm = null;
  closeSheets();
  action?.();
});

// Empty the list (to buy + cart), after asking. Undo is still offered in the toast.
$("clearAll").addEventListener("click", () => {
  if (lockedForMe()) return lockedNotice();
  const n = ui.items.length;
  askConfirm("למחוק את כל הרשימה?",
    `${n === 1 ? "הפריט היחיד ברשימה יימחק" : `כל ${n} הפריטים ברשימה יימחקו`}, כולל מה שבעגלה.` +
      (ui.members.length > 1 ? " הרשימה תתרוקן לכל מי שמשותף בה." : ""),
    "מחק רשימה", () => removeItems(ui.items.map((i) => i.id), "הרשימה נמחקה"));
});

// New list: create it, open it, and ask for its name.
async function newList() {
  if (!cloud?.user) return;
  track("list_create");
  try {
    const id = await cloud.createList([], "רשימה חדשה");
    openCloudList(id);
    setView("list");
    showToast("נוצרה רשימה חדשה", false);
    // Once it has loaded, offer to name it.
    for (let k = 0; k < 30 && ui.list?.id !== id; k++) await new Promise((r) => setTimeout(r, 100));
    if (ui.list?.id === id) $("listTitle").click();
  } catch (err) { fail(err); }
}

// Delete a whole list (mine: for everyone; someone else's: I leave it).
function askDeleteList(id) {
  const name = ui.userLists[id] || "הרשימה";
  const current = id === cloud.listId;
  const owner = current ? ui.list?.ownerId === cloud.user.uid : null;
  const run = async (mine) => {
    try {
      if (mine) await cloud.deleteList(id); else await cloud.leaveList(id);
      track(mine ? "list_delete" : "list_leave");
      delete ui.userLists[id];
      if (current) await openFallbackList(id);
      showToast(mine ? `הרשימה "${name}" נמחקה` : `יצאת מהרשימה "${name}"`, false);
    } catch (err) { fail(err); }
  };
  // Whether it's mine is known for the open list; for others, find out first.
  (owner !== null ? Promise.resolve(owner) : cloud.isOwnerOf(id)).then((mine) => {
    askConfirm(mine ? `למחוק את "${name}"?` : `לצאת מ"${name}"?`,
      mine ? "הרשימה וכל הפריטים בה יימחקו לגמרי, גם אצל כל מי שמשותף בה. אי אפשר לבטל את זה."
        : "הרשימה שייכת למישהו אחר, אז היא לא תימחק: רק תצא/י ממנה והיא תיעלם מהרשימות שלך.",
      mine ? "מחיקה" : "יציאה מהרשימה", () => run(mine));
  }).catch(fail);
}

$("cartActions").addEventListener("click", (e) => {
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (action === "uncheck-all") {
    const ids = ui.items.filter((i) => i.done).map((i) => i.id);
    if (ids.length) { buzz(8); backend.patch(ids, { done: false }).catch(fail); }
  } else if (action === "clear-done") {
    removeItems(ui.items.filter((i) => i.done).map((i) => i.id), "העגלה נוקתה");
  }
});

menuSheet.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  closeSheets();
  if (action === "uncheck-all") {
    const ids = ui.items.filter((i) => i.done).map((i) => i.id);
    if (ids.length) backend.patch(ids, { done: false }).catch(fail);
  } else if (action === "clear-done") {
    removeItems(ui.items.filter((i) => i.done).map((i) => i.id), "העגלה נוקתה");
  } else if (action === "clear-all") {
    removeItems(ui.items.map((i) => i.id), "הרשימה רוקנה");
  } else if (action === "switch") {
    if (el.dataset.list !== cloud.listId) openCloudList(el.dataset.list);
    setView("list");
  } else if (action === "privacy") {
    openPrivacy();
  } else if (action === "home-store") {
    openChainSheet("home");
  } else if (action === "new-list") {
    newList();
  } else if (action === "delete-list") {
    askDeleteList(el.dataset.list);
  } else if (action === "import") {
    openImport();
  } else if (action === "sign-out") {
    cloud.signOut().catch(fail);
  } else if (action === "sign-in") {
    signIn();
  }
});

// Edit
let editProduct = null; // { code, name } chosen in the picker, or null for "estimate"

function openEdit(id) {
  const it = find(id);
  if (!it) return;
  openSheet(editSheet);
  editingId = id;
  editQty = it.qty;
  editUnit = it.unit || null;
  editPicked = false;
  $("editName").value = it.name;
  $("editQty").value = editQty;
  // Units or kg: for produce sold by weight.
  const weighed = canWeigh(it);
  $("editUnit").hidden = !weighed;
  syncEditUnit();
  $("editPrice").value = typeof it.price === "number" && it.price > 0 ? it.price : "";
  const remembered = choiceOf(kindKey(it));
  editProduct = it.barcode ? { code: it.barcode, name: it.productName } : remembered || null;
  // The name field also searches the store's products (when a store is chosen).
  $("productStore").textContent = "";
  // Search for a specific product (any words: "תנובה 3%"), beside the name.
  $("editSearch").value = "";
  $("editSearchCol").hidden = !ui.cat;
  // Comparing prices: the name comes from the product chosen below, not typed. (In the plain
  // list there are no products to choose, so the name is typed there.)
  $("editName").readOnly = !!ui.cat;
  editNameTouched = false;
  // A product already chosen: offer a different one; otherwise a specific one.
  // Its hint, inside the box over two small lines (a real placeholder can't wrap).
  if (ui.cat) {
    const hint = it.barcode ? `חפש אחר ${it.kind || it.name} שונה` : `חיפוש אחר ${it.kind || it.name} ספציפי ב${ui.cat.name}`;
    $("editSearchPh").textContent = hint;
    $("editSearch").setAttribute("aria-label", hint);
  }
  $("productList").hidden = !ui.cat;
  if (ui.cat) renderProducts();
}

// In the product picker: the price, and the deal if there is one.
function pickerPrice(p) {
  const d = dealFor(ui.cat, p, 1, { club: isClubMember(ui.cat?.id), basket: Infinity });
  if (!d) return amt(money(p.price));
  if (d.applied && d.saving > 0) return `<s class="was">${amt(money(p.price))}</s> ${amt(money(d.total))}<small>${d.club ? "💳 מועדון" : "🏷️ מבצע"}</small>`;
  const use = d.clubHint && !d.applied ? d.clubHint : d;
  return `${amt(money(p.price))}<small>${use.club ? "💳" : "🏷️"} ${escapeHtml(dealText(use))}${use.club && !isClubMember(ui.cat?.id) ? " למועדון" : ""}</small>`;
}

// The item's own product isn't sold in this store (no replacement approved here yet, or one
// is): its price info, with `nearest` (the most similar product here). Else null.
function missingHere(it) {
  if (!ui.cat || !it?.barcode || ui.cat.byCode.has(it.barcode)) return null;
  const p = priceItem(ui.cat, { ...it, alts: null }, choiceOf(kindKey(it)), {});
  return p.missingProduct ? p : null;
}

function renderProducts() {
  // What to list: the search box; else the name. An item that already is a product
  // ("חלב 3% תנובה") lists its kind ("חלב"), so the other options show too.
  const cur = find(editingId);
  const base = !editNameTouched && cur?.barcode && cur.kind ? cur.kind : $("editName").value.trim();
  const q = $("editSearch").value.trim() || base;
  // Best matches first (the typed words as whole words: "חלב" is milk, not "חלבה"), and
  // within them cheapest first; the same name twice (two barcodes) shows once, the cheaper.
  const typed = norm(q).split(" ").filter(Boolean);
  const whole = (p) => { const ws = norm(p.name).split(" "); return typed.filter((t) => ws.includes(t)).length; };
  const seen = new Map();
  for (const p of (ui.cat && q ? search(ui.cat, q, 60) : [])) {
    const k = norm(p.name), had = seen.get(k);
    if (!had || p.price < had.price) seen.set(k, p);
  }
  // Searching for a specific one ("תנובה 3%" for milk): the item's own products come first.
  const searching = !!$("editSearch").value.trim();
  const own = searching ? norm(base).split(" ").filter((w) => w.length > 1 && !/\d/.test(w)).map(stem) : [];
  const isIt = (p) => (own.length && norm(p.name).split(" ").some((w) => own.includes(stem(w))) ? 1 : 0);
  const results = [...seen.values()].sort((a, b) => isIt(b) - isIt(a) || whole(b) - whole(a) || a.price - b.price).slice(0, 40);
  // The item's product isn't sold here: picking one is for this store only (a replacement),
  // and the most similar product comes first.
  const here = cur && missingHere(cur);
  const altHere = cur?.alts?.[ui.cat.id];
  const sel = here ? altHere?.code || null : editProduct?.code;
  const selected = sel && ui.cat.byCode.get(sel);
  const nearest = here && !selected ? here.nearest : null;
  // The product chosen now comes first, whatever is searched; then "let the app decide";
  // then the other options.
  const list = results.filter((p) => p !== selected && p.code !== nearest?.code);
  // Let the app decide: the clearly-meant product, or else a typical price.
  const auto = ui.cat && resolve(ui.cat, base);
  // Otherwise the common price of the matching products (their middle price).
  const typical = !auto && ui.cat && estimate(ui.cat, base);
  const row = (p) => `
    <li><button type="button" class="product${p.code === sel ? " selected" : ""}" data-code="${escapeHtml(p.code)}" role="option" aria-selected="${p.code === sel}">
      <span class="product-name">${escapeHtml(p.name)}${p.brand ? `<small>${escapeHtml(p.brand)}</small>` : ""}</span>
      <span class="product-price">${pickerPrice(p)}${p.weighted ? "<small>לק״ג</small>" : ""}</span>
    </button></li>`;
  const nearRow = (p) => `
    <li class="products-note">${escapeHtml(cur.productName || cur.name)} לא נמכר ב${escapeHtml(ui.cat.name)}. המוצר הכי דומה:</li>
    <li><button type="button" class="product nearest" data-code="${escapeHtml(p.code)}" role="option" aria-selected="false">
      <span class="product-name">${escapeHtml(p.name)}<small class="near-tag">הכי דומה</small></span>
      <span class="product-price">${pickerPrice(p)}${p.weighted ? "<small>לק״ג</small>" : ""}</span>
    </button></li>
    <li class="products-note">או מוצר אחר:</li>`;
  $("productList").innerHTML = (here && !selected && !nearest ? `<li class="products-note">${escapeHtml(cur.productName || cur.name)} לא נמכר ב${escapeHtml(ui.cat.name)}. בחרו מוצר אחר:</li>` : "") +
    (selected ? row(selected) : "") + (nearest ? nearRow(nearest) : "") + (here ? "" : `
    <li><button type="button" class="product${!sel ? " selected" : ""}" data-code="" role="option" aria-selected="${!sel}">
      <span class="product-name">${auto ? `אוטומטי — ${escapeHtml(auto.name)}` : "לא משנה איזה — לפי הערכה"}</span>
      <span class="product-price${auto ? "" : " muted"}">${auto ? amt(money(auto.price)) + (auto.weighted ? "<small>לק״ג</small>" : "")
        : typical ? amt("~" + money(typical.price)) + "<small>מחיר נפוץ</small>" : "מחיר נפוץ"}</span>
    </button></li>`) +
    list.map(row).join("") +
    (q && !results.length ? `<li class="products-empty">לא מצאנו מוצרים בשם הזה</li>` : "");
}

let productSearchTimer, editNameTouched = false;
$("editName").addEventListener("input", () => {
  editNameTouched = true;
  if (!ui.cat) return;
  clearTimeout(productSearchTimer);
  productSearchTimer = setTimeout(renderProducts, 120);
});
$("editSearch").addEventListener("input", () => {
  if (!ui.cat) return;
  clearTimeout(productSearchTimer);
  productSearchTimer = setTimeout(renderProducts, 120);
});
$("editSearch").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } });
$("productList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-code]");
  if (!b) return;
  const p = b.dataset.code && ui.cat?.byCode.get(b.dataset.code);
  editProduct = p ? { code: p.code, name: p.name } : null;
  editPicked = true;
  buzz(5);
  renderProducts();
  // Picking a product is the decision: save right away (with any name/qty/price edits)
  // so nobody has to scroll down to the save button.
  $("editForm").requestSubmit();
});
editSheet.addEventListener("click", (e) => {
  const step = e.target.closest("[data-step]");
  if (!step) return;
  const kg = editUnit === "kg";
  editQty = Math.min(Math.max(Math.round((editQty + +step.dataset.step * (kg ? 0.5 : 1)) * 10) / 10, kg ? 0.1 : 1), 999);
  $("editQty").value = editQty;
  buzz(5);
});
function syncEditUnit() {
  $("editUnit").querySelectorAll("[data-unit]").forEach((b) => b.setAttribute("aria-checked", String((b.dataset.unit || null) === editUnit)));
  $("qtyLabel").textContent = editUnit === "kg" ? "ק״ג" : "כמות";
}
$("editUnit").addEventListener("click", (e) => {
  const b = e.target.closest("[data-unit]");
  if (!b) return;
  const next = b.dataset.unit || null;
  if (next !== editUnit) editQty = convertQty(find(editingId), editQty, next);
  editUnit = next;
  $("editQty").value = editQty;
  syncEditUnit();
  buzz(5);
});
// The amount in the item's sheet can be typed too (kg in halves; at least 1 unit or ½ kg).
function readEditQty() {
  const kg = editUnit === "kg";
  const v = parseFloat(String($("editQty").value).replace(",", "."));
  if (Number.isFinite(v) && v > 0) editQty = Math.min(kg ? Math.max(Math.round(v * 10) / 10, 0.1) : Math.max(Math.round(v), 1), 999);
  $("editQty").value = editQty;
}
$("editQty").addEventListener("change", readEditQty);
$("editQty").addEventListener("focus", (e) => { e.target.select(); e.target.dataset.fresh = "1"; });
$("editQty").addEventListener("pointerup", (e) => { if (e.target.dataset.fresh) { delete e.target.dataset.fresh; e.preventDefault(); e.target.select(); } });
$("editQty").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } });
$("editForm").addEventListener("submit", (e) => {
  e.preventDefault();
  readEditQty(); // typed but not yet left the box
  const id = editingId;
  const it = find(id);
  const name = $("editName").value.trim();
  if (it && name) {
    const fields = { name: capitalize(name), qty: editQty, unit: editUnit };
    const price = parseFloat($("editPrice").value);
    fields.price = price > 0 && price <= 5000 ? Math.round(price * 100) / 100 : null;
    if (ui.cat && missingHere(it)) {
      // The item's product isn't sold here: what's picked is this store's replacement only;
      // the item keeps its product everywhere else.
      if (editPicked && editProduct) fields.alts = { ...(it.alts || {}), [ui.cat.id]: { code: editProduct.code, name: editProduct.name } };
    } else if (ui.cat) {
      // Link the chosen product to the item (shared with everyone on the list), and
      // remember it for this item name so next time "גבינה" means the same cheese.
      fields.barcode = editProduct?.code || null;
      fields.productName = editProduct?.name || null;
      const chosen = editProduct && ui.cat.byCode.get(editProduct.code);
      fields.weighted = chosen ? !!chosen.weighted : null;
      // A packaged product isn't bought by weight: back to units.
      if (chosen && !chosen.weighted && fields.unit === "kg") { fields.qty = convertQty(it, fields.qty, null); fields.unit = null; }
      // Just picked a product: it names the item, and what was there becomes its kind.
      // Back to "any kind": the item takes its kind's name again. Otherwise the text wins.
      if (editPicked && editProduct) {
        fields.kind = it.kind || name;
        fields.name = productTitle(editProduct);
      } else if (editPicked && !editProduct && it.kind) {
        fields.name = it.kind;
        fields.kind = null;
      }
      const key = norm(fields.kind || it.kind || fields.name);
      setChoice(key, editProduct || null);
    }
    backend.patch([id], fields).catch(fail);
  }
  closeSheets();
});
$("editDelete").addEventListener("click", () => {
  const id = editingId;
  closeSheets();
  removeItems([id]);
});

// ---------- Privacy & usage statistics ----------
// Usage statistics are on unless the user turns them off: a one-time notice says so
// ("הבנתי" / "לכבות"), and the privacy page has a switch. Turning them off stops sending
// and removes Google Analytics' cookies from this device.
const CONSENT_KEY = "basket.analytics"; // "yes" | "no" | unset (not asked yet)
const consent = () => store.get(CONSENT_KEY, null);
const analyticsAvailable = () => !!cloud?.setAnalytics && !!firebaseConfig?.measurementId;
function applyConsent() {
  if (!analyticsAvailable()) return;
  cloud.setAnalytics(consent() !== "no");
  $("consentBar").hidden = consent() !== null;
  document.body.classList.toggle("asking-consent", consent() === null);
}
function setConsent(yes) {
  store.set(CONSENT_KEY, yes ? "yes" : "no");
  $("consentBar").hidden = true;
  document.body.classList.remove("asking-consent");
  if (analyticsAvailable()) cloud.setAnalytics(yes);
  $("analyticsToggle").setAttribute("aria-checked", String(yes));
  $("analyticsToggle").classList.toggle("on", yes);
}
$("consentYes").addEventListener("click", () => setConsent(true));
$("consentNo").addEventListener("click", () => setConsent(false));
$("consentMore").addEventListener("click", openPrivacy);
const privacySheet = $("privacySheet");
function openPrivacy() {
  const on = consent() !== "no";
  $("analyticsToggle").hidden = !analyticsAvailable();
  $("analyticsToggle").setAttribute("aria-checked", String(on));
  $("analyticsToggle").classList.toggle("on", on);
  $("deleteAccountBtn").hidden = !cloud?.user;
  openSheet(privacySheet);
}

// Delete the account and everything in it (required by Google Play; also in privacy.html).
$("deleteAccountBtn").addEventListener("click", () => {
  askConfirm("למחוק את החשבון?",
    "הרשימות שיצרת יימחקו לכולם, ותצא/י מרשימות ששותפו איתך. אי אפשר לבטל את זה.",
    "מחיקת החשבון", async () => {
      showToast("מוחקים את החשבון…", false);
      try {
        await cloud.deleteAccount((k, n) => showToast(`מוחקים רשימות… ${k}/${n}`, false));
        track("account_delete");
        showToast("החשבון נמחק", false);
      } catch (err) {
        if (["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-mismatch"].includes(err?.code)) {
          showToast("המחיקה בוטלה — לא נמחק כלום", false);
        } else fail(err);
      }
    });
});
$("analyticsToggle").addEventListener("click", () => {
  const yes = consent() === "no";
  setConsent(yes);
  showToast(yes ? "📊 נתוני שימוש נשלחים. תודה!" : "נתוני שימוש לא נשלחים", false);
});
$("privacyClose").addEventListener("click", () => closeSheets());

// ---------- Rename the list ----------
// Tap the list's name. A shared list is renamed for everyone on it; a list kept only
// on this phone keeps its name here.
const listName = () => (backend === cloud && ui.list ? ui.list.name : prefs.listName) || "הסל שלי";
const renameSheet = $("renameSheet");
$("listTitle").addEventListener("click", () => {
  if (lockedForMe()) return lockedNotice();
  $("renameInput").value = listName();
  $("renameNote").textContent = backend === cloud && ui.members.length > 1 ? "השם משתנה לכל מי שברשימה" : "";
  openSheet(renameSheet);
  setTimeout(() => { $("renameInput").focus(); $("renameInput").select(); }, 250);
});
$("renameCancel").addEventListener("click", () => closeSheets());
$("renameForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("renameInput").value.replace(/\s+/g, " ").trim().slice(0, 40);
  closeSheets();
  if (!name || name === listName()) return;
  if (backend === cloud && ui.list) {
    ui.list = { ...ui.list, name };
    if (ui.userLists[cloud.listId] !== undefined) ui.userLists[cloud.listId] = name;
    render();
    try { await cloud.renameList(name); } catch (err) { fail(err); }
  } else {
    prefs.listName = name;
    store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), listName: name });
    render();
  }
  buzz(8);
  showToast(`שם הרשימה: ${name}`, false);
});

// ---------- Sharing ----------
$("shareBtn").addEventListener("click", () => {
  renderShare();
  openSheet(shareSheet);
});

function shareLink() {
  const u = new URL(location.href);
  u.search = ""; u.hash = "";
  u.searchParams.set("join", `${ui.list.id}.${ui.list.inviteCode}`);
  return u.toString();
}
const shareMessage = () => `בואו נעשה קניות ביחד 🛒\nהצטרפו לרשימה "${ui.list.name}":\n${shareLink()}`;

function renderShare() {
  const body = $("shareBody");
  if (!cloud) {
    body.innerHTML = `
      <h3 id="shareTitle">שיתוף הרשימה</h3>
      <p class="sheet-note">השיתוף עוד לא הוגדר. צריך לחבר את האפליקציה ל-Firebase (ראו README).</p>
      <button class="sheet-item cancel" data-share="close">סגירה</button>`;
    return;
  }
  if (!cloud.user) {
    body.innerHTML = `
      <h3 id="shareTitle">שיתוף הרשימה</h3>
      <p class="sheet-note">כדי לשתף את הרשימה ולראות שינויים של אחרים בזמן אמת, צריך להתחבר פעם אחת עם Google.
        הרשימה שכבר יש לך תעבור איתך.</p>
      <button class="google-btn" data-share="sign-in">${$("googleBtn").querySelector("svg").outerHTML}<span>כניסה עם Google</span></button>
      <button class="sheet-item cancel" data-share="close">לא עכשיו</button>`;
    return;
  }
  if (!ui.list) {
    body.innerHTML = `<h3 id="shareTitle">שיתוף הרשימה</h3><p class="sheet-note">טוען…</p>`;
    return;
  }
  const wa = `https://wa.me/?text=${encodeURIComponent(shareMessage())}`;
  const mail = `mailto:?subject=${encodeURIComponent("רשימת קניות משותפת 🛒")}&body=${encodeURIComponent(shareMessage())}`;

  body.innerHTML = `
    <h3 id="shareTitle">שיתוף "${escapeHtml(ui.list.name)}"</h3>
    <p class="sheet-note">שלחו קישור — מי שמצטרף/ת רואה ועורך/ת את הרשימה איתכם בזמן אמת.</p>
    <div class="share-grid">
      <a class="share-opt wa" href="${wa}" target="_blank" rel="noopener">
        <span class="share-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 20.5l1.3-4.2A8.5 8.5 0 1 1 8 19.4z"/><path d="M9 8.6c.2-.5.5-.6.8-.6h.5c.2 0 .4.1.5.4l.7 1.6c.1.2 0 .5-.1.6l-.5.6c-.1.2-.1.4 0 .5.6 1 1.4 1.8 2.4 2.3.2.1.4.1.5 0l.6-.7c.2-.2.4-.2.6-.1l1.6.8c.2.1.3.3.3.5v.4c0 .4-.2.8-.6 1-.6.3-1.4.5-2.3.2a9 9 0 0 1-5.2-5c-.3-.8-.2-1.7.2-2.5z" fill="currentColor" stroke="none"/></svg></span>
        <span>וואטסאפ</span>
      </a>
      <a class="share-opt mail" href="${mail}">
        <span class="share-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M4 7l8 6 8-6"/></svg></span>
        <span>אימייל</span>
      </a>
      <button class="share-opt copy" data-share="copy">
        <span class="share-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg></span>
        <span>העתקת קישור</span>
      </button>
      ${navigator.share ? `
      <button class="share-opt more" data-share="native">
        <span class="share-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg></span>
        <span>עוד…</span>
      </button>` : ""}
    </div>

    <button class="sheet-item cancel" data-share="close">סגירה</button>`;
}

// ---------- Participants (shared lists) ----------
const peopleSheet = $("peopleSheet");
$("peopleBtn").addEventListener("click", () => { renderPeople(); openSheet(peopleSheet); });
function renderPeople() {
  if (!ui.list || !cloud?.user) return;
  const myId = cloud.user.uid;
  const iOwn = ui.list.ownerId === myId;
  const members = ui.members.slice().sort((a, b) => (a.id === ui.list.ownerId ? -1 : b.id === ui.list.ownerId ? 1 : 0));
  $("peopleBody").innerHTML = `
    <h3 id="peopleTitle">משתתפים ברשימה (${members.length})</h3>
    ${isLockedNow() ? `<p class="sheet-note">🔒 הרשימה נעולה${iOwn ? ". אפשר לתת למשתתפים הרשאת עריכה." : isEditor(myId) ? `, ו${escapeHtml(ownerFirstName())} נתן/ה לך הרשאת עריכה.` : `: אפשר לסמן מה בעגלה, אבל לא לשנות אותה.`}</p>` : ""}
    <ul class="members">
      ${members.map((m) => `
        <li class="member">
          ${avatarHtml(m)}
          <div class="member-text">
            <strong>${escapeHtml(m.name || m.email)}${m.id === myId ? " (אני)" : ""}</strong>
            <span>${m.id === ui.list.ownerId ? "יוצר/ת הרשימה" : isLockedNow() && isEditor(m.id) ? "יכול/ה לערוך" : escapeHtml(m.email || "")}</span>
          </div>
          ${iOwn && m.id !== myId && isLockedNow() ? `
          <button type="button" class="edit-perm${isEditor(m.id) ? " on" : ""}" data-share="editor" data-uid="${escapeHtml(m.id)}"
                  role="switch" aria-checked="${isEditor(m.id)}" aria-label="${escapeHtml(m.name || m.email)} יכול/ה לערוך">
            <span>יכול/ה לערוך</span><span class="switch sm" aria-hidden="true"></span>
          </button>` : ""}
          ${iOwn && m.id !== myId ? `<button class="link-btn danger" data-share="remove" data-uid="${escapeHtml(m.id)}">הסרה</button>` : ""}
        </li>`).join("")}
    </ul>
    ${iOwn
      ? `<button class="link-btn muted" data-share="reset">🔗 איפוס קישור ההזמנה (הקישור הישן יפסיק לעבוד)</button>`
      : `<button class="link-btn danger" data-share="leave">עזיבת הרשימה</button>`}
    <button class="sheet-item cancel" data-share="close">סגירה</button>`;
}
const refreshSheets = () => { if (!shareSheet.hidden) renderShare(); if (!peopleSheet.hidden) renderPeople(); };

// Lock / unlock (owner), from the home screen.
async function toggleLock() {
  const next = !isLockedNow();
  const passed = lockAtMs() != null && Date.now() >= lockAtMs();
  ui.list = { ...ui.list, locked: next, ...(!next && passed ? { lockAt: null } : {}) }; // show it right away
  refreshSheets(); render();
  try {
    if (!next && passed) await cloud.setPlan({ shopAt: shopAtMs(), lockAt: null, locked: false });
    else await cloud.setLocked(next);
  } catch (err) { fail(err); return; }
  track("lock_list", { on: next ? 1 : 0 });
  buzz(12);
  showToast(next ? "🔒 הרשימה נעולה. אפשר לתת הרשאת עריכה ב״משתתפים״" : "🔓 הרשימה פתוחה לעריכה לכולם", false);
}
$("lockBtn").addEventListener("click", toggleLock);

// ---------- Planning the shopping (shared lists) ----------
// The owner sets when the shopping happens, and optionally a time the list locks by itself.
// Everyone on the list sees it under the list's name.
const fmtWhen = (ms) => {
  const d = new Date(ms), now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 864e5);
  const dayName = diff === 0 ? "היום" : diff === 1 ? "מחר" : `ביום ${d.toLocaleDateString("he-IL", { weekday: "short" }).replace("יום ", "")} ${d.getDate()}.${d.getMonth() + 1}`;
  return `${dayName} ב־${d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}`;
};
let planTimer = 0;
// "בעוד 3 שעות", "בעוד 25 דק׳", "בעוד יומיים"
function fmtIn(ms) {
  const min = Math.max(1, Math.round((ms - Date.now()) / 6e4));
  if (min < 60) return `בעוד ${min} דק׳`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? "בעוד שעה" : h === 2 ? "בעוד שעתיים" : `בעוד ${h} שעות`;
  const d = Math.round(h / 24);
  return d === 1 ? "בעוד יום" : d === 2 ? "בעוד יומיים" : `בעוד ${d} ימים`;
}
function renderPlanLine(cloudList, iOwn) {
  const now = Date.now(), shop = shopAtMs(), lock = lockAtMs();
  const shopSoon = cloudList && shop && shop > now - 3 * 36e5; // keep showing it until 3 hours after
  const lockSet = cloudList && lock;
  $("planLine").hidden = !shopSoon && !(lockSet && lock > now);
  if (!$("planLine").hidden) {
    $("planMain").textContent = shopSoon ? `🛒 הקניות ${fmtWhen(shop)}` : `🔒 הרשימה ננעלת ${fmtWhen(lock)}`;
    $("planSub").textContent = !lockSet ? (iOwn ? "הקישו כדי לשנות" : "")
      : lock > now ? `🔒 אפשר להוסיף ולשנות עד ${fmtWhen(lock)}`
      : "🔒 הרשימה נעולה לקראת הקנייה";
    $("planSub").hidden = !$("planSub").textContent;
  }
  $("planLine").disabled = !iOwn;
  $("planLine").classList.toggle("owner", !!iOwn);
  // Beside the list's name: 🕒 and when the shopping is set for.
  $("nameWhen").hidden = !shopSoon;
  $("nameWhen").textContent = shopSoon ? `🕒 ${fmtWhen(shop)}` : "";
  // Keep the countdown fresh, and lock on screen the moment the lock time comes.
  clearTimeout(planTimer);
  if (!$("planLine").hidden) {
    const next = lockSet && lock > now ? Math.min(lock - now + 500, 6e4) : 6e4;
    planTimer = setTimeout(() => render(), next);
  }
}
const planSheet = $("planSheet");
const toLocalInput = (ms) => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 6e4); return d.toISOString().slice(0, 16); };
function openPlan() {
  if (!ui.list || ui.list.ownerId !== cloud?.user?.uid) return;
  const shop = shopAtMs(), lock = lockAtMs();
  const nextHour = Math.ceil(Date.now() / 36e5) * 36e5;
  $("planShop").value = toLocalInput(shop || nextHour + 36e5 * 2);
  $("planLockOn").checked = !!lock;
  $("planLock").value = toLocalInput(lock || (shop || nextHour + 36e5 * 2) - 36e5);
  $("planLockField").hidden = !lock;
  openSheet(planSheet);
}
$("planBtn").addEventListener("click", openPlan);
$("planLine").addEventListener("click", openPlan);
$("planLockOn").addEventListener("change", () => {
  $("planLockField").hidden = !$("planLockOn").checked;
  // Default: an hour before the shopping.
  const shop = new Date($("planShop").value).getTime();
  if ($("planLockOn").checked && shop) $("planLock").value = toLocalInput(shop - 36e5);
});
$("planClear").addEventListener("click", async () => {
  closeSheets();
  ui.list = { ...ui.list, shopAt: null, lockAt: null };
  render();
  try { await cloud.setPlan({ shopAt: null, lockAt: null }); showToast("התכנון נמחק", false); } catch (err) { fail(err); }
});
$("planForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const shop = $("planShop").value ? new Date($("planShop").value).getTime() : null;
  const lock = $("planLockOn").checked && $("planLock").value ? new Date($("planLock").value).getTime() : null;
  closeSheets();
  ui.list = { ...ui.list, shopAt: shop, lockAt: lock };
  render();
  try {
    await cloud.setPlan({ shopAt: shop, lockAt: lock });
    track("plan_shopping", { auto_lock: lock ? 1 : 0 });
    buzz(10);
    showToast(shop ? `נשמר: הקניות ${fmtWhen(shop)}${lock ? `, נעילה ${fmtWhen(lock)}` : ""}` : "נשמר", false);
  } catch (err) { fail(err); }
});

async function onSheetAction(e) {
  const el = e.target.closest("[data-share]");
  if (!el) return;
  const act = el.dataset.share;
  try {
    if (act === "close") closeSheets();
    else if (act === "editor") {
      const uid = el.dataset.uid;
      const editors = new Set(ui.list.editors || []);
      const allow = !editors.has(uid);
      if (allow) editors.add(uid); else editors.delete(uid);
      ui.list = { ...ui.list, editors: [...editors] };
      refreshSheets(); render();
      await cloud.setEditors([...editors]);
      buzz(8);
      const who = (ui.members.find((m) => m.id === uid)?.name || "").split(" ")[0];
      showToast(allow ? `${who} יכול/ה לערוך את הרשימה` : `${who} יכול/ה רק לסמן מה בעגלה`, false);
    }
    else if (act === "sign-in") { closeSheets(); await signIn(); }
    else if (act === "copy") {
      track("share", { method: "copy" });
      await navigator.clipboard.writeText(shareLink());
      showToast("הקישור הועתק 📋", false);
    } else if (act === "native") {
      await navigator.share({ title: "רשימת קניות משותפת", text: shareMessage() }).catch(() => {});
    } else if (act === "remove") {
      const m = ui.members.find((x) => x.id === el.dataset.uid);
      if (m && confirm(`להסיר את ${m.name || m.email} מהרשימה?`)) await cloud.removeMember(m.id);
    } else if (act === "reset") {
      if (confirm("לאפס את קישור ההזמנה? מי שכבר ברשימה יישאר, אבל הקישור הישן יפסיק לעבוד.")) {
        await cloud.resetInvite(ui.list);
        showToast("נוצר קישור הזמנה חדש", false);
      }
    } else if (act === "leave") {
      if (confirm("לעזוב את הרשימה? היא תיעלם מהמכשיר שלך.")) {
        closeSheets();
        await cloud.leave();
        await openFallbackList();
        showToast("עזבת את הרשימה", false);
      }
    }
  } catch (err) { fail(err); }
}
shareSheet.addEventListener("click", onSheetAction);
peopleSheet.addEventListener("click", onSheetAction);

// ---------- List interactions ----------
let suppressClick = false;
// "להחליף": the item becomes the similar product this store sells (its own barcode).
// ---------- Choosing replacements for products this chain doesn't sell ----------
// Items whose chosen product the selected store doesn't sell (no replacement approved yet).
function storeGaps(priced) {
  if (!ui.cat) return [];
  const list = priced || ui.items.filter((i) => !i.done).map((it) => ({ ...it, _price: listPrice(it, {}) }));
  return list.filter((i) => !i.done && i.barcode && !i.alts?.[ui.cat.id] && (i._price.missingProduct || i._price.kind === "none"));
}
// Up to 4 products of this store that could replace it: the app's own pick first, then the
// closest by name (same words, size), never dropping a kashrut mark, then cheapest.
function altCandidates(it) {
  const marks = kashrut(it.productName);
  // What it is: the first real word of what was typed ("שוקולד"), which every option must have.
  const content = (s) => norm(s).split(" ").filter((w) => w.length > 1 && !/\d/.test(w));
  const head = stem(content(it.kind || it.name)[0] || "");
  const want = new Set(content(it.productName || it.name).map(stem));
  const auto = it._price?.product;
  const seen = new Map();
  for (const p of [...(auto ? [auto] : []), ...search(ui.cat, it.kind || it.name, 60)]) {
    if (!p || seen.has(norm(p.name)) || !marks.every((m) => kashrut(p.name).includes(m))) continue;
    if (head && !content(p.name).some((w) => stem(w).startsWith(head))) continue;
    seen.set(norm(p.name), p);
  }
  const overlap = (p) => content(p.name).filter((w) => want.has(stem(w))).length;
  return [...seen.values()].sort((a, b) => (b === auto) - (a === auto) || overlap(b) - overlap(a) || a.price - b.price).slice(0, 4);
}
// ---------- Matching general items ("חלב") to products ----------
// Whoever writes the list just types. Whoever compares prices matches each general item to
// a product once, here; it's remembered on the list (setChoice) for everyone, every week.
const matchSheet = $("matchSheet");
let matchAsked = false, matchForCompare = false;
const matchOpen = new Set(); // items showing all their options (by kindKey)
const generalItems = () => {
  const seen = new Set();
  return ui.items.filter((i) => {
    const k = kindKey(i);
    if (i.done || i.barcode || i.price > 0 || choiceOf(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};
// Products a general item likely means: the name starting with what was typed ("ביצים L"
// before "נודלס ביצים"), then products sold at more chains (the usual ones), then cheaper.
function matchCandidates(it, n = 3, all = false) {
  const q = it.kind || it.name;
  const typed = norm(q).split(" ").filter((w) => w && !/\d/.test(w));
  if (!ui.cat || !typed.length) return [];
  const produce = !!unitKg(q); // fresh produce: the loose kind, sold by weight
  const score = (p) => {
    const ws = norm(p.name).split(" ");
    const starts = ws[0] === typed[0] ? 200 : stem(ws[0]) === stem(typed[0]) ? 100 : 0;
    const whole = typed.filter((t) => ws.some((w) => stem(w) === stem(t))).length;
    return starts + whole * 10 + (produce && p.weighted ? 150 : 0);
  };
  const chains = (p) => Math.min(commonCat?.byCode.get(p.code)?.chains.length || 1, 7);
  const basic = resolve(ui.cat, q); // "חלב": the ordinary product comes first
  const seen = new Set();
  return [...(basic ? [basic] : []), ...search(ui.cat, q, all ? 200 : 80)]
    .filter((p) => { const k = norm(p.name); if (seen.has(k)) return false; seen.add(k); return all || p === basic || score(p) >= 10; })
    .sort((a, b) => (b === basic) - (a === basic) || score(b) - score(a) || chains(b) - chains(a) || a.price - b.price)
    .slice(0, n);
}
function openMatchSheet(forCompare = false) {
  matchAsked = true;
  matchForCompare = forCompare;
  renderMatchSheet();
  openSheet(matchSheet);
  // How many chains sell each product helps rank the options: load it, then rank again.
  if (!commonCat) loadCommon().then((c) => { commonCat = c; if (!matchSheet.hidden) renderMatchSheet(); }).catch(() => {});
}
// One item's options: the 3 likeliest; opened, all of them, or what its search box finds
// (any words: "תנובה 3%"), with a button to open or close.
const matchQuery = new Map(); // kindKey → what was typed in its search box
function matchOptsHtml(it) {
  const name = ui.cat?.name || "";
  const open = matchOpen.has(kindKey(it));
  const q = (matchQuery.get(kindKey(it)) || "").trim();
  let opts, more = 0;
  if (q) {
    const seen = new Set();
    // Products that are the item ("חלב" when searching "תנובה 3%" for milk) come first.
    const own = norm(it.kind || it.name).split(" ").filter((w) => w.length > 1 && !/\d/.test(w)).map(stem);
    const isIt = (p) => (norm(p.name).split(" ").some((w) => own.includes(stem(w))) ? 1 : 0);
    opts = ui.cat ? search(ui.cat, q, 200)
      .filter((p) => { const k = norm(p.name); if (seen.has(k)) return false; seen.add(k); return true; })
      .map((p, i) => ({ p, i, own: isIt(p) })).sort((a, b) => b.own - a.own || a.i - b.i).map((x) => x.p) : [];
  } else {
    const all = matchCandidates(it, Infinity, true);
    opts = open ? all : matchCandidates(it);
    more = all.length - opts.length;
  }
  return (opts.length ? opts.map((p) => `<button type="button" class="product alt-opt" data-code="${escapeHtml(p.code)}">
      <span class="product-name">${escapeHtml(p.name)}</span>
      <span class="product-price">${amt(money(p.price))}${p.weighted ? "<small>לק״ג</small>" : ""}</span></button>`).join("")
    : `<p class="alt-none">${q ? `לא מצאנו ב${escapeHtml(name)} מוצר כזה` : `לא מצאנו ב${escapeHtml(name)} מוצר מתאים`}</p>`) +
    (q ? "" : more > 0 ? `<button type="button" class="link-btn match-more" data-more>עוד ${more} אפשרויות ↓</button>`
      : open && opts.length > 3 ? `<button type="button" class="link-btn match-more" data-less>פחות אפשרויות ↑</button>` : "");
}
function renderMatchSheet() {
  const items = generalItems();
  const name = ui.cat?.name || "";
  $("matchNote").textContent = items.length
    ? `${items.length === 1 ? "פריט אחד נכתב" : `${items.length} פריטים נכתבו`} בלי מוצר מדויק, אז המחיר שלהם משוער. בחרו מוצר פעם אחת: הבחירה נשמרת ברשימה, ובפעם הבאה שמישהו יכתוב אותו שם זה יהיה המוצר הזה.`
    : "כל הפריטים ברשימה מותאמים למוצר מדויק.";
  $("matchList").innerHTML = items.map((it) => {
    return `<li class="alt-item" data-id="${escapeHtml(it.id)}">
      <div class="match-head"><b>${escapeHtml(it.name)}</b>
        <input type="search" class="match-search" placeholder="חיפוש אחר ${escapeHtml(it.name)} ספציפי ב${escapeHtml(name)}" aria-label="חיפוש אחר ${escapeHtml(it.name)} ספציפי ב${escapeHtml(name)}"
          value="${escapeHtml(matchQuery.get(kindKey(it)) || "")}" autocomplete="off" enterkeyhint="search" /></div>
      <div class="match-opts">${matchOptsHtml(it)}</div>
    </li>`;
  }).join("");
  $("matchGo").hidden = !matchForCompare;
  $("matchSkip").textContent = matchForCompare ? "להשוות בלי לבחור" : "סגירה";
}
matchSheet.addEventListener("click", (e) => {
  const toggle = e.target.closest("[data-more], [data-less]");
  if (toggle) {
    const it = find(toggle.closest("[data-id]").dataset.id);
    if (!it) return;
    const opening = toggle.hasAttribute("data-more");
    if (opening) matchOpen.add(kindKey(it)); else matchOpen.delete(kindKey(it));
    renderMatchSheet();
    return;
  }
  const opt = e.target.closest(".alt-opt");
  if (opt) {
    const it = find(opt.closest("[data-id]").dataset.id), p = ui.cat?.byCode.get(opt.dataset.code);
    if (!it || !p) return;
    const key = kindKey(it);
    setChoice(key, p);
    // The list shows it too: each item of this kind becomes the product (its name as the
    // title, what was written as its kind), as when choosing a product while typing.
    if (!lockedForMe()) {
      const same = ui.items.filter((i) => !i.done && !i.barcode && kindKey(i) === key);
      const fields = { barcode: p.code, productName: p.name, name: productTitle(p), kind: it.kind || it.name, weighted: !!p.weighted };
      same.forEach((i) => Object.assign(i, fields)); // shown at once; the backend update follows
      if (same.length) backend.patch(same.map((i) => i.id), fields).catch(fail);
    }
    track("match_pick");
    buzz(8);
    render();
    renderMatchSheet();
    return;
  }
  if (e.target.closest("#matchGo") || (e.target.closest("#matchSkip") && matchForCompare)) { continueToCompare(); return; }
  if (e.target.closest("#matchSkip")) closeSheets();
});
document.addEventListener("click", (e) => { if (e.target.closest("#matchBtn")) openMatchSheet(false); });
matchSheet.addEventListener("input", (e) => {
  const box = e.target.closest(".match-search");
  if (!box) return;
  const li = box.closest("[data-id]"), it = find(li.dataset.id);
  if (!it) return;
  matchQuery.set(kindKey(it), box.value);
  li.querySelector(".match-opts").innerHTML = matchOptsHtml(it);
});
matchSheet.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.closest(".match-search")) { e.preventDefault(); e.target.blur(); } });

const altSheet = $("altSheet");
let altForCompare = false;
function openAltSheet(forCompare = false) {
  altForCompare = forCompare;
  renderAltSheet();
  openSheet(altSheet);
}
function renderAltSheet() {
  const gaps = storeGaps();
  const name = ui.cat?.name || "";
  $("altTitle").textContent = `תחליפים ב${name}`;
  $("altNote").textContent = gaps.length
    ? `${gaps.length === 1 ? "מוצר אחד שבחרת לא נמכר" : `${gaps.length} מוצרים שבחרת לא נמכרים`} ב${name}. בחרו מה לקנות במקום${altForCompare ? ", כדי שההשוואה תהיה מדויקת ככל האפשר" : ""}. הבחירה נשמרת רק ל${name}.`
    : `כל המוצרים ברשימה נמכרים ב${name}.`;
  $("altList").innerHTML = gaps.map((it) => {
    const opts = altCandidates(it);
    return `<li class="alt-item" data-id="${escapeHtml(it.id)}">
      <p class="alt-head"><b>${escapeHtml(it.name)}</b>${it.productName && it.productName !== it.name ? `<small>בחרת: ${escapeHtml(it.productName)}</small>` : ""}</p>
      ${opts.length ? opts.map((p) => `<button type="button" class="product alt-opt" data-code="${escapeHtml(p.code)}">
          <span class="product-name">${escapeHtml(p.name)}</span>
          <span class="product-price">${amt(money(p.price))}${p.weighted ? "<small>לק״ג</small>" : ""}</span></button>`).join("")
        : `<p class="alt-none">אין ב${escapeHtml(name)} מוצר דומה</p>`}
    </li>`;
  }).join("");
  $("altGo").hidden = !altForCompare;
  $("altSkip").textContent = altForCompare ? "להשוות בלי לבחור" : "סגירה";
}
altSheet.addEventListener("click", (e) => {
  const opt = e.target.closest(".alt-opt");
  if (opt) {
    const id = opt.closest("[data-id]").dataset.id, it = find(id), p = ui.cat?.byCode.get(opt.dataset.code);
    if (!it || !p) return;
    const alts = { ...(it.alts || {}), [ui.cat.id]: { code: p.code, name: p.name } };
    it.alts = alts; // shown at once; the backend update follows
    backend.patch([id], { alts }).catch(fail);
    track("alt_pick");
    buzz(8);
    renderAltSheet();
    return;
  }
  if (e.target.closest("#altGo")) { openSheet(dealsSheet); runDeals(true); return; }
  if (e.target.closest("#altSkip")) {
    if (altForCompare) { openSheet(dealsSheet); runDeals(); } else closeSheets();
  }
});
document.addEventListener("click", (e) => { if (e.target.closest("#gapChoose")) openAltSheet(false); });

// "להחליף": approve the similar product as this chain's replacement. Only here: the item
// keeps its own product, which comes back at every other chain.
function swapToHere(id) {
  const it = find(id);
  const p = it && ui.cat && priceItem(ui.cat, it, choiceOf(kindKey(it)), {});
  if (!p?.product) return;
  backend.patch([id], { alts: { ...(it.alts || {}), [ui.cat.id]: { code: p.product.code, name: p.product.name } } }).catch(fail);
  buzz(8);
  showToast(`ב${ui.cat.name}: ${p.product.name}`, false);
}
function undoAlt(id) {
  const it = find(id);
  if (!it || !ui.cat || !it.alts?.[ui.cat.id]) return;
  const alts = { ...it.alts };
  delete alts[ui.cat.id];
  backend.patch([id], { alts: Object.keys(alts).length ? alts : null }).catch(fail);
  buzz(5);
}

function onListClick(e) {
  if (suppressClick) { suppressClick = false; return; }
  const btn = e.target.closest("[data-act]");
  const li = e.target.closest(".item");
  if (!btn || !li) return;
  const id = li.dataset.id;
  if (lockedForMe() && btn.dataset.act !== "toggle") return lockedNotice();
  switch (btn.dataset.act) {
    case "toggle": return toggle(id);
    case "edit": return openEdit(id);
    case "swap": return swapToHere(id);
    case "unalt": return undoAlt(id);
    case "inc": return changeQty(id, 1);
    case "dec": return changeQty(id, -1);
    case "del": return removeItems([id]); // with undo in the toast
  }
}
todoList.addEventListener("click", onListClick);
doneList.addEventListener("click", onListClick);

// The amount itself can be typed: tap the number, type, Enter (or tap elsewhere).
// 0 removes the item (with undo); kg go in half kilos.
function setQty(id, raw) {
  const it = find(id);
  if (!it) return;
  let v = parseFloat(String(raw).replace(",", "."));
  if (!Number.isFinite(v)) { render(); return; } // not a number: back to what it was
  v = it.unit === "kg" ? Math.round(v * 10) / 10 : Math.round(v);
  if (v <= 0) return removeItems([id]);
  v = Math.min(v, 999);
  if (v === it.qty) return;
  buzz(5);
  backend.patch([id], { qty: v, ...(it.importNote ? { importNote: null } : {}) }).catch(fail);
}
todoList.addEventListener("focusin", (e) => {
  const q = e.target.closest(".qty-input");
  if (!q) return;
  if (lockedForMe()) { q.blur(); return lockedNotice(); }
  if (q.readOnly) { q.blur(); return showToast("כמה אנשים ביקשו את הפריט: שנו את הכמות עם + ו־−", false); }
  // Select the number so typing replaces it. The tap that focused it would then put the caret
  // in instead, so its release selects again.
  q.select();
  q.dataset.fresh = "1";
});
todoList.addEventListener("pointerup", (e) => {
  const q = e.target.closest(".qty-input");
  if (!q || !q.dataset.fresh) return;
  delete q.dataset.fresh;
  e.preventDefault();
  q.select();
});
todoList.addEventListener("focusout", (e) => { const q = e.target.closest(".qty-input"); if (q) delete q.dataset.fresh; });
todoList.addEventListener("change", (e) => {
  const q = e.target.closest(".qty-input");
  if (q) setQty(q.closest(".item").dataset.id, q.value);
});
todoList.addEventListener("keydown", (e) => {
  const q = e.target.closest(".qty-input");
  if (!q) return;
  if (e.key === "Enter") { e.preventDefault(); q.blur(); }
  if (e.key === "Escape") { q.value = find(q.closest(".item").dataset.id)?.qty ?? q.value; q.blur(); }
});

doneToggle.addEventListener("click", () => {
  ui.doneOpen = !ui.doneOpen;
  store.set(PREFS_KEY, { ...store.get(PREFS_KEY, {}), doneOpen: ui.doneOpen });
  render();
});

// Swipe toward the end side to delete: right in RTL (Hebrew), left in LTR.
const SWIPE_DIR = document.documentElement.dir === "rtl" ? 1 : -1;
function enableSwipe(list) {
  let startX = 0, startY = 0, dx = 0, body = null, li = null, active = false, decided = false;

  list.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    body = e.target.closest(".item-body");
    // Locked: no swipe-to-delete. Typing an amount isn't a swipe either.
    if (!body || lockedForMe() || e.target.closest(".qty-input")) { body = null; return; }
    li = body.parentElement;
    startX = e.clientX; startY = e.clientY; dx = 0;
    active = true; decided = false;
  });

  list.addEventListener("pointermove", (e) => {
    if (!active) return;
    const mx = e.clientX - startX, my = e.clientY - startY;
    if (!decided) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      decided = true;
      if (Math.abs(my) > Math.abs(mx) || mx * SWIPE_DIR < 0) { active = false; return; }
      li.classList.add("dragging");
      body.setPointerCapture?.(e.pointerId);
    }
    dx = SWIPE_DIR * Math.max(0, mx * SWIPE_DIR);
    body.style.transform = `translateX(${dx}px)`;
  });

  function end() {
    if (!active) return;
    active = false;
    if (!decided) return;
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 50);
    const threshold = Math.min(120, body.offsetWidth * 0.35);
    li.classList.toggle("removing", Math.abs(dx) > threshold);
    li.classList.remove("dragging");
    if (Math.abs(dx) > threshold) {
      body.style.transform = `translateX(${SWIPE_DIR * 110}%)`;
      buzz(20);
      const id = li.dataset.id;
      setTimeout(() => removeItems([id]), 180);
    } else {
      body.style.transform = "";
    }
  }
  list.addEventListener("pointerup", end);
  list.addEventListener("pointercancel", end);
}
enableSwipe(todoList);
enableSwipe(doneList);

// ---------- Composer ----------
composer.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) { input.focus(); return; }
  addItem(text);
  input.value = "";
  hideSuggest();
  input.focus(); // keep keyboard open for quick multi-add
});

// ---------- Choosing a product while typing ----------
// Typing "חלב" lists matching products; tapping one adds exactly that product (by barcode,
// which is the same at every chain, so switching stores and comparing prices use the very
// same product). ➕ / Enter still adds a general "חלב", matched automatically.
// With a store selected: its products and prices, each marked with how many chains sell it
// ("רק ברמי לוי" for its own products). With no store: products sold at 2+ chains.
const suggestEl = $("suggest");
let suggestRun = 0, suggestTimer = 0, suggestRows = [], suggestFor = "", commonCat = null;
const chainName = (id) => ui.chains.find((c) => c.id === id)?.name || id;
function hideSuggest() {
  clearTimeout(suggestTimer); suggestRun++;
  suggestEl.hidden = true; suggestEl.innerHTML = ""; suggestRows = []; suggestFor = "";
}
// The plain list: just names this household used before, no products and no prices.
function nameSuggest(name) {
  const q = norm(name);
  const onList = new Set(ui.items.filter((i) => !i.done).map((i) => norm(i.name)));
  const seen = new Set();
  const pool = [...(prefs.history || []), ...ui.items.map((i) => i.kind || i.name)];
  const starts = [], inside = [];
  for (const n of pool) {
    const k = norm(n);
    if (!k || k === q || seen.has(k) || onList.has(k)) continue;
    seen.add(k);
    if (k.startsWith(q) || k.split(" ").some((w) => w.startsWith(q))) starts.push(n);
    else if (k.includes(q)) inside.push(n);
  }
  suggestRows = [...starts, ...inside].slice(0, 5).map((n) => ({ name: n }));
  suggestFor = input.value;
  if (!suggestRows.length) { hideSuggest(); return; }
  suggestEl.innerHTML = suggestRows.map((r, i) =>
    `<button type="button" class="suggest-row suggest-name-only" role="option" data-i="${i}"><span class="suggest-name">${escapeHtml(r.name)}</span></button>`).join("");
  suggestEl.hidden = false;
}
async function updateSuggest() {
  const run = ++suggestRun;
  const { name } = parseInput(input.value);
  if (norm(name).length < 2) { hideSuggest(); return; }
  if (viewMode() === MODE_LIST) return nameSuggest(name);
  let common = commonCat;
  if (!common) {
    try { common = commonCat = await loadCommon(); } catch (_) {}
    if (run !== suggestRun) return;
  }
  const storeCat = ui.cat, storeId = ui.catId;
  const found = storeCat ? search(storeCat, name, 40) : common ? search(common, name, 40) : [];
  // The typed words as whole words ("חלב" is milk, "חלבה" is halva), the last one as a prefix
  // while it's still being typed.
  const typed = norm(name).split(" ").filter(Boolean);
  const whole = (p) => {
    const ws = norm(p.name).split(" ");
    return typed.filter((t, i) => ws.includes(t) || (i === typed.length - 1 && ws[0] === t)).length;
  };
  const rows = found.map((p, k) => {
    const c = common?.byCode.get(p.code);
    const chains = c?.chains || (storeId ? [storeId] : []);
    // Chains cut names short ("חלב תנובה 1% 1 לי"): show the fullest name any chain uses.
    // Only when it's this very name, uncut (its first words are the same).
    const head = norm(p.name).split(" ").slice(0, -1).join(" ");
    const full = c && c.name.length > p.name.length && head && norm(c.name).startsWith(head) ? c.name : p.name;
    return { p: { ...p, name: full }, k, n: chains.length, w: whole(p), price: p.price, from: !storeCat };
  });
  // Whole-word matches first, then products sold at more chains (they compare well), then
  // in search order.
  rows.sort((a, b) => b.w - a.w || Math.min(b.n, 7) - Math.min(a.n, 7) || a.k - b.k);
  suggestRows = rows.slice(0, 6);
  suggestFor = input.value;
  if (!suggestRows.length) { hideSuggest(); return; }
  const total = ui.chains.length || 7;
  const tag = (r) => r.n >= total ? "בכל הרשתות" : r.n >= 2 ? `ב־${r.n} רשתות` : storeId ? `רק ב${chainName(storeId)}` : "";
  suggestEl.innerHTML = `<p class="suggest-hint">בחרו מוצר מדויק, או ➕ כדי להוסיף "${escapeHtml(name)}" כללי</p>` +
    suggestRows.map((r, i) => `<button type="button" class="suggest-row${r.n < 2 ? " only" : ""}" role="option" data-i="${i}">
      <span class="suggest-name">${escapeHtml(r.p.name)}<small>${escapeHtml(tag(r))}</small></span>
      <span class="suggest-price">${r.from ? "<small>מ־</small>" : ""}${amt(money(r.price))}${r.p.weighted ? "<small>/ק״ג</small>" : ""}</span>
    </button>`).join("");
  suggestEl.hidden = false;
}
input.addEventListener("input", () => {
  clearTimeout(suggestTimer);
  if (commonCat || ui.cat || viewMode() === MODE_LIST) updateSuggest(); // instant once loaded, so the list always matches
  else suggestTimer = setTimeout(updateSuggest, 120);
});
// Keep the keyboard open: choosing a row mustn't take the focus from the input.
suggestEl.addEventListener("pointerdown", (e) => e.preventDefault());
suggestEl.addEventListener("click", (e) => {
  const row = e.target.closest("[data-i]");
  const r = row && suggestRows[Number(row.dataset.i)];
  if (!r || suggestFor !== input.value) return; // a list for older text: ignore the tap
  if (r.name) {
    // An earlier name: added as written, with the quantity typed so far ("2 חל" → 2 חלב).
    const { qty, unit } = parseInput(input.value);
    addItem(`${qty > 1 || unit === "kg" ? `${qty}${unit === "kg" ? " ק״ג" : ""} ` : ""}${r.name}`);
    track("add_item_history");
  } else {
    addItem(input.value, r.p);
    track("add_item_product", { chains: r.n });
  }
  input.value = "";
  hideSuggest();
  input.focus();
});
input.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== input) hideSuggest(); }, 150));
input.addEventListener("keydown", (e) => { if (e.key === "Escape") hideSuggest(); });

// ---------- Home: all my lists ----------
// Like a notes app: every list is a card with its first items, how many are in the cart and
// who's on it. Tap a card to open the list (it looks as before); "+" makes a new list, the
// import button imports one. The phone's back button (or ← in the list) returns here.
let view = "home";
const homeSubs = new Map(); // listId -> stop watching its summary
ui.summaries = {};
function setView(v, push = true) {
  if (v !== view) {
    view = v;
    sessionSet("basket.view", v);
    document.body.classList.toggle("view-home", v === "home");
    if (v === "list") {
      if (push) {
        // A sheet that just closed (menu → another list) gives its history entry to the list.
        if (pendingBack) { clearTimeout(pendingBack); pendingBack = 0; history.replaceState({ view: "list" }, ""); }
        else history.pushState({ view: "list" }, "");
      }
      window.scrollTo(0, 0);
      requestAnimationFrame(layoutWheel);
    } else watchHome();
    if (v === "list") setMerging(false);
  }
  renderHome();
}
// After a refresh inside a list: stay in it (the open list is the last one opened).
if (sessionGet("basket.view") === "list") {
  view = "list";
  document.body.classList.remove("view-home");
  if (history.state?.view !== "list") history.pushState({ view: "list" }, "");
}
// Back from a list goes home. (Closing a sheet also steps back in the history, to the list's
// own entry: that one stays in the list.)
window.addEventListener("popstate", () => {
  if (view === "list" && history.state?.view !== "list" && !history.state?.sheet) setView("home", false);
});
function backToHome() {
  closeSheets();
  if (history.state?.view === "list") history.back(); else setView("home", false);
}
$("backBtn").addEventListener("click", backToHome);

// Keep a live summary of each of my lists (signed in); stop the ones I'm no longer on.
function watchHome() {
  if (!cloud?.user) return stopHome();
  const ids = Object.keys(ui.userLists);
  for (const [id, stop] of homeSubs) if (!ids.includes(id)) { stop(); homeSubs.delete(id); delete ui.summaries[id]; }
  for (const id of ids) {
    if (homeSubs.has(id)) continue;
    homeSubs.set(id, cloud.watchSummary(id, (sum) => {
      if (sum.lost) { homeSubs.get(id)?.(); homeSubs.delete(id); delete ui.summaries[id]; }
      else ui.summaries[id] = sum;
      renderHome();
    }));
  }
}
function stopHome() {
  homeSubs.forEach((stop) => stop());
  homeSubs.clear();
  ui.summaries = {};
}

let merging = false;
function setMerging(on) {
  merging = !!on && canReorder();
  document.body.classList.toggle("merging", merging);
  $("homeMerge").setAttribute("aria-pressed", String(merging));
  $("mergeHint").hidden = !merging;
}
$("homeMerge").addEventListener("click", () => { setMerging(!merging); buzz(8); });
$("mergeDone").addEventListener("click", () => setMerging(false));

function renderHome() {
  if (view !== "home") return;
  $("homeMerge").hidden = !canReorder();
  if (merging && !canReorder()) setMerging(false);
  const me = cloud?.user?.uid;
  const cards = cloud?.user
    ? orderedLists().map(([id, name]) => {
        const s = ui.summaries[id];
        // The open list is already loaded: use it (it's the freshest).
        const items = id === cloud.listId && ui.list?.id === id ? ui.items : s?.items;
        return { id, name: s?.name || name, items, members: (id === cloud.listId && ui.members.length ? ui.members : s?.members || []) };
      })
    : [{ id: "local", name: listName(), items: ui.items, members: [] }];
  const grid = $("homeGrid");
  if (!cards.length) {
    grid.innerHTML = `<li class="home-empty"><div class="home-empty-art" aria-hidden="true">🛒</div>
      <strong>עוד אין לך רשימות</strong><span>צרו את רשימת הקניות הראשונה שלכם</span>
      <button type="button" class="btn primary" id="homeEmptyNew">➕ רשימה חדשה</button></li>`;
    $("homeEmptyNew").addEventListener("click", () => $("homeNew").click());
    return;
  }
  // Two columns, each card going under the shorter one (like a notes app), so a short card
  // never leaves a gap beside a long one. Heights are estimated from what each card shows.
  const cols = [[], []], h = [0, 0];
  cards.forEach((c) => {
    const todo = (c.items || []).filter((i) => !i.done).length;
    const est = todo > 8 ? 340 : 70 + Math.max(1, todo) * 26 + ((c.items || []).some((i) => i.done) ? 26 : 0);
    const k = h[0] <= h[1] ? 0 : 1;
    cols[k].push(c); h[k] += est + 12;
  });
  grid.innerHTML = cols.map((col) => `<li class="home-col"><ul>${col.map(cardHtml).join("")}</ul></li>`).join("");
}
function cardHtml(c) {
  const me = cloud?.user?.uid;
  {
    const items = c.items || [];
    // To buy, oldest first (as in the list); the cart only counted.
    const todo = items.filter((i) => !i.done).sort((a, b) => (a.sortKey || 0) - (b.sortKey || 0));
    const inCart = items.length - todo.length;
    const shown = todo.slice(0, 8); // a full card shows 8 items; every full card is the same size
    const others = c.members.filter((m) => m.uid !== me);
    const amount = (i) => (i.unit === "kg" ? ` <small>${fmtKg(i.qty)} ק״ג</small>` : i.qty > 1 ? ` <small>×${i.qty}</small>` : "");
    const full = todo.length > shown.length;
    return `<li><button type="button" class="list-card${full ? " full" : ""}" data-open="${escapeHtml(c.id)}">
      <h2 class="card-title">${escapeHtml(c.name)}</h2>
      ${c.items == null ? `<p class="card-muted">טוען…</p>` : !items.length ? `<p class="card-muted">רשימה ריקה</p>` : ""}
      ${shown.length ? `<ul class="card-items">${shown.map((i) => `<li><span class="card-box" aria-hidden="true"></span><span>${escapeHtml(i.name)}${amount(i)}</span></li>`).join("")}</ul>` : ""}
      ${full ? `<p class="card-more" aria-label="ועוד ${todo.length - shown.length}">…</p>` : ""}
      ${inCart ? `<p class="card-done">+ ${inCart === 1 ? "פריט אחד בעגלה" : `${inCart} פריטים בעגלה`}</p>` : ""}
      ${others.length || canReorder() ? `<div class="card-foot">${others.length ? `<div class="card-people">${others.slice(0, 4).map((m) => avatarHtml(m, "avatar card-avatar")).join("")}` +
        `${others.length > 4 ? `<span class="avatar card-avatar avatar-letter">+${others.length - 4}</span>` : ""}</div>` : ""}${canReorder() ? GRIP : ""}</div>` : ""}
    </button></li>`;
  }
}
const canReorder = () => !!cloud?.user && Object.keys(ui.userLists).length > 1;
const GRIP = `<span class="card-grip" aria-hidden="true" title="גררו כדי לסדר"><svg viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg></span>`;
// My lists in the order I dragged them into (lists not placed yet: after them, as indexed).
function orderedLists() {
  const order = ui.listOrder || [];
  const at = (id) => { const k = order.indexOf(id); return k < 0 ? 1e6 : k; };
  return Object.entries(ui.userLists).map((e, k) => [e, k]).sort((a, b) => at(a[0][0]) - at(b[0][0]) || a[1] - b[1]).map(([e]) => e);
}

// Reordering the cards: press and hold a card until it lifts, drag it over another card and
// let go: it takes that card's place. A quick swipe still scrolls; a tap still opens.
(function dragCards() {
  const grid = $("homeGrid");
  let hold = 0, drag = null, startX = 0, startY = 0, justDropped = false;
  const cancelHold = () => { clearTimeout(hold); hold = 0; };
  grid.addEventListener("pointerdown", (e) => {
    const card = e.target.closest(".list-card");
    if (!card || !canReorder()) return;
    const onGrip = !!e.target.closest(".card-grip"); // the handle lifts the card at once
    startX = e.clientX; startY = e.clientY;
    cancelHold();
    hold = setTimeout(() => {
      hold = 0;
      const r = card.getBoundingClientRect();
      const ghost = card.cloneNode(true);
      ghost.classList.add("card-ghost");
      Object.assign(ghost.style, { width: r.width + "px", height: r.height + "px", left: r.left + "px", top: r.top + "px" });
      document.body.append(ghost);
      card.classList.add("card-lifted");
      drag = { id: card.dataset.open, card, ghost, dx: startX - r.left, dy: startY - r.top, target: null };
      buzz(15);
    }, onGrip ? 0 : merging ? 150 : 380);
  });
  const move = (x, y) => {
    if (!drag) return;
    drag.ghost.style.left = x - drag.dx + "px";
    drag.ghost.style.top = y - drag.dy + "px";
    const over = document.elementFromPoint(x, y)?.closest(".list-card:not(.card-ghost)");
    const target = over && over !== drag.card ? over : null;
    if (target !== drag.target) {
      drag.target?.classList.remove("card-target");
      target?.classList.add("card-target");
      drag.target = target;
      if (target) buzz(4);
    }
  };
  grid.addEventListener("pointermove", (e) => {
    if (hold && Math.hypot(e.clientX - startX, e.clientY - startY) > 8) cancelHold(); // scrolling, not holding
    move(e.clientX, e.clientY);
  });
  // While a card is lifted the page must not scroll under the finger.
  grid.addEventListener("touchmove", (e) => { if (drag) { e.preventDefault(); move(e.touches[0].clientX, e.touches[0].clientY); } }, { passive: false });
  grid.addEventListener("contextmenu", (e) => { if (drag || hold) e.preventDefault(); });
  const end = () => {
    cancelHold();
    if (!drag) return;
    const { id, card, ghost, target } = drag;
    drag = null;
    ghost.remove();
    card.classList.remove("card-lifted");
    target?.classList.remove("card-target");
    justDropped = true; setTimeout(() => { justDropped = false; }, 300);
    if (!target) return;
    if (merging) return askMerge(id, target.dataset.open);
    const ids = orderedLists().map(([x]) => x);
    const to = ids.indexOf(target.dataset.open);
    ids.splice(ids.indexOf(id), 1);
    ids.splice(to, 0, id);
    ui.listOrder = ids;
    renderHome();
    cloud.setListOrder(ids).catch(fail);
    track("lists_reorder");
  };
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", () => { if (!drag) cancelHold(); });
  document.addEventListener("touchend", end);
  grid.addEventListener("click", (e) => { if (justDropped) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
})();

// Merge: "A" into "B" (B keeps its name, people and settings). Then A is deleted when it's
// mine, or I leave it when it's someone else's (their list stays as it was).
function askMerge(fromId, toId) {
  const name = (id) => ui.summaries[id]?.name || ui.userLists[id] || "הרשימה";
  const from = name(fromId), to = name(toId);
  cloud.isOwnerOf(fromId).then((mine) => {
    askConfirm(`לאחד את "${from}" לתוך "${to}"?`,
      `כל הפריטים מ"${from}" יעברו ל"${to}". פריט שכבר יש ב"${to}" יקבל את הכמות של שניהם. ` +
        (mine ? `אחר כך "${from}" תימחק, גם אצל מי שמשותף בה.` : `"${from}" שייכת למישהו אחר, אז היא לא תימחק: רק תצא/י ממנה.`),
      "איחוד", async () => {
        try {
          const { merged, added } = await cloud.mergeLists(fromId, toId);
          if (mine) await cloud.deleteList(fromId); else await cloud.leaveList(fromId);
          delete ui.userLists[fromId];
          if (cloud.listId === fromId || !cloud.listId) openCloudList(toId);
          track("lists_merge", { items: merged + added });
          setMerging(false);
          showToast(`הרשימות אוחדו: ${added === 1 ? "נוסף פריט אחד" : `נוספו ${added} פריטים`}${merged ? `, ל־${merged === 1 ? "פריט אחד" : `${merged} פריטים`} הכמות גדלה` : ""}`, false);
          renderHome();
        } catch (e) { fail(e); }
      });
  }).catch(fail);
}

$("homeGrid").addEventListener("click", (e) => {
  if (merging) return;
  const card = e.target.closest("[data-open]");
  if (!card) return;
  const id = card.dataset.open;
  if (id !== "local" && cloud?.user && id !== cloud.listId) openCloudList(id);
  setView("list");
});
$("homeNew").addEventListener("click", () => {
  if (cloud?.user) return newList();
  askConfirm("כדי ליצור עוד רשימות צריך להתחבר",
    "בלי התחברות יש רשימה אחת בטלפון הזה. אחרי התחברות עם Google אפשר כמה רשימות, ולשתף אותן.",
    "התחברות עם Google", () => signIn());
});
$("homeImport").addEventListener("click", openImport);

// ---------- Screens ----------
function showScreen(name) {
  $("splash").hidden = name !== "splash";
  $("login").hidden = name !== "login";
  $("appRoot").hidden = name !== "app";
}

// ---------- Cloud flow ----------
function readJoinParam() {
  const p = new URLSearchParams(location.search).get("join");
  if (!p) return;
  const m = p.match(/^([A-Za-z0-9]{10,40})\.([a-f0-9]{32})$/);
  if (m) { try { sessionStorage.setItem(JOIN_KEY, JSON.stringify({ listId: m[1], code: m[2] })); } catch (_) {} }
  history.replaceState(null, "", location.pathname);
}
function peekJoin() { try { return JSON.parse(sessionStorage.getItem(JOIN_KEY) || "null"); } catch (_) { return null; } }
function takeJoin() { const j = peekJoin(); try { sessionStorage.removeItem(JOIN_KEY); } catch (_) {} return j; }

function describeRemote(changes) {
  const by = changes.find((c) => c.by)?.by || "מישהו";
  if (changes.length > 1) return `${by} עדכן/ה ${changes.length} פריטים`;
  const { type, item } = changes[0];
  if (type === "removed") return `${item.name} נמחק/ה מהרשימה`;
  if (type === "added") return `${by} הוסיף/ה ${item.name}`;
  return item.done ? `${by} שם/ה ${item.name} בעגלה 🛒` : `${by} עדכן/ה ${item.name}`;
}

function openCloudList(id) {
  backend = cloud;
  ui.items = []; ui.members = []; ui.list = null; ui.flash.clear();
  lastRemoved = null;
  render();
  cloud.setActive(id).catch(() => {});
  cloud.open(id, {
    onItems(items) { ui.items = items; render(); },
    onList(list) {
      ui.list = list;
      if (list?.name && ui.userLists[list.id] !== undefined && ui.userLists[list.id] !== list.name) {
        ui.userLists[list.id] = list.name;
        cloud.setIndexName(list.id, list.name);
      }
      render();
      refreshSheets();
      if (list.store) loadStore(currentStoreId()); // someone on the list picked a store, a branch or "no store" (no-op if unchanged)
    },
    onMembers(members) { ui.members = members; render(); refreshSheets(); },
    onRemote(changes) {
      changes.forEach((c) => {
        if (c.type === "removed") return;
        ui.flash.add(c.item.id);
        setTimeout(() => { ui.flash.delete(c.item.id); render(); }, 2500);
      });
      render();
      buzz(15);
      showToast(describeRemote(changes), false);
    },
    onLost() {
      showToast("אין לך יותר גישה לרשימה הזו", false);
      cloud.unindexList(id);
      delete ui.userLists[id];
      openFallbackList(id);
    },
  });
}

let fallbackBusy = false;
async function openFallbackList(excludeId) {
  if (fallbackBusy) return;
  fallbackBusy = true;
  try {
    const data = await cloud.getUserData();
    const ids = Object.keys(data.lists || {}).filter((x) => x !== excludeId);
    openCloudList(ids[0] || (await cloud.createList()));
  } catch (e) { fail(e); }
  finally { fallbackBusy = false; }
}

let authRun = 0;
async function enterCloud() {
  const run = ++authRun;
  greeting();
  showScreen("app");
  try {
    cloud.watchUser((data) => { ui.userLists = data.lists || {}; ui.listOrder = data.listOrder || []; if (view === "home") watchHome(); renderHome(); });
    const data = await cloud.getUserData();
    let id = null;

    const join = takeJoin();
    if (join) {
      try {
        id = await cloud.join(join.listId, join.code);
        showToast("הצטרפת לרשימה! 🎉", false);
        setView("list");
      } catch (e) {
        console.error(e);
        showToast(e.code === "invalid-invite" ? "קישור ההזמנה כבר לא בתוקף" : "לא הצלחנו להצטרף לרשימה", false);
      }
    }

    const lists = data.lists || {};
    if (!id && local.items.length) {
      // Signing in with a list on this phone: move it to the cloud so it can be shared.
      id = await cloud.createList(local.items);
      local.clear();
    }
    if (!id) id = data.activeListId && lists[data.activeListId] !== undefined ? data.activeListId : Object.keys(lists)[0];
    if (!id) id = await cloud.createList();
    if (run === authRun) openCloudList(id);
  } catch (e) {
    fail(e);
  }
}

function enterLocal() {
  backend = local;
  ui.list = null; ui.members = [];
  local.subscribe((items) => { if (backend === local) { ui.items = items; render(); } });
  greeting();
  showScreen("app");
  if (ui.chains.length) loadStore(currentStoreId());
}

async function boot() {
  readJoinParam();
  initStores(); // store list + prices load in the background
  if (!firebaseConfig) {
    console.info("Firebase is not configured — running in local mode.");
    return enterLocal();
  }
  try {
    cloud = await createCloudSafe();
  } catch (e) {
    console.error("Firebase failed to load — falling back to local mode", e);
    cloud = null;
    return enterLocal();
  }
  applyConsent();

  $("googleBtn").addEventListener("click", async () => {
    $("loginError").hidden = true;
    try { await cloud.signIn(); }
    catch (e) {
      console.error(e);
      $("loginError").textContent = signInErrorText(e);
      $("loginError").hidden = false;
    }
  });
  $("skipLogin").addEventListener("click", () => { takeJoin(); enterLocal(); });

  cloud.onAuth((user) => {
    if (user) return enterCloud();
    // Signed out: the app works on this device only. Signing in is optional,
    // except to accept an invite link — then we show the login screen.
    authRun++;
    ui.userLists = {};
    stopHome();
    closeSheets();
    if (peekJoin()) {
      $("loginSub").textContent = "הוזמנתם לרשימת קניות משותפת 🛒 התחברו עם Google כדי להצטרף.";
      showScreen("login");
    } else {
      enterLocal();
    }
  });
}

function signInErrorText(e) {
  const code = e?.code || "";
  if (code === "auth/network-request-failed") return "אין חיבור לאינטרנט. נסו שוב.";
  if (["auth/configuration-not-found", "auth/operation-not-allowed", "auth/unauthorized-domain"].includes(code)) {
    return `ההתחברות עם Google עוד לא מופעלת באפליקציה (${code}).`;
  }
  return `ההתחברות נכשלה. נסו שוב.${code ? ` (${code})` : ""}`;
}

async function signIn() {
  if (!cloud) return;
  try { await cloud.signIn(); }
  catch (e) { console.error(e); showToast(signInErrorText(e), false); }
}

async function createCloudSafe() {
  const { createCloud } = await import("./cloud.js");
  return createCloud(firebaseConfig);
}

boot();

// Installable app + opens without a connection (see sw.js). Not on localhost, so
// development always gets fresh files.
if ("serviceWorker" in navigator && location.hostname !== "localhost") {
  addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch((e) => console.warn("Service worker failed", e)));
}
