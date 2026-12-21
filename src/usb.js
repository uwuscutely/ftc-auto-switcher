"use strict";
const { EventEmitter } = require("node:events");
const path = require("node:path");

function launchUsb() {
  const { app, utilityProcess } = require("electron");
  const workerPath = path.join(__dirname, "usb-worker.js");
  const options = { serviceName: "FTC ATEM USB" };
  if (!app.isPackaged) return utilityProcess.fork(workerPath, [], options);
  const { prepareLibrary } = require("./usb-library");
  const library = prepareLibrary(path.join(__dirname, "../native/bin"), app.getPath("temp"));
  try {
    const worker = utilityProcess.fork(workerPath, [process.resourcesPath, library.file], options);
    worker.once("exit", library.cleanup);
    return worker;
  } catch (error) {
    library.cleanup();
    throw error;
  }
}

class UsbOutput extends EventEmitter {
  constructor(launch = launchUsb) {
    super();
    this.launch = launch;
    this.delay = 1000;
  }

  connect() {
    this.stop();
    this.emit("state", false, "Connecting to ATEM over USB…");
    let worker;
    try {
      worker = this.worker = this.launch();
    } catch (e) {
      this.emit("state", false, "Cannot start USB control. " + e.message);
      return;
    }
    const ended = (message, retry = true) => {
      if (this.worker !== worker) return;
      this.closeWorker(message);
      if (retry) {
        const delay = this.delay;
        this.delay = Math.min(delay * 2, 30000);
        message += " Retrying in " + delay / 1000 + " s.";
        this.retry = setTimeout(() => this.connect(), delay);
      }
      this.emit("state", false, message);
    };
    this.watchdog = setTimeout(() => ended("USB connection timed out."), 15000);
    worker.once("error", () => ended("USB control failed. Check the app files.", false));
    worker.once("exit", () => ended("USB control closed."));
    worker.on("message", ({ type, input, message }) => {
      if (this.worker !== worker) return;
      if (type === "fatal" || type === "lost") return ended(message, type === "lost");
      if (type === "reject" && this.pending) {
        clearTimeout(this.watchdog);
        this.pending.reject(Error(message));
        this.pending = null;
        return;
      }
      if (!Number.isSafeInteger(input) || input < 0) return ended("Invalid USB program input.");
      if (type === "ready" && !this.ready) {
        this.ready = true;
        this.delay = 1000;
        clearTimeout(this.watchdog);
        this.emit("state", true, "ATEM USB connected.");
      } else if (type === "ack") {
        if (this.pending?.input !== input) return ended("USB program input did not match the command.");
        clearTimeout(this.watchdog);
        this.pending.resolve();
        this.pending = null;
      } else if (type !== "program" || !this.ready) {
        return ended("Unexpected USB response.");
      }
      this.emit("program", input);
    });
    this.failCommand = (message) => ended(message);
  }

  cut(input, transition = "cut") {
    if (!this.ready || this.pending || !Number.isInteger(input) || input < 1 || input > 4 ||
        !["cut", "auto"].includes(transition))
      return Promise.reject(Error("USB output unavailable or invalid input"));
    return new Promise((resolve, reject) => {
      this.pending = { input, resolve, reject };
      this.watchdog = setTimeout(() => this.failCommand("USB acknowledgement timed out. Check the live picture."),
        transition === "auto" ? 15000 : 3000);
      try { this.worker.postMessage({ input, transition }); }
      catch { this.failCommand("USB command channel closed. Check the live picture."); }
    });
  }

  closeWorker(message) {
    const worker = this.worker;
    this.worker = null;
    this.ready = false;
    clearTimeout(this.watchdog);
    this.pending?.reject(Error(message));
    this.pending = null;
    worker?.kill();
  }

  stop() {
    clearTimeout(this.retry);
    this.closeWorker("USB connection stopped.");
  }
}
module.exports = { UsbOutput };
