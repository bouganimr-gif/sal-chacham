// סל חכם – stage 3: shopping list (search, add, quantities, saved on the device)
"use strict";

const $ = (id) => document.getElementById(id);
const STORAGE_KEY = "basket.v1";
const MAX_HITS = 25;
// Data files change every morning: always ask the server whether there is a newer copy.
const FRESH = { cache: "no-cache" };

/* ---------- saved list ---------- */
// basket: [{ code, name, qty }]
let basket = loadBasket();

function loadBasket() {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(v) ? v.filter((x) => x && x.code && x.qty > 0) : [];
  } catch {
    return [];
  }
}
function saveBasket() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(basket));
}

/* ---------- product catalogue (loaded once) ---------- */
// products: Map code -> { name, stores, norm }
let products = null;
let loading = null;

function normalize(s) {
  return s
    .replace(/[֑-ׇ]/g, "")          // Hebrew vowel marks
    .replace(/["'`׳״\-–.,*/\\()]/g, " ")      // punctuation, geresh, gershayim
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/* ---------- product photo, or an icon by product type ---------- */
const PHOTO_BASE = "https://images.openfoodfacts.org/images/products/";
const ICONS = [
  [/חלב|יוגורט|גבינ|שמנת|קוטג|לבן|דני|מילקי|חמאה|מולר|אשל|גיל |ביו /, "🥛"],
  [/שוקולד|ביסלי|במבה|חטיף|עוגי|ופל|סוכרי|ממתק|צ'יפס|ציפס|דובונ|מסטיק|קליק|בייגל|פריכי/, "🍫"],
  [/קפה|נס |תה |ויסוצקי|חליטה/, "☕"],
  [/מיץ|משקה|קולה|ספרייט|סודה|מים |מי |בירה|יין|ספרינג|פריגת|נביעות|שוופס|פאנטה/, "🥤"],
  [/לחם|פיתה|לחמני|חלה|טורטיה|באגט|פרוס/, "🍞"],
  [/עוף|בקר|בשר|נקניק|שניצל|כבד|הודו|קבב|המבורגר|פסטרמה/, "🍗"],
  [/דג|טונה|סלמון|סרדינ|פורל|אמנון|הרינג/, "🐟"],
  [/ביצ/, "🥚"],
  [/פסטה|ספגטי|אטרי|פתיתים|אורז|קוסקוס|קמח|דגני|קורנפלקס|שיבולת|גרנולה/, "🌾"],
  [/שמן|זית|טחינה|קטשופ|מיונז|רוטב|חומץ|תבלין|מלח|פלפל |פפריקה|כמון|סוכר|דבש|ריבה|ממרח/, "🫙"],
  [/שימור|שימורי|תירס|אפונה|חומוס|שעועית|עדשים|מלפפון חמוץ|זיתים/, "🥫"],
  [/גלידה|קפוא|קפואים|ארטיק/, "🍦"],
  [/סבון|שמפו|מרכך|דאודורנט|משחת שיניים|מברשת|קרם|תחבוש|טמפונ|גילוח|מגבוני|חיתול|האגיס|פרסיל|אבקת כביסה|נוזל כביסה|כביסה/, "🧴"],
  [/ניקוי|אקונומיקה|סנו|מסיר|מרסס|כלים|נייר טואלט|מגבות נייר|ניילון|שקיות|אלומיניום|ספוג/, "🧽"],
  [/תינוק|סימילאק|מטרנה|נוטרילון/, "🍼"],
  [/חתול|כלב|פריסקיז|ויסקס|פדיגרי/, "🐾"],
  [/פרי|ירק|תפוח|בננ|עגבני|מלפפון|גזר|בצל|תפוז|אבוקדו/, "🥕"],
];
function iconFor(name) {
  for (const [re, icon] of ICONS) if (re.test(name)) return icon;
  return "🛒";
}
// A small square: the product's photo when the open database has one, otherwise an icon.
function thumb(code, name) {
  const box = document.createElement("span");
  box.className = "thumb";
  box.setAttribute("aria-hidden", "true");
  const p = products && products.get(code);
  const icon = document.createElement("span");
  icon.textContent = iconFor(name);
  box.appendChild(icon);
  if (p && p.photo) {
    // The photo sits in the box hidden, and replaces the icon only once it has loaded.
    const img = new Image();
    img.alt = "";
    img.hidden = true;
    img.referrerPolicy = "no-referrer";
    img.onload = () => { icon.remove(); img.hidden = false; };
    img.onerror = () => img.remove();
    img.src = PHOTO_BASE + p.photo;
    box.appendChild(img);
  }
  return box;
}
function makerOf(code) {
  const p = products && products.get(code);
  return p ? p.maker : "";
}

function loadProducts() {
  if (!loading) {
    loading = Promise.all([
      fetch("data/products.json", FRESH).then((r) => r.json()),
      fetch("data/meta.json", FRESH).then((r) => r.json()).catch(() => null),
    ]).then(([raw, meta]) => {
      products = new Map();
      for (const [code, v] of Object.entries(raw)) {
        const [name, stores, maker = "", photo = ""] = Array.isArray(v) ? v : [v, 0];
        products.set(code, { name, stores, maker, photo, norm: normalize(name) });
      }
      render(); // the list can now show photos and makers
      if (meta) {
        // Only the chains whose files were downloaded this time.
        const NAMES = { shufersal: "שופרסל", ramilevy: "רמי לוי", tivtaam: "טיב טעם", osherad: "אושר עד", hazihinam: "חצי חינם" };
        const ok = Object.entries(meta.chains || {}).filter(([, r]) => r.ok > 0).map(([k]) => NAMES[k] || k);
        $("dataInfo").textContent = `${ok.join(" · ")} · מחירים מ-${formatDate(meta.built)}`;
      }
    });
  }
  return loading;
}

function formatDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? `${+m[3]}.${+m[2]}` : s;
}

/* ---------- search ---------- */
function search(text) {
  const t = normalize(text);
  if (!t) return [];
  const digits = t.replace(/\s/g, "");
  if (/^\d{7,14}$/.test(digits)) {
    const code = digits.replace(/^0+/, "");
    const p = products.get(code);
    return p ? [[code, p]] : [];
  }
  if (t.length < 2) return [];
  const words = t.split(" ");
  const hits = [];
  for (const [code, p] of products) {
    if (words.every((w) => p.norm.includes(w))) hits.push([code, p]);
  }
  // Products whose name starts with the search come first, then the most widely sold.
  hits.sort((a, b) =>
    (b[1].norm.startsWith(words[0]) - a[1].norm.startsWith(words[0])) ||
    (b[1].stores - a[1].stores)
  );
  return hits.slice(0, MAX_HITS);
}

let searchTimer = 0;
$("q").addEventListener("input", () => {
  $("clearQ").hidden = !$("q").value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 120);
});
$("q").addEventListener("focus", () => { loadProducts(); });
$("q").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const first = $("hits").querySelector(".hit");
    if (first) first.click();
  } else if (e.key === "Escape") {
    clearSearch();
  }
});
$("clearQ").addEventListener("click", () => { clearSearch(); $("q").focus(); });

