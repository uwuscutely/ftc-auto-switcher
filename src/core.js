"use strict";
const { EventEmitter } = require("node:events");
const http = require("node:http");
const https = require("node:https");
const { ceremonyDefaults, validateCeremony, scheduled } = require("./ceremonies");
const defaults = {
  ceremony: ceremonyDefaults,
  host: "http://10.0.0.10",
  code: "",
  mode: "monitor",
  atem: "192.168.1.240",
  atemTransition: "cut",
  companion: "http://127.0.0.1:8000",
  verified: false,
  fieldZero: "ignore",
  fields: [
    { label: "Field 1", raw: 1, input: 1, page: 1, row: 0, column: 0 },
    { label: "Field 2", raw: 2, input: 2, page: 1, row: 0, column: 1 },
  ],
};
function base(value) {
  const u = new URL(value);
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.pathname !== "/" ||
    u.search ||
    u.hash
  )
    throw Error("Use an HTTP(S) host and optional port only");
  return u;
}
function validate(c) {
  base(c.host);
  if (c.mode === "companion") base(c.companion);
  if (!["monitor", "atem", "usb", "companion"].includes(c.mode))
    throw Error("Invalid mode");
  if (typeof c.code !== "string" || c.code.length > 100)
    throw Error("Invalid event code");
  if (c.mode === "atem" && (typeof c.atem !== "string" || !c.atem.trim() || /[\s/:]/.test(c.atem)))
    throw Error("ATEM needs an IP address or hostname");
  if (!Array.isArray(c.fields) || c.fields.length !== 2)
    throw Error("Two field mappings required");
  let ids = new Set();
  for (const f of c.fields) {
    if (
      !Number.isSafeInteger(f.raw) ||
      f.raw < 0 ||
      f.raw > 2147483647 ||
      ids.has(f.raw)
    )
      throw Error("Raw field IDs must be distinct nonnegative integers");
    ids.add(f.raw);
    for (const [k, min, max] of [
      ["input", 1, 4],
      ["page", 1, 99],
      ["row", 0, 31],
      ["column", 0, 31],
    ])
      if (!Number.isInteger(f[k]) || f[k] < min || f[k] > max)
        throw Error("Invalid " + k);
  }
  const fieldZero = c.fieldZero === undefined ? defaults.fieldZero : c.fieldZero;
  if (!["ignore", "first", "second"].includes(fieldZero))
    throw Error("Choose a camera or Ignore for Field ID 0");
  if (ids.has(0) && fieldZero !== "ignore")
    throw Error("Field ID 0 already has a direct camera mapping");
  const atemTransition = c.atemTransition ?? defaults.atemTransition;
  if (!["cut", "auto"].includes(atemTransition)) throw Error("Invalid ATEM transition");
  return { ...structuredClone(c), atemTransition, fieldZero, ceremony: validateCeremony(c.ceremony) };
}
function streamURL(c) {
  const u = base(c.host);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  u.pathname = "/api/v2/stream/";
  u.searchParams.set("code", c.code);
  return u.href;
}
function request(url, method, timeout) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const req = client.request(url, {
      method,
      agent: false,
      signal: AbortSignal.timeout(timeout),
      headers: method === "POST" ? { "Content-Length": "0" } : undefined,
    }, (res) => {
      const chunks = [];
      let size = 0;
      res.on("data", (chunk) => {
        size += chunk.length;
        if (size > 131072) req.destroy(Error("HTTP response too large"));
        else chunks.push(chunk);
      });
      res.on("error", reject);
      res.on("end", () => resolve({
        status: res.statusCode,
        body: Buffer.concat(chunks).toString("utf8"),
      }));
    });
    req.on("error", reject);
    req.end();
  });
}
async function discover(c) {
  const r = await request(new URL("/api/v1/events/", base(c.host)), "GET", 4000);
  if (r.status !== 200) throw Error("Discovery HTTP " + r.status);
  const j = JSON.parse(r.body);
  if (
    !Array.isArray(j.eventCodes) ||
    !j.eventCodes.every((x) => typeof x === "string")
  )
    throw Error("Unexpected eventCodes response");
  return j.eventCodes;
}
async function press(c, f) {
  const u = new URL(
    `/api/location/${f.page}/${f.row}/${f.column}/press`,
    base(c.companion),
  );
  const r = await request(u, "POST", 3000);
  if (r.status !== 200 || r.body.trim() !== "ok")
    throw Error(
      "Companion did not confirm a configured button (HTTP " + r.status + ")",
    );
}
const fieldEvents = new Set([
  "MATCH_LOAD", "MATCH_START", "MATCH_ABORT", "MATCH_COMMIT", "MATCH_POST",
  "SHOW_PREVIEW", "SHOW_MATCH", "INIT_SUBMITTED",
]);
const fieldPayloads = new Set([
  "ApiV2UpdateMatchPayload",
  "ApiV2UpdateMatchInitPayload",
  "ApiV2UpdateMatchResultsPayload",
]);

