(() => {
  "use strict";
  const $=selector=>document.querySelector(selector);
  const placeholders={active:[],closed:[],unavailable:[],checkedAt:null};
  const host="https://outlook-forecast-arena.grandcairn9.chatgpt.site";
  const liveHost=location.hostname.endsWith(".vercel.app")?host:"";
  const routes={home:"Dashboard",markets:"Markets",arena:"Ranked Arena",challenges:"Challenges",intelligence:"Intelligence",portfolio:"Portfolio",leaderboards:"Standings",academy:"Academy",studio:"Studio",profile:"Forecasting DNA"};
  const symbols={home:"⌂",markets:"↗",arena:"◎",challenges:"⚑",intelligence:"⌁",portfolio:"▤",leaderboards:"≡",academy:"◫",studio:"+",profile:"◇"};
  const state=Outlook.load();
  const price=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",minimumFractionDigits:2,maximumFractionDigits:4});
  const time=new Intl.DateTimeFormat("en",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"});
  const date=value=>time.format(value)+" UTC";
  const safe=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const landingPath=()=>location.hash.slice(1)||(new URLSearchParams(location.search).has("challenge")?"challenges/"+new URLSearchParams(location.search).get("challenge"):"welcome");
  const route=()=>landingPath().split("/");
  let data=placeholders, events=placeholders, failed=false, eventFailed=false, clock=null, busy=false, filter="Open", pending=new Set();
  let loadedDetail=new Map();
  const logo='<img src="./assets/mark.svg?v=binoculars" alt="">';
  const main=$("#main");
  const format=n=>n===null||!Number.isFinite(n)?"—":price.format(n);
  const style=()=>OutlookTheme.current==="light"?"dark":"light";
  const theme=()=>`<button class="icon-btn" type="button" data-action="theme" aria-label="Switch to ${style()} theme">${style()==="light"?"☼":"☾"}</button>`;
  const walletLabel=()=>state.wallet?state.wallet.slice(0,4)+"…"+state.wallet.slice(-4):"Connect wallet";
  const phase=market=>({open:"Open",awaiting:market.category?"Awaiting official result":"Awaiting close",invalid:"Invalid",scheduled:"Scheduled",resolved:market.outcome?"YES resolved":"NO resolved"}[market.status]||"Awaiting feed");
  const heading=(name,sub)=>`<header class="page-head"><h1>${name}</h1><p>${sub}</p></header>`;
  const empty=text=>`<div class="empty">${text}</div>`;
  const active=()=>[...events.active,...data.active];
  const closed=()=>[...events.closed,...data.closed];
  const rows=()=>[...active(),...closed()];
  const marketValue=(m,n)=>m.unit?(Number.isFinite(n)?(m.unit==="%"?n.toFixed(1):n)+m.unit:"—"):format(n);
  const target=m=>m.unit?(m.operator===">="? "≥":">")+" "+marketValue(m,m.threshold):"Open "+format(m.open);
  const isEvent=id=>/^(?:cpi-us-2026-11|weather-nyc-\d{4}-\d{2}-\d{2})$/.test(id||"");
  const marketLink=id=>"#market/"+id;
  const devnet='https://explorer.solana.com/address/EquAeVsBFYKdR484EBfbMZyJbB7RqME7wZ7fSqBgw471?cluster=devnet';
  function nav(id,current){
    const url=id==="challenges"&&liveHost?liveHost+"/#challenges":"#"+id;
    return `<a href="${url}" class="nav-item${id===current?" active":""}" ${id===current?'aria-current="page"':""} aria-label="${routes[id]}"><span aria-hidden="true">${symbols[id]}</span><span>${routes[id]}</span></a>`;
  }
  function shell(current){
    const brand=className=>`<a class="${className}" href="#home" aria-label="OUTLOOK dashboard">${logo}<span>OUTLOOK</span></a>`;
    $("#sidebar").innerHTML=brand("brand")+[["MARKET",["home","markets","intelligence","portfolio"]],["COMPETE",["arena","challenges","leaderboards"]],["BUILD & LEARN",["academy","studio","profile"]]].map(([label,links])=>`<div class="nav-group"><div class="nav-label">${label}</div>${links.map(id=>nav(id,current)).join("")}</div>`).join("");
    $("#topbar").innerHTML=brand("top-brand")+`<div class="crumb">OUTLOOK <span>›</span><strong>${routes[current]}</strong></div><div class="header-right">${theme()}<button class="guest ghost" type="button" data-action="wallet">${safe(walletLabel())}</button></div>`;
    $("#mobile-nav").innerHTML=["home","markets","arena","challenges"].map(id=>nav(id,current)).join("")+'<button class="nav-item" data-action="menu">≡<span>More</span></button>';
  }
  function chart(history,market){
    if(history?.length<2||!history)return empty("Price history will appear when the feed is available.");
    const numbers=history.map(item=>item.price);
    const lo=Math.min(...numbers),hi=Math.max(...numbers),span=Math.max(hi-lo,.0001);
    const coords=numbers.map((v,i)=>[66+i*482/(numbers.length-1),139-(v-lo)*110/span]);
    const label=hi===lo?[hi]:[lo,(hi+lo)/2,hi];
    return `<svg class="chart" viewBox="0 0 570 164" role="img" aria-label="Observed SOL price history ending at ${format(market.last)}">${label.map((v,i)=>`<line x1="66" x2="550" y1="${139-i*55}" y2="${139-i*55}" class="chart-grid"/><text x="3" y="${143-i*55}" class="chart-text">${format(v)}</text>`).join("")}<polyline points="${coords.map(p=>p.join(",")).join(" ")}" class="chart-line"/><circle cx="${coords.at(-1)[0]}" cy="${coords.at(-1)[1]}" r="4" class="chart-marker"/><text x="66" y="159" class="chart-text">Earlier</text><text x="515" y="159" class="chart-text">Latest</text></svg>`;
  }
  function landing(){
    const display=data.active.find(m=>m.duration==="Hourly")??data.active[0];
    return `<header class="landing-nav"><div class="landing-wrap landing-nav-inner">
      <a href="#welcome" class="landing-brand" aria-label="OUTLOOK">${logo} OUTLOOK</a><nav aria-label="Explore OUTLOOK"><a href="#how-it-works">How it works</a><a href="#markets">Markets</a><a href="${liveHost}/#challenges">Challenges</a></nav>
      <div class="landing-actions-nav">${theme()}<a class="landing-entry" href="#home">Open terminal</a></div></div></header>
      <div class="landing-wrap"><section class="landing-hero"><div class="landing-copy"><p class="terminal-label"><i class="dot"></i> FORECASTING EXCHANGE</p>
      <h1>Predict the future.<br><em>Prove your edge.</em></h1><p>Make probability forecasts on crypto, U.S. inflation, and Central Park weather. Score your calls or challenge another forecaster.</p>
      <div class="landing-actions"><a class="primary" href="#home">Open terminal</a><a class="landing-text-link" href="#markets">Browse markets</a></div></div>
      <article class="landing-market"><div class="landing-market-bar"><span>SOL/USD</span><span>MARKET DATA · KRAKEN</span></div>
      <div class="landing-market-content"><h2>Will SOL/USD close higher?</h2>
      ${display?`<div class="landing-quote"><strong>${format(display.last)}</strong><span>LATEST OBSERVED PRICE</span></div><div class="landing-spread"><div><small>OPEN</small><strong>${format(display.open)}</strong></div><div><small>CADENCE</small><strong>${display.duration}</strong></div><div><small>STATUS</small><strong>${phase(display)}</strong></div></div>`:`<p class="note">${failed?"Waiting for the price feed.":"Loading market data…"}</p>`}
      <div class="cadence-board">${["Minute","Hourly","Daily","Weekly"].map(c=>`<span>${c}</span>`).join("")}</div></div>
      <a class="landing-market-foot" href="${display?marketLink(display.id):"#markets"}">Explore this market</a></article></section>
      <section class="landing-process" id="how-it-works"><div class="process-head"><h2>Make your next call</h2></div>
      <div class="process-grid"><article><span class="terminal-label">MARKETS</span><h3>Pick a market</h3><p>Forecast a SOL/USD close, a daily temperature, or the next U.S. inflation release.</p><a href="#markets">View markets</a></article>
      <article><span class="terminal-label">RANKED ARENA</span><h3>Make a probability call</h3><p>Track how your probabilities performed once a round has a final close.</p><a href="#arena">Enter the Arena</a></article>
      <article><span class="terminal-label">CHALLENGES</span><h3>Settle it head-to-head</h3><p>Choose the opponent, a duration from 1 to 30 days, and a win condition.</p><a href="${liveHost}/#challenges">Create a challenge</a></article></div></section>
      <section class="landing-arena"><div><h2>Your forecasts, measured.</h2><p>Follow settled outcomes and see where your confidence was earned.</p><a class="secondary" href="#profile">Explore Forecasting DNA</a></div><img src="./assets/signal.webp" loading="lazy" alt=""></section>
      <footer class="landing-footer"><a class="landing-brand" href="#welcome">${logo} OUTLOOK</a><span>Sources include Kraken, BLS, and the National Weather Service</span><a href="#home">Open terminal</a></footer></div>`;
  }
  function card(m){
    return `<article class="market-card"><div class="market-top"><span class="terminal-label">${safe(m.symbol||"SOL/USD")} · ${safe(m.duration.toUpperCase())}</span><button class="icon-btn market-save" data-action="watch" data-value="${m.id}" aria-label="Watch ${safe(m.title)}" aria-pressed="${state.watch.includes(m.id)}">${state.watch.includes(m.id)?"★":"☆"}</button></div>
    <a href="${marketLink(m.id)}" class="market-title">${safe(m.title)}</a><div class="market-odds"><strong>${m.unit&&m.last===null?target(m):marketValue(m,m.last)}</strong><span class="challenge-state ${m.status==="open"?"active":""}">${phase(m)}</span></div>
    <div class="market-meta"><span>${m.category?safe(m.category):target(m)}</span><span>${date(m.closing)}</span></div></article>`;
  }
  const grid=list=>list.length?`<div class="market-grid">${list.map(card).join("")}</div>`:empty(failed&&eventFailed?"Market feeds are temporarily unavailable.":data.checkedAt||events.checkedAt?"There are no markets in this view.":"Loading market data…");
  const stat=(name,value)=>`<div class="stat"><div><span class="stat-label">${name}</span><strong class="stat-value">${value}</strong></div></div>`;
  const footer=()=>`<footer class="workspace-footer"><a href="#welcome">About OUTLOOK</a><a href="${devnet}" target="_blank" rel="noopener">Solana devnet pilot</a></footer>`;
  function dashboard(){
    const s=Outlook.stats(state);
    const current=data.active.find(m=>m.duration==="Hourly");
    return `<header class="desk-header"><div><h1>Market dashboard</h1><p>Crypto, economics, weather, and your forecasting record</p></div><a href="#arena" class="primary">Make a forecast</a></header>
    <div class="dashboard-stats desk-stats">${stat("Open markets",active().filter(m=>m.status==="open").length)}${stat("SOL/USD",format(data.active[0]?.last))}${stat("Your forecasts",s.count)}${stat("Brier score",s.brier===null?"—":s.brier.toFixed(3))}</div>
    <div class="dashboard-columns"><div class="stack"><div class="section-head"><h2>Open markets</h2><a class="link-button" href="#markets">Browse markets</a></div>${grid(active().filter(m=>m.status==="open"))}</div>
    <aside class="rail"><section class="panel"><h2>Your forecasting record</h2><p class="note">${s.settled?`${s.settled} settled forecasts · ${s.wins} wins`:"Your record begins with your first settled forecast."}</p><a class="link-button" href="#profile">Forecasting DNA</a></section><section class="panel"><h2>Player challenges</h2><p class="note">Set your opponent, scoring rule, and duration.</p><a class="link-button" href="${liveHost}/#challenges">Open Challenges</a></section>${current?`<section class="panel"><h2>Market source</h2><p class="note">${format(current.last)} latest on Kraken SOL/USD</p><a class="link-button" href="#intelligence">See the feed</a></section>`:""}</aside></div>`;
  }
  function exchange(){
    const list=filter==="Open"?active():filter==="Results"?closed():state.watch.map(key=>rows().find(m=>m.id===key)||loadedDetail.get(key)?.one).filter(Boolean);
    return heading("Markets","Forecast SOL/USD, U.S. headline inflation, and daily weather in Central Park.")+
      `<div class="toolbar"><div class="filters">${["Open","Results","Watchlist"].map(label=>`<button class="filter ${filter===label?"active":""}" aria-pressed="${filter===label}" data-action="filter" data-value="${label}">${label}</button>`).join("")}</div></div>${eventFailed?'<p class="note">Economics and weather markets are temporarily unavailable.</p>':""}${grid(list)}`;
  }
  function forecastPanel(market, forecast){
    if(market.status==="invalid")return `<p class="note">${safe(market.receipt.reason)} Forecasts on this market receive no score.</p>`;
    if(market.status==="resolved")return `<div class="result">${phase(market)} · ${marketValue(market,market.last)}${forecast?`<br>Your probability ${forecast.probability}% · Brier ${Outlook.brier(forecast.probability,market.outcome).toFixed(3)}`:""}</div>`;
    if(market.status==="scheduled")return `<p class="note">Forecasting opens ${date(market.opening)}.</p>`;
    if(market.status!=="open"||Date.now()>=market.closing)return '<p class="note">Forecasting is closed. The official result is pending.</p>';
    return `<form class="form" data-form="forecast" data-id="${market.id}"><label>Probability of YES <output id="probability-value">${forecast?.probability??50}%</output><input type="range" min="0" max="100" name="probability" value="${forecast?.probability??50}"></label><p class="note">Free forecast. Saved to this browser.</p><button class="primary">${forecast?"Update forecast":"Lock forecast"}</button></form>`;
  }
  function eventDetail(market,forecast){
    const receipt=market.receipt;
    const evidence=receipt?.status==="resolved"?`<section class="panel"><h2>Official result</h2><p>${marketValue(market,receipt.value)} · ${phase(market)}</p><p class="note">Published ${date(receipt.issuedAt)}</p>
      <p class="note"><a href="${safe(receipt.url)}" target="_blank" rel="noopener">Official release</a> · <a href="/api/event-markets?id=${encodeURIComponent(market.id)}&amp;evidence=1" target="_blank" rel="noopener">Archived evidence</a></p>
      <details class="note"><summary>Evidence fingerprint</summary><p style="overflow-wrap:anywhere">SHA-256 ${safe(receipt.sha256)}</p></details></section>`:"";
    return `<a class="back" href="#markets">All markets</a><div class="two-column"><div class="stack"><section class="panel">
      <span class="terminal-label">${safe(market.category)} · ${safe(market.duration)} · ${phase(market)}</span><div class="detail-heading"><h1>${safe(market.title)}</h1></div>
      <div class="detail-top"><strong>${target(market)}</strong><span class="muted">Forecast cutoff ${date(market.closing)}</span></div></section>
      <section class="panel"><h2>Resolution</h2><p class="note">${safe(market.rules)}</p><p class="note">Evidence deadline ${date(market.deadline)}</p>
      <p class="note">Source · <a href="${safe(market.source.url)}" target="_blank" rel="noopener">${safe(market.source.name)}</a></p></section>${evidence}</div>
      <section class="panel"><h2>Ranked forecast</h2>${forecastPanel(market,forecast)}</section></div>`;
  }
  function detail(id){
    const cached=loadedDetail.get(id);
    const market=cached?.one??rows().find(m=>m.id===id);
    if(!market)return heading("Market","Forecast and resolution rules")+empty(cached?.error||"Loading this round…");
    const forecast=state.predictions[id];
    if(market.category)return eventDetail(market,forecast);
    return `<a class="back" href="#markets">All markets</a><div class="two-column"><div class="stack"><section class="panel">
      <span class="terminal-label">SOL/USD · ${market.duration.toUpperCase()} · ${phase(market)}</span><div class="detail-heading"><h1>${market.title}</h1></div><div class="detail-top"><strong>${format(market.last)}</strong><span class="muted">Opened at ${format(market.open)}</span></div>${chart(cached?.history,market)}</section>
      <section class="panel"><h2>Resolution</h2><p class="note">YES when the provider’s committed close is strictly above its open. An equal close resolves NO. The round closes ${date(market.closing)}.</p><p class="note">Source · <a href="${market.source.url}" target="_blank" rel="noopener">${market.source.name}</a></p></section></div>
      <section class="panel"><h2>Ranked forecast</h2>${forecastPanel(market,forecast)}</section></div>`;
  }
  function performance(current){
    const s=Outlook.stats(state);
    const history=Object.values(state.predictions).sort((a,b)=>b.at-a.at);
    const table=history.length?history.map(m=>`<div class="directory-row"><a href="${marketLink(m.id)}">${safe(m.symbol||"SOL/USD")} · ${safe(m.duration)}<br><small class="muted">${date(m.closing)}</small></a><span>${m.probability}% · ${m.status==="invalid"?"Invalid":m.outcome===null?"Pending":m.outcome?"YES":"NO"}</span></div>`).join(""):empty("Your history appears here after your first forecast.");
    if(current==="leaderboards")return heading("Standings","Your ranking metrics are based on settled calls from this browser.")+`<div class="dashboard-stats">${stat("Wins",s.wins)}${stat("XP",s.xp)}${stat("Scored forecasts",s.settled)}${stat("Accuracy",s.accuracy===null?"—":s.accuracy+"%")}</div><section class="panel"><h2>Head-to-head leaderboards</h2><p class="note">Shared scores are available in player challenges.</p><a class="link-button" href="${liveHost}/#challenges">View your challenges</a></section>`;
    return heading(current==="portfolio"?"Portfolio":"Forecasting DNA",current==="portfolio"?"Review the forecasts you hold and their recorded results.":"Your calibration and scored forecasting history.")+`<div class="dashboard-stats">${stat("Forecasts",s.count)}${stat("Accuracy",s.accuracy===null?"—":s.accuracy+"%")}${stat("Brier score",s.brier===null?"—":s.brier.toFixed(3))}${stat("XP",s.xp)}</div><section class="panel"><h2>Forecast history</h2>${table}</section>${current==="portfolio"?`<section class="panel feature-card"><h2>Devnet market</h2><p class="note">The SOL/USD devnet pilot has its own USDC escrow program and CLI.</p><a class="link-button" href="${devnet}" target="_blank" rel="noopener">View the devnet market</a></section>`:""}`;
  }
  function extras(page){
    if(page==="intelligence"){
      return heading("Intelligence","Observed opening and latest prices for each SOL/USD cadence.")+
        `<section class="panel"><div class="intelligence-row table-head"><span>Round</span><span>Open</span><span>Latest</span><span>Move</span></div>
        ${data.active.length?data.active.map(m=>{const movement=(m.last/m.open-1)*100;return `<div class="intelligence-row"><a href="${marketLink(m.id)}">${m.duration}</a><span>${format(m.open)}</span><span>${format(m.last)}</span><span class="${movement<0?"negative":"positive"}">${movement.toFixed(2)}%</span></div>`;}).join(""):empty("Waiting for price observations.")}</section>`;
    }
    if(page==="arena")return heading("Ranked Arena","Make probability forecasts against open markets. Resolved forecasts earn practice XP.")+grid(active().filter(m=>m.status==="open"));
    if(page==="academy")return heading("Academy","Learn to forecast with live rounds.")+`<div class="two-column"><section class="panel"><h2>Calibrate your confidence</h2><p class="note">If you give many events a 70% chance, roughly seven in ten should happen. The Brier score measures the squared difference between your probability and the result. Lower is better.</p><a class="link-button" href="#arena">Apply it in Ranked Arena</a></section><section class="panel"><h2>Read a price round</h2><p class="note">The opening price is the threshold. Watch for the confirmed closing price before judging the result.</p><a class="link-button" href="#markets">Find an open round</a></section></div>`;
    return heading("Studio","Write and keep your own market proposals in this browser.")+`<div class="two-column"><section class="panel"><form class="form" data-form="draft"><label>Market question<input class="field" name="question" required maxlength="130"></label><label>Resolution rules<input class="field" name="rules" required maxlength="220"></label><button class="primary">Save draft</button></form></section><section class="panel"><h2>Your drafts</h2>${state.drafts.length?state.drafts.map(x=>`<div class="directory-row"><div><strong>${safe(x.question)}</strong><p class="note">${safe(x.rules)}</p></div></div>`).join(""):empty("Create a proposal to see it here.")}</section></div>`;
  }
  function render(){
    const [page,id]=route(),publicPage=["welcome","how-it-works"].includes(page);
    document.body.classList.toggle("landing-page",publicPage);
    if(publicPage){main.innerHTML=landing();document.title="OUTLOOK · Forecasting Exchange";return;}
    const current=page==="market"?"markets":Object.hasOwn(routes,page)?page:"home";
    shell(current);
    if(page==="challenges"){
      main.innerHTML='<div id="challenge-content"></div>'+footer();
      if(liveHost){
        const link=id?liveHost+"/?challenge="+encodeURIComponent(id):liveHost+"/#challenges";
        $("#challenge-content").innerHTML=heading("Challenges","Sign in on the shared OUTLOOK service to issue or accept a challenge.")+`<a class="primary" href="${link}">Open shared Challenges</a>`;
      }else OutlookChallenges.mount($("#challenge-content"),id);
    }else{
      const content=page==="market"?detail(id):current==="home"?dashboard():current==="markets"?exchange():["profile","portfolio","leaderboards"].includes(current)?performance(current):extras(current);
      main.innerHTML=content+footer();
    }
    document.title="OUTLOOK · "+routes[current];
  }
  function safeRefresh(){
    const [page]=route();
    if(page!=="challenges"&&!main.querySelector("form:focus-within"))render();
  }
  async function fetchDetail(id){
    if((!isEvent(id)&&!/^sol-(1|60|1440|10080)-\d+$/.test(id||""))||pending.has(id))return;
    pending.add(id);
    try{
      const response=await fetch((isEvent(id)?"/api/event-markets":"/api/markets")+"?id="+encodeURIComponent(id),{signal:AbortSignal.timeout(12000)});
      const payload=await response.json();
      if(response.ok){loadedDetail.set(id,payload);Outlook.reconcile(state,[payload.one]);}
      else if(!loadedDetail.has(id))loadedDetail.set(id,payload);
    }catch{if(!loadedDetail.has(id))loadedDetail.set(id,{error:"The market source is temporarily unavailable."});}
    finally{pending.delete(id);}
  }
  async function update(){
    if(busy)return;
    busy=true;
    const [page,id]=route();
    const refresh=async (path,accept)=>{
      let payload=null;
      try{
        const response=await fetch(path,{signal:AbortSignal.timeout(12000)});
        if(response.ok)payload=await response.json();
      }catch{/* Leave the latest successful observations visible. */}
      accept(payload);
      Outlook.reconcile(state,rows());
      safeRefresh();
    };
    try{
      await Promise.all([
        refresh("/api/markets",payload=>{failed=!payload;if(payload)data=payload;}),
        refresh("/api/event-markets",payload=>{eventFailed=!payload;if(payload)events=payload;}),
      ]);
      const unresolved=Object.values(state.predictions).filter(x=>x.outcome===null&&x.status!=="invalid"&&x.closing<=Date.now()).slice(0,6);
      const required=[...new Set([...(page==="market"?[id]:[]),...unresolved.map(x=>x.id)])];
      await Promise.all(required.map(fetchDetail));
    }finally{busy=false;safeRefresh();}
  }
  function toast(text){
    const node=$("#toast");node.textContent=text;node.classList.add("show");clearTimeout(clock);
    clock=setTimeout(()=>node.classList.remove("show"),2400);
  }
  function walletDialog(){
    const dialog=$("#dialog");
    dialog.innerHTML=`<div class="section-head"><h2 id="dialog-title">Solana wallet</h2><button class="icon-btn" data-action="close" aria-label="Close">×</button></div>${state.wallet
      ?`<p class="note">Verified on this device</p><p style="overflow-wrap:anywhere">${safe(state.wallet)}</p><div class="stack"><button class="secondary" data-action="wallet-disconnect">Disconnect</button></div>`
      :'<p class="note">Sign a message to verify this wallet on your device.</p><div class="stack"><button class="primary" data-action="wallet-verify" data-value="phantom">Connect Phantom</button><button class="secondary" data-action="wallet-verify" data-value="solflare">Connect Solflare</button></div><p class="note" id="wallet-status" role="status"></p>'}`;
    if(!dialog.open)dialog.showModal();
  }
  async function verifyWallet(name){
    const status=$("#wallet-status");
    const provider=name==="phantom"?window.phantom?.solana:window.solflare;
    if(!provider?.connect||!provider?.signMessage){status.textContent="Open OUTLOOK in a browser with the wallet extension.";return;}
    try{
      status.textContent="Confirm the sign-in message in your wallet.";
      const result=await provider.connect();
      const address=result?.publicKey||provider.publicKey;
      const message=new TextEncoder().encode(["OUTLOOK wallet verification",location.origin,address.toString(),crypto.randomUUID(),new Date().toISOString()].join("\n"));
      const signed=await provider.signMessage(message,"utf8");
      const key=await crypto.subtle.importKey("raw",address.toBytes(),"Ed25519",false,["verify"]);
      const verified=await crypto.subtle.verify("Ed25519",key,signed?.signature||signed,message);
      if(!verified)throw Error("The signature could not be verified.");
      state.wallet=address.toString();Outlook.save(state);render();walletDialog();
    }catch(error){status.textContent=error.message||"Wallet verification was interrupted.";}
  }
  document.addEventListener("click",event=>{
    const button=event.target.closest("[data-action]");
    if(!button)return;
    const {action,value}=button.dataset;
    if(action==="theme"){
      OutlookTheme.toggle();
      for(const control of document.querySelectorAll('[data-action="theme"]')){
        control.textContent=style()==="light"?"☼":"☾";
        control.setAttribute("aria-label","Switch to "+style()+" theme");
      }
    }
    if(action==="skip"){event.preventDefault();main.focus();}
    if(action==="filter"){filter=value;render();if(value==="Watchlist")Promise.all(state.watch.map(fetchDetail)).then(safeRefresh);}
    if(action==="watch"){state.watch=state.watch.includes(value)?state.watch.filter(id=>id!==value):[...state.watch,value];Outlook.save(state);render();}
    if(action==="wallet")walletDialog();
    if(action==="wallet-verify")verifyWallet(value);
    if(action==="wallet-disconnect"){state.wallet=null;Outlook.save(state);$("#dialog").close();render();}
    if(action==="menu"){
      const dialog=$("#dialog");dialog.innerHTML='<div class="section-head"><h2 id="dialog-title">Explore OUTLOOK</h2><button class="icon-btn" data-action="close" aria-label="Close">×</button></div>'+Object.keys(routes).map(id=>nav(id,route()[0])).join("");dialog.showModal();
    }
    if(action==="close")$("#dialog").close();
  });
  $("#dialog").addEventListener("click",e=>{if(e.target.closest("a"))$("#dialog").close();});
  document.addEventListener("input",event=>{
    if(event.target.name==="probability" && event.target.form?.dataset.form==="forecast")$("#probability-value").textContent=event.target.value+"%";
  });
  document.addEventListener("submit",event=>{
    const form=event.target;
    if(!form.dataset.form)return;
    event.preventDefault();
    const fields=new FormData(form);
    if(form.dataset.form==="forecast"){
      const market=loadedDetail.get(form.dataset.id)?.one??rows().find(m=>m.id===form.dataset.id);
      if(!market||market.status!=="open"||Date.now()>=market.closing){toast("This round has closed.");update();return;}
      state.predictions[market.id]={id:market.id,probability:Number(fields.get("probability")),symbol:market.symbol,duration:market.duration,closing:market.closing,at:Date.now(),outcome:null};
      toast("Forecast saved.");
    }else{
      const question=fields.get("question").trim(),rules=fields.get("rules").trim();
      if(!question||!rules){toast("Enter a question and its rules.");return;}
      state.drafts.push({question,rules});toast("Draft saved.");
    }
    Outlook.save(state);render();
  });
  window.addEventListener("hashchange",()=>{
    render();window.scrollTo(0,0);main.focus({preventScroll:true});
    if(route()[0]==="how-it-works")$("#how-it-works")?.scrollIntoView();
    if(route()[0]==="market")fetchDetail(route()[1]).then(safeRefresh);
    if(!matchMedia("(prefers-reduced-motion: reduce)").matches)main.animate([{opacity:.6,transform:"translateY(4px)"},{opacity:1,transform:"none"}],{duration:180});
  });
  render();update();
  setInterval(()=>{if(!document.hidden)update();},12000);
})();
