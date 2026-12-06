"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const http = require("node:http");
const { WebSocketServer } = require("ws");
const { defaults, discover, press, Engine } = require("../src/core");
const { ScoringStream } = require("../src/scoring");
const spec = require("../docs/openapi-spec.json");

const config = (overrides = {}) => ({
  ...structuredClone(defaults),
  code: "Test Event+1",
  mode: "atem",
  verified: true,
  ...overrides,
});
const message = (time, field = 1, type = "MATCH_START", number = 12) =>
  JSON.stringify({
    updateType: type,
    updateTime: time,
    payload: {
      type: "ApiV2UpdateMatchPayload",
      number,
      shortName: "Q12",
      field,
    },
  });

test("fixtures match the supplied stream and discovery contract", () => {
  const {
    paths,
    components: { schemas },
  } = spec;
  assert.equal(paths["/api/v2/stream/"].get.parameters[0].name, "code");
  assert.equal(schemas.ApiV2Update.properties.updateTime.format, "int64");
  assert.equal(schemas.ApiV2UpdatePayload.discriminator.propertyName, "type");
  assert.deepEqual(schemas.ApiV2UpdateMatchPayload.required, [
    "number",
    "field",
  ]);
  assert.ok(paths["/api/v1/events/"].get);
  assert.ok(schemas.ApiV1EventList.properties.eventCodes);
});

test("fresh starts route by raw ID while malformed, stale and replayed events do not switch", async () => {
  let now = 1800000000000;
  const control = config();
  control.fields[0].raw = 0;
  control.fields[1].raw = 1;
  const saved = {};
  const sent = [];
  const make = () =>
    new Engine(control, {
      now: () => now,
      send: async (_, f) => sent.push(f.input),
      ledger: saved,
    });
  const engine = make();
  assert.throws(() => engine.arm(), /Connect/);
  engine.connected = true;
  await engine.receive(message(++now, 0));
  engine.arm();
  for (const raw of [
    "null",
    "{",
    message(now - 7000, 0),
    message(now + 12000, 0),
    message(now, 0),
    message(++now, 1, "MATCH_LOAD"),
    message(++now, 7),
    message(++now, "0"),
    message(++now, 0).replace("ApiV2UpdateMatchPayload", "Unknown"),
  ])
    await engine.receive(raw);
  assert.deepEqual(sent, []);
  const start = message(++now, 0);
  await engine.receive(start);
  await engine.receive(start);
  await engine.receive(message(++now, 1, "MATCH_START", 1));
  const restarted = make();
  restarted.connected = true;
  restarted.arm();
  await restarted.receive(start);
  assert.deepEqual(sent, [1, 2]);
});

test("manual override disarms, monitor output is simulated, failure never retries", async () => {
  let now = 1800000000000;
  const sent = [];
  const send = async (c, f) => {
    sent.push([c.mode, f.input]);
    if (c.mode === "companion") throw Error("timeout");
  };
  const monitor = new Engine(config({ mode: "monitor" }), { send });
  monitor.connected = true;
  assert.throws(() => monitor.arm(), /Monitor/);
  await monitor.manual(0);
  const engine = new Engine(config({ mode: "companion" }), {
    now: () => now,
    send,
  });
  engine.connected = true;
  engine.arm();
  await engine.receive(message(++now));
  assert.equal(engine.armed, false);
  await engine.receive(message(now));
  await engine.manual(1);
  assert.deepEqual(sent, [
    ["companion", 1],
    ["companion", 2],
  ]);
});

test("output stays disarmed when replay state cannot be saved", async () => {
  let now = 1800000000000;
  let switched = false;
  const engine = new Engine(config(), {
    now: () => now,
    persist: () => {
      throw Error("disk");
    },
    send: () => {
      switched = true;
    },
  });
  engine.connected = true;
  engine.arm();
  await engine.receive(message(++now));
  assert.equal(engine.armed, false);
  assert.equal(switched, false);
});

test("restart with a clock correction still rejects a persisted start", async () => {
  const stamp = 1800000000500;
  let now = stamp - 10;
  let onDisk;
  let cuts = 0;
  const options = {
    now: () => now,
    persist: (ledger) => { onDisk = JSON.stringify(ledger); },
    send: async () => { cuts++; },
  };
  const first = new Engine(config(), options);
  first.connected = true;
  first.arm();
  now = stamp;
  await first.receive(message(stamp));
  now = stamp - 1;
  const resumed = new Engine(config(), { ...options, ledger: JSON.parse(onDisk) });
  resumed.connected = true;
  resumed.arm();
  now = stamp + 10;
  await resumed.receive(message(stamp));
  assert.equal(cuts, 1);
});