const preparationDelay = 180000;

function sameMatch(a, b) {
  return a?.field === b.field && a.number === b.number &&
    (!a.shortName || !b.shortName || a.shortName === b.shortName);
}

class Engine extends EventEmitter {
  constructor(
    c,
    {
      now = Date.now,
      send = async () => {},
      scene = async () => { throw Error("OBS unavailable"); },
      persist = () => {},
      ledger = {},
    } = {},
  ) {
    super();
    this.c = validate(c);
    this.now = now;
    this.send = send;
    this.scene = scene;
    this.ceremony = false;
    this.generation = 0;
    this.holdDisplay = false;
    this.persist = persist;
    this.ledger = ledger;
    this.armed = false;
    this.connected = false;
    this.busy = false;
    this.barrier = now();
    this.loaded = new Map();
    this.fieldCueTime = new Map();
  }
  log(s) {
    this.emit("log", s);
  }
  disarm(reason = "Operator") {
    this.generation++;
    this.ceremony = false;
    this.armed = false;
    this.barrier = this.now();
    this.clearPreparation();
    this.log("Switching Off: " + reason);
  }
  arm() {
    if (!this.connected) throw Error("Connect scoring first");
    if (this.c.mode === "monitor") throw Error("Monitor mode never switches");
    if (this.c.verified !== true)
      throw Error("Verify raw field IDs and timestamps in monitor mode first");
    if (this.busy) throw Error("Wait for current command");
    this.barrier = this.now();
    this.holdDisplay = false;
    this.armed = true;
    this.generation++;
    this.ceremony = false;
    this.clearPreparation();
    this.log("Switching On: waiting for the next match start");
  }
  clearPreparation() {
    clearTimeout(this.preparationTimer);
    this.activeMatch = undefined;
    this.preparationReadyAt = undefined;
    this.loaded.clear();
    this.fieldCueTime.clear();
  }

  async beginCeremony(reason, timestamp = this.now()) {
    const c = this.c.ceremony;
    if (!this.armed || !this.connected || !c.enabled || this.c.mode === "monitor")
      throw Error("Enable ceremony controls and switching first.");
    if (this.ceremony) return;
    if (this.busy) {
      this.log("Ceremony cue skipped during a switch. Use Center Camera when ready.");
      return;
    }
    const scope = JSON.stringify([base(this.c.host).origin, this.c.code]);
    const key = scope + "|ceremony";
    if (timestamp <= (this.ledger[key] || 0) || timestamp < (this.ledger[scope] || 0)) return;
    this.ledger[key] = timestamp;
    try { this.persist(this.ledger); }
    catch { this.disarm("Cannot persist replay guard"); return; }
    this.clearPreparation();
    this.ceremony = true;
    this.log("Ceremony started · " + reason);
    const center = { label: "Center Camera", input: c.input, page: c.page, row: c.row, column: c.column };
    const job = this.output(c.center ? center : null, "CEREMONY", c.obs ? c.awardScene : null);
    this.ceremonyJob = job;
    try { await job; }
    finally { if (this.ceremonyJob === job) this.ceremonyJob = null; }
  }

  async resumeField(index) {
    if (!this.armed || !this.connected || !this.ceremony || this.busy ||
        !Number.isInteger(index) || !this.c.fields[index]) throw Error("Wait for an active ceremony.");
    this.ceremony = false;
    this.holdDisplay = true;
    const c = this.c.ceremony;
    await this.output(this.c.fields[index], "RETURN", c.obs ? c.matchScene : null);
  }

