// Glimt – inställningssidan (öppnas via #installningar).
// Här väljer man vilka rum som visas och vad de innehåller, och vilka entiteter som är vad.

const FIELDS = [
  { title: "Väder", fields: [
    { key: "weather", label: "Väder (ikon)", domains: ["weather"] },
    { key: "outdoor_temp", label: "Utetemperatur", domains: ["sensor"] },
    { key: "indoor_temp", label: "Innetemperatur", domains: ["sensor"] },
  ] },
  { title: "Etiketter överst", help: "Små etiketter under klockan, till exempel post och sopkärl. Inne, elpris, antal hemma och soluppgång visas automatiskt.",
    fields: [{ key: "chips", label: "Sensorer", domains: ["sensor", "binary_sensor"], list: true }] },
  { title: "Energi", fields: [
    { key: "price", label: "Elpris just nu (sensor, valfri med Tibber)", domains: ["sensor"] },
    { key: "price_tibber", label: "Prisdiagram från Tibber (åtgärden tibber.get_prices)", check: true },
    { key: "price_tibber_home", label: "Hem i Tibber (bara om du har flera, annars tomt)", text: true },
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
let ROOMS = [];            // rummen som de ser ut i formuläret just nu
const OPEN = new Set();    // rum som är utfällda

const SLOTS = [
  { key: "temp", label: "Temperatur", dc: "temperature" },
  { key: "humidity", label: "Luftfuktighet", dc: "humidity" },
  { key: "air", label: "Luftkvalitet", dc: "carbon_dioxide,aqi,pm25,pm10,pm1,volatile_organic_compounds,volatile_organic_compounds_parts" },
];


// Text under ett fält. Med room: varna om entiteten inte ligger i det rummet i HA.
function hintInfo(id, room = "") {
  const e = ENT.entities.find((x) => x.id === id);
  if (!id) return { text: "", warn: "" };
  if (!e) return { text: "", warn: "⚠ Finns inte i Home Assistant" };
  const text = `${e.name}: ${e.state}${e.unit ? " " + e.unit : ""}${e.area ? " · " + e.area : ""}`;
  let warn = "";
  if (room && e.area !== room) {
    warn = e.area ? `⚠ Ligger i ${e.area} i Home Assistant, inte i ${room}` : `⚠ Ligger inte i något rum i Home Assistant`;
  }
  return { text, warn };
}
function entityHint(id, room = "") {
  const h = hintInfo(id, room);
  return [h.text, h.warn].filter(Boolean).join(" ");
}
function hintHTML(id, room = "") {
  const h = hintInfo(id, room);
  return `<div class="hint">${esc(h.text)}${h.warn ? `<span class="warn">${esc(h.warn)}</span>` : ""}</div>`;
}
// Antal valda entiteter i ett rum som ligger i ett annat rum (eller inget) i HA
function roomMismatches(r) {
  return [...SLOTS.map((sl) => r[sl.key]), ...r.lights].filter(Boolean).filter((id) => hintInfo(id, r.name).warn).length;
}

function input(f, value, idx) {
  const attrs = f.text ? "" : `data-dom="${f.domains.join(",")}" placeholder="Skriv för att söka…"`;
  const data = f.list ? `data-list="${f.key}"` : `data-key="${f.key}"`;
  const el = `<input type="text" ${data} ${attrs} value="${esc(value)}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">`;
  return f.text ? el : `<div class="ac-wrap">${el}</div>`;
}

function fieldHTML(f) {
  if (f.check) {
    return `<div class="f"><label class="ent show"><input type="checkbox" data-check="${f.key}" ${SET[f.key] ? "checked" : ""}> ${esc(f.label)}</label></div>`;
  }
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

function searchInput(attrs, value) {
  return `<div class="ac-wrap"><input type="text" ${attrs} value="${esc(value)}" placeholder="Skriv för att söka…"
    autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false"></div>`;
}

function roomSummary(r) {
  if (!r.enabled) return "Visas inte";
  const n = r.lights.filter(Boolean).length;
  const parts = [n ? `${n} ${n === 1 ? "lampa" : "lampor"}` : "Inga lampor"];
  for (const sl of SLOTS) if (r[sl.key]) parts.push(sl.label.toLowerCase());
  return parts.join(" · ");
}

function sumHTML(r) {
  const n = r.enabled ? roomMismatches(r) : 0;
  return esc(roomSummary(r)) + (n ? `<span class="warn"> · ⚠ ${n} utanför rummet</span>` : "");
}

function roomsHTML() {
  const rows = ROOMS.map((r) => {
    const area = `data-area-name="${esc(r.name)}"`;
    const slots = SLOTS.map((sl) => `<div class="f"><label>${sl.label}</label>
      ${searchInput(`data-room-slot="${sl.key}" data-dom="sensor" data-dc="${sl.dc}" ${area}`, r[sl.key])}
      ${hintHTML(r[sl.key], r.name)}</div>`).join("");
    const lights = r.lights.map((id) => `<div class="multi">
        ${searchInput(`data-room-light data-dom="light,switch" ${area}`, id)}
        <button class="btn" data-s-act="remove" aria-label="Ta bort">${icon("close")}</button></div>
      ${hintHTML(id, r.name)}`).join("");
    return `<details class="room-cfg${r.enabled ? "" : " off"}" data-room="${esc(r.id)}" ${OPEN.has(r.id) ? "open" : ""}>
      <summary><span class="rc-name">${esc(r.name)}${r.new ? ' <span class="tag">Ny</span>' : ""}</span>
        <span class="rc-sum">${sumHTML(r)}</span></summary>
      <div class="rc-body">
        <label class="ent show"><input type="checkbox" data-room-enabled ${r.enabled ? "checked" : ""}> Visa rummet i Glimt</label>
        ${slots}
        <div class="f"><label>Lampor</label>${lights || '<div class="hint">Inga lampor valda.</div>'}
          <div><button class="btn" data-s-act="add-light">+ Lägg till lampa</button></div></div>
      </div></details>`;
  });
  return `<fieldset><legend>Rum</legend><p class="help">Alla rum från Home Assistant. Tryck på ett rum för att välja om det
    ska visas, och vilken temperatur-, luftfuktighets- och luftkvalitetsgivare och vilka lampor det har.
    Nya rum får ett förslag utifrån vad som ligger i rummet i HA. Inget ändras i Home Assistant.</p>${rows.join("") || "<p class=\"help\">Inga rum hittades i Home Assistant.</p>"}</fieldset>`;
}

function renderSettings() {
  $("settings").innerHTML = `<div class="settings"><h1 class="serif">Inställningar</h1>
    <p class="help">Börja skriva ett namn eller ett entitets-id så får du förslag.</p>
    ${roomsHTML()}
    ${FIELDS.map((g) => `<fieldset><legend>${esc(g.title)}</legend>${g.help ? `<p class="help">${esc(g.help)}</p>` : ""}${g.fields.map(fieldHTML).join("")}</fieldset>`).join("")}
    <div class="save-bar"><a class="btn" href="#">Avbryt</a><button class="btn primary" data-s-act="save">Spara</button></div></div>`;
}

function collect() {
  const s = { ...SET };
  document.querySelectorAll("#settings [data-key]").forEach((el) => { s[el.dataset.key] = el.value.trim(); });
  document.querySelectorAll("#settings [data-check]").forEach((el) => { s[el.dataset.check] = el.checked ? "1" : ""; });
  for (const f of FIELDS.flatMap((g) => g.fields).filter((f) => f.list)) {
    s[f.key] = [...document.querySelectorAll(`#settings [data-list="${f.key}"]`)].map((el) => el.value.trim()).filter(Boolean);
  }
  OPEN.clear();
  for (const el of document.querySelectorAll("#settings details[data-room]")) {
    const r = ROOMS.find((x) => x.id === el.dataset.room);
    if (el.open) OPEN.add(r.id);
    r.enabled = el.querySelector("[data-room-enabled]").checked;
    for (const sl of SLOTS) r[sl.key] = el.querySelector(`[data-room-slot="${sl.key}"]`).value.trim();
    r.lights = [...el.querySelectorAll("[data-room-light]")].map((i) => i.value.trim()).filter(Boolean);
  }
  s.rooms = Object.fromEntries(ROOMS.map((r) => [r.id, { enabled: r.enabled, temp: r.temp, humidity: r.humidity, air: r.air, lights: r.lights }]));
  return s;
}

$("settings").addEventListener("click", async (ev) => {
  const el = ev.target.closest("[data-s-act]");
  if (!el) return;
  const act = el.dataset.sAct;
  if (act === "add") { SET = collect(); SET[el.dataset.key].push(""); renderSettings(); }
  if (act === "remove") { el.closest(".multi").querySelector("input").value = ""; SET = collect(); renderSettings(); }
  if (act === "add-light") {
    const id = el.closest("details").dataset.room;
    SET = collect();
    ROOMS.find((r) => r.id === id).lights.push("");
    renderSettings();
    const inputs = document.querySelectorAll(`#settings details[data-room="${CSS.escape(id)}"] [data-room-light]`);
    inputs[inputs.length - 1]?.focus();
  }
  if (act === "save") {
    el.disabled = true;
    try { await api("settings", collect()); location.hash = ""; }
    catch (err) { el.disabled = false; alert("Kunde inte spara: " + err.message); }
  }
});
function updateHint(inp) {
  const box = inp.closest(".multi") || inp.closest(".ac-wrap");
  const hint = box?.nextElementSibling;
  if (hint?.classList.contains("hint")) hint.outerHTML = hintHTML(inp.value.trim(), inp.dataset.areaName || "");
  const det = inp.closest("details[data-room]");
  if (det) {
    collect();
    det.querySelector(".rc-sum").innerHTML = sumHTML(ROOMS.find((r) => r.id === det.dataset.room));
  }
}
$("settings").addEventListener("change", (ev) => {
  if (ev.target.dataset.dom) updateHint(ev.target);
  if ("roomEnabled" in ev.target.dataset) { SET = collect(); renderSettings(); }
});

// --- Egen förslagslista (webbläsarens <datalist> fungerar inte i HA-appen) ---
let ac = null; // { input, list, items, active }

// Sökträffar. I rummen visas entiteter från samma rum och med rätt typ först.
function acMatches(inp) {
  const doms = inp.dataset.dom.split(",");
  const dcs = (inp.dataset.dc || "").split(",").filter(Boolean);
  const area = inp.dataset.areaName || "";
  const words = inp.value.toLowerCase().split(/\s+/).filter(Boolean);
  const score = (e) => (area && e.area === area ? 2 : 0) + (dcs.includes(e.dc) ? 1 : 0);
  return ENT.entities.filter((e) => doms.includes(e.id.split(".")[0])).filter((e) => {
    const hay = `${e.id} ${e.name} ${e.area}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  }).sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, "sv")).slice(0, 40);
}

function acOpen(inp) {
  acClose();
  const items = acMatches(inp);
  const list = document.createElement("div");
  list.className = "ac-list";
  list.innerHTML = items.length
    ? items.map((e, i) => `<div class="ac-item" data-i="${i}"><b>${esc(e.name)}</b>
        <span>${esc(e.id)} · ${esc(e.state)}${e.unit ? " " + esc(e.unit) : ""}${e.area ? " · " + esc(e.area) : ""}</span></div>`).join("")
    : `<div class="ac-empty">Inga träffar</div>`;
  inp.parentElement.append(list);
  ac = { input: inp, list, items, active: -1 };
}

function acClose() {
  ac?.list.remove();
  ac = null;
}

function acPick(i) {
  const e = ac?.items[i];
  if (!e) return;
  ac.input.value = e.id;
  updateHint(ac.input);
  acClose();
}

function acMove(d) {
  if (!ac || !ac.items.length) return;
  ac.active = (ac.active + d + ac.items.length) % ac.items.length;
  ac.list.querySelectorAll(".ac-item").forEach((el, i) => el.classList.toggle("active", i === ac.active));
  ac.list.querySelector(".active")?.scrollIntoView({ block: "nearest" });
}

$("settings").addEventListener("focusin", (ev) => { if (ev.target.dataset.dom) acOpen(ev.target); });
$("settings").addEventListener("input", (ev) => { if (ev.target.dataset.dom) acOpen(ev.target); });
$("settings").addEventListener("focusout", (ev) => {
  if (ev.target.dataset.dom) setTimeout(() => { if (ac?.input === ev.target) { acClose(); updateHint(ev.target); } }, 200);
});
// pointerdown i stället för click: väljs innan fältet tappar fokus, fungerar med touch
$("settings").addEventListener("pointerdown", (ev) => {
  const item = ev.target.closest(".ac-item");
  if (item) { ev.preventDefault(); acPick(Number(item.dataset.i)); }
});
$("settings").addEventListener("keydown", (ev) => {
  if (!ac || ev.target !== ac.input) return;
  if (ev.key === "ArrowDown") { ev.preventDefault(); acMove(1); }
  else if (ev.key === "ArrowUp") { ev.preventDefault(); acMove(-1); }
  else if (ev.key === "Enter" && ac.active >= 0) { ev.preventDefault(); acPick(ac.active); }
  else if (ev.key === "Escape") acClose();
});

async function route() {
  const inSettings = location.hash === "#installningar";
  $("home").hidden = inSettings;
  $("settings").hidden = !inSettings;
  if (inSettings) {
    $("settings").innerHTML = `<p class="help">Hämtar…</p>`;
    [SET, ENT] = await Promise.all([api("settings"), api("entities")]);
    ROOMS = ENT.rooms.map((r) => ({ ...r, lights: [...r.lights] }));
    OPEN.clear();
    renderSettings();
    window.scrollTo(0, 0);
  } else {
    refresh();
  }
}
window.addEventListener("hashchange", route);
if (location.hash) route();
