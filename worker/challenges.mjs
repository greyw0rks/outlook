import { marketResponse, challengeEvidence, challengeWindow } from "./market-feed.mjs";
import { eventResponse } from "./event-feed.mjs";
const DAY = 86400000;
const CHALLENGE_QUESTION="Will SOL/USD close above its opening price for this round?";
const metrics=new Set(["xp","points","wins"]);
const handlePattern=/^[a-z0-9_]{3,20}$/i;
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const challengeQuery = "SELECT c.*, p.handle AS creator_name, o.handle AS opponent_name, t.handle AS target_name FROM challenges c JOIN challenge_players p ON p.user_id=c.creator LEFT JOIN challenge_players o ON o.user_id=c.opponent LEFT JOIN challenge_players t ON t.user_id=c.target";
const stub=(row, user, now)=>({
  id:row.id, creator:row.creator_name, opponent:row.opponent_name, target:row.target_name, metric:row.metric, days:row.days,
  starts:row.starts, ends:row.ends, role:user===row.creator?"creator":user===row.opponent?"opponent":null,
  status:row.starts?(now>=row.ends?"finished":"active"):"pending",
});
const privateInvite=(row,user)=>row.target && row.creator!==user && row.target!==user && row.opponent!==user;
const player=(db,user)=>db.prepare("SELECT handle FROM challenge_players WHERE user_id=?").bind(user).first();
const currentRound=(row,now)=>Math.min(row.days*3,Math.max(0,Math.floor((now-challengeWindow(row.starts,0).start)/(8*3600000))));

function scoreForecast(probability, yes) {
  const win=probability!==50 && (probability>50)===yes;
  return {xp:40+(win?60:0), wins:Number(win), points:probability===50?0:win?100:-100};
}

async function details(db,row,user,now){
  const result=stub(row,user,now);
  if(!row.starts)return result;
  const index=currentRound(row,now);
  const scores={creator:0,opponent:0};
  const data=await db.prepare("SELECT player,round,probability FROM challenge_forecasts WHERE challenge_id=? AND round<=? ORDER BY round").bind(row.id,index).all();
  const recorded=await db.prepare("SELECT round,outcome FROM challenge_market_results WHERE challenge_id=?").bind(row.id).all();
  const outcomes=new Map(recorded.results.map(item=>[item.round,Boolean(item.outcome)]));
  const missing=[...new Set(data.results.filter(x=>x.round<index&&!outcomes.has(x.round)).map(x=>x.round))];
  if(missing.length){
    let lookup=null;
    try{lookup=await challengeEvidence();}catch{/* Wait for verified source data. */}
    for(const round of missing){
      const observed=lookup?.(challengeWindow(row.starts,round));
      if(!observed)continue;
      await db.prepare("INSERT INTO challenge_market_results(challenge_id,round,outcome,opening,closing) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING")
        .bind(row.id,round,Number(observed.outcome),observed.open,observed.close).run();
      const settled=await db.prepare("SELECT outcome FROM challenge_market_results WHERE challenge_id=? AND round=?").bind(row.id,round).first();
      outcomes.set(round,Boolean(settled.outcome));
    }
  }
  const history=[];
  for(const item of data.results){
    if(item.round>=index||!outcomes.has(item.round))continue;
    const outcome=outcomes.get(item.round);
    const tally=scoreForecast(item.probability,outcome,item.round)[row.metric];
    const role=item.player===row.creator?"creator":"opponent";
    scores[role]+=tally;
    if(item.player===user)history.push({question:CHALLENGE_QUESTION,round:item.round+1,probability:item.probability,outcome,score:tally});
  }
  for(const role of Object.keys(scores)) scores[role]=Math.round(scores[role]*100)/100;
  result.scores=scores;
  result.history=history.reverse();
  result.pendingRounds=missing.filter(round=>!outcomes.has(round)).length;
  result.round=index<row.days*3 && result.role ? {
    id:index, total:row.days*3, asset:"SOL", question:CHALLENGE_QUESTION,
    closes:challengeWindow(row.starts,index).end, probability:data.results.find(x=>x.round===index&&x.player===user)?.probability??null
  }:null;
  return result;
}

async function getChallenge(db,id){
  const row=await db.prepare(challengeQuery+" WHERE c.id=? AND c.feed_version=1").bind(id).first();
  if(!row)throw fail("Challenge not found.",404);
  return row;
}