test("a second start during a pending command is dropped and disarms", async () => {
  let now = 1800000000000;
  let finish;
  const sent = [];
  const engine = new Engine(config(), {
    now: () => now,
    send: (_, f) => {
      sent.push(f.input);
      return new Promise((resolve) => { finish = resolve; });
    },
  });
  engine.connected = true;
  engine.arm();
  const pending = engine.receive(message(++now));
  const other = message(++now, 2);
  await engine.receive(other);
  assert.equal(engine.armed, false);
  finish();
  await pending;
  engine.arm();
  await engine.receive(other);
  assert.deepEqual(sent, [1]);
});

test(
  "mock FTC and Companion endpoints receive correct paths and methods",
  { timeout: 5000 },
  async (t) => {
    let reply = 200;
    const requests = [];
    const server = http.createServer((req, res) => {
      requests.push([req.method, req.url]);
      if (req.url === "/api/v1/events/")
        return res.end(JSON.stringify({ eventCodes: ["Practice"] }));
      res.writeHead(reply);
      res.end(reply === 200 ? "ok" : undefined);
    });
    t.after(() => server.close());
    const ready = once(server, "listening");
    server.listen(0, "127.0.0.1");
    await ready;
    const origin = "http://127.0.0.1:" + server.address().port;
    const c = config({ host: origin, companion: origin });
    assert.deepEqual(await discover(c), ["Practice"]);
    await press(c, c.fields[1]);
    reply = 204;
    await assert.rejects(press(c, c.fields[1]), /HTTP 204/);
    reply = 403;
    await assert.rejects(press(c, c.fields[1]), /HTTP 403/);
    assert.deepEqual(requests, [
      ["GET", "/api/v1/events/"],
      ...Array.from({ length: 3 }, () => ["POST", "/api/location/1/0/1/press"]),
    ]);
  },
);

test(
  "mock scoring WebSocket reconnects with backoff, requires re-arm and drops replay",
  { timeout: 5000 },
  async (t) => {
    const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await once(server, "listening");
    const c = config({ host: "http://127.0.0.1:" + server.address().port });
    const stream = new ScoringStream(c, { baseDelay: 25 });
    t.after(() => {
      stream.stop();
      for (const client of server.clients) client.terminate();
      server.close();
    });
    let now = 1800000000000;
    const calls = [];
    const engine = new Engine(c, {
      now: () => now,
      send: async (_, f) => {
        calls.push(f.input);
      },
    });
    stream.on("connected", () => {
      engine.connected = true;
      engine.disarm();
    });
    stream.on("disconnected", () => {
      engine.connected = false;
      engine.disarm();
    });
    stream.on("update", (data) => {
      void engine.receive(data);
    });
    let connection = once(server, "connection");
    let open = once(stream, "connected");
    stream.start();
    let [ws, req] = await connection;
    await open;
    assert.equal(new URL(req.url, c.host).searchParams.get("code"), c.code);
    assert.equal(new URL(req.url, c.host).pathname, "/api/v2/stream/");
    engine.arm();
    const first = message(++now, 1);
    async function inject(fixture) {
      const delivered = once(stream, "update");
      ws.send(fixture);
      await delivered;
    }
    await inject(first);
    const disconnected = once(stream, "disconnected");
    connection = once(server, "connection");
    open = once(stream, "connected");
    ws.close();
    assert.ok((await disconnected)[0] >= 25);
    [ws] = await connection;
    await open;
    assert.equal(engine.armed, false);
    await inject(first);
    await inject(message(++now, 2));
    engine.arm();
    await inject(message(++now, 2));
    assert.deepEqual(calls, [1, 2]);
  },
);

test("a delayed start on another field cannot undo a newer cut", async () => {
  let now = 1800000000000;
  const cuts = [];
  const engine = new Engine(config(), { now: () => now, send: async (_, f) => cuts.push(f.input) });
  engine.connected = true;
  engine.arm();
  now += 1000;
  await engine.receive(message(now, 2));
  await engine.receive(message(now - 100, 1));
  await engine.receive(message(++now, 1));
  assert.deepEqual(cuts, [2, 1]);
});

test("a string in the verification setting never grants permission to arm", () => {
  const engine = new Engine(config({ verified: "false" }));
  engine.connected = true;
  assert.throws(() => engine.arm(), /Verify/);
});

