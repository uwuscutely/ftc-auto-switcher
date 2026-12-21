"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");
const { prepareLibrary, checkLibrary } = require("../src/usb-library");
const { runSession } = require("../src/usb-worker");

test("one verified private USB library per connection, with cleanup and corruption detection", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ftc-test-"));
  const source = path.join(root, "Ftc.Switcher.dll");
  const hash = path.join(root, "Ftc.Switcher.sha256");
  t.after(() => {
    fs.unlinkSync(source);
    fs.unlinkSync(hash);
    fs.rmdirSync(root);
  });
  fs.writeFileSync(source, "test fixture");
  fs.writeFileSync(hash, createHash("sha256").update("test fixture").digest("hex"));
  const a = prepareLibrary(root, root), b = prepareLibrary(root, root);
  assert.notEqual(a.file, b.file);
  checkLibrary(a.file, root);
  fs.writeFileSync(b.file, "damaged");
  assert.throws(() => checkLibrary(b.file, root), /verification failed/);
  a.cleanup();
  b.cleanup();
  fs.writeFileSync(source, "changed");
  assert.throws(() => prepareLibrary(root, root), /integrity check failed/);
  assert.equal(fs.readdirSync(root).length, 2);
});

test("Windows load restrictions show specific guidance without retries", async () => {
  const sent = [];
  await runSession({ postMessage: m => sent.push(m) }, () => { throw Error("HRESULT: 0x80131515"); });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, "fatal");
  assert.match(sent[0].message, /Windows blocked/);
});
