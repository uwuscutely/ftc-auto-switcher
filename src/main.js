"use strict";
const {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  nativeImage,
} = require("electron");
const fs = require("node:fs"),
  path = require("node:path");
const { defaults, validate, discover, press, Engine } = require("./core");

let audience, displayPhase = "Off", obsPassword = "", obsStatus = "Off";
let win,
  tray,
  engine,
  socket,
  atem,
  atemGeneration = 0,
  usb,
  usbMessage = "",
  transition = false,
  quitting = false,
  outputReady = false;
const root = () =>
  path.join(
    process.env.PORTABLE_EXECUTABLE_DIR ||
      (app.isPackaged
        ? path.dirname(process.execPath)
        : app.getPath("userData")),
    "FTC-AutoSwitcher-Integrated-data",
  );
const logoPath = path.join(__dirname, "icons", "app-logo.png");
function trayIcon(armed) {
  const icon = armed ? logoPath : path.join(__dirname, "icons", "tray-idle.png");
  return nativeImage.createFromPath(icon).resize({ width: 16, height: 16 });
}
let trayArmed = false;
function write(name, value) {
  fs.mkdirSync(root(), { recursive: true });
  const p = path.join(root(), name);
  fs.writeFileSync(p + ".tmp", JSON.stringify(value, null, 2));
  fs.renameSync(p + ".tmp", p);
}
function read(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root(), name), "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return structuredClone(fallback);
  }
}
function log(s) {
  const line = new Date().toISOString() + " " + s;
  win?.webContents.send("log", line);
  try {
    fs.mkdirSync(root(), { recursive: true });
    const p = path.join(root(), "activity.log");
    if (fs.existsSync(p) && fs.statSync(p).size > 2e6)
      fs.renameSync(p, path.join(root(), "activity.previous.log"));
    fs.appendFileSync(p, line + "\n");
  } catch (error) {
    if (engine) engine.armed = false;
    win?.webContents.send("log", "Cannot write activity log: " + error.message);
  }
  status();
}
let lastStatus;
let scoringPhase = "offline";
let retrySeconds = 0;
function status() {
  const armed = !!engine?.armed;
  if (tray && armed !== trayArmed) {
    trayArmed = armed;
    tray.setImage(trayIcon(armed));
    tray.setToolTip(
      "FTC Auto Switcher · " + (armed ? "Switching On" : "Switching Off"),
    );
  }
  const state = {
    armed,
    scoring: !!engine?.connected,
    output: outputReady,
    mode: engine?.c.mode,
    ceremony: engine?.ceremony, displayPhase, obsStatus,
    usbMessage,
    scoringPhase,
    retrySeconds,
  };
  const signature = JSON.stringify(state);
  if (signature !== lastStatus) win?.webContents.send("status", state);
  lastStatus = signature;
}
async function stop() {
  scoringPhase = "offline";
  audience?.stop();
  audience = null;
  displayPhase = "Off";
  obsStatus = "Off";
  obsPassword = "";
  if (engine) {
    engine.connected = false;
    engine.disarm("Connection stopped");
  }
  usb?.stop();
  usb = null;
  usbMessage = "";
  socket?.stop();
  socket = null;
  const old = atem;
  atem = null;
  atemGeneration++;
  outputReady = false;
  if (old) await old.destroy();
  status();
}
function connectScoring() {
  const { ScoringStream } = require("./scoring");
  const stream = (socket = new ScoringStream(engine.c));
  stream.on("connecting", () => {
    scoringPhase = "connecting";
    status();
  });
  stream.on("connected", () => {
    scoringPhase = "connected";
    engine.connected = true;
    engine.disarm("Scoring connected. Enable switching when ready.");
  });
  stream.on("disconnected", (delay) => {
    scoringPhase = "retrying";
    retrySeconds = Math.ceil(delay / 1000);
    engine.connected = false;
    engine.disarm("Scoring lost");
    log("Reconnect in " + delay + " ms");
  });
  stream.on("notice", (message) => log("Scoring: " + message));
  stream.on("update", (data) =>
    engine.receive(data).catch((error) => log(error.message)),
  );
  stream.start();
}
function connectDisplay() {
  const { ScoringStream } = require("./scoring");
  const stream = audience = new ScoringStream(engine.c, { audience: true });
  let opened = Infinity;
  stream.on("connecting", () => { displayPhase = "Connecting"; status(); });
  stream.on("connected", () => {
    opened = Date.now();
    displayPhase = "Connected";
    log("Audience display connected. Waiting for fresh commands.");
  });
  stream.on("disconnected", () => {
    opened = Infinity;
    displayPhase = "Retrying";
    log("Audience display offline. Scheduled breaks and match starts still work.");
  });
  stream.on("notice", () => log("Audience display connection error."));
  stream.on("update", data => engine.displayCue(data, opened).catch(e => log(e.message)));
  stream.start();
}