test("USB settings accept an empty inactive Companion URL", () => {
  assert.doesNotThrow(() => new Engine(config({ mode: "usb", companion: "" })));
  assert.throws(() => new Engine(config({ mode: "companion", companion: "" })));
});

test("retired scoring sockets cannot deliver messages or schedule reconnects after restart", async (t) => {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const stream = new ScoringStream(config({ host: "http://127.0.0.1:" + server.address().port }));
  t.after(() => {
    stream.stop();
    for (const client of server.clients) client.terminate();
    server.close();
  });
  let updates = 0, disconnects = 0;
  stream.on("update", () => updates++);
  stream.on("disconnected", () => disconnects++);
  const connected = once(stream, "connected");
  stream.start();
  await connected;
  const old = stream.socket;
  stream.stop();
  const reopened = once(stream, "connected");
  stream.start();
  old.emit("message", Buffer.from("{}"), false);
  await reopened;
  assert.equal(updates, 0);
  assert.equal(disconnects, 0);
});

test("field status reports raw IDs and scores without adding switch triggers", async () => {
  const cuts = [];
  const fields = [];
  const now = 1800000000000;
  const engine = new Engine(config(), { now: () => now, send: async (_, field) => cuts.push(field.input) });
  engine.on("field", (update) => fields.push(update));
  engine.connected = true;
  engine.arm();
  const frame = JSON.parse(message(now + 1, 0, "MATCH_POST", 12));
  Object.assign(frame.payload, { type: "ApiV2UpdateMatchResultsPayload", redScore: 84, blueScore: 67 });
  await engine.receive(JSON.stringify(frame));
  assert.deepEqual(fields[0], {
    field: 0, number: 12, event: "MATCH_POST", timestamp: now + 1,
    name: "Q12", red: 84, blue: 67,
  });
  await engine.receive(message(now + 2, 1, "MATCH_LOAD"));
  assert.equal(fields[1].event, "MATCH_LOAD");
  assert.deepEqual(cuts, []);
  await engine.receive(message(now + 3, 1));
  assert.deepEqual(cuts, [1]);
});

test("invalid scoring messages log escaped previews and suppress identical repeats", async () => {
  let time = 1800000000000;
  const engine = new Engine(config(), { now: () => time, send: () => assert.fail("Invalid JSON must never switch") });
  const logs = [];
  engine.on("log", (line) => logs.push(line));
  await engine.receive("pong");
  assert.deepEqual(logs, []);
  await engine.receive("ping\r\n");
  await engine.receive("ping\r\n");
  await engine.receive("");
  await engine.receive("x".repeat(121));
  assert.equal(logs.length, 3);
  assert.match(logs[0], /6 bytes, preview "ping\\r\\n"/);
  assert.match(logs[1], /0 bytes, preview ""/);
  assert.ok(logs[2].includes("(truncated)"));
  assert.ok(!logs[2].includes("x".repeat(121)));
  time += 60000;
  await engine.receive("x".repeat(121));
  assert.equal(logs.length, 4);
});

test("a matching result post cues the other loaded field once", async () => {
  let now = 1800000000000;
  const cuts = [];
  const ledger = {};
  const engine = new Engine(config(), { now: () => now, ledger, send: async (_, field) => cuts.push(field.input) });
  engine.connected = true;
  engine.arm();
  await engine.receive(message(++now, 1, "MATCH_START", 12));
  await engine.receive(message(++now, 2, "MATCH_LOAD", 13));
  await engine.receive(message(++now, 1, "MATCH_COMMIT", 12));
  await engine.receive(message(++now, 1, "MATCH_POST", 11));
  await engine.receive(message(++now, 2, "MATCH_POST", 12));
  assert.deepEqual(cuts, [1]);
  const posted = message(++now, 1, "MATCH_POST", 12);
  await engine.receive(posted);
  await engine.receive(posted);
  assert.deepEqual(cuts, [1, 2]);
  assert.equal(Object.entries(ledger).find(([key]) => key.endsWith("|prepare"))?.[1], now);
  await engine.receive(message(++now, 2, "MATCH_START", 13));
  assert.deepEqual(cuts, [1, 2, 2]);
});

