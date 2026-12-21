"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { defaults, Engine, validate } = require("../src/core");

function fixture(overrides = {}, clock) {
  let time = 1800000000000;
  const now = clock || (() => time);
  const sent = [], events = [], ledger = {};
  const config = { ...structuredClone(defaults), code: "NYC", mode: "usb",
    fieldZero: "first", verified: true, ...overrides };
  config.fields[0].input = 4;
  const engine = new Engine(config, {
    now, ledger,
    send: async (_, f) => sent.push(f.input),
  });
  engine.on("field", (event) => events.push(event));
  engine.connected = true;
  engine.arm();
  const frame = (field, number, type = "MATCH_START", timestamp = ++time) => JSON.stringify({
    updateType: type, updateTime: timestamp,
    payload: { type: type === "MATCH_POST" ? "ApiV2UpdateMatchResultsPayload" :
      "ApiV2UpdateMatchPayload", field, number, shortName: "F" + number },
  });
  return { engine, sent, ledger, events, frame };
}

test("NYC finals 1 through 3 use the saved Field 1 route without rearming", async () => {
  const { engine, sent, ledger, events, frame } = fixture();
  await engine.receive(frame(2, 7));
  await engine.receive(frame(1, 8));
  await engine.receive(frame(0, 1, "MATCH_LOAD"));
  await engine.receive(frame(1, 8, "MATCH_POST"));
  assert.deepEqual(sent, [2, 4]); // No extra press between IDs for one camera.
  for (const number of [1, 2, 3]) {
    const start = frame(0, number);
    await engine.receive(start);
    await engine.receive(start);
    assert.equal(engine.armed, true);
    assert.equal(events.at(-1).field, 0);
    assert.equal(events.at(-1).routedField, 1);
    await engine.receive(frame(0, number, "MATCH_POST"));
  }
  assert.deepEqual(sent, [2, 4, 4, 4, 4]);
  assert.equal(Object.entries(ledger).filter(([key]) => /\|[01]$/.test(key)).length, 2);
});

test("ID 0 works for preparation from Field 2 and shares replay and abort checks with Field 1", async () => {
  const { engine, sent, frame } = fixture();
  await engine.receive(frame(2, 11));
  await engine.receive(frame(0, 1, "MATCH_LOAD"));
  await engine.receive(frame(2, 11, "MATCH_POST"));
  assert.deepEqual(sent, [2, 4]);
  const start = frame(0, 1);
  await engine.receive(start);
  await engine.receive(frame(1, 1, "MATCH_START", JSON.parse(start).updateTime));
  await engine.receive(frame(2, 2, "MATCH_LOAD"));
  await engine.receive(frame(1, 1, "MATCH_ABORT"));
  await engine.receive(frame(0, 1, "MATCH_POST"));
  assert.deepEqual(sent, [2, 4, 4]);
  assert.equal(engine.armed, true);
});

test("three-minute preparation uses the alias and disarming cancels it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1800000000000 });
  const { engine, sent, frame } = fixture({}, Date.now);
  for (const number of [10, 11]) {
    t.mock.timers.tick(1);
    await engine.receive(frame(2, number, "MATCH_START", Date.now()));
    t.mock.timers.tick(1);
    await engine.receive(frame(0, number + 1, "MATCH_LOAD", Date.now()));
    if (number === 11) engine.disarm();
    t.mock.timers.tick(179999);
    await new Promise(setImmediate);
  }
  assert.deepEqual(sent, [2, 4, 2]);
});

test("optional Field 2 alias follows the camera even with custom raw IDs", async () => {
  const fields = structuredClone(defaults.fields);
  fields[1].raw = 17;
  const { engine, sent, frame, events } = fixture({ fields, fieldZero: "second" });
  await engine.receive(frame(0, 1));
  assert.equal(events.at(-1).routedField, 17);
  await engine.receive(frame(2, 2));
  await engine.receive(frame("0", 3));
  await engine.receive(frame(17, 4));
  assert.deepEqual(sent, [2, 2]);
});

test("old settings preserve direct zero mappings and never silently adopt an alias", async () => {
  const legacy = structuredClone(defaults);
  delete legacy.fieldZero;
  assert.equal(validate(legacy).fieldZero, "ignore");
  const { engine, frame, sent } = fixture({ fieldZero: undefined });
  await engine.receive(frame(0, 1));
  assert.deepEqual(sent, []);
  legacy.fields[1].raw = 0;
  const direct = fixture({ fields: legacy.fields, fieldZero: undefined });
  await direct.engine.receive(direct.frame(0, 2));
  assert.deepEqual(direct.sent, [2]);
  assert.throws(() => validate({ ...legacy, fieldZero: "first" }), /already/);
  for (const bad of ["field1", null, true, 1]) {
    assert.throws(() => validate({ ...defaults, fieldZero: bad }), /Field ID 0/);
  }
});
