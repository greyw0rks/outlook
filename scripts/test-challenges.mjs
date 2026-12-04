import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../worker/challenges.mjs";

const sqlite = new DatabaseSync(":memory:");
sqlite.exec(readFileSync(new URL("../drizzle/0000_challenges.sql",import.meta.url),"utf8"));
sqlite.exec(readFileSync(new URL("../drizzle/0001_live_challenges.sql",import.meta.url),"utf8"));
const DB={prepare(sql){
  const stmt=sqlite.prepare(sql);
  return {bind(...args){
    return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>({meta:stmt.run(...args)})};
  }};
}};
const base = "https://outlook.local";
async function request(user,path="",body,origin=base){
  const response=await worker.fetch(new Request(base+"/api/challenges"+path,{
    method:body===undefined?"GET":"POST",
    headers:{...(user?{"oai-authenticated-user-id":user}:{}),Origin:origin},
    body:body===undefined?undefined:JSON.stringify(body),
  }),{DB});
  return [response.status,await response.json()];
}
assert.equal((await request(null))[0],401);
assert.equal((await request("alice","/profile",{handle:"Alice"},"https://untrusted.local"))[0],403);
assert.equal((await request("alice","/profile",{handle:"Alice"}))[0],200);
assert.equal((await request("bob","/profile",{handle:"alice"}))[0],409);
assert.equal((await request("bob","/profile",{handle:"Bob"}))[0],200);
await request("chris","/profile",{handle:"Chris"});
assert.equal((await request("alice","",{metric:"xp",days:31}))[0],400);
assert.equal((await request("alice","",{metric:"xp",days:1,target:"Alice"}))[0],400);
const [created, direct]=await request("alice","",{metric:"wins",days:1,target:"bOB"});
assert.equal(created,201);
assert.equal(direct.target,"Bob");
assert.equal((await request("chris","/"+direct.id))[0],404);
assert.equal((await request("bob"))[1].challenges[0].id,direct.id);
assert.equal((await request("alice","/"+direct.id+"/accept",{}))[0],400);
assert.equal((await request("bob","/"+direct.id+"/accept",{}))[0],200);
assert.equal((await request("bob","/"+direct.id+"/accept",{}))[0],200);
assert.equal((await request("alice","/"+direct.id+"/forecast",{round:0,probability:80}))[0],200);
assert.equal((await request("alice","/"+direct.id+"/forecast",{round:0,probability:70}))[0],200);
assert.equal((await request("bob","/"+direct.id))[1].round.probability,null);
assert.equal((await request("alice","/"+direct.id))[1].round.probability,70);
assert.equal((await request("bob","/"+direct.id+"/forecast",{round:0,probability:30}))[0],200);
const [,open]=await request("alice","",{metric:"points",days:30});
const accepted=await Promise.all([request("bob","/"+open.id+"/accept",{}),request("chris","/"+open.id+"/accept",{})]);
assert.deepEqual(accepted.map(([status])=>status).sort(),[200,409]);
assert.equal((await request("alice","/"+open.id))[1].round.total,90);
sqlite.prepare("UPDATE challenges SET starts=starts-86400000, ends=ends-86400000 WHERE id=?").run(direct.id);
sqlite.prepare("INSERT INTO challenge_market_results VALUES(?,0,1,95,96)").run(direct.id);
const [,finished]=await request("alice","/"+direct.id);
assert.equal(finished.status,"finished");
assert.equal(finished.scores.creator+finished.scores.opponent,1);
assert.equal(finished.history[0].probability,70);
assert.equal((await request("alice","/"+direct.id+"/forecast",{round:0,probability:100}))[0],409);
console.log("Challenge checks passed for sign-in, invitation privacy, double acceptance, hidden forecasts, scoring, and deadlines.");
