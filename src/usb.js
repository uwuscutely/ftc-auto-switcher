"use strict";
const { EventEmitter } = require("node:events");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");

class UsbOutput extends EventEmitter {
  constructor(executable, launch = () => spawn(executable, [], {
    windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
  })) {
    super();
    this.launch = launch;
    this.delay = 1000;
  }

  connect() {
    this.emit("state", false, "Connecting to ATEM over USB…");
    const child = this.child = this.launch();
    let ready = false;
    const ended = (message, retry = true) => {
      if (this.child !== child) return;
      this.closeChild(message);
      if (retry) {
        const delay = this.delay;
        this.delay = Math.min(delay * 2, 30000);
        message += " Retrying in " + delay / 1000 + " s.";
        this.retry = setTimeout(() => this.connect(), delay);
      }
      this.emit("state", false, message);
    };
    this.watchdog = setTimeout(() => ended("USB connection timed out."), 15000);
    child.once("error", (e) => ended("Could not launch the USB helper: " + e.message, false));
    child.once("close", () => ended("USB helper closed."));
    child.stdin.on("error", () => ended("USB command channel closed."));
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (this.child !== child) return;
      if (line.startsWith("fatal ")) return ended(line.slice(6), false);
      if (line.startsWith("lost ")) return ended(line.slice(5));
      if (line.startsWith("reject ") && this.pending) {
        clearTimeout(this.watchdog);
        this.pending.reject(Error(line.slice(7)));
        this.pending = null;
        return;
      }
      const match = /^(ready|program|ack) (\d+)$/.exec(line);
      if (!match) return ended("Invalid USB helper response.");
      const [, kind, value] = match;
      const input = Number(value);
      if (kind === "ready" && !ready) {
        ready = this.ready = true;
        this.delay = 1000;
        clearTimeout(this.watchdog);
        this.emit("state", true, "ATEM USB connected.");
      } else if (kind === "ack") {
        if (this.pending?.input !== input) return ended("USB program input did not match the command.");
        clearTimeout(this.watchdog);
        this.pending.resolve();
        this.pending = null;
      }
      if (ready) this.emit("program", input);
    });
    this.timeoutCommand = () => ended("USB acknowledgement timed out. Check the live picture.");
  }

  cut(input, transition = "cut") {
    if (!this.ready || this.pending || !Number.isInteger(input) || input < 1 || input > 4 ||
        !["cut", "auto"].includes(transition))
      return Promise.reject(Error("USB output unavailable or invalid input"));
    return new Promise((resolve, reject) => {
      this.pending = { input, resolve, reject };
      const auto = transition === "auto";
      this.watchdog = setTimeout(this.timeoutCommand, auto ? 15000 : 3000);
      this.child.stdin.write((auto ? "auto " : "") + input + "\n");
    });
  }

  closeChild(message) {
    const child = this.child;
    this.child = null;
    this.ready = false;
    clearTimeout(this.watchdog);
    this.pending?.reject(Error(message));
    this.pending = null;
    child?.kill();
  }

  stop() {
    clearTimeout(this.retry);
    this.closeChild("USB connection stopped.");
  }
}
module.exports = { UsbOutput };
