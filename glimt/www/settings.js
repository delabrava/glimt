// Glimt – inställningssidan (öppnas via #installningar).
// Här väljer man vilka entiteter som är vad, och ser hur rummen i HA är indelade.

const FIELDS = [
  { title: "Väder", fields: [
    { key: "weather", label: "Väder (ikon)", domains: ["weather"] },
    { key: "outdoor_temp", label: "Utetemperatur", domains: ["sensor"] },
    { key: "indoor_temp", label: "Innetemperatur", domains: ["sensor"] },
  ] },
  { title: "Etiketter överst", help: "Små etiketter under klockan, till exempel post och sopkärl. Inne, elpris, antal hemma och soluppgång visas automatiskt.",
    fields: [{ key: "chips", label: "Sensorer", domains: ["sensor", "binary_sensor"], list: true }] },
  { title: "Energi", fields: [
    { key: "price", label: "Elpris (t.ex. Nordpool)", domains: ["sensor"] },
    { key: "power", label: "Förbrukning just nu", domains: ["sensor"] },
    { key: "solar", label: "Solceller just nu", domains: ["sensor"] },
  ] },
  { title: "Värmepump", fields: [
    { key: "pump_name", label: "Namn", text: true },
    { key: "pump_entities", label: "Värden att visa (de fyra första syns på startsidan)", domains: ["sensor", "binary_sensor", "climate"], list: true },
  ] },
  { title: "Bil", fields: [
    { key: "car_name", label: "Namn", text: true },
    { key: "car_battery", label: "Batteri", domains: ["sensor"] },
    { key: "car_range", label: "Räckvidd", domains: ["sensor"] },
    { key: "car_charging", label: "Laddning", domains: ["sensor", "binary_sensor"] },
    { key: "car_lock", label: "Lås", domains: ["lock"] },
    { key: "car_climate", label: "Starta klimat", domains: ["button", "switch", "climate"] },
    { key: "car_entities", label: "Fler värden i popupen", domains: ["sensor", "binary_sensor", "device_tracker"], list: true },
  ] },
  { title: "Dagsbrief", fields: [{ key: "brief", label: "Sensor med texten", domains: ["sensor", "input_text"] }] },
];

let SET = null, ENT = null;

function datalistId(domains) { return "dl-" + domains.join("-"); }

function entityHint(id) {
  const e = ENT.entities.find((x) => x.id === id);
  if (!id) return "";
  if (!e) return "⚠ Finns inte i Home Assistant";
  return `${e.name}: ${e.state}${e.unit ? " " + e.unit : ""}${e.area ? " · " + e.area : ""}`;
}

function input(f, value, idx) {
  const attrs = f.text ? "" : `list="${datalistId(f.domains)}" placeholder="${f.domains[0]}.…" autocomplete="off"`;
  const data = f.list ? `data-list="${f.key}"` : `data-key="${f.key}"`;
  return `<input type="text" ${data} ${attrs} value="${esc(value)}" ${idx != null ? `data-idx="${idx}"` : ""}>`;
}

function fieldHTML(f) {
  if (f.list) {
    const vals = SET[f.key].length ? SET[f.key] : [""];
    return `<div class="f"><label>${esc(f.label)}</label>
      ${vals.map((v) => `<div class="multi">${input(f, v)}<button class="btn" data-s-act="remove">${icon("close")}</button></div>
        <div class="hint">${esc(entityHint(v))}</div>`).join("")}
      <div><button class="btn" data-s-act="add" data-key="${f.key}">+ Lägg till</button></div></div>`;
  }
  return `<div class="f"><label>${esc(f.label)}</label>${input(f, SET[f.key])}
    ${f.text ? "" : `<div class="hint">${esc(entityHint(SET[f.key]))}</div>`}</div>`;
}