  async displayCue(raw, connectedAt) {
    if (!this.c.ceremony.enabled || !this.c.ceremony.display || !this.connected) return;
    let cue;
    try { cue = JSON.parse(raw); } catch { return; }
    const now = this.now();
    if (!["SHOW_AWARD", "SHOW_ADVANCEMENT", "SHOW_SELECTION"].includes(cue?.type) ||
        cue.init !== false || !Number.isSafeInteger(cue.index) || cue.index < 0 ||
        !Number.isSafeInteger(cue.ts) || cue.ts <= Math.max(this.barrier, connectedAt) ||
        cue.ts > now + 1000 || now - cue.ts > 5000 ||
        !Number.isInteger(cue.field) || cue.field < 0 ||
        !cue.params || typeof cue.params !== "object" || Array.isArray(cue.params)) return;
    // Award data can include unrevealed recipients. Never log the payload.
    if (this.ceremony || this.holdDisplay) return;
    this.log("Audience display · " + cue.type);
    if (!this.armed || this.c.mode === "monitor") return;
    if (this.activeMatch && (!this.activeMatch.finished || cue.ts <= this.activeMatch.startedAt)) {
      this.log("Display cue ignored while a match is active.");
      return;
    }
    await this.beginCeremony(cue.type, cue.ts);
  }

  async allowPreparation(timestamp) {
    clearTimeout(this.preparationTimer);
    this.preparationReadyAt = timestamp;
    await this.prepareNext(timestamp);
  }

  async prepareNext(triggerTime) {
    if (this.preparationReadyAt === undefined) return;
    if (this.loaded.size !== 1) {
      this.log(this.loaded.size ? "NEXT MATCH waiting: multiple fields are loaded" :
        "NEXT MATCH waiting: no next field loaded");
      return;
    }
    const next = this.loaded.values().next().value;
    const previous = this.activeMatch;
    this.activeMatch = undefined;
    this.preparationReadyAt = undefined;
    if (next.field === previous.field) {
      this.log("NEXT MATCH uses the same field: " + next.mapping.label);
      return;
    }
    if (this.busy) {
      this.disarm("Overlapping command; next-match cut dropped");
      return;
    }
    const scope = JSON.stringify([base(this.c.host).origin, this.c.code]);
    const key = scope + "|prepare";
    if (triggerTime <= (this.ledger[key] || 0)) return;
    this.ledger[key] = triggerTime;
    try {
      this.persist(this.ledger);
    } catch {
      this.disarm("Cannot persist replay guard");
      return;
    }
    await this.output(next.mapping, "NEXT MATCH");
  }

  async observePreparation(type, payload, timestamp) {
    if (!this.armed || !this.connected || this.c.mode === "monitor") return;
    const age = this.now() - timestamp;
    if (
      !fieldPayloads.has(payload?.type) ||
      !Number.isInteger(payload.field) || payload.field < 0 ||
      !Number.isInteger(payload.number) ||
      !Number.isSafeInteger(timestamp) || timestamp <= this.barrier ||
      age < -1000 || age > 5000
    ) return;

    if (this.ceremony) return;
    const { field } = payload;
    if (type === "MATCH_COMMIT" && sameMatch(this.activeMatch, payload) &&
        timestamp >= this.activeMatch.startedAt) this.activeMatch.finished = true;
    if (type === "MATCH_POST") {
      if (!sameMatch(this.activeMatch, payload) || timestamp < this.activeMatch.startedAt ||
          this.preparationReadyAt !== undefined) return;
      this.activeMatch.finished = true;
      const match = { shortName: this.activeMatch.shortName || payload.shortName };
      if (scheduled(this.c.ceremony, match)) {
        await this.beginCeremony("Result posted · " + match.shortName, timestamp);
        return;
      }
      await this.allowPreparation(timestamp);
      return;
    }
    if (type !== "MATCH_LOAD" && type !== "MATCH_ABORT") return;
    if (timestamp <= (this.fieldCueTime.get(field) || 0)) return;
    const mapping = this.c.fields.find((setting) => setting.raw === field);
    if (!mapping) return;
    this.fieldCueTime.set(field, timestamp);
    if (type === "MATCH_ABORT") {
      if (sameMatch(this.loaded.get(field), payload)) this.loaded.delete(field);
      if (sameMatch(this.activeMatch, payload)) {
        clearTimeout(this.preparationTimer);
        this.activeMatch = undefined;
        this.preparationReadyAt = undefined;
      } else {
        await this.prepareNext(timestamp);
      }
      return;
    }
    if (sameMatch(this.activeMatch, payload)) return;
    this.loaded.set(field, { ...payload, mapping });
    await this.prepareNext(timestamp);
  }

