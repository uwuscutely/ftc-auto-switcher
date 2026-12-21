"use strict";
const path = require("node:path");

// The packaged CLR needs real paths to its assemblies, outside the ASAR.
function openSession(resources, file) {
  const bundle = path.join(__dirname, "../native/bin");
  if (resources) require("./usb-library").checkLibrary(file, bundle);
  const net = resources
    ? require(path.join(resources, "app.asar.unpacked", "node_modules", "node-api-dotnet", "net472.js"))
    : require("node-api-dotnet/net472");
  net.load(resources ? file : path.join(bundle, "Ftc.Switcher.dll"));
  return new net.Ftc.UsbSession();
}

async function runSession(port, createSession) {
  let session, timer, stopped = false;
  let queue = Promise.resolve();
  function stop(message, type = "lost") {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    port.postMessage({ type, message });
  }
  function report(type, value) {
    if (stopped) return;
    if (session.Disconnected) return stop("USB cable or switcher disconnected.");
    const input = Number(value);
    if (!Number.isSafeInteger(input) || input < 0) return stop("Invalid ATEM program input.");
    port.postMessage({ type, input });
  }
  function failure(e) {
    stop("ATEM USB error. " + e.message.split("\n")[0]);
  }
  try {
    session = createSession();
  } catch (e) {
    if (/0x80131515/i.test(e.message))
      return stop("Windows blocked a USB component. Extract the official ZIP to a local folder. If it is still blocked, contact your IT administrator.", "fatal");
    return stop("Cannot load USB control. Check .NET Framework 4.7.2 or later and the app files. " + e.message, "fatal");
  }
  try {
    const current = await session.Connect();
    if (session.MissingRuntime) return stop(current, "fatal");
    if (session.Disconnected) return stop("USB disconnected during setup.");
    port.on("message", ({ data }) => {
      // Serialize SDK reads and commands on this session. Only one cut can be outstanding.
      queue = queue.then(async () => {
        if (stopped) return;
        const { input, transition } = data;
        if (!Number.isInteger(input) || input < 1 || input > 4 ||
            !["cut", "auto"].includes(transition)) return stop("Invalid USB command.");
        const reason = await session.Switch(input, transition === "auto");
        if (stopped) return;
        if (session.Disconnected) return stop("USB disconnected while switching.");
        if (reason) return port.postMessage({ type: "reject", message: reason });
        report("ack", await session.ReadProgram());
      }).catch(failure);
    });
    timer = setInterval(() => {
      if (session.Disconnected) return stop("USB cable or switcher disconnected.");
      if (session.HasChange) {
        queue = queue.then(async () => {
          if (!stopped) report("program", await session.ReadProgram());
        }).catch(failure);
      }
    }, 75);
    timer.unref();
    port.once("close", () => { stopped = true; clearInterval(timer); });
    report("ready", current);
  } catch (e) { failure(e); }
}

if (process.parentPort) {
  runSession(process.parentPort, () => openSession(process.argv[2], process.argv[3]));
}
module.exports = { runSession };
