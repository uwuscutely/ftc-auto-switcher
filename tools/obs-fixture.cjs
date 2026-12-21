"use strict";
const { WebSocketServer } = require("ws");
const { createHash } = require("node:crypto");
const { once } = require("node:events");
const hash = v => createHash("sha256").update(v).digest("base64");
module.exports = async function mockObs() {
  const server = new WebSocketServer({host:"127.0.0.1", port:0});
  await once(server,"listening");
  const state = { port:server.address().port, current:"Matches", changes:[],
    close() { for(const ws of server.clients) ws.terminate(); server.close(); } };
  server.on("connection", ws=>{
    const reply = (op,d) => ws.send(JSON.stringify({op,d}));
    reply(0,{rpcVersion:1,authentication:{salt:"testSalt",challenge:"testChallenge"}});
    ws.on("message",msg=>{
      const {op,d} = JSON.parse(msg);
      if(op===1){
        if(d.authentication!==hash(hash("demo-password"+"testSalt")+"testChallenge"))return ws.close(4009);
        return reply(2,{negotiatedRpcVersion:1});
      }
      if(op!==6)return;
      if(d.requestType==="SetCurrentProgramScene") {
        state.current=d.requestData.sceneName;
        state.changes.push(state.current);
      }
      reply(7,{requestType:d.requestType,requestId:d.requestId,requestStatus:{result:true,code:100},
        responseData:{currentProgramSceneName:state.current, scenes:["Matches","Awards"].map(sceneName=>({sceneName}))}});
    });
  });
  return state;
};
