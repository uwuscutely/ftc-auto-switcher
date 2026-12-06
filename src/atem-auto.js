"use strict";

const { setTimeout: delay } = require("node:timers/promises");

async function autoSwitch(atem, input, { background, connected }) {
  const mixEffect = () => {
    const state = atem.state?.video?.mixEffects?.[0];
    if (!connected() || !state) throw Error("ATEM disconnected during AUTO");
    return state;
  };

  function checkIdle(state) {
    if (state.transitionPosition.inTransition)
      throw Error("Wait for the current ATEM transition to finish");
  }

  function checkAutoReady(state) {
    checkIdle(state);
    if (state.transitionPreview)
      throw Error("Turn off Preview Transition on the ATEM before using ATEM Auto");
    if (!state.transitionProperties.nextSelection.includes(background))
      throw Error("Select BKGD under Next Transition on the ATEM before using ATEM Auto");
  }

  async function sendAndConfirm(send, confirmed, timeout, error) {
    const deadline = performance.now() + timeout;
    let timer;
    try {
      await Promise.race([
        send(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(Error(error)), timeout); }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    while (!confirmed(mixEffect())) {
      if (performance.now() >= deadline) throw Error(error);
      await delay(25);
    }
  }

  const initial = mixEffect();
  checkIdle(initial);
  if (initial.programInput === input) return;
  checkAutoReady(initial);
  await sendAndConfirm(
    () => atem.changePreviewInput(input, 0),
    (state) => state.previewInput === input,
    1500, "The ATEM did not confirm the requested preview input",
  );

  const staged = mixEffect();
  checkAutoReady(staged);
  if (staged.previewInput !== input) throw Error("The ATEM preview input changed before AUTO");
  if (staged.programInput === input) return;
  await sendAndConfirm(
    () => atem.autoTransition(0),
    (state) => !state.transitionPosition.inTransition && state.programInput === input,
    12000, "The ATEM did not confirm the AUTO transition",
  );
}

module.exports = { autoSwitch };
