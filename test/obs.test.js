"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { WebSocketServer } = require("ws");
const { obsScene } = require("../src/obs");
const { ScoringStream } = require("../src/scoring");
const mockObs = require("../tools/obs-fixture.cjs");

test("OBS v5 authentication, read-only discovery, idempotent Program transitions and cancellation",async t=>{
  const obs=await mockObs();
  t.after(()=>obs.close());
  const scene=(target,allowed)=>obsScene(obs.port,"demo-password",target,allowed);
  await assert.rejects(obsScene(obs.port,"bad","Awards"),/password/);
  await assert.rejects(scene("Absent"),/not found/);
  assert.deepEqual((await scene()).scenes,["Matches","Awards"]);
  await scene("Matches");
  await scene("Awards",()=>false);
  assert.deepEqual(obs.changes,[]);
  await scene("Awards");
  await scene("Awards");
  await scene("Matches");
  assert.deepEqual(obs.changes,["Awards","Matches"]);
});

test("audience stream registers for this event and all fields without match API writes", async t=>{
  const server=new WebSocketServer({host:"127.0.0.1",port:0});
  await once(server,"listening");
  const stream=new ScoringStream({host:"http://127.0.0.1:"+server.address().port,code:"DEMO A"},{audience:true});
  t.after(()=>{stream.stop();for(const c of server.clients)c.terminate();server.close()});
  const connected=once(server,"connection");
  stream.start();
  const [client,req]=await connected;
  assert.equal(req.url,"/stream/display/command/?code=DEMO+A");
  const [raw]=await once(client,"message");
  assert.equal(JSON.parse(raw).type,"audience");
  assert.equal(JSON.parse(raw).bindToField,"all");
  const update=once(stream,"update");
  client.send('{"type":"SHOW_SELECTION"}');
  assert.deepEqual(await update,['{"type":"SHOW_SELECTION"}']);
});
