import assert from "node:assert/strict";
import { challengeEvidence, challengeWindow, marketResponse } from "../worker/market-feed.mjs";

const now=Date.UTC(2026,11,4,12,1,12);
const minute=Math.floor(now/60000)*60;
const sample=(timestamp,open,close)=>[timestamp,String(open),String(Math.max(open,close)),String(Math.min(open,close)),String(close),"0","10",12];
const get=async url=>{
  const size=Number(url.searchParams.get("interval"));
  if(size===10080)return Response.json({error:["feed unavailable"]});
  if(size===240){
    const point=challengeWindow(now,0).start/1000;
    return Response.json({error:[],result:{SOLUSD:[sample(point,98,100),sample(point+14400,100,101),sample(point+28800,101,102)],last:1}});
  }
  const step=size*60;
  const start=Math.floor(minute/step)*step;
  return Response.json({error:[],result:{SOLUSD:[sample(start-step,101,101),sample(start,101,102)],last:1}});
};
const result=await marketResponse(new Request("https://outlook.invalid/api/markets"),get,now);
const feed=await result.json();
assert.equal(result.status,200);
assert.deepEqual(feed.unavailable,["Weekly"]);
assert.equal(feed.active.length,3);
assert.equal(feed.active[0].id,"sol-1-"+minute);
assert.equal(feed.active[0].outcome,null);
assert.equal(feed.closed.find(x=>x.duration==="Minute").outcome,false);
const previous=feed.closed.find(x=>x.duration==="Minute");
const exact=await marketResponse(new Request("https://outlook.invalid/api/markets?id="+previous.id),get,now);
const detail=await exact.json();
assert.equal(detail.one.close,101);
assert.equal(detail.one.status,"resolved");
assert.equal(detail.history.length,1);
const same=await marketResponse(new Request("https://outlook.invalid/api/markets?id="+previous.id),get,now+2000);
assert.equal((await same.json()).one.id,previous.id);
const window=challengeWindow(now,0), evidence=await challengeEvidence(get);
assert.deepEqual(evidence(window),{outcome:true,open:98,close:101});
assert.equal(evidence(challengeWindow(now,1)),null);
console.log("Validated recurring round IDs, final-close settlement, tie handling, partial outages, and challenge evidence.");
