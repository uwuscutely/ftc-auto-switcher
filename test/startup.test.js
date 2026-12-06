"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const test = require("node:test");
const { setImmediate } = require("node:timers/promises");
const { runInNewContext } = require("node:vm");
const { defaults } = require("../src/core");

test("startup keeps controls unavailable through a load failure and retry", async () => {
  const html = readFileSync(require.resolve("../src/index.html"), "utf8");
  assert.match(html, /id="console"[^>]+hidden inert/);
  assert.match(html, /<progress id="startup-progress"[^>]+><\/progress>/);

  const elements = new Map();
  const element = () => ({
    parentElement: {}, classList: { toggle() {} },
    add() {}, append() {}, replaceChildren() {}, focus() {}, addEventListener() {},
  });
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  Object.assign(get("console"), { hidden: true, inert: true });
  const requests = [];
  const source = readFileSync(require.resolve("../src/renderer.js"), "utf8");
  runInNewContext(source, {
    document: { getElementById: get, createElement: element },
    Option: class {},
    window: { ftc: {
      on() {},
      action(kind) {
        assert.equal(kind, "load");
        return new Promise((resolve) => requests.push(resolve));
      },
    } },
  });

  assert.equal(get("console").inert, true);
  requests.shift()({ ok: false, error: "Test load failure" });
  await setImmediate();
  assert.equal(get("console").hidden, true);
  assert.equal(get("startup-retry").hidden, false);
  get("startup-retry").onclick();
  assert.equal(get("startup-progress").hidden, false);
  requests.shift()({ ok: true, config: defaults, dataPath: "test", state: {} });
  await setImmediate();

  assert.equal(get("startup").hidden, true);
  assert.equal(get("console").hidden, false);
  assert.equal(get("console").inert, false);
  assert.equal(get("connect").disabled, false);
  assert.equal(get("arm").disabled, true);
});
