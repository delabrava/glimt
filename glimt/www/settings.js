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


function entityHint(id) {
  const e = ENT.entities.find((x) => x.id === id);
  if (!id) return "";
  if (!e) return "⚠ Finns inte i Home Assistant";
  return `${e.name}: ${e.state}${e.unit ? " " + e.unit : ""}${e.area ? " · " + e.area : ""}`;
}

function input(f, value, idx) {
  const attrs = f.text ? "" : `data-dom="${f.domains.join(",")}" placeholder="Skriv för att söka…"`;
  const data = f.list ? `data-list="${f.key}"` : `data-key="${f.key}"`;
  const el = `<input type="text" ${data} ${attrs} value="${esc(value)}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">`;
  return f.text ? el : `<div class="ac-wrap">${el}</div>`;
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
  const auto = new Set(ENT.auto_hidden || []);
  const hidden = new Set(SET.hidden_entities);
  const inArea = new Set(ENT.areas.flatMap((a) => a.entities));
  const box = (e) => `<label class="ent"><input type="checkbox" data-ent="${esc(e.id)}" ${hidden.has(e.id) ? "" : "checked"}> ${esc(e.name)}</label>`;

  const rows = ENT.areas.map((a) => {
    const ents = a.entities.map((id) => byId[id]).filter(Boolean);
    const shown = ents.filter((e) => !auto.has(e.id));
    const dom = (e) => e.id.split(".")[0];
    const lights = shown.filter((e) => dom(e) === "light");
    const temps = shown.filter((e) => dom(e) === "sensor" && e.dc === "temperature");
    const hums = shown.filter((e) => dom(e) === "sensor" && e.dc === "humidity");
    const other = shown.filter((e) => ["switch", "cover", "fan"].includes(dom(e)));
    const autoHidden = ents.filter((e) => auto.has(e.id) && ["light", "switch", "cover", "fan", "sensor"].includes(dom(e)));

    const parts = [];
    if (lights.length) parts.push(`<div class="ent-group"><span>Lampor</span>${lights.map(box).join("")}</div>`);
    if (temps.length) {
      const chosen = SET.room_temp[a.id] && temps.some((t) => t.id === SET.room_temp[a.id]) ? SET.room_temp[a.id] : temps[0].id;
      parts.push(`<div class="ent-group"><span>Temperatur</span>${temps.length > 1
        ? `<select data-room-temp="${esc(a.id)}">${temps.map((t) => `<option value="${esc(t.id)}" ${t.id === chosen ? "selected" : ""}>${esc(t.name)} (${esc(t.state)} ${esc(t.unit)})</option>`).join("")}</select>`
        : `<span class="ent">${esc(temps[0].name)}</span>`}</div>`);
    }
    if (hums.length) parts.push(`<div class="ent-group"><span>Luftfuktighet</span>${hums.map(box).join("")}</div>`);
    if (other.length) parts.push(`<div class="ent-group"><span>Övrigt</span>${other.map(box).join("")}</div>`);
    if (autoHidden.length) parts.push(`<div class="ent-group auto"><span>Döljs automatiskt</span>
      <span class="ent">${autoHidden.map((e) => esc(e.name)).join(", ")}</span>
      <span class="why">Konfiguration eller diagnostik, eller gömda i Home Assistant.</span></div>`);

    return `<div class="area"><label class="area-head"><input type="checkbox" data-area="${esc(a.id)}" ${SET.hidden_areas.includes(a.id) ? "" : "checked"}> ${esc(a.name)}</label>
      <div class="area-ents">${parts.join("") || "Inga lampor eller givare i det här rummet."}</div></div>`;
  });
  const lonely = ENT.entities.filter((e) => e.id.startsWith("light.") && !inArea.has(e.id) && !auto.has(e.id));
  if (lonely.length) rows.push(`<div class="area"><div class="area-head">⚠ Lampor som inte ligger i något rum</div>
    <div class="area-ents">${lonely.map((e) => esc(e.name)).join(", ")}<br>De syns inte i Glimt. Lägg dem i ett rum under Inställningar → Områden, etiketter och zoner i Home Assistant.</div></div>`);
  return `<fieldset><legend>Rum</legend><p class="help">Rummen och vad som ligger i dem hämtas från Home Assistant.
    Bocka ur det du inte vill se i Glimt. Det ändrar ingenting i Home Assistant.</p>${rows.join("")}</fieldset>`;
}

function renderSettings() {
  $("settings").innerHTML = `<div class="settings"><h1 class="serif">Inställningar</h1>
    <p class="help">Börja skriva ett namn eller ett entitets-id så får du förslag.</p>
    ${areasHTML()}
    ${FIELDS.map((g) => `<fieldset><legend>${esc(g.title)}</legend>${g.help ? `<p class="help">${esc(g.help)}</p>` : ""}${g.fields.map(fieldHTML).join("")}</fieldset>`).join("")}
    <div class="save-bar"><a class="btn" href="#">Avbryt</a><button class="btn primary" data-s-act="save">Spara</button></div></div>`;
}

function collect() {
  const s = { ...SET, hidden_areas: [] };
  document.querySelectorAll("#settings [data-key]").forEach((el) => { s[el.dataset.key] = el.value.trim(); });
  for (const f of FIELDS.flatMap((g) => g.fields).filter((f) => f.list)) {
    s[f.key] = [...document.querySelectorAll(`#settings [data-list="${f.key}"]`)].map((el) => el.value.trim()).filter(Boolean);
  }
  document.querySelectorAll("#settings [data-area]").forEach((el) => { if (!el.checked) s.hidden_areas.push(el.dataset.area); });
  // Dolda entiteter: behåll de som inte visas i listan, lägg till de urbockade
  const listed = [...document.querySelectorAll("#settings [data-ent]")];
  const listedIds = new Set(listed.map((el) => el.dataset.ent));
  s.hidden_entities = [...SET.hidden_entities.filter((id) => !listedIds.has(id)),
    ...listed.filter((el) => !el.checked).map((el) => el.dataset.ent)];
  s.room_temp = { ...SET.room_temp };
  document.querySelectorAll("#settings [data-room-temp]").forEach((el) => { s.room_temp[el.dataset.roomTemp] = el.value; });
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
function updateHint(inp) {
  const box = inp.closest(".multi") || inp.closest(".ac-wrap");
  const hint = box?.nextElementSibling;
  if (hint?.classList.contains("hint")) hint.textContent = entityHint(inp.value.trim());
}
$("settings").addEventListener("change", (ev) => { if (ev.target.dataset.dom) updateHint(ev.target); });

// --- Egen förslagslista (webbläsarens <datalist> fungerar inte i HA-appen) ---
let ac = null; // { input, list, items, active }

function acMatches(inp) {
  const doms = inp.dataset.dom.split(",");
  const words = inp.value.toLowerCase().split(/\s+/).filter(Boolean);
  return ENT.entities.filter((e) => doms.includes(e.id.split(".")[0])).filter((e) => {
    const hay = `${e.id} ${e.name} ${e.area}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  }).slice(0, 40);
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
    renderSettings();
    window.scrollTo(0, 0);
  } else {
    refresh();
  }
}
window.addEventListener("hashchange", route);
if (location.hash) route();
