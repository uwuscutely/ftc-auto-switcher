"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const fileName = "Ftc.Switcher.dll";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

// The CLR requires a real path. Only the app's own managed library is packaged
// inside app.asar. Never import a loose DLL from an older installation.
function prepareLibrary(bundle, parent) {
  const expected = fs.readFileSync(path.join(bundle, "Ftc.Switcher.sha256"), "ascii").trim();
  const content = fs.readFileSync(path.join(bundle, fileName));
  if (digest(content) !== expected)
    throw Error("USB library integrity check failed. Extract a fresh copy of the ZIP.");
  const directory = fs.mkdtempSync(path.join(parent, "ftc-usb-"));
  const file = path.join(directory, fileName);
  const cleanup = () => {
    try { fs.unlinkSync(file); } catch {}
    try { fs.rmdirSync(directory); } catch {}
  };
  try {
    fs.writeFileSync(file, content, { flag: "wx", mode: 0o600 });
    return { file, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function checkLibrary(file, bundle) {
  const expected = fs.readFileSync(path.join(bundle, "Ftc.Switcher.sha256"), "ascii").trim();
  if (digest(fs.readFileSync(file)) !== expected)
    throw Error("USB library verification failed. Extract a fresh copy of the ZIP.");
}

module.exports = { prepareLibrary, checkLibrary };
