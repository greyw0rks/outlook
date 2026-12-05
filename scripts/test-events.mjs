import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
import {eventResponse,eventSpec,readCpiRelease,readWeatherMaximum} from "../worker/event-feed.mjs";

const weather=eventSpec("weather-nyc-2026-12-04");
const cpi=eventSpec("cpi-us-2026-11");
assert.equal(eventSpec("weather-nyc-2026-02-30"),null);
const report={
  id:"74b365c8-44fa-4f89-9907-8fb738f462a9",
  productCode:"CLI",issuingOffice:"KOKX",issuanceTime:"2026-12-05T06:27:00Z",
  productText:"CLINYC\n...THE CENTRAL PARK NY CLIMATE SUMMARY FOR DECEMBER 4 2026...\nTEMPERATURE (F)\nYESTERDAY\nMAXIMUM  50   121 PM",
};
assert.equal(readWeatherMaximum(report,weather).value,50);
for(const invalid of [
  {...report, productText:report.productText.replace("YESTERDAY","TODAY")},
  {...report, productText:report.productText.replace("DECEMBER 4","DECEMBER 5")},
  {...report, productText:report.productText.replace("50","MM")},
  {...report, issuanceTime:"2026-12-05T04:59:59Z"},
  {...report, issuanceTime:"2026-12-07T05:00:01Z"},
]){
  assert.equal(readWeatherMaximum(invalid,weather),null);
}

const release=(value=3)=>`<pre>8:30 a.m. (ET) Thursday, December 10, 2026
CONSUMER PRICE INDEX - NOVEMBER 2026
Over the last 12 months, the all items index increased ${value} percent before seasonal adjustment.</pre>`;
assert.equal(readCpiRelease(release(),cpi).value,3);
assert.equal(readCpiRelease(release().replace("NOVEMBER 2026","OCTOBER 2026"),cpi),null);
assert.equal(readCpiRelease(release().replace("December 10","December 14"),cpi),null);

const sqlite=new DatabaseSync(":memory:");
sqlite.exec(await readFile(new URL("../drizzle/0002_event_markets.sql",import.meta.url),"utf8"));
const db={prepare(sql){return {bind(...parameters){return {
  first:async()=>sqlite.prepare(sql).get(...parameters),run:async()=>sqlite.prepare(sql).run(...parameters),
};}};}};
const req=(id,suffix="")=>new Request("https://outlook.example/api/event-markets?id="+id+suffix);
const noSource=async()=>new Response(null,{status:503});
const weatherSource=async url=>Response.json(url.endsWith("locations/NYC")?{"@graph":[report]}:report);
const read=async (spec,fetcher,now)=> (await (await eventResponse(req(spec.id),db,fetcher,now)).json()).one;
assert.equal((await read(weather,noSource,weather.closing-1)).status,"open");
assert.equal((await read(weather,noSource,weather.observationEnd)).status,"awaiting");
const result=await read(weather,weatherSource,weather.observationEnd+7200000);
assert.equal(result.status,"resolved");
assert.equal(result.outcome,true);
assert.match(result.receipt.sha256,/^[a-f0-9]{64}$/);
const evidence=await eventResponse(req(weather.id,"&evidence=1"),db,noSource,weather.deadline+1);
assert.equal((await evidence.json()).id,report.id);
assert.deepEqual((await read(weather,noSource,weather.deadline+1)).receipt,result.receipt);
assert.equal((await read(cpi,noSource,cpi.deadline-1)).status,"awaiting");
assert.equal((await read(cpi,async()=>new Response(release()),cpi.deadline-1)).outcome,false);
const absent=eventSpec("weather-nyc-2026-12-08");
assert.equal((await read(absent,noSource,absent.deadline)).status,"invalid");
console.log("Event markets passed.");