  // Normalize before matching starts, loads, aborts, results and replay keys.
  // Operator-facing events and activity retain the original FTC Live ID.
  routedField(raw) {
    if (raw !== 0 || this.c.fieldZero === "ignore") return raw;
    return this.c.fields[this.c.fieldZero === "first" ? 0 : 1].raw;
  }

  async receive(raw) {
    // FTC Live can return a plain-text heartbeat reply alongside JSON events.
    if (raw === "pong") return;
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      const length = Buffer.byteLength(raw, "utf8");
      const preview = JSON.stringify(raw.slice(0, 120));
      const summary = length + " bytes, preview " + preview + (raw.length > 120 ? " (truncated)" : "");
      const now = this.now();
      if (this.invalidJson?.summary !== summary || now - this.invalidJson.time >= 60000) {
        this.invalidJson = { summary, time: now };
        this.log("Ignored invalid JSON from FTC Live (" + summary + ")");
      }
      return;
    }
    if (!m || !fieldEvents.has(m.updateType)) return;
    const rawField = m.payload?.field;
    const field = this.routedField(rawField);
    const p = field === rawField ? m.payload : { ...m.payload, field };
    if (
      fieldPayloads.has(p?.type) &&
      Number.isInteger(p.field) && p.field >= 0 && p.field <= 2147483647 &&
      Number.isInteger(p.number) &&
      Number.isSafeInteger(m.updateTime) && m.updateTime > 0 &&
      m.updateTime <= 8640000000000000
    ) {
      this.emit("field", {
        field: rawField, number: p.number, event: m.updateType,
        ...(field !== rawField ? { routedField: field } : {}),
        timestamp: m.updateTime,
        name: typeof p.shortName === "string" ? p.shortName.slice(0, 80) : "",
        ...(p.type === "ApiV2UpdateMatchInitPayload" &&
          [p.red1, p.red2, p.blue1, p.blue2].every(Number.isSafeInteger)
          ? { redTeams: [p.red1, p.red2], blueTeams: [p.blue1, p.blue2] } : {}),
        ...(["RED", "BLUE", "TIE"].includes(p.winner) ? { winner: p.winner } : {}),
        ...(Number.isInteger(p.redScore) && Number.isInteger(p.blueScore)
          ? { red: p.redScore, blue: p.blueScore } : {}),
      });
    }
    if (m.updateType !== "MATCH_START") {
      await this.observePreparation(m.updateType, p, m.updateTime);
      return;
    }
    this.log("MATCH_START " + JSON.stringify(m));
    if (
      !p ||
      p.type !== "ApiV2UpdateMatchPayload" ||
      !Number.isInteger(p.field) ||
      !Number.isInteger(p.number) ||
      !Number.isSafeInteger(m.updateTime)
    ) {
      this.log("Ignored: unexpected payload schema");
      return;
    }
    const f = this.c.fields.find((x) => x.raw === p.field);
    if (field !== rawField) this.log("Field ID 0 → " + f.label + " Camera");
    const n = this.now();
    const scope = JSON.stringify([base(this.c.host).origin, this.c.code]);
    const key = scope + "|" + p.field;
    const rawKey = scope + "|" + rawField;
    const age = n - m.updateTime;
    if (
      age < -1000 ||
      age > 5000 ||
      m.updateTime < (this.ledger[scope] || 0) ||
      m.updateTime < (this.ledger[scope + "|ceremony"] || 0) ||
      m.updateTime <= this.barrier ||
      m.updateTime <= (this.ledger[key] || 0) ||
      m.updateTime <= (this.ledger[rawKey] || 0)
    ) {
      this.log("Ignored: stale, duplicate, before switching was enabled, or clock mismatch");
      return;
    }
    const restoreOnly = !f && this.ceremony && this.c.ceremony.obs &&
      rawField >= 0 && rawField <= 2147483647;
    if (!f && !restoreOnly) {
      if (this.armed && this.connected) this.clearPreparation();
      this.log("Ignored: unmapped raw field " + p.field);
      return;
    }
    // Persist before sending: ambiguous failures are never retried, even after restart.
    this.ledger[key] = m.updateTime;
    this.ledger[rawKey] = m.updateTime;
    this.ledger[scope] = m.updateTime;
    try {
      this.persist(this.ledger);
    } catch (e) {
      this.disarm("Cannot persist replay guard");
      return;
    }
    if (!this.armed || !this.connected || this.c.mode === "monitor") {
      this.log("Observed only");
      return;
    }
    if (this.ceremonyJob) {
      const generation = this.generation;
      await this.ceremonyJob;
      if (!this.armed || generation !== this.generation || !this.connected || this.ledger[scope] > m.updateTime) return;
      if (this.now() - m.updateTime > 5000) {
        this.disarm("Delayed match start expired. Check the camera and OBS.");
        return;
      }
    }
    if (this.busy) {
      this.disarm("Overlapping command; event dropped");
      return;
    }
    clearTimeout(this.preparationTimer);
    this.ceremony = false;
    this.holdDisplay = false;
    if (restoreOnly) {
      this.clearPreparation();
      this.log("Unmapped field " + rawField + ". Restoring only the OBS match scene. Check the camera.");
      await this.output(null, "AUTO", this.c.ceremony.matchScene);
      return;
    }
    const active = this.activeMatch = { ...p, startedAt: m.updateTime, finished: false };
    this.preparationReadyAt = undefined;
    const deadline = m.updateTime + preparationDelay;
    if (scheduled(this.c.ceremony, active) || (this.c.ceremony.enabled && this.c.ceremony.breaks.trim() && !active.shortName)) {
      this.log(active.shortName ? "Awards scheduled after " + active.shortName + " posts. Next-field timer paused." :
        "No match label. Waiting for posted results before preparing the next field.");
    } else this.preparationTimer = setTimeout(() => {
      if (!this.armed || !this.connected || this.activeMatch !== active) return;
      this.log("Three minutes since start; preparing the next field");
      this.allowPreparation(deadline).catch((error) => {
        this.disarm("Next-match timer failed: " + error.message);
      });
    }, Math.max(0, deadline - this.now()));
    this.preparationTimer?.unref?.();
    if (m.updateTime >= (this.fieldCueTime.get(p.field) || 0)) {
      this.fieldCueTime.set(p.field, m.updateTime);
      this.loaded.delete(p.field);
    } else if (sameMatch(this.loaded.get(p.field), p)) {
      this.loaded.delete(p.field);
    }
    const c = this.c.ceremony;
    await this.output(f, "AUTO", c.enabled && c.obs ? c.matchScene : null);
  }
  async output(f, reason, scene = null) {
    if (this.busy) throw Error("Command already in progress");
    if (this.c.mode === "monitor") {
      this.log("SIMULATION only: " + f.label + " → HDMI " + f.input);
      return;
    }
    this.busy = true;
    try {
      if (scene) {
        const generation = this.generation;
        const permitted = () => this.armed && this.connected && generation === this.generation;
        const jobs = [this.scene(scene, permitted)];
        if (f) jobs.push(this.send(this.c, f));
        const results = await Promise.allSettled(jobs);
        const failure = results.find(result => result.status === "rejected");
        if (failure) throw failure.reason;
        this.log("OBS · " + results[0].value);
      } else if (f) await this.send(this.c, f);
      this.log(reason + " confirmed: " + (f?.label || scene));
    } catch (e) {
      this.disarm("Output error: " + e.message);
      this.log("No retry and no fallback; outcome may be unknown");
    } finally {
      this.busy = false;
    }
  }
  async manual(index) {
    if (!Number.isInteger(index) || !this.c.fields[index])
      throw Error("Invalid field");
    this.disarm("Manual override");
    const auto = ["usb", "atem"].includes(this.c.mode) && this.c.atemTransition === "auto";
    await this.output(this.c.fields[index], auto ? "MANUAL AUTO" : "MANUAL CUT");
  }
}
module.exports = { defaults, validate, streamURL, discover, press, Engine };
