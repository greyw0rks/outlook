const FEED_URL = "https://api.kraken.com/0/public/OHLC";
const CADENCE = new Map([[1,"Minute"],[60,"Hourly"],[1440,"Daily"],[10080,"Weekly"]]);
const cache = new Map();
const pending = new Map();
const source = {name:"Kraken SOL/USD",url:"https://docs.kraken.com/api-reference/market-data/get-ohlc-data"};
const marketID = (minutes, timestamp) => "sol-" + minutes + "-" + timestamp;

async function loadCandles(minutes, fetcher = fetch) {
  const now = Date.now();
  const cached = cache.get(minutes);
  if(fetcher===fetch && cached && now<cached.expires)return cached.rows;
  if(fetcher===fetch && pending.has(minutes))return pending.get(minutes);
  const task=(async()=>{
    const url = new URL(FEED_URL);
    url.searchParams.set("pair","SOLUSD");
    url.searchParams.set("interval",String(minutes));
    const response = await fetcher(url,{signal:AbortSignal.timeout(8000),headers:{Accept:"application/json"}});
    if(!response.ok)throw Error("Market source is unavailable.");
    const payload = await response.json();
    const raw = Object.entries(payload.result||{}).find(([key,value])=>key!=="last"&&Array.isArray(value))?.[1];
    if(payload.error?.length || !raw?.length)throw Error("Market source returned no candles.");
    const rows = raw.flatMap(([start,open,high,low,close,,volume,trades], index)=>{
      const numbers=[start,open,high,low,close,volume,trades].map(Number);
      if(!numbers.every(Number.isFinite) || !numbers.slice(1,5).every(value=>value>0))return [];
      return [{start:numbers[0],open:numbers[1],high:numbers[2],low:numbers[3],close:numbers[4],volume:numbers[5],
        trades:numbers[6],final:index<raw.length-1}];
    });
    if(!rows.length)throw Error("Market source returned invalid candles.");
    if(fetcher===fetch)cache.set(minutes,{rows,expires:Math.min(now+12000,(rows.at(-1).start+minutes*60)*1000+3500)});
    return rows;
  })();
  if(fetcher===fetch)pending.set(minutes,task);
  try{return await task;}finally{if(fetcher===fetch)pending.delete(minutes);}
}

function entry(candle, minutes, now) {
  const opening=candle.start*1000, closing=(candle.start+minutes*60)*1000;
  const done=candle.final&&now>=closing;
  return {id:marketID(minutes,candle.start),symbol:"SOL/USD",duration:CADENCE.get(minutes),opening,closing,
    title:"Will SOL/USD close above its opening price?",open:candle.open,last:candle.close,
    status:done?"resolved":now>=closing?"awaiting":"open",outcome:done?candle.close>candle.open:null,
    close:done?candle.close:null,source};
}

async function marketResponse(request, fetcher = fetch, now = Date.now()) {
  const url=new URL(request.url);
  const match=url.searchParams.get("id")?.match(/^sol-(1|60|1440|10080)-([0-9]{1,12})$/);
  if(url.searchParams.has("id")&&!match)return Response.json({error:"Market not found."},{status:404});
  const durations=match?[Number(match[1])]:[...CADENCE.keys()];
  const results=await Promise.allSettled(durations.map(async minutes=>{
    const rows=await loadCandles(minutes,fetcher);
    if(match){
      const unit=rows.find(candle=>candle.start===Number(match[2]));
      if(!unit)return null;
      const index=rows.indexOf(unit);
      return {one:entry(unit,minutes,now),history:rows.slice(Math.max(0,index-23),index+1).map(c=>({at:c.start*1000,price:c.close}))};
    }
    const recent=rows.slice(-9);
    return {active:entry(recent.at(-1),minutes,now),closed:recent.slice(0,-1).filter(c=>c.final).reverse().map(c=>entry(c,minutes,now))};
  }));
  const headers={"Cache-Control":"public, max-age=0, s-maxage=10"};
  if(match){
    const result=results[0];
    if(result.status==="rejected")return Response.json({error:"Price feed unavailable. Forecasts will remain pending."},{status:503});
    if(!result.value)return Response.json({error:"This round is outside the source's available history."},{status:404});
    return Response.json({...result.value,source},{headers});
  }
  const values=results.flatMap(r=>r.status==="fulfilled"&&r.value?[r.value]:[]);
  return Response.json({active:values.map(x=>x.active),closed:values.flatMap(x=>x.closed).sort((a,b)=>b.closing-a.closing),source,
    unavailable:results.flatMap((r,i)=>r.status==="rejected"?[CADENCE.get(durations[i])]:[]),checkedAt:now},{headers,status:values.length?200:503});
}

const ROUND_MS=8*60*60*1000;
function challengeWindow(accepted,number){
  const start=Math.floor(accepted/ROUND_MS)*ROUND_MS + number*ROUND_MS;
  return {start,end:start+ROUND_MS};
}
async function challengeEvidence(fetcher=fetch){
  const rows=await loadCandles(240,fetcher);
  const indexed=new Map(rows.filter(row=>row.final).map(row=>[row.start*1000,row]));
  return window=>{
    const first=indexed.get(window.start);
    const second=indexed.get(window.start+ROUND_MS/2);
    return first&&second?{outcome:second.close>first.open,open:first.open,close:second.close}:null;
  };
}

export { marketResponse, challengeEvidence, challengeWindow };
