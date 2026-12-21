"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { defaults, Engine, validate } = require("../src/core");
const { breakLabels } = require("../src/ceremonies");

function fixture(settings = {}, extra = {}) {
  let time = 1800000000000;
  const outputs = [], scenes = [], ledger = {}, logs = [];
  const engine = new Engine({ ...defaults, code:"TEST", verified:true, mode:"usb", fieldZero:"first",
    ceremony: { enabled:true, obs:true, breaks:"8, 9, 10", ...settings } }, {
    now: () => time, ledger,
    send: async (_, f) => outputs.push(f.input),
    scene: async name => { scenes.push(name); return name; }, ...extra,
  });
  engine.on("log", msg => logs.push(msg));
  engine.connected = true;
  engine.arm();
  function match(type, shortName, field = 1, number = 8, ts = ++time) {
    return engine.receive(JSON.stringify({ updateType:type, updateTime:ts, payload:{
      type: type === "MATCH_POST" ? "ApiV2UpdateMatchResultsPayload" : "ApiV2UpdateMatchPayload",
      field, shortName, number,
    }}));
  }
  const display = (type, overrides = {}, opened = 0) => engine.displayCue(JSON.stringify({
    type, field:0, ts:++time, index:time, init:false, params:{secret:"not public"}, ...overrides,
  }), opened);
  return {engine, outputs, scenes, ledger, match, display, logs, now:()=>time};
}

test("legacy settings are disabled, exact M and F labels only, no passwords serialized", () => {
  const old = {...defaults}; delete old.ceremony;
  assert.equal(validate(old).ceremony.enabled, false);
  assert.deepEqual(breakLabels("8, M8,9, 10,f1"),["M8","M9","M10","F1"]);
  for(const bad of ["Q8","P8","-1","1,,2","8-12","0","F0"]) assert.throws(()=>breakLabels(bad));
  assert.throws(()=>fixture({matchScene:"Awards"}));
  assert.throws(()=>fixture({center:false,obs:false}));
  assert.throws(()=>fixture({input:5}));
  assert.equal(fixture({password:"not saved"}).engine.c.ceremony.password,undefined);
});

test("three posted playoff breaks, hold through loads, return on next start including raw zero", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const {match, outputs, scenes, engine, display} = fixture();
  for(const n of [8,9,10]) {
    await match("MATCH_START","M"+n,1,100+n);
    await match("MATCH_LOAD","M"+(n+1),2,101+n);
    t.mock.timers.tick(185000);
    assert.equal(engine.ceremony,false);
    await match("MATCH_COMMIT","M"+n,1,100+n);
    assert.equal(engine.ceremony,false);
    await match("MATCH_POST","M"+n,1,100+n);
    await match("MATCH_POST","M"+n,1,100+n);
    assert.equal(engine.ceremony,true);
    await display("SHOW_AWARD");
    await display("SHOW_BLANK");
    await match("MATCH_LOAD","M"+(n+1),2,101+n);
    t.mock.timers.tick(900000);
    assert.equal(engine.ceremony,true);
    assert.equal(engine.armed,true);
  }
  await match("MATCH_START","F1",0,1);
  assert.deepEqual(outputs,[1,3,1,3,1,3,1]);
  assert.deepEqual(scenes,["Matches","Awards","Matches","Awards","Matches","Awards","Matches"]);
  assert.equal(engine.ceremony,false);
});

test("qualifications, practice, unknown labels, aborted and unrelated results cannot trigger scheduled cuts", async () => {
  const {match,outputs,engine} = fixture();
  for(const id of ["Q8","P8","T8","8",undefined,"M11","M8-2"]) {
    await match("MATCH_START",id);
    await match("MATCH_POST",id);
  }
  await match("MATCH_START","M8");
  await match("MATCH_POST","M8",2);
  await match("MATCH_POST","M8",1,9);
  await match("MATCH_ABORT","M8");
  await match("MATCH_POST","M8");
  assert.equal(engine.ceremony,false);
  assert.equal(outputs.includes(3),false);
});

test("audience cues ignore reset, old, duplicate and in-match messages and never log award recipients", async () => {
  const {display,match,outputs,logs,now,engine} = fixture();
  await display("SHOW_AWARD",{init:true});
  await display("SHOW_AWARD",{ts:now()-6000});
  await display("SHOW_SELECTION",{},now()+1000);
  await display("SHOW_VIDEO");
  await display("SHOW_SELECTION");
  await display("SHOW_SELECTION");
  await display("SHOW_AWARD");
  await match("MATCH_START","Q1",2);
  await display("SHOW_AWARD");
  await match("MATCH_POST","Q1",2);
  await display("SHOW_ADVANCEMENT");
  await engine.resumeField(0);
  await display("SHOW_AWARD");
  assert.deepEqual(outputs,[3,2,3,1]);
  assert.equal(engine.armed,true);
  assert.ok(!logs.join("").includes("not public"));
});

test("scene-only ceremonies and operator cues respect disarm and replay guard", async () => {
  const {engine,match,outputs,scenes,display} = fixture({center:false,display:false});
  await display("SHOW_AWARD");
  await engine.beginCeremony("Operator");
  await match("MATCH_START","Q8",2);
  engine.disarm();
  await assert.rejects(engine.beginCeremony("Operator"));
  await match("MATCH_START","Q9");
  assert.deepEqual(scenes,["Awards","Matches"]);
  assert.deepEqual(outputs,[2]);
  const bad=fixture({}, {persist:()=>{throw Error("no disk")}});
  await bad.display("SHOW_SELECTION");
  assert.equal(bad.engine.armed,false);
  assert.deepEqual(bad.outputs,[]);
});

test("a match start during a ceremony switch waits for it and wins, unless disarmed", async () => {
  for(const cancel of [false,true]){
    let complete;
    const {display,match,engine,outputs}=fixture({}, {scene:name=>name==="Awards" ? new Promise(r=>complete=r) : Promise.resolve(name)});
    const award=display("SHOW_AWARD");
    const next=match("MATCH_START","M9",2);
    if(cancel)engine.disarm();
    complete("Awards");
    await Promise.all([award,next]);
    assert.deepEqual(outputs,cancel?[3]:[3,2]);
    assert.equal(engine.armed,!cancel);
  }
});

test("OBS failure disarms without retry and a lost display cannot cut", async () => {
  const {engine,display,outputs}=fixture({}, {scene:async()=>{throw Error("OBS timeout")}});
  await display("SHOW_AWARD");
  await display("SHOW_SELECTION");
  assert.equal(engine.armed,false);
  assert.deepEqual(outputs,[3]);
});

test("valid start from an unmapped field restores OBS only during ceremony", async () => {
  const {display,match,outputs,scenes}=fixture();
  await display("SHOW_SELECTION");
  await match("MATCH_START","M1",77);
  assert.deepEqual(scenes,["Awards","Matches"]);
  assert.deepEqual(outputs,[3]);
});