function clearSearch() {
  $("q").value = "";
  $("clearQ").hidden = true;
  $("hits").hidden = true;
  $("hint").textContent = "";
}

async function runSearch() {
  const text = $("q").value;
  if (!products) {
    $("hint").textContent = "טוען את רשימת המוצרים…";
    await loadProducts();
    if (text !== $("q").value) return;
  }
  const hits = search(text);
  const ul = $("hits");
  ul.innerHTML = "";
  if (!normalize(text)) { ul.hidden = true; $("hint").textContent = ""; return; }
  if (!hits.length) {
    ul.hidden = true;
    $("hint").textContent = /^\d+$/.test(text.trim())
      ? "הברקוד לא נמצא באף סניף באזור."
      : "לא נמצא מוצר כזה. נסי מילה אחרת או קצרה יותר.";
    return;
  }
  $("hint").textContent = hits.length === MAX_HITS ? "מוצגות התוצאות הנפוצות. אפשר להוסיף מילה כדי לדייק." : "";
  const inList = new Set(basket.map((b) => b.code));
  for (const [code, p] of hits) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "hit" + (inList.has(code) ? " in-list" : "");
    btn.innerHTML = `<span class="txt"><span class="name"></span><span class="meta"></span></span><span class="add" aria-hidden="true"></span>`;
    btn.querySelector(".name").textContent = p.name;
    btn.querySelector(".meta").textContent =
      (p.maker ? `${p.maker} · ` : "") + `נמכר ב-${p.stores} סניפים`;
    btn.prepend(thumb(code, p.name));
    btn.querySelector(".add").textContent = inList.has(code) ? "✓" : "+";
    btn.setAttribute("aria-label", `הוספת ${p.name} לרשימה`);
    btn.addEventListener("click", () => addItem(code, p.name));
    li.appendChild(btn);
    ul.appendChild(li);
  }
  ul.hidden = false;
}

