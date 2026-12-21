"use strict";
const { createHash } = require("node:crypto");
const WebSocket = require("ws");
const hash = value => createHash("sha256").update(value).digest("base64");

// One bounded local OBS WebSocket v5 session per cue. Never replay a set request.
function obsScene(port, password, target, permitted = () => true) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid OBS port");
  return new Promise((resolve, reject) => {
    const ws = new WebSocket("ws://127.0.0.1:" + port, {
      maxPayload: 1048576, handshakeTimeout: 2000, perMessageDeflate: false,
    });
    let phase = "hello", done = false, id = 0;
    const timer = setTimeout(() => finish("OBS timed out. Check Program before retrying."), 3500);
    function finish(error, value) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (ws.readyState === WebSocket.OPEN) ws.close();
      else ws.terminate();
      if (error) reject(Error(error));
      else resolve(value);
    }
    function request(requestType, requestData = {}) {
      phase = requestType;
      ws.send(JSON.stringify({ op: 6, d: { requestType, requestId: String(++id), requestData } }));
    }
    ws.on("error", () => finish("Check OBS WebSocket server and port on this PC."));
    ws.on("close", code => finish(code === 4009 ? "Check the OBS password." : "OBS disconnected. Check Program."));
    ws.on("message", raw => {
      if (done) return;
      try {
        const { op, d } = JSON.parse(raw);
        if (op === 0 && phase === "hello") {
          const identify = { rpcVersion: 1, eventSubscriptions: 0 };
          if (d.authentication) {
            if (!password) return finish("Enter the OBS WebSocket password.");
            const { salt, challenge } = d.authentication;
            if (typeof salt !== "string" || typeof challenge !== "string") throw Error();
            identify.authentication = hash(hash(password + salt) + challenge);
          }
          phase = "identify";
          ws.send(JSON.stringify({ op: 1, d: identify }));
        } else if (op === 2 && phase === "identify") {
          request("GetSceneList");
        } else if (op === 7 && d.requestId === String(id) && d.requestType === phase) {
          if (d.requestStatus?.result !== true) return finish("OBS rejected " + phase + ". Check the scene names.");
          if (phase === "GetSceneList") {
            const scenes = d.responseData.scenes.map(s => s.sceneName);
            const current = d.responseData.currentProgramSceneName;
            if (!target) return finish(null, { scenes, current });
            if (!scenes.includes(target)) return finish("OBS scene not found: " + target);
            if (current === target) return finish(null, "Already on " + target);
            if (!permitted()) return finish(null, "Scene change cancelled");
            request("SetCurrentProgramScene", { sceneName: target });
          } else if (phase === "SetCurrentProgramScene") {
            finish(null, "Program change accepted: " + target);
          }
        }
      } catch { finish("Unexpected OBS WebSocket response. Check that OBS supports v5."); }
    });
  });
}
module.exports = { obsScene };
