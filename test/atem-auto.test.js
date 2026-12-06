"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { autoSwitch } = require("../src/atem-auto");

function fixture() {
  const calls = [];
  const mix = {
    programInput: 1,
    previewInput: 3,
    transitionPreview: false,
    transitionPosition: { inTransition: false },
    transitionProperties: { nextSelection: [1], nextStyle: "mix" },
  };
  const atem = {
    state: { video: { mixEffects: [mix] } },
    async changePreviewInput(input, me) {
      calls.push(["preview", input, me]);
      setImmediate(() => { mix.previewInput = input; });
    },
    async autoTransition(me) {
      calls.push(["auto", me]);
      assert.equal(mix.previewInput, 2);
      mix.transitionPosition.inTransition = true;
      mix.programInput = 2;
      setImmediate(() => { mix.transitionPosition.inTransition = false; });
    },
  };
  return { calls, mix, atem, options: { background: 1, connected: () => true } };
}

test("Ethernet AUTO confirms preview and waits for program and transition completion", async () => {
  const { calls, mix, atem, options } = fixture();
  await autoSwitch(atem, 2, options);
  assert.deepEqual(calls, [["preview", 2, 0], ["auto", 0]]);
  assert.deepEqual(mix.transitionProperties, { nextSelection: [1], nextStyle: "mix" });
  assert.equal(mix.transitionPosition.inTransition, false);
  await autoSwitch(atem, 2, options);
  assert.equal(calls.length, 2);
});

test("Ethernet AUTO refuses unsafe panel state and disconnects before dispatch", async () => {
  const { calls, mix, atem, options } = fixture();
  mix.transitionProperties.nextSelection = [2];
  await assert.rejects(autoSwitch(atem, 2, options), /BKGD/);
  mix.transitionProperties.nextSelection = [1];
  mix.transitionPreview = true;
  await assert.rejects(autoSwitch(atem, 2, options), /Preview Transition/);
  mix.transitionPreview = false;
  mix.transitionPosition.inTransition = true;
  await assert.rejects(autoSwitch(atem, 2, options), /current ATEM transition/);
  assert.deepEqual(calls, []);
  mix.transitionPosition.inTransition = false;
  let connected = true;
  atem.changePreviewInput = async () => { connected = false; };
  await assert.rejects(autoSwitch(atem, 2, { ...options, connected: () => connected }), /disconnected/);
  assert.deepEqual(calls, []);
});
