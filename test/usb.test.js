"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { runSession } = require("../src/usb-worker");
const { UsbOutput } = require("../src/usb");

function fixture(t) {
  const sessions = [];
  const states = [];
  const usb = new UsbOutput(() => {
    const child = Object.assign(new EventEmitter(), {
      commands: [], postMessage(command) { this.commands.push(command); }, kill() {},
    });
    sessions.push(child);
    return child;
  });
  usb.on("state", (...args) => states.push(args));
  t.after(() => usb.stop());
  usb.connect();
  return { usb, sessions, states };
}

test("USB only sends explicit HDMI cuts and confirms matching readback", async (t) => {
  const { usb, sessions: [child] } = fixture(t);
  await assert.rejects(usb.cut(1));
  const program = [];
  usb.on("program", (input) => program.push(input));
  child.emit("message", { type: "ready", input: 3 });
  child.emit("message", { type: "program", input: 4 });
  assert.equal(child.commands.length, 0);
  await assert.rejects(usb.cut(5));
  const cut = usb.cut(2);
  assert.deepEqual(child.commands, [{input:2, transition:"cut"}]);
  await assert.rejects(usb.cut(1));
  child.emit("message", { type: "ack", input: 2 });
  await cut;
  assert.deepEqual(program, [3, 4, 2]);
});

test("USB reconnect discards pending cuts and ignores retired worker messages", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { usb, sessions, states } = fixture(t);
  sessions[0].emit("message", { type: "ready", input: 1 });
  const cut = usb.cut(4);
  sessions[0].emit("message", { type: "lost", message: "Cable disconnected." });
  await assert.rejects(cut, /disconnected/);
  assert.equal(states.at(-1)[0], false);
  t.mock.timers.tick(1000);
  sessions[0].emit("message", { type: "ready", input: 3 });
  sessions[0].emit("message", { type: "ack", input: 4 });
  await assert.rejects(usb.cut(1));
  sessions[1].emit("message", { type: "ready", input: 2 });
  assert.equal(sessions[1].commands.length, 0);
  usb.stop();
  sessions[1].emit("exit");
  t.mock.timers.tick(30000);
  assert.equal(sessions.length, 2);
});

test("USB timeout and mismatched readback fail closed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { usb, sessions } = fixture(t);
  sessions[0].emit("message", { type: "ready", input: 1 });
  const first = usb.cut(2);
  t.mock.timers.tick(3000);
  await assert.rejects(first, /timed out/);
  t.mock.timers.tick(1000);
  sessions[1].emit("message", { type: "ready", input: 1 });
  const next = usb.cut(3);
  sessions[1].emit("message", { type: "ack", input: 1 });
  await assert.rejects(next, /did not match/);
});

test("Missing USB runtime shows actionable feedback and stops retries", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { usb, sessions, states } = fixture(t);
  sessions[0].emit("message", { type: "fatal", message: "Install ATEM Switchers software." });
  t.mock.timers.tick(60000);
  assert.equal(sessions.length, 1);
  assert.deepEqual(states.at(-1), [false, "Install ATEM Switchers software."]);
  await assert.rejects(usb.cut(2));
});

test("USB AUTO stages one worker request and allows the switcher's timed transition", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { usb, sessions: [child] } = fixture(t);
  child.emit("message", { type: "ready", input: 1 });
  const transition = usb.cut(3, "auto");
  assert.deepEqual(child.commands, [{input:3, transition:"auto"}]);
  t.mock.timers.tick(4000);
  child.emit("message", { type: "ack", input: 3 });
  await transition;

  const rejected = usb.cut(2, "auto");
  child.emit("message", { type: "reject", message: "Select BKGD under Next Transition." });
  await assert.rejects(rejected, /BKGD/);
  assert.equal(usb.ready, true);
});

test("integrated session reads on connection, verifies actual program and handles a panel change", async (t) => {
  const sent = [], calls = [];
  const port = Object.assign(new EventEmitter(), {postMessage: msg => sent.push(msg)});
  t.after(() => port.emit("close"));
  const session = {
    async Connect() { return "1"; },
    async ReadProgram() { return 4; },
    async Switch(input, auto) { calls.push({input,auto}); return ""; },
  };
  await runSession(port, () => session);
  assert.deepEqual(sent, [{ type:"ready", input:1 }]);
  assert.equal(calls.length, 0);
  port.emit("message", {data:{input:2,transition:"auto"}});
  await new Promise(setImmediate);
  assert.deepEqual(calls, [{input:2,auto:true}]);
  assert.deepEqual(sent.at(-1), {type:"ack",input:4});
  session.HasChange = true;
  await new Promise(resolve => setTimeout(resolve, 125));
  assert.deepEqual(sent.at(-1), {type:"program",input:4});
  session.Disconnected = true;
  await new Promise(resolve => setTimeout(resolve, 125));
  assert.equal(sent.at(-1).type,"lost");
  port.emit("message", {data:{input:3,transition:"cut"}});
  await new Promise(setImmediate);
  assert.equal(calls.length, 1);
});

test("missing runtime or a broken library never reports a ready USB output", async () => {
  const sent = [];
  const port = { postMessage: msg => sent.push(msg) };
  await runSession(port, () => { throw Error("Missing assembly"); });
  await runSession(port, () => ({ MissingRuntime:true, async Connect() {return "Install Blackmagic";} }));
  assert.deepEqual(sent.map(x=>x.type), ["fatal","fatal"]);
  assert.match(sent[0].message,/Missing assembly/);
  assert.match(sent[1].message,/Install Blackmagic/);
});