function areasHTML() {
  const byId = Object.fromEntries(ENT.entities.map((e) => [e.id, e]));
  const inArea = new Set(ENT.areas.flatMap((a) => a.entities));
  const rows = ENT.areas.map((a) => {
    const ents = a.entities.map((id) => byId[id]).filter(Boolean);
    const lights = ents.filter((e) => e.id.startsWith("light."));
    const temps = ents.filter((e) => e.dc === "temperature" && e.id.startsWith("sensor."));
    const other = ents.filter((e) => /^(switch|cover|lock|fan)\./.test(e.id));
    const parts = [];
    if (lights.length) parts.push(`<b>${lights.length} ${lights.length === 1 ? "lampa" : "lampor"}:</b> ${lights.map((e) => esc(e.name)).join(", ")}`);
    if (temps.length) parts.push(`<b>Temperatur:</b> ${temps.map((e) => esc(e.name)).join(", ")}${temps.length > 1 ? " (den första visas)" : ""}`);
    if (other.length) parts.push(`<b>Övrigt:</b> ${other.map((e) => esc(e.name)).join(", ")}`);
    return `<div class="area"><label class="area-head"><input type="checkbox" data-area="${esc(a.id)}" ${SET.hidden_areas.includes(a.id) ? "" : "checked"}> ${esc(a.name)}</label>
      <div class="area-ents">${parts.join("<br>") || "Inga lampor eller givare i det här rummet."}</div></div>`;
  });
  const lonely = ENT.entities.filter((e) => e.id.startsWith("light.") && !inArea.has(e.id));
  if (lonely.length) rows.push(`<div class="area"><div class="area-head">⚠ Lampor som inte ligger i något rum</div>
    <div class="area-ents">${lonely.map((e) => esc(e.name)).join(", ")}<br>De syns inte i Glimt. Lägg dem i ett rum under Inställningar → Enheter och tjänster i Home Assistant.</div></div>`);
  return `<fieldset><legend>Rum</legend><p class="help">Rummen hämtas från Home Assistant. Bocka ur de du inte vill se.</p>${rows.join("")}</fieldset>`;
}

function renderSettings() {
  const domainSets = [...new Set(FIELDS.flatMap((g) => g.fields).filter((f) => !f.text).map((f) => f.domains.join(",")))];
  const lists = domainSets.map((ds) => {
    const doms = ds.split(",");
    const opts = ENT.entities.filter((e) => doms.includes(e.id.split(".")[0]))
      .map((e) => `<option value="${esc(e.id)}">${esc(e.name)}${e.area ? " · " + esc(e.area) : ""}</option>`).join("");
    return `<datalist id="${datalistId(doms)}">${opts}</datalist>`;
  }).join("");
  $("settings").innerHTML = `<div class="settings"><h1 class="serif">Inställningar</h1>
    <p class="help">Börja skriva ett namn eller ett entitets-id så får du förslag.</p>
    ${areasHTML()}
    ${FIELDS.map((g) => `<fieldset><legend>${esc(g.title)}</legend>${g.help ? `<p class="help">${esc(g.help)}</p>` : ""}${g.fields.map(fieldHTML).join("")}</fieldset>`).join("")}
    ${lists}
    <div class="save-bar"><a class="btn" href="#">Avbryt</a><button class="btn primary" data-s-act="save">Spara</button></div></div>`;
}

function collect() {
  const s = { ...SET, hidden_areas: [] };
  document.querySelectorAll("#settings [data-key]").forEach((el) => { s[el.dataset.key] = el.value.trim(); });
  for (const f of FIELDS.flatMap((g) => g.fields).filter((f) => f.list)) {
    s[f.key] = [...document.querySelectorAll(`#settings [data-list="${f.key}"]`)].map((el) => el.value.trim()).filter(Boolean);
  }
  document.querySelectorAll("#settings [data-area]").forEach((el) => { if (!el.checked) s.hidden_areas.push(el.dataset.area); });
  return s;
}

$("settings").addEventListener("click", async (ev) => {
  const el = ev.target.closest("[data-s-act]");
  if (!el) return;
  const act = el.dataset.sAct;
  if (act === "add") { SET = collect(); SET[el.dataset.key].push(""); renderSettings(); }
  if (act === "remove") { el.closest(".multi").querySelector("input").value = ""; SET = collect(); renderSettings(); }
  if (act === "save") {
    el.disabled = true;
    try { await api("settings", collect()); location.hash = ""; }
    catch (err) { el.disabled = false; alert("Kunde inte spara: " + err.message); }
  }
});
$("settings").addEventListener("change", (ev) => {
  const hint = ev.target.closest(".multi")?.nextElementSibling || ev.target.nextElementSibling;
  if (hint?.classList.contains("hint")) hint.textContent = entityHint(ev.target.value.trim());
});

async function route() {
  const inSettings = location.hash === "#installningar";
  $("home").hidden = inSettings;
  $("settings").hidden = !inSettings;
  if (inSettings) {
    $("settings").innerHTML = `<p class="help">Hämtar…</p>`;
    [SET, ENT] = await Promise.all([api("settings"), api("entities")]);
    renderSettings();
    window.scrollTo(0, 0);
  } else {
    refresh();
  }
}
window.addEventListener("hashchange", route);
if (location.hash) route();
