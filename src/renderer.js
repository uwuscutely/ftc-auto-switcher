"use strict";
const el = (id) => document.getElementById(id);
const names = ["host", "code", "mode", "atem", "companion", "atemTransition"];
let saved,
  current = {},
  program,
  pending = false,
  dirty = false;
let operation = "";
for (let index = 0; index < 2; index++) {
  for (const [key, title] of [
    ["raw", "Raw Field ID"],
    ["input", "HDMI"],
    ["page", "Page"],
    ["row", "Row"],
    ["column", "Column"],
  ]) {
    const label = document.createElement("label");
    label.textContent = title;
    const input = document.createElement(key === "input" ? "select" : "input");
    input.id = key + index;
    if (key === "input")
      for (let n = 1; n <= 4; n++) input.add(new Option(String(n), String(n)));
    else {
      input.type = "number";
      input.required = true;
      input.step = "1";
    }
    label.append(input);
    el("map" + index).append(label);
  }
}
const ceremonyIds = {
  enabled: "ceremony-enabled", display: "follow-display", breaks: "breaks", center: "use-center",
  input: "center-input", page: "center-page", row: "center-row", column: "center-column",
  obs: "use-obs", port: "obs-port", matchScene: "match-scene", awardScene: "award-scene",
};
function ceremonyUI(mode) {
  const enabled = el("ceremony-enabled").checked;
  el("ceremony-summary").textContent = enabled ? "On" : "Off";
  el("ceremony-options").hidden = !enabled;
  el("center-map").hidden = !el("use-center").checked;
  el("center-hdmi").hidden = mode === "companion";
  for (const name of ["page", "row", "column"])
    el("center-" + name).parentElement.hidden = mode !== "companion";
  el("obs-options").hidden = !el("use-obs").checked;
  el("scenes").disabled = pending || current.armed;
  el("ceremony-controls").hidden = !saved?.ceremony.enabled;
  el("coverage").textContent = current.ceremony ? "Ceremony Active" : "Ceremony Controls";
  el("ceremony-status").textContent = [
    saved?.ceremony.display && "Display · " + (current.displayPhase || "Off"),
    saved?.ceremony.obs && "OBS · " + (current.obsStatus || "Off"),
    saved?.ceremony.breaks && "After · " + saved.ceremony.breaks,
  ].filter(Boolean).join("  /  ");
  el("early-return").hidden = !current.ceremony;
  el("enter-ceremony").hidden = !!current.ceremony;
  for (const index of [0, 1]) el("resume" + index).disabled = dirty || pending || !current.ceremony;
  el("enter-ceremony").disabled = dirty || pending || !current.armed || current.ceremony;
}
function value() {
  const data = Object.fromEntries(names.map((k) => [k, el(k).value.trim()]));
  data.fieldZero = el("fieldZero").disabled ? "ignore" : el("fieldZero").value;
  data.ceremony = {};
  for (const [key,id] of Object.entries(ceremonyIds)) {
    const type = typeof saved.ceremony[key];
    data.ceremony[key] = type === "boolean" ? el(id).checked :
      type === "number" ? Number(el(id).value) : el(id).value.trim();
  }
  data.verified = el("verified").checked;
  data.fields = [0, 1].map((i) => ({
    label: "Field " + (i + 1),
    ...Object.fromEntries(
      ["raw", "input", "page", "row", "column"].map((k) => [
        k,
        el(k + i).value === "" ? null : Number(el(k + i).value),
      ]),
    ),
  }));
  return data;
}
function display() {
  const mode = el("mode").value;
  ceremonyUI(mode);
  const directZero = [0, 1].find((i) => {
    const raw = el("raw" + i).value;
    return raw !== "" && Number(raw) === 0;
  });
  const zero = el("fieldZero");
  zero.disabled = directZero !== undefined;
  if (zero.disabled) zero.value = directZero === 0 ? "first" : "second";
  el("zero-help").textContent = zero.disabled
    ? "Field ID 0 is already assigned above."
    : zero.value === "ignore"
      ? "If FTC Live reports finals as field 0, choose the camera used for finals."
      : "Every match reported as field 0 uses the Field " +
        (zero.value === "first" ? "1" : "2") + " camera, including finals.";
  el("usb-help").hidden = mode !== "usb";
  el("usb-help").textContent = current.mode === "usb" && current.usbMessage
    ? current.usbMessage : "Connect one ATEM by USB-C to this PC, then select Save & Connect.";
  el("atem-box").hidden = mode !== "atem";
  el("atem-transition-box").hidden = !["atem", "usb"].includes(mode);
  el("companion-box").hidden = mode !== "companion";
  for (let i = 0; i < 2; i++) {
    el("input" + i).parentElement.hidden = mode === "companion";
    for (const key of ["page", "row", "column"])
      el(key + i).parentElement.hidden = mode !== "companion";
  }
  el("armed").textContent = current.armed ? "Switching On" : "Switching Off";
  el("armed").classList.toggle("live", Boolean(current.armed));
  el("status").textContent = [
    current.scoring ? "Scoring Connected" : "Scoring Offline",
    ["atem", "usb"].includes(current.mode)
      ? current.output
        ? "ATEM Connected" +
          (program == null ? "" : " · Program Input " + program)
        : "ATEM Offline"
      : current.mode === "companion"
        ? "Companion · Verify the Button Mapping"
        : "Monitor Only",
    dirty ? "Unsaved Settings" : "",
  ]
    .filter(Boolean)
    .join("  /  ");
  el("arm").disabled =
    pending ||
    dirty ||
    current.armed ||
    !current.scoring ||
    !current.output ||
    !saved?.verified;
  const manualAuto = ["atem", "usb"].includes(saved?.mode) && saved.atemTransition === "auto";
  for (let i = 0; i < 2; i++) {
    el("manual" + i).disabled =
      pending ||
      dirty ||
      !saved ||
      (saved.mode !== "monitor" && !current.output);
    el("manual" + i).textContent =
      (saved?.mode === "monitor" ? "Simulate" : manualAuto ? "Transition to" : "Cut to") + " Field " + (i + 1);
  }
  el("arm").hidden = !!current.armed;
  el("disarm").hidden = !current.armed;
  el("reason").textContent = current.ceremony
    ? "Holding ceremony coverage until the next match starts."
    : current.armed
    ? "Match starts select their field camera. A posted result or three minutes since start cues the next loaded field."
    : dirty
      ? "Save your settings to use this configuration."
      : mode === "monitor"
        ? "Monitor Only records starts without changing cameras."
        : !current.scoring
          ? "Connect to FTC Live to enable switching."
          : !current.output
            ? "Waiting for the camera output."
            : !saved?.verified
              ? "Verify both field IDs and the scoring clock first."
              : "Ready to switch on match starts and cue the next loaded field.";
  const progress = el("progress");
  const waiting = current.scoringPhase === "connecting";
  const needsAtem = ["atem", "usb"].includes(current.mode);
  progress.max = needsAtem ? 2 : 1;
  progress.value =
    Number(!!current.scoring) + Number(needsAtem && current.output);
  if (operation || waiting) progress.removeAttribute("value");
  el("phase").textContent =
    operation ||
    (waiting
      ? "Connecting to FTC Live…"
      : current.scoringPhase === "retrying"
        ? "Connection lost · retry delay " + current.retrySeconds + " s"
        : !current.scoring
          ? "Select an event and connect to receive match starts."
          : needsAtem && !current.output
            ? "Scoring connected · waiting for ATEM."
            : "Listening for match starts.");
  el("manual-help").textContent =
    saved?.mode === "monitor"
      ? "Simulations appear in the activity log."
      : "A manual switch changes the live output and turns off automatic switching.";
  el("discover").disabled = pending;
  el("connect").disabled = pending || !saved;
  el("disconnect").disabled = pending;
}
async function action(kind, data) {
  const result = await window.ftc.action(kind, data);
  if (!result.ok) throw Error(result.error);
  return result;
}
async function run(fn, description = "") {
  if (pending) return;
  operation = description;
  pending = true;
  el("message").textContent = "";
  display();
  try {
    await fn();
  } catch (error) {
    el("message").textContent = error.message;
  } finally {
    operation = "";
    pending = false;
    display();
  }
}
const fieldStatus = new Map();
const fieldLabels = {
  MATCH_LOAD: "Match Loaded", MATCH_START: "Match Started",
  MATCH_ABORT: "Match Aborted", MATCH_COMMIT: "Result Committed",
  MATCH_POST: "Result Posted", SHOW_PREVIEW: "Preview Shown",
  SHOW_MATCH: "Match Shown", INIT_SUBMITTED: "Setup Submitted",
};
const matchPhases = new Set(["MATCH_LOAD", "MATCH_START", "MATCH_ABORT", "MATCH_COMMIT", "MATCH_POST"]);
const winners = { RED: "Red Wins", BLUE: "Blue Wins", TIE: "Tie" };
let elapsedTimer;
const fieldTime = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });
function displayFields() {
  const empty = el("field-empty");
  empty.hidden = fieldStatus.size > 0;
  empty.textContent = current.scoring
    ? "Waiting for FTC Live field updates."
    : "Connect to FTC Live to see field updates.";
  const timers = [];
  const cards = [...fieldStatus.values()].sort((a, b) => a.field - b.field).map((update) => {
    const card = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = "Field ID " + update.field;
    const status = document.createElement("span");
    status.className = "field-event";
    status.dataset.event = update.phase || update.event;
    status.textContent = fieldLabels[update.phase || update.event];
    const details = document.createElement("span");
    details.className = "field-details";
    details.textContent = (update.name || "Match " + update.number) +
      " · " + update.event + " · " + fieldTime.format(update.timestamp);
    details.title = new Date(update.timestamp).toISOString();
    const routing = document.createElement("span");
    routing.className = "field-routing";
    const mapping = saved?.fields.find((field) => field.raw === (update.routedField ?? update.field));
    if (!mapping) {
      routing.textContent = "Unmapped Field";
    } else if (saved.mode === "companion") {
      routing.textContent = mapping.label + " Camera · Companion " +
        [mapping.page, mapping.row, mapping.column].join(" / ");
    } else if (saved.mode === "monitor") {
      routing.textContent = mapping.label + " Camera · Monitor Only";
    } else {
      const onProgram = current.output && mapping.input === program;
      routing.textContent = mapping.label + " Camera · HDMI " + mapping.input +
        (onProgram ? " · ATEM Program" : "");
      if (onProgram) card.classList.add("on-program");
    }
    card.append(title, status, routing, details);
    if (update.redTeams || update.red != null) {
      const alliances = document.createElement("div");
      alliances.className = "field-alliances";
      for (const color of ["red", "blue"]) {
        const alliance = document.createElement("div");
        alliance.className = "field-alliance " + color;
        const teams = update[color + "Teams"];
        alliance.textContent = (color === "red" ? "Red" : "Blue") +
          (teams ? " · " + teams.join(" / ") : "") +
          (update[color] != null ? " · " + update[color] + " pts" : "");
        alliances.append(alliance);
      }
      card.append(alliances);
    }
    if (update.winner) {
      const winner = document.createElement("span");
      winner.textContent = winners[update.winner];
      card.append(winner);
    }
    if (update.phase === "MATCH_START" && update.startedAt) {
      const elapsed = document.createElement("span");
      elapsed.className = "field-elapsed";
      timers.push({ node: elapsed, start: update.startedAt });
      card.append(elapsed);
    }
    return card;
  });
  el("field-status").replaceChildren(...cards);
  if (elapsedTimer !== undefined) clearInterval(elapsedTimer);
  elapsedTimer = undefined;
  if (timers.length) {
    const tick = () => {
      const now = Date.now();
      for (const { node, start } of timers) {
        const seconds = Math.max(0, Math.floor((now - start) / 1000));
        node.textContent = "Since Start " + Math.floor(seconds / 60) +
          ":" + String(seconds % 60).padStart(2, "0");
      }
    };
    tick();
    elapsedTimer = setInterval(tick, 1000);
  }
}
window.ftc.on("field", (update) => {
  const key = update.routedField ?? update.field;
  const previous = fieldStatus.get(key);
  if (!current.scoring || (previous && (
    previous.timestamp > update.timestamp ||
    JSON.stringify(previous.lastUpdate) === JSON.stringify(update)
  ))) return;
  const sameMatch = previous && previous.number === update.number &&
    (!previous.name || !update.name || previous.name === update.name);
  const reloaded = update.event === "MATCH_LOAD" && previous?.phase && previous.phase !== "MATCH_LOAD";
  const match = sameMatch && !reloaded ? previous : {};
  const started = update.event === "MATCH_START";
  const freshStart = started && (match.phase !== "MATCH_START" || !match.startedAt);
  fieldStatus.delete(key);
  fieldStatus.set(key, {
    ...match,
    ...update,
    routedField: key,
    name: update.name || match.name,
    phase: matchPhases.has(update.event) ? update.event : match.phase,
    startedAt: freshStart ? update.timestamp : match.startedAt,
    lastUpdate: update,
    ...(freshStart ? { red: undefined, blue: undefined, winner: undefined } : {}),
  });
  if (fieldStatus.size > 16) fieldStatus.delete(fieldStatus.keys().next().value);
  displayFields();
});
window.ftc.on("status", (s) => {
  current = s;
  if (!s.output) program = undefined;
  if (!s.scoring) fieldStatus.clear();
  displayFields();
  display();
});
window.ftc.on("program", (n) => {
  if (program === n) return;
  program = n;
  displayFields();
  display();
});
const lines = [];
let logFramePending = false;
window.ftc.on("log", (line) => {
  el("empty").hidden = true;
  lines.push(line);
  if (lines.length > 250) lines.shift();
  if (logFramePending) return;
  logFramePending = true;
  setTimeout(() => {
    logFramePending = false;
    const log = el("log");
    const following = log.scrollHeight - log.clientHeight - log.scrollTop < 4;
    log.textContent = lines.join("\n");
    if (following) log.scrollTop = log.scrollHeight;
  }, 32);
});
el("settings").addEventListener("submit", (e) => e.preventDefault());
el("settings").addEventListener("input", (e) => {
  if (e.target.id === "host") el("events-box").hidden = true;
  if (["raw0", "raw1"].includes(e.target.id) && el("fieldZero").disabled)
    el("fieldZero").value = "ignore";
  if (["host", "code", "raw0", "raw1", "fieldZero"].includes(e.target.id))
    el("verified").checked = false;
  if (!dirty && current.armed)
    action("disarm").catch((err) => {
      el("message").textContent = err.message;
    });
  dirty = true;
  display();
});
el("events").onchange = () => {
  const code = el("events").value;
  if (code) {
    el("code").value = code;
    el("code").dispatchEvent(new Event("input", { bubbles: true }));
    el("events-box").hidden = true;
    el("code").focus();
  }
};
el("discover").onclick = () =>
  run(async () => {
    const { events } = await action("discover", el("host").value.trim());
    el("events").replaceChildren(
      new Option("Select an Event", ""),
      ...events.map((code) => new Option(code, code)),
    );
    el("events-box").hidden = events.length === 0;
    if (events.length === 1 && !el("code").value) {
      el("code").value = events[0];
      el("code").dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (events.length === 1 && el("code").value === events[0]) el("events-box").hidden = true;
    el("events").value = events.includes(el("code").value) ? el("code").value : "";
    el("message").textContent = events.length
      ? "Found " +
        events.length +
        " event code(s)."
      : "No events returned. Enter a code manually if known.";
    el("code").focus();
  }, "Finding events…");
el("nyc").onclick = () => {
  el("breaks").value = "8, 9, 10";
  el("breaks").dispatchEvent(new Event("input", { bubbles: true }));
};
el("scenes").onclick = () => run(async () => {
  const result = await action("scenes", { port: Number(el("obs-port").value), password: el("obs-password").value });
  el("scene-names").replaceChildren(...result.scenes.map(name => new Option(name, name)));
  el("scene-result").textContent = result.scenes.length + " scenes · Program is " + result.current;
}, "Reading OBS scenes…");
for (const index of [0, 1])
  el("resume" + index).onclick = () => run(() => action("resume", index), "Returning to match coverage…");
el("enter-ceremony").onclick = () => run(() => action("ceremony"), "Starting ceremony…");
el("connect").onclick = () =>
  run(async () => {
    const previous = value();
    if (dirty) {
      await action("save", previous);
      saved = previous;
      dirty = JSON.stringify(value()) !== JSON.stringify(previous);
    }
    if (!dirty) await action("connect", previous.ceremony.obs ? el("obs-password").value : "");
  }, "Applying connection settings…");
el("disconnect").onclick = () => run(() => action("disconnect"));
el("arm").onclick = () => run(() => action("arm"));
el("disarm").onclick = () =>
  action("disarm").catch((e) => {
    el("message").textContent = e.message;
  });
for (let i = 0; i < 2; i++)
  el("manual" + i).onclick = () =>
    run(
      () => action("manual", i),
      saved?.mode === "monitor"
        ? "Simulating a match start…"
        : "Sending camera command…",
    );
async function initialize() {
  el("startup-status").textContent = "Loading saved settings…";
  el("startup-progress").hidden = false;
  el("startup-retry").hidden = true;
  try {
    const { config, dataPath, state } = await action("load");
    current = state;
    saved = config;
    current.mode = config.mode;
    for (const name of names) el(name).value = config[name];
    for (const [key,id] of Object.entries(ceremonyIds)) {
      const setting = config.ceremony[key];
      el(id)[typeof setting === "boolean" ? "checked" : "value"] = setting;
    }
    el("fieldZero").value = config.fieldZero;
    el("verified").checked = config.verified;
    config.fields.forEach((f, i) => {
      for (const key of ["raw", "input", "page", "row", "column"])
        el(key + i).value = f[key];
    });
    el("path").textContent = dataPath;
    displayFields();
    display();
    el("console").hidden = false;
    el("console").inert = false;
    el("startup").hidden = true;
  } catch (error) {
    el("startup-progress").hidden = true;
    el("startup-status").textContent = "Could not load settings. " + error.message;
    el("startup-retry").hidden = false;
    el("startup-retry").focus();
  }
}
el("startup-retry").onclick = initialize;
initialize();
