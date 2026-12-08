// סל חכם – stage 6: travel settings and the cost of driving to a store and back
"use strict";

const SETTINGS_KEY = "settings.v1";
// Starting values; the user can change them. The fuel price is only an example value.
const DEFAULT_SETTINGS = { byCar: true, kmPerL: 12, fuelPrice: 7.5 };

app.settings = loadSettings();

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY)) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Round trip cost in ₪ for a store `km` (one way, driving estimate) away. */
app.travelCost = (km) => {
  const s = app.settings;
  if (!s.byCar) return 0;
  return (2 * km / s.kmPerL) * s.fuelPrice;
};

const fmt2 = (n) => n.toLocaleString("he-IL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function fillForm() {
  $("byCar").checked = app.settings.byCar;
  $("kmPerL").value = app.settings.kmPerL;
  $("fuelPrice").value = app.settings.fuelPrice;
  syncDisabled();
  showExample();
}

function syncDisabled() {
  const on = $("byCar").checked;
  for (const id of ["kmPerL", "fuelPrice"]) {
    $(id).disabled = !on;
    $(id).closest(".field").classList.toggle("off", !on);
  }
}

function showExample() {
  const s = app.settings;
  const box = $("travelExample");
  if (!s.byCar) {
    box.innerHTML = "<strong>בלי רכב:</strong> ההשוואה תתחשב רק במחיר הסל.";
    return;
  }
  const km = 5;
  const liters = (2 * km) / s.kmPerL;
  box.innerHTML =
    `<strong>דוגמה:</strong> סניף במרחק ${km} ק"מ = ${2 * km} ק"מ הלוך וחזור.<br>` +
    `${2 * km} ÷ ${s.kmPerL} = ${liters.toFixed(2)} ליטר × ${fmt2(s.fuelPrice)} ₪ = <strong>${fmt2(liters * s.fuelPrice)} ₪ נסיעה</strong>`;
}

function readForm() {
  const kmPerL = parseFloat($("kmPerL").value);
  const fuelPrice = parseFloat($("fuelPrice").value);
  const byCar = $("byCar").checked;
  const err = $("settingsError");
  if (byCar && (!(kmPerL >= 3 && kmPerL <= 40) || !(fuelPrice >= 3 && fuelPrice <= 15))) {
    err.textContent = !(kmPerL >= 3 && kmPerL <= 40)
      ? "צריכת הדלק צריכה להיות בין 3 ל-40 ק\"מ לליטר."
      : "מחיר הדלק צריך להיות בין 3 ל-15 ₪ לליטר.";
    err.hidden = false;
    return;
  }
  err.hidden = true;
  app.settings = {
    byCar,
    kmPerL: byCar ? kmPerL : app.settings.kmPerL,
    fuelPrice: byCar ? fuelPrice : app.settings.fuelPrice,
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(app.settings));
  syncDisabled();
  showExample();
}

$("settingsForm").addEventListener("input", readForm);
$("settingsForm").addEventListener("submit", (e) => e.preventDefault());
fillForm();