async function obsRequest(port, password, target, permitted) {
  return require("./obs").obsScene(port, password, target, permitted);
}

async function switchScene(target, permitted) {
  try {
    const result = await obsRequest(engine.c.ceremony.port, obsPassword, target, permitted);
    if (permitted()) obsStatus = result;
    return result;
  } catch (e) {
    obsStatus = "Check OBS";
    throw e;
  }
}

async function start(password) {
  await stop();
  if (!engine.c.code.trim()) throw Error("Select or enter an event code");
  const c = engine.c.ceremony;
  if (c.enabled && c.obs && engine.c.mode !== "monitor") {
    const { scenes } = await obsRequest(c.port, password);
    if (![c.matchScene, c.awardScene].every(name => scenes.includes(name)))
      throw Error("Check both scene names in OBS. Use Read Scenes to refresh the list.");
    obsPassword = password;
    obsStatus = "Scenes verified";
  }
  if (engine.c.mode === "usb") {
    const { UsbOutput } = require("./usb");
    usb = new UsbOutput();
    usb.on("state", (ready, message) => {
      outputReady = ready;
      usbMessage = message;
      if (!ready && engine.armed) engine.disarm(message);
      else log(message);
    });
    usb.on("program", (input) => win?.webContents.send("program", input));
    usb.connect();
  } else if (engine.c.mode === "atem") {
    const { Atem } = require("atem-connection");
    const a = (atem = new Atem({
      disableMultithreaded: true,
      maxReconnectDelay: 30000,
      disableExitHandlers: true,
    }));
    a.on("connected", () => {
      if (a !== atem) return;
      outputReady = true;
      log("ATEM connected; enable switching when ready");
      win?.webContents.send(
        "program",
        a.state?.video?.mixEffects?.[0]?.programInput,
      );
    });
    a.on("disconnected", () => {
      if (a !== atem) return;
      outputReady = false;
      atemGeneration++;
      engine.disarm("ATEM disconnected");
    });
    a.on("error", (e) => {
      if (a === atem) log("ATEM: " + e);
    });
    let lastProgram;
    a.on("stateChanged", (s) => {
      const input = s.video?.mixEffects?.[0]?.programInput;
      if (input === lastProgram) return;
      lastProgram = input;
      if (a === atem)
        win?.webContents.send(
          "program",
          s.video?.mixEffects?.[0]?.programInput,
        );
    });
    a.connect(engine.c.atem).catch((e) => log("ATEM connect: " + e.message));
  } else {
    outputReady = engine.c.mode === "companion";
    log(
      engine.c.mode === "companion"
        ? "Companion ready to attempt HTTP; use manual tests to verify"
        : "Monitor only",
    );
  }
  connectScoring();
  if (c.enabled && c.display) connectDisplay();
}
async function send(c, f) {
  if (c.mode === "usb" && usb) return usb.cut(f.input, c.atemTransition);
  if (c.mode === "companion") return press(c, f);
  if (c.mode === "atem") {
    if (!atem || !outputReady) throw Error("ATEM not connected");
    if (c.atemTransition === "auto") {
      const { autoSwitch } = require("./atem-auto");
      const { Enums } = require("atem-connection");
      const generation = atemGeneration;
      return autoSwitch(atem, f.input, {
        background: Enums.TransitionSelection.Background,
        connected: () => outputReady && generation === atemGeneration,
      });
    }
    let t;
    try {
      await Promise.race([
        atem.changeProgramInput(f.input, 0),
        new Promise((_, reject) => {
          t = setTimeout(
            () => reject(Error("ATEM acknowledgement timeout")),
            3000,
          );
        }),
      ]);
    } finally {
      clearTimeout(t);
    }
    return;
  }
  throw Error("Output disabled");
}
app.setAppUserModelId("org.ftc.autoswitcher");
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on("second-instance", () => {
  win?.show();
  win?.focus();
});
app.whenReady().then(() => {
  let c, ledger, loadError;
  try {
    c = validate(read("config.json", defaults));
    ledger = read("replay.json", {});
    if (
      !ledger ||
      Array.isArray(ledger) ||
      typeof ledger !== "object" ||
      !Object.values(ledger).every(Number.isSafeInteger)
    ) {
      throw Error("Invalid replay state");
    }
  } catch (e) {
    c = structuredClone(defaults);
    ledger = {};
    loadError = e.message;
  }
  engine = new Engine(c, {
    send,
    scene: switchScene,
    ledger,
    persist: (v) => write("replay.json", v),
  });
  engine.on("log", log);
  engine.on("field", (value) => win?.webContents.send("field", value));
  win = new BrowserWindow({
    width: 1050,
    height: 880,
    icon: logoPath,
    backgroundColor: "#111317",
    minWidth: 520,
    minHeight: 650,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.webContents.once("did-finish-load", () => {
    if (loadError)
      log("Settings could not be loaded. Defaults applied: " + loadError);
  });
  win.loadFile(path.join(__dirname, "index.html"));
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  tray = new Tray(trayIcon(false));
  tray.setToolTip("FTC Auto Switcher · Switching Off");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open", click: () => win.show() },
      { label: "Disable Switching", click: () => engine.disarm("Tray") },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
  tray.on("double-click", () => win.show());
  ipcMain.handle("action", async (_e, kind, arg) => {
    const changesConnection = ["save", "connect", "disconnect"].includes(kind);
    if (kind !== "disarm" && (transition || (changesConnection && engine.busy)))
      return { ok: false, error: "Wait for the current operation" };
    if (changesConnection) transition = true;
    try {
      switch (kind) {
        case "load":
          return {
            ok: true,
            config: engine.c,
            dataPath: root(),
            state: {
              armed: engine.armed,
              ceremony: engine.ceremony, displayPhase, obsStatus,
              scoring: engine.connected,
              output: outputReady,
              usbMessage,
              scoringPhase,
              retrySeconds,
              mode: engine.c.mode,
            },
          };
        case "save": {
          const next = validate(arg);
          if (engine.busy) throw Error("Wait for current command");
          await stop();
          write("config.json", next);
          engine.c = next;
          log("Configuration saved; connect and enable switching when ready");
          break;
        }
        case "discover":
          return { ok: true, events: await discover({ host: arg }) };
        case "connect":
          await start(typeof arg === "string" ? arg : "");
          break;
        case "disconnect":
          await stop();
          break;
        case "arm":
          if (!outputReady) throw Error("Output not ready");
          engine.arm();
          break;
        case "disarm":
          engine.disarm();
          break;
        case "scenes":
          if (engine.armed || typeof arg?.password !== "string") throw Error("Disable switching before reading scenes.");
          return { ok: true, ...(await obsRequest(arg.port, arg.password)) };
        case "resume":
          if (!outputReady) throw Error("Connect the output first");
          await engine.resumeField(arg);
          break;
        case "ceremony":
          if (!outputReady) throw Error("Connect the output first");
          await engine.beginCeremony("Operator");
          break;
        case "manual":
          if (engine.c.mode !== "monitor" && !outputReady)
            throw Error("Connect the output before a manual cut");
          await engine.manual(arg);
          break;
        default:
          throw Error("Unknown action");
      }
      status();
      return { ok: true };
    } catch (e) {
      log("ERROR: " + e.message);
      return { ok: false, error: e.message };
    } finally {
      if (changesConnection) transition = false;
    }
  });
});
app.on("before-quit", (e) => {
  if (!quitting) {
    e.preventDefault();
    quitting = true;
    stop()
      .catch((e) => log("Shutdown: " + e.message))
      .finally(() => app.quit());
  }
});
app.on("window-all-closed", () => {});
