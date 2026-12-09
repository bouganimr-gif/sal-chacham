// סל חכם – travel settings and the cost of getting to a store and back
"use strict";

const SETTINGS_KEY = "settings.v1";
// Starting values; the user can change them. Prices are only example values.
// mode: "fuel" (petrol/diesel car), "ev" (electric car), "none" (walking / bus: no travel cost)
const DEFAULT_SETTINGS = { mode: "fuel", kmPerL: 12, fuelPrice: 7.5, kwhPer100: 16, kwhPrice: 0.65 };

app.settings = loadSettings();

function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { /* ignore */ }
  const s = { ...DEFAULT_SETTINGS, ...saved };
  if (!saved.mode && saved.byCar === false) s.mode = "none"; // settings saved by the first version
  return withByCar(s);
}
function withByCar(s) { return { ...s, byCar: s.mode !== "none" }; }

/** Cost in ₪ of driving one kilometre. */
app.costPerKm = () => {
  const s = app.settings;
  if (s.mode === "fuel") return s.fuelPrice / s.kmPerL;
  if (s.mode === "ev") return (s.kwhPer100 / 100) * s.kwhPrice;
  return 0;
};
/** Round trip cost in ₪ for a store `km` (one way, driving estimate) away. */
app.travelCost = (km) => 2 * km * app.costPerKm();
/** Short description for the results screen. */
app.travelText = () => {
  const s = app.settings;
  if (s.mode === "fuel") return `${s.kmPerL} ק"מ לליטר, ${fmt2(s.fuelPrice)} ₪ לליטר`;
  if (s.mode === "ev") return `רכב חשמלי: ${s.kwhPer100} קוט"ש ל-100 ק"מ, ${fmt2(s.kwhPrice)} ₪ לקוט"ש`;
  return "";
};

const fmt2 = (n) => n.toLocaleString("he-IL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const FIELDS = ["kmPerL", "fuelPrice", "kwhPer100", "kwhPrice"];

function fillForm() {
  const s = app.settings;
  document.querySelector(`input[name="mode"][value="${s.mode}"]`).checked = true;
  for (const id of FIELDS) $(id).value = s[id];
  syncVisible();
  showExample();
}

function syncVisible() {
  const mode = app.settings.mode;
  document.querySelectorAll(".fuel-only").forEach((el) => (el.hidden = mode !== "fuel"));
  document.querySelectorAll(".ev-only").forEach((el) => (el.hidden = mode !== "ev"));
}

function showExample() {
  const s = app.settings;
  const box = $("travelExample");
  if (s.mode === "none") {
    box.innerHTML = "<strong>בלי עלות נסיעה:</strong> ההשוואה תתחשב רק במחיר הסל.";
    return;
  }
  const km = 5, trip = 2 * km;
  let calc;
  if (s.mode === "fuel") {
    const liters = trip / s.kmPerL;
    calc = `${trip} ÷ ${s.kmPerL} = ${liters.toFixed(2)} ליטר × ${fmt2(s.fuelPrice)} ₪`;
  } else {
    const kwh = (trip * s.kwhPer100) / 100;
    calc = `${trip} ק"מ × ${s.kwhPer100} ÷ 100 = ${kwh.toFixed(2)} קוט"ש × ${fmt2(s.kwhPrice)} ₪`;
  }
  box.innerHTML =
    `<strong>דוגמה:</strong> סניף במרחק ${km} ק"מ = ${trip} ק"מ הלוך וחזור.<br>` +
    `${calc} = <strong>${fmt2(app.travelCost(km))} ₪ נסיעה</strong>`;
}

// [id, min, max, error text]
const LIMITS = {
  fuel: [["kmPerL", 3, 40, 'צריכת הדלק צריכה להיות בין 3 ל-40 ק"מ לליטר.'],
         ["fuelPrice", 3, 15, "מחיר הדלק צריך להיות בין 3 ל-15 ₪ לליטר."]],
  ev: [["kwhPer100", 5, 40, 'צריכת החשמל צריכה להיות בין 5 ל-40 קוט"ש ל-100 ק"מ.'],
       ["kwhPrice", 0, 4, 'מחיר החשמל צריך להיות בין 0 ל-4 ₪ לקוט"ש.']],
  none: [],
};

function readForm() {
  const mode = document.querySelector('input[name="mode"]:checked').value;
  const err = $("settingsError");
  const next = { ...app.settings, mode };
  for (const [id, min, max, text] of LIMITS[mode]) {
    const v = parseFloat($(id).value);
    if (!(v >= min && v <= max)) {
      err.textContent = text;
      err.hidden = false;
      app.settings = withByCar({ ...app.settings, mode });
      syncVisible();
      return;
    }
    next[id] = v;
  }
  err.hidden = true;
  app.settings = withByCar(next);
  const { byCar, ...toSave } = app.settings;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(toSave));
  syncVisible();
  showExample();
}

$("settingsForm").addEventListener("input", readForm);
$("settingsForm").addEventListener("change", readForm);
$("settingsForm").addEventListener("submit", (e) => e.preventDefault());
fillForm();
