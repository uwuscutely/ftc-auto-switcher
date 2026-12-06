"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { UsbOutput } = require("../src/usb");

function fixture(t) {
  const sessions = [];
  const states = [];
  const usb = new UsbOutput(null, () => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), kill() {},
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
  child.stdout.write("ready 3\nprogram 4\n");
  assert.equal(child.stdin.read(), null);
  await assert.rejects(usb.cut(5));
  const cut = usb.cut(2);
  assert.equal(child.stdin.read().toString(), "2\n");
  await assert.rejects(usb.cut(1));
  child.stdout.write("ack 2\n");
  await cut;
  assert.deepEqual(program, [3, 4, 2]);
});

test("USB reconnect discards pending cuts and ignores retired helper messages", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { usb, sessions, states } = fixture(t);
  sessions[0].stdout.write("ready 1\n");
  const cut = usb.cut(4);
  sessions[0].stdout.write("lost Cable disconnected.\n");
  await assert.rejects(cut, /disconnected/);
  assert.equal(states.at(-1)[0], false);
  t.mock.timers.tick(1000);
  sessions[0].stdout.write("ready 3\nack 4\n");
  await assert.rejects(usb.cut(1));
  sessions[1].stdout.write("ready 2\n");
  assert.equal(sessions[1].stdin.read(), null);
  usb.stop();
  sessions[1].emit("close");
  t.mock.timers.tick(30000);
  assert.equal(sessions.length, 2);
});

test("USB timeout and mismatched readback fail closed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { usb, sessions } = fixture(t);
  sessions[0].stdout.write("ready 1\n");
  const first = usb.cut(2);
  t.mock.timers.tick(3000);
  await assert.rejects(first, /timed out/);
  t.mock.timers.tick(1000);
  sessions[1].stdout.write("ready 1\n");
  const next = usb.cut(3);
  sessions[1].stdout.write("ack 1\n");
  await assert.rejects(next, /did not match/);
});

test("Missing USB runtime shows actionable feedback and stops retries", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { usb, sessions, states } = fixture(t);
  sessions[0].stdout.write("fatal Install ATEM Switchers software.\n");
  t.mock.timers.tick(60000);
  assert.equal(sessions.length, 1);
  assert.deepEqual(states.at(-1), [false, "Install ATEM Switchers software."]);
  await assert.rejects(usb.cut(2));
});

test("USB AUTO stages one helper request and allows the switcher's timed transition", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { usb, sessions: [child] } = fixture(t);
  child.stdout.write("ready 1\n");
  const transition = usb.cut(3, "auto");
  assert.equal(child.stdin.read().toString(), "auto 3\n");
  t.mock.timers.tick(4000);
  child.stdout.write("ack 3\n");
  await transition;

  const rejected = usb.cut(2, "auto");
  child.stdout.write("reject Select BKGD under Next Transition.\n");
  await assert.rejects(rejected, /BKGD/);
  assert.equal(usb.ready, true);
});