/* ---------- list actions ---------- */
function addItem(code, name) {
  const existing = basket.find((b) => b.code === code);
  if (existing) existing.qty += 1;
  else basket.push({ code, name, qty: 1 });
  saveBasket();
  render();
  clearSearch();
  showToast(existing ? `${name}: כמות ${existing.qty}` : `נוסף לרשימה: ${name}`);
  $("q").focus();
}

function changeQty(code, delta) {
  const item = basket.find((b) => b.code === code);
  if (!item) return;
  item.qty = Math.min(99, item.qty + delta);
  if (item.qty <= 0) return removeItem(code);
  saveBasket();
  render();
}

function removeItem(code) {
  const idx = basket.findIndex((b) => b.code === code);
  if (idx < 0) return;
  const [removed] = basket.splice(idx, 1);
  saveBasket();
  render();
  showToast(`הוסר: ${removed.name}`, () => {
    basket.splice(Math.min(idx, basket.length), 0, removed);
    saveBasket();
    render();
  });
}

$("clearAll").addEventListener("click", () => {
  if (!basket.length) return;
  const before = basket.slice();
  basket = [];
  saveBasket();
  render();
  showToast("הרשימה נוקתה", () => { basket = before; saveBasket(); render(); });
});

/* ---------- drawing the list ---------- */
function render() {
  const ul = $("basket");
  ul.innerHTML = "";
  for (const item of basket) {
    const li = document.createElement("li");
    li.className = "item";
    li.innerHTML = `
      <span class="txt"><span class="name"></span><span class="code"></span></span>
      <span class="qty">
        <button type="button" data-d="1" aria-label="עוד אחד">+</button>
        <output aria-live="polite"></output>
        <button type="button" data-d="-1" aria-label="אחד פחות">−</button>
      </span>
      <button type="button" class="remove" aria-label="הסרה מהרשימה">✕</button>`;
    li.querySelector(".name").textContent = item.name;
    const maker = makerOf(item.code);
    li.querySelector(".code").textContent = maker || item.code;
    li.prepend(thumb(item.code, item.name));
    li.querySelector("output").textContent = item.qty;
    li.querySelectorAll(".qty button").forEach((b) =>
      b.addEventListener("click", () => changeQty(item.code, +b.dataset.d)));
    li.querySelector(".remove").addEventListener("click", () => removeItem(item.code));
    ul.appendChild(li);
  }
  const units = basket.reduce((s, b) => s + b.qty, 0);
  $("count").textContent = basket.length ? `${basket.length} מוצרים · ${units} יחידות` : "";
  $("empty").hidden = basket.length > 0;
  $("clearAll").hidden = basket.length === 0;
}

/* ---------- small notice with "undo" ---------- */
let toastTimer = 0;
function showToast(text, undo) {
  const t = $("toast");
  t.innerHTML = "<span></span>";
  t.firstChild.textContent = text;
  if (undo) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "ביטול";
    b.addEventListener("click", () => { undo(); t.hidden = true; });
    t.appendChild(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, undo ? 5000 : 2200);
}

render();
loadProducts();
