const EVENT_DAY = 86400000;
const WEATHER_ORIGIN = "https://api.weather.gov";
const WEATHER_LIST = WEATHER_ORIGIN + "/products/types/CLI/locations/NYC";
const WEATHER_PUBLIC = "https://www.weather.gov/okx/nycclimate";
const CPI_CALENDAR = "https://www.bls.gov/schedule/news_release/cpi.htm";
const CPI_ARCHIVE = "https://www.bls.gov/news.release/archives/cpi_12102026.htm";
const EVENT_RULESET = 1;
const eventDate = stamp => new Date(stamp).toISOString().slice(0,10);
const weatherDayStart = stamp => Math.floor((stamp-5*3600000)/EVENT_DAY)*EVENT_DAY+5*3600000;
const dateWords = new Intl.DateTimeFormat("en-US",{timeZone:"UTC",year:"numeric",month:"long",day:"numeric"});
const eventFetchCache = new Map();

function eventSpec(id){
  if(id==="cpi-us-2026-11"){
    const closing=Date.UTC(2026,11,10,13,30);
    return {id,category:"Economics",symbol:"U.S. CPI",duration:"Monthly release",reference:"November 2026",
      title:"Will November U.S. headline inflation exceed 3.0% year over year?",
      threshold:3,unit:"%",operator:">",opening:closing-7*EVENT_DAY,closing,observationEnd:closing,deadline:closing+3*EVENT_DAY,
      source:{name:"U.S. Bureau of Labor Statistics",url:CPI_CALENDAR},
      rules:"YES if the first official November 2026 release reports an unadjusted 12-month increase above 3.0% for U.S. city average, all-items CPI-U. A published 3.0% or lower resolves NO. If the November 2026 release cannot be verified by the evidence deadline, the market is invalid."};
  }
  const match=id.match(/^weather-nyc-(\d{4}-\d{2}-\d{2})$/);
  if(!match)return null;
  const closing=Date.parse(match[1]+"T05:00:00Z");
  if(!Number.isFinite(closing)||eventDate(closing)!==match[1])return null;
  const reference=dateWords.format(closing);
  const observationEnd=closing+EVENT_DAY;
  return {id,category:"Weather",symbol:"Central Park, NYC",duration:"Daily",reference,
    title:"Will Central Park reach 50°F on "+reference+"?",
    threshold:50,unit:"°F",operator:">=",opening:closing-EVENT_DAY,closing,observationEnd,deadline:observationEnd+2*EVENT_DAY,
    source:{name:"National Weather Service · CLINYC",url:WEATHER_PUBLIC},
    rules:"YES at 50°F or higher in the first full-day CLINYC report published after the observation ends. The observation day uses local standard time (UTC−5 year-round). A verified maximum below 50°F resolves NO. A missing reading stays pending until the evidence deadline."};
}

function loadEventSource(url, fetcher, accept, ttl = 300000){
  const now=Date.now();
  const cached=eventFetchCache.get(url);
  if(fetcher===fetch&&cached?.until>now)return cached.promise;
  const promise=(async()=>{
    const response=await fetcher(url,{
      signal:AbortSignal.timeout(6500),
      headers:{Accept:accept,"User-Agent":"OUTLOOK Forecasting (https://outlook-beige.vercel.app)"},
    });
    if(!response.ok)throw Error("Official source temporarily unavailable");
    return response.text();
  })();
  if(fetcher===fetch){
    if(eventFetchCache.size>=100)eventFetchCache.delete(eventFetchCache.keys().next().value);
    const entry={until:now+ttl,promise};
    eventFetchCache.set(url,entry);
    // Retry upstream failures without making every visitor repeat them.
    promise.catch(()=>{entry.until=Date.now()+30000;});
  }
  return promise;
}

function readWeatherMaximum(report, spec){
  if(report.productCode!=="CLI"||report.issuingOffice!=="KOKX")return null;
  const issuedAt=Date.parse(report.issuanceTime);
  if(!Number.isFinite(issuedAt)||issuedAt<spec.observationEnd||issuedAt>spec.deadline)return null;
  const words=spec.reference.replace(",","").toUpperCase();
  const text=String(report.productText||"");
  if(!/^CLINYC\s*$/m.test(text)||!text.toUpperCase().includes("THE CENTRAL PARK NY CLIMATE SUMMARY FOR "+words))return null;
  const maximum=text.match(/^[ \t]*TEMPERATURE \(F\)[ \t]*\r?\n[ \t]*YESTERDAY[ \t]*\r?\n[ \t]*MAXIMUM[ \t]+(-?\d+(?:\.\d+)?)(?=[ \t])/mi);
  return maximum?{value:Number(maximum[1]),issuedAt}:null;
}

