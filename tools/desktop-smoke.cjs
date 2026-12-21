'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { WebSocketServer } = require('ws');
const delay = ms => new Promise(r=>setTimeout(r,ms));
async function wait(fn) {
  for(let i=0;i<160;i++){try {const v=await fn(); if(v) return v;}catch{} await delay(125);}
  throw Error('Timed out waiting for '+fn.toString());
}
async function main() {
  const args = process.argv.slice(2);
  const app = path.resolve(args.shift());
  const hits = [];
  const obs = await require('./obs-fixture.cjs')();
  const httpServer = http.createServer((req,res)=>{
    if(req.url==='/api/v1/events/')return res.end(JSON.stringify({eventCodes:['SCRIM','FINAL']}));
    hits.push(req.method+' '+req.url);
    res.end('ok');
  });
  const ws = new WebSocketServer({noServer:true});
  const audience = new WebSocketServer({noServer:true});
  httpServer.on('upgrade',(req,socket,head)=>{
    const target = req.url.startsWith('/stream/display/command/') ? audience :
      req.url.startsWith('/api/v2/stream/') ? ws : null;
    if(!target)return socket.destroy();
    target.handleUpgrade(req,socket,head,client=>target.emit('connection',client,req));
  });
  httpServer.listen(0,'127.0.0.1');await once(httpServer,'listening');
  const origin='http://127.0.0.1:'+httpServer.address().port;
  const free=http.createServer();free.listen(0,'127.0.0.1');await once(free,'listening');
  const port=free.address().port;await new Promise(ok=>free.close(ok));
  const started=performance.now(); const appProcess=spawn(app,[...args,'--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,
    '--user-data-dir='+path.resolve('work','smoke-profile')],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  appProcess.stderr.on('data',d=>process.stderr.write(d));
  let debug;
  try {
    const page=await wait(async()=> (await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(p=>p.url.includes('index.html')));
    debug=new WebSocket(page.webSocketDebuggerUrl);
    await once(debug,'open');
    let id=0;
    async function evaluate(expression) {
      const token=++id;
      const reply=new Promise((resolve,reject)=>{
        const listener=({data})=>{const reply=JSON.parse(data);if(reply.id!==token)return;debug.removeEventListener('message',listener);if(reply.error||reply.result.exceptionDetails)reject(Error(JSON.stringify(reply)));else resolve(reply.result.result.value);};
        debug.addEventListener('message',listener);
      });
      debug.send(JSON.stringify({id:token,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));
      return reply;
    }
    await wait(()=>evaluate("!document.getElementById('connect').disabled && document.getElementById('armed').innerText==='Switching Off'"));
    await wait(()=>evaluate("document.getElementById('startup').hidden && !document.getElementById('console').inert"));
    console.log('READY_MS', Math.round(performance.now()-started)); if(process.env.TIMING_ONLY)return; const field=(key,value)=>evaluate(`(()=>{const e=document.getElementById(${JSON.stringify(key)}); e[${JSON.stringify(typeof value==='boolean'?'checked':'value')}]=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    const click=k=>evaluate(`document.getElementById('${k}').click()`);
    assert.equal(await evaluate("document.getElementById('host').value"),'http://10.0.0.10');
    assert.equal(await evaluate("parseFloat(getComputedStyle(document.querySelector('.field-panel .inside')).paddingTop) > 0"),true);
    assert.equal(await evaluate("document.querySelector('.mark img').naturalWidth"), 256);
    assert.equal(await evaluate("document.getElementById('atem-transition-box').hidden"), true);
    await field('host',origin);
    await click('discover');
    await wait(()=>evaluate("!document.getElementById('events-box').hidden"));
    assert.equal(await evaluate("getComputedStyle(document.getElementById('events')).appearance"), 'base-select');
    assert.equal(await evaluate("getComputedStyle(document.getElementById('mode'), '::picker(select)').borderTopStyle"), 'solid');
    await evaluate("document.getElementById('events').value='SCRIM'; document.getElementById('events').dispatchEvent(new Event('change'))");
    assert.equal(await evaluate("document.getElementById('code').value"), 'SCRIM');
    assert.equal(await evaluate("document.getElementById('events-box').hidden"), true);
    assert.equal(await evaluate("document.getElementById('console').firstElementChild.classList.contains('field-panel')"), true);
    await field('mode','companion');await field('companion',origin);await field('verified',true);
    assert.equal(await evaluate("document.getElementById('fieldZero').value"), 'ignore');
    await field('fieldZero','first');
    assert.equal(await evaluate("document.getElementById('verified').checked"),false);
    await field('verified',true);
    await evaluate("document.querySelector('.ceremony-settings summary').click()");
    await field('ceremony-enabled',true);
    await click('nyc');
    assert.equal(await evaluate("document.getElementById('breaks').value"),'8, 9, 10');
    await field('use-obs',true);
    await field('obs-port',obs.port);
    await field('obs-password','demo-password');
    await click('scenes');
    await wait(()=>evaluate("!document.getElementById('scenes').disabled"));
    const sceneText = await evaluate("document.getElementById('scene-result').textContent || document.getElementById('message').textContent");
    assert.match(sceneText, /2 scenes/);
    await wait(()=>evaluate("!document.getElementById('connect').disabled"));
    assert.deepEqual(obs.changes,[]);
    const audienceConnected=once(audience,'connection');
    const connecting=once(ws,'connection');
    await click('connect');
    const [scoring]=await connecting;
    const [screen]=await audienceConnected;
    await wait(()=>evaluate("document.getElementById('status').innerText.includes('Scoring Connected')"));
    await wait(()=>evaluate("document.getElementById('progress').position === 1 && document.getElementById('phase').innerText.includes('Listening')"));
    scoring.send('pong');
    scoring.send('ping');
    await wait(()=>evaluate("document.getElementById('log').textContent.includes('4 bytes, preview \"ping\"')"));
    assert.equal(await evaluate("document.getElementById('log').textContent.includes('4 bytes, preview \"pong\"')"), false);
    await click('manual0');
    await wait(()=>hits.length===1);
    await wait(()=>evaluate("document.getElementById('log').textContent.includes('MANUAL CUT confirmed: Field 1')"));
    await wait(()=>evaluate("!document.getElementById('arm').disabled"));
    await click('arm');
    await wait(()=>evaluate("document.getElementById('armed').innerText==='Switching On'"));
    await delay(15);
    scoring.send(JSON.stringify({
      updateType: 'INIT_SUBMITTED', updateTime: Date.now() - 1,
      payload: { type: 'ApiV2UpdateMatchInitPayload', field: 2, number: 12, shortName: 'Q12', red1: 11, red2: 22, blue1: 33, blue2: 44 },
    }));
    await wait(()=>evaluate("document.getElementById('field-status').textContent.includes('Red · 11 / 22')"));
    const frame=JSON.stringify({updateType:'MATCH_START',updateTime:Date.now(),payload:{type:'ApiV2UpdateMatchPayload',field:2,number:12,shortName:'Q12'}});
    scoring.send(frame);scoring.send(frame);
    await wait(()=>hits.length===2);
    await wait(()=>evaluate("document.getElementById('field-status').textContent.includes('Field ID 2') && document.getElementById('field-status').textContent.includes('MATCH_START') && document.getElementById('field-status').textContent.includes('Field 2 Camera · Companion 1 / 0 / 1')"));
    await wait(()=>evaluate("document.getElementById('log').innerText.includes('AUTO confirmed')"));
    assert.equal(await evaluate("document.getElementById('field-status').textContent.includes('Since Start') && document.getElementById('field-status').textContent.includes('Blue · 33 / 44')"), true);
    scoring.send(JSON.stringify({
      updateType: 'MATCH_LOAD', updateTime: Date.now(),
      payload: { type: 'ApiV2UpdateMatchPayload', field: 1, number: 13, shortName: 'Q13' },
    }));
    scoring.send(JSON.stringify({
      updateType: 'MATCH_POST', updateTime: Date.now(),
      payload: { type: 'ApiV2UpdateMatchResultsPayload', field: 2, number: 12, shortName: 'Q12', redScore: 85, blueScore: 75, winner: 'RED' },
    }));
    await wait(()=>evaluate("document.getElementById('field-status').textContent.includes('85 pts') && document.getElementById('field-status').textContent.includes('Red Wins') && !document.querySelector('.field-elapsed')"));
    await wait(()=>hits.length===3);
    await wait(()=>evaluate("document.getElementById('log').textContent.includes('NEXT MATCH confirmed: Field 1')"));
    assert.deepEqual(hits,['POST /api/location/1/0/0/press','POST /api/location/1/0/1/press','POST /api/location/1/0/0/press']);
    const finals = JSON.stringify({
      updateType:'MATCH_START',updateTime:Date.now(),
      payload:{type:'ApiV2UpdateMatchPayload',field:0,number:1,shortName:'F1'}
    });
    scoring.send(finals);
    scoring.send(finals);
    await wait(()=>hits.length===4);
    await wait(()=>evaluate("Array.from(document.querySelectorAll('#field-status li')).some(card=>card.textContent.includes('Field ID 0') && card.textContent.includes('Field 1 Camera · Companion 1 / 0 / 0') && card.textContent.includes('F1'))"));
    assert.equal(await evaluate("document.getElementById('armed').innerText"),'Switching On');
    assert.equal(hits[3], 'POST /api/location/1/0/0/press');
    assert.equal((await evaluate("window.ftc.action('load')")).config.fieldZero,'first');
    console.log('Final on field 0 routed to Field 1 once, switching stayed on.');
    await wait(()=>evaluate("document.getElementById('log').innerText.includes('AUTO confirmed: Field 1')"));
    const play=(updateType,shortName,number,field=1)=>scoring.send(JSON.stringify({
      updateType,updateTime:Date.now(),payload:{type:updateType==='MATCH_POST'?'ApiV2UpdateMatchResultsPayload':'ApiV2UpdateMatchPayload',shortName,number,field}
    }));
    const cue=(type,index)=>screen.send(JSON.stringify({type,index,params:{},init:false,ts:Date.now(),field:0}));
    play('MATCH_START','M8',108);
    await wait(()=>hits.length===5);
    await wait(()=>evaluate("document.getElementById('log').innerText.includes('Awards scheduled after M8')"));
    play('MATCH_POST','M8',108);
    await wait(()=>obs.current==='Awards' && hits.length===6);
    await wait(()=>evaluate("document.getElementById('coverage').textContent==='Ceremony Active'"));
    assert.equal(hits[5],'POST /api/location/1/0/2/press');
    cue('SHOW_AWARD',1);
    cue('SHOW_BLANK',2);
    play('MATCH_LOAD','M9',109,2);
    await delay(150);
    assert.equal(hits.length,6);
    play('MATCH_START','M9',109,2);
    await wait(()=>obs.current==='Matches' && hits.length===7);
    await delay(150);
    play('MATCH_ABORT','M9',109,2);
    await wait(()=>evaluate("document.getElementById('field-status').textContent.includes('MATCH_ABORT')"));
    cue('SHOW_SELECTION',3);
    await wait(()=>obs.current==='Awards' && hits.length===8);
    await delay(150);
    await click('resume0');
    await wait(()=>obs.current==='Matches' && hits.length===9);
    assert.deepEqual(obs.changes,['Awards','Matches','Awards','Matches']);
    assert.equal(await evaluate("document.getElementById('armed').innerText"),'Switching On');
    assert.ok(!JSON.stringify(await evaluate("window.ftc.action('load')")).includes('demo-password'));
    console.log('Scheduled break, center camera, OBS return, alliance selection and early return passed.');
    await click('disarm');
    await wait(()=>evaluate("document.getElementById('armed').innerText==='Switching Off'"));
    await click('disconnect');
    await wait(()=>evaluate("document.getElementById('manual0').disabled"));
    await wait(()=>evaluate("document.getElementById('progress').position === 0"));
    const refused=await evaluate("window.ftc.action('manual',0)");
    assert.equal(refused.ok,false);
    assert.equal(hits.length,9);
    console.log('Disconnected manual cut refused by UI and controller.');
    await wait(()=>evaluate("!document.getElementById('connect').disabled"));
    await field('mode','atem');
    assert.equal(await evaluate("document.getElementById('atem-transition-box').hidden"), false);
    assert.equal(await evaluate("document.getElementById('atemTransition').value"), 'cut');
    await field('atemTransition','auto');
    await field('atem','127.0.0.1');
    await click('connect');
    await wait(()=>evaluate("document.getElementById('status').innerText.includes('ATEM Offline') && document.getElementById('status').innerText.includes('Scoring Connected')"));
    assert.equal(await evaluate("document.getElementById('arm').disabled"),true);
    await click('disconnect');
    await wait(()=>evaluate("!document.getElementById('connect').disabled && document.getElementById('status').innerText.includes('Scoring Offline')"));
    const loaded = await evaluate("window.ftc.action('load')");
    assert.equal(loaded.config.atemTransition, 'auto');
    console.log('Direct ATEM driver loaded, stayed disarmed with no hardware, and disconnected.');
    if (process.env.TEST_USB_MISSING_RUNTIME) {
      await field('mode', 'usb');
      await click('connect');
      await wait(() => evaluate("document.getElementById('usb-help').innerText.includes('Install Blackmagic')"));
      assert.equal(await evaluate("document.getElementById('arm').disabled && document.getElementById('manual0').disabled"), true);
      assert.equal(hits.length, 9);
      await click('disconnect');
      console.log('USB setup guidance visible, switching disabled, and no fallback press.');
    }
    console.log('Desktop UI smoke passed: discovery, settings, manual Companion press, arm, automatic press, duplicate suppression, disarm.');
  } finally {
    if(debug?.readyState===WebSocket.OPEN) {
      debug.send(JSON.stringify({id:1000,method:'Browser.close'}));
      debug.close();
    }
    for(const client of ws.clients) client.terminate();
    for(const client of audience.clients) client.terminate();
    audience.close(); obs.close();
    ws.close(); httpServer.close();
    await Promise.race([once(appProcess,'exit'),delay(4000)]);
    if(appProcess.exitCode===null) {
      const kill=spawn('taskkill.exe',['/PID',String(appProcess.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
      await once(kill,'exit');
    }
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