test("preparation can wait for a load and clears on manual override", async () => {
  let now = 1800000000000;
  const cuts = [];
  const engine = new Engine(config(), { now: () => now, send: async (_, field) => cuts.push(field.input) });
  engine.connected = true;
  engine.arm();
  await engine.receive(message(++now, 1, "MATCH_START", 12));
  await engine.receive(message(++now, 1, "MATCH_POST", 12));
  assert.deepEqual(cuts, [1]);
  await engine.receive(message(++now, 2, "MATCH_LOAD", 13));
  assert.deepEqual(cuts, [1, 2]);
  await engine.receive(message(++now, 2, "MATCH_START", 13));
  await engine.receive(message(++now, 2, "MATCH_POST", 13));
  await engine.manual(1);
  engine.arm();
  await engine.receive(message(++now, 1, "MATCH_LOAD", 14));
  assert.deepEqual(cuts, [1, 2, 2, 2]);
});

test("an ambiguous load, canceled load, or late post cannot steer away from the active match", async () => {
  let now = 1800000000000;
  const cuts = [];
  const engine = new Engine(config(), { now: () => now, send: async (_, field) => cuts.push(field.input) });
  engine.connected = true;
  engine.arm();
  await engine.receive(message(++now, 1, "MATCH_START", 12));
  await engine.receive(message(++now, 1, "MATCH_LOAD", 14));
  await engine.receive(message(++now, 2, "MATCH_LOAD", 13));
  await engine.receive(message(++now, 1, "MATCH_POST", 12));
  assert.deepEqual(cuts, [1]);
  await engine.receive(message(++now, 2, "MATCH_START", 13));
  await engine.receive(message(++now, 1, "MATCH_POST", 12));
  await engine.receive(message(++now, 1, "MATCH_ABORT", 14));
  await engine.receive(message(++now, 2, "MATCH_POST", 13));
  assert.deepEqual(cuts, [1, 2]);
});

test("three uninterrupted minutes cue the loaded field once without waiting for results", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1800000000000 });
  const cuts = [];
  const engine = new Engine(config(), { send: async (_, field) => cuts.push(field.input) });
  engine.connected = true;
  engine.arm();
  t.mock.timers.tick(1);
  await engine.receive(message(Date.now(), 1, "MATCH_START", 12));
  t.mock.timers.tick(10);
  await engine.receive(message(Date.now(), 2, "MATCH_LOAD", 13));
  t.mock.timers.tick(179989);
  assert.deepEqual(cuts, [1]);
  t.mock.timers.tick(1);
  assert.deepEqual(cuts, [1, 2]);
  await new Promise(setImmediate);
  t.mock.timers.tick(1);
  await engine.receive(message(Date.now(), 1, "MATCH_POST", 12));
  assert.deepEqual(cuts, [1, 2]);
});

test("an abort cancels the old timer and a new start gets a full three minutes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1800000000000 });
  const cuts = [];
  const engine = new Engine(config(), { send: async (_, field) => cuts.push(field.input) });
  engine.connected = true;
  engine.arm();
  t.mock.timers.tick(1);
  await engine.receive(message(Date.now(), 1, "MATCH_START", 12));
  t.mock.timers.tick(100);
  await engine.receive(message(Date.now(), 1, "MATCH_ABORT", 12));
  t.mock.timers.tick(100);
  await engine.receive(message(Date.now(), 2, "MATCH_START", 13));
  t.mock.timers.tick(100);
  await engine.receive(message(Date.now(), 1, "MATCH_LOAD", 14));
  t.mock.timers.tick(179900 - 1);
  assert.deepEqual(cuts, [1, 2]);
  t.mock.timers.tick(1);
  assert.deepEqual(cuts, [1, 2, 1]);
});

test("a posted result that cues immediately cancels the three-minute fallback", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1800000000000 });
  const logs = [];
  const engine = new Engine(config(), { send: async () => {} });
  engine.on("log", (line) => logs.push(line));
  engine.connected = true;
  engine.arm();
  t.mock.timers.tick(1);
  await engine.receive(message(Date.now(), 1, "MATCH_START", 12));
  t.mock.timers.tick(1);
  await engine.receive(message(Date.now(), 2, "MATCH_LOAD", 13));
  t.mock.timers.tick(1);
  await engine.receive(message(Date.now(), 1, "MATCH_POST", 12));
  t.mock.timers.tick(180000);
  assert.equal(logs.filter((line) => line.startsWith("NEXT MATCH confirmed")).length, 1);
  assert.equal(logs.some((line) => line.startsWith("Three minutes")), false);
});

test("saved settings without an ATEM transition continue to use Cut", () => {
  const settings = config();
  delete settings.atemTransition;
  assert.equal(new Engine(settings).c.atemTransition, "cut");
  assert.throws(() => new Engine(config({ atemTransition: "wipe" })), /Invalid ATEM transition/);
});