async function api(request,db,url,user){
  const now=Date.now();
  if(!user)throw fail("Sign in to use player challenges.",401);
  if(!db)throw fail("Challenge storage is unavailable.",503);
  const route=url.pathname.slice("/api/challenges".length).split("/").filter(Boolean);
  if(request.method==="GET" && route.length===0) {
    const rows=await db.prepare(challengeQuery+" WHERE c.feed_version=1 AND (c.creator=? OR c.opponent=? OR (c.target=? AND c.opponent IS NULL)) ORDER BY c.created DESC LIMIT 50").bind(user,user,user).all();
    return json({handle:(await player(db,user))?.handle??null, challenges:rows.results.map(row=>stub(row,user,now))});
  }
  if(request.method==="GET" && route[0]==="players" && route.length===1) {
    const q=url.searchParams.get("q")||"";
    if(!handlePattern.test(q))return json({players:[]});
    const rows=await db.prepare("SELECT handle FROM challenge_players WHERE user_id<>? AND instr(lower(handle),lower(?))=1 ORDER BY handle LIMIT 8").bind(user,q).all();
    return json({players:rows.results.map(entry=>entry.handle)});
  }
  if(request.method==="GET" && route.length===1){
    const row=await getChallenge(db,route[0]);
    if(privateInvite(row,user))throw fail("Challenge not found.",404);
    return json(await details(db,row,user,now));
  }
  if(request.method!=="POST")throw fail("Method not allowed.",405);
  if(request.headers.get("Origin")!==url.origin)throw fail("Open OUTLOOK to make this request.",403);
  const raw=await request.text();
  if(raw.length>1500)throw fail("Request too large.",413);
  let body;
  try{body=JSON.parse(raw);}catch{throw fail("Invalid request.");}
  if(!body||typeof body!=="object"||Array.isArray(body))throw fail("Invalid request.");

  if(route[0]==="profile" && route.length===1){
    const handle=typeof body.handle==="string"?body.handle.trim():"";
    if(!handlePattern.test(handle))throw fail("Use 3–20 letters, numbers or underscores.");
    const claimed=await db.prepare("INSERT INTO challenge_players(user_id,handle) VALUES(?,?) ON CONFLICT DO NOTHING").bind(user,handle).run();
    const existing=await player(db,user);
    if(!claimed.meta.changes && !existing)throw fail("That handle is already taken.",409);
    return json({handle:existing.handle});
  }
  if(!await player(db,user))throw fail("Choose your OUTLOOK handle first.",403);
  if(route.length===0) {
    const {metric,days}=body;
    if(!metrics.has(metric)||!Number.isInteger(days)||days<1||days>30)throw fail("Choose a scoring rule and a duration from 1 to 30 days.");
    let target=null;
    if(body.target){
      if(typeof body.target!=="string"||!handlePattern.test(body.target))throw fail("Enter a valid OUTLOOK handle.");
      const entry=await db.prepare("SELECT user_id FROM challenge_players WHERE handle=? COLLATE NOCASE").bind(body.target).first();
      if(!entry)throw fail("No player has that OUTLOOK handle.",404);
      if(entry.user_id===user)throw fail("Choose another player.");
      target=entry.user_id;
    }
    const id=crypto.randomUUID();
    await db.prepare("INSERT INTO challenges(id,creator,target,metric,days,created,seed,feed_version) VALUES(?,?,?,?,?,?,?,1)").bind(id,user,target,metric,days,now,"").run();
    return json(stub(await getChallenge(db,id),user,now),201);
  }
  if(route.length!==2)throw fail("Challenge action not found.",404);
  const row=await getChallenge(db,route[0]);
  if(privateInvite(row,user))throw fail("Challenge not found.",404);
  if(route[1]==="accept") {
    if(row.creator===user)throw fail("Send the invitation to another player.");
    if(row.opponent===user)return json(await details(db,row,user,now));
    const saved=await db.prepare("UPDATE challenges SET opponent=?,starts=?,ends=? WHERE id=? AND opponent IS NULL AND (target IS NULL OR target=?)")
      .bind(user,now,now+row.days*DAY,row.id,user).run();
    if(!saved.meta.changes)throw fail("This challenge has already been accepted.",409);
    return json(await details(db,await getChallenge(db,row.id),user,now));
  }
  if(route[1]==="forecast") {
    if(row.creator!==user && row.opponent!==user)throw fail("Only participants can forecast here.",403);
    if(!row.starts || now>=row.ends)throw fail("There is no open round.",409);
    const index=currentRound(row,now);
    if(body.round!==index)throw fail("The round has closed. Refresh for the next round.",409);
    if(!Number.isInteger(body.probability)||body.probability<0||body.probability>100)throw fail("Choose a whole probability from 0 to 100.");
    await db.prepare("INSERT INTO challenge_forecasts(challenge_id,player,round,probability) VALUES(?,?,?,?) ON CONFLICT(challenge_id,player,round) DO UPDATE SET probability=excluded.probability")
      .bind(row.id,user,index,body.probability).run();
    return json(await details(db,row,user,now));
  }
  throw fail("Challenge action not found.",404);
}

function staticFile(path,method){
  const file=ASSETS[path==="/"?"/index.html":path];
  if(!file)return new Response("Not found",{status:404});
  const data=method==="HEAD"?null:Uint8Array.from(atob(file.body),char=>char.charCodeAt(0));
  return new Response(data,{headers:{"Content-Type":file.type,"X-Content-Type-Options":"nosniff",
    "Cache-Control":path.startsWith("/assets/")?"public,max-age=3600":"no-cache"}});
}

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname==="/api/markets"&&request.method==="GET")return marketResponse(request);
    if(url.pathname==="/api/event-markets"&&request.method==="GET"){
      try{return await eventResponse(request,env.DB);}
      catch{return json({error:"The event market service is temporarily unavailable."},503);}
    }
    if(url.pathname==="/api/challenges"||url.pathname.startsWith("/api/challenges/")){
      try{return await api(request,env.DB,url,request.headers.get("oai-authenticated-user-id"));}
      catch(error){if(error.status)return json({error:error.message},error.status);console.error("Challenge request failed",error);return json({error:"Challenge service is temporarily unavailable."},503);}
    }
    if(request.method!=="GET"&&request.method!=="HEAD")return new Response("Method not allowed",{status:405});
    return staticFile(url.pathname,request.method);
  }
};