function readCpiRelease(html,spec){
  const normalized=html.replace(/<[^>]*>/g," ").replace(/&(?:nbsp|ndash|mdash);|&#(?:160|8211|8212);/gi," ").replace(/\s+/g," ");
  if(!/CONSUMER PRICE INDEX[\s–—:-]+NOVEMBER 2026\b/i.test(normalized))return null;
  const embargo=normalized.match(/\(ET\)\s+\w+,?\s+December\s+(\d{1,2}),\s+2026/i);
  if(!embargo||Number(embargo[1])<10||Number(embargo[1])>13)return null;
  const finding=normalized.match(/Over the last 12 months,\s+the all items index\s+(increased|rose|advanced|decreased|fell|declined)\s+(\d+(?:\.\d+)?)\s+percent before seasonal adjustment/i);
  const flat=/Over the last 12 months,\s+the all items index\s+(?:was|remained)\s+unchanged before seasonal adjustment/i.test(normalized);
  const value=finding?Number(finding[2])*(/decreased|fell|declined/i.test(finding[1])?-1:1):flat?0:null;
  const issuedAt=Date.UTC(2026,11,Number(embargo[1]),13,30);
  return value!==null&&issuedAt>=spec.closing&&issuedAt<=spec.deadline?{value,issuedAt}:null;
}

async function officialEvidence(spec,fetcher){
  if(spec.category==="Economics"){
    const candidates=[CPI_ARCHIVE,"https://www.bls.gov/news.release/cpi.nr0.htm"];
    const checked=await Promise.allSettled(candidates.map(async url=>{
      const raw=await loadEventSource(url,fetcher,"text/html");
      const reading=readCpiRelease(raw,spec);
      return reading&&{...reading,url,raw};
    }));
    return checked.find(item=>item.status==="fulfilled"&&item.value)?.value??null;
  }
  const listing=JSON.parse(await loadEventSource(WEATHER_LIST,fetcher,"application/ld+json"));
  const candidates=(listing["@graph"]||[]).filter(report=>{
    const stamp=Date.parse(report.issuanceTime);
    return report.productCode==="CLI"&&report.issuingOffice==="KOKX"&&stamp>=spec.observationEnd&&stamp<=spec.deadline&&/^[a-f0-9-]{36}$/i.test(report.id);
  }).sort((a,b)=>Date.parse(a.issuanceTime)-Date.parse(b.issuanceTime));
  for(const report of candidates){
    const url=WEATHER_ORIGIN+"/products/"+report.id;
    // An unavailable earlier product could be the first qualifying observation.
    const raw=await loadEventSource(url,fetcher,"application/ld+json",3600000);
    const reading=readWeatherMaximum(JSON.parse(raw),spec);
    if(reading)return {...reading,url,raw};
  }
  return null;
}

async function eventReceipt(spec,db,fetcher,now){
  const lookup=db?.prepare("SELECT receipt FROM event_market_results WHERE market_id=?").bind(spec.id);
  const existing=await lookup?.first();
  if(existing)return JSON.parse(existing.receipt);
  if(now<spec.observationEnd)return null;
  let evidence;
  try{evidence=await officialEvidence(spec,fetcher);}catch{/* Hold until the evidence deadline. */}
  let receipt;
  if(evidence&&evidence.issuedAt<=now){
    const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(evidence.raw));
    const digest=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
    const outcome=spec.operator===">"?evidence.value>spec.threshold:evidence.value>=spec.threshold;
    receipt={status:"resolved",outcome,value:evidence.value,issuedAt:evidence.issuedAt,url:evidence.url,sha256:digest,rulesVersion:EVENT_RULESET};
  }else if(now>=spec.deadline){
    receipt={status:"invalid",outcome:null,rulesVersion:EVENT_RULESET,reason:"No qualifying official reading could be verified before the evidence deadline."};
  }
  if(!receipt||!db)return receipt??null;
  await db.prepare("INSERT INTO event_market_results(market_id,receipt,evidence) VALUES (?,?,?) ON CONFLICT(market_id) DO NOTHING")
    .bind(spec.id,JSON.stringify(receipt),evidence?.raw??null).run();
  return JSON.parse((await lookup.first()).receipt);
}

async function eventMarket(spec,db,fetcher,now){
  const receipt=await eventReceipt(spec,db,fetcher,now);
  return {...spec,last:receipt?.value??null,status:receipt?.status??(now<spec.opening?"scheduled":now<spec.closing?"open":"awaiting"),
    outcome:receipt?.outcome??null,receipt};
}

async function eventResponse(request,db,fetcher=fetch,now=Date.now()){
  const params=new URL(request.url).searchParams;
  const id=params.get("id");
  const day=weatherDayStart(now);
  const enabled=id?[id]:["cpi-us-2026-11",...[1,0,-1,-2,-3].map(offset=>"weather-nyc-"+eventDate(day+offset*EVENT_DAY))];
  const specs=enabled.map(eventSpec).filter(spec=>spec&&(spec.category==="Economics"||spec.closing<=day+EVENT_DAY));
  const headers={"Cache-Control":"public, max-age=0, s-maxage=60"};
  if(id&&!specs.length)return Response.json({error:"Unknown event market."},{status:404});
  if(id&&((specs[0].category==="Weather"&&specs[0].closing<day-3*EVENT_DAY)||params.get("evidence")==="1")){
    const archived=await db?.prepare("SELECT receipt,evidence FROM event_market_results WHERE market_id=?").bind(id).first();
    if(params.get("evidence")==="1"){
      return new Response(archived?.evidence??"No archived evidence.",{
        status:archived?.evidence?200:404,headers:{...headers,"Content-Type":"text/plain; charset=utf-8","X-Content-Type-Options":"nosniff"},
      });
    }
    if(!archived)return Response.json({error:"There is no archived result for this date."},{status:404});
  }
  const markets=await Promise.all(specs.map(spec=>eventMarket(spec,db,fetcher,now)));
  if(id)return Response.json({one:markets[0],history:[]},{headers});
  return Response.json({
    active:markets.filter(m=>m.status==="open"||m.status==="awaiting"),
    closed:markets.filter(m=>m.status==="resolved"||m.status==="invalid"),
    checkedAt:now,
  },{headers});
}

export { eventResponse, eventSpec, readWeatherMaximum, readCpiRelease };
