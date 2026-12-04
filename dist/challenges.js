(() => {
  "use strict";
  const rules={
    xp:["XP gained","Earn 40 XP per settled forecast and 60 more for a correct call."],
    points:["Points gained","A correct call adds 100 challenge points. An incorrect call subtracts 100. A 50% call leaves the score unchanged."],
    wins:["Most wins","Score one win each time you pick the side that resolves correctly."],
  };
  const safe=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  const date=value=>new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"}).format(value);
  const format=value=>new Intl.NumberFormat(undefined,{maximumFractionDigits:2}).format(value);
  const dayLabel=count=>count+" "+(count===1?"day":"days");
  const scoreUnit=metric=>({xp:"XP",points:"PTS",wins:"wins"}[metric]);
  const uri=id=>location.origin+"/?challenge="+encodeURIComponent(id);
  const route=id=>"#challenges/"+id;
  const rootURL="/api/challenges";
  let timer;

  async function api(path="",body){
    const headers={"Accept":"application/json"};
    const options={headers};
    if(body!==undefined){
      headers["Content-Type"]="application/json";
      Object.assign(options,{method:"POST",body:JSON.stringify(body)});
    }
    const response=await fetch(rootURL+path,options);
    if(response.status===401)throw Object.assign(Error("Sign in to create or accept an OUTLOOK challenge."),{status:401});
    let value;
    try{value=await response.json();}catch{throw Error("Challenge service is available on the hosted Outlook site.");}
    if(!response.ok)throw Object.assign(Error(value.error||"The challenge request failed."),{status:response.status});
    return value;
  }

  function page(title,subtitle,body){
    return `<header class="page-head"><h1>${title}</h1><p>${subtitle}</p></header>${body}`;
  }
  function profileForm(){
    return `<section class="panel challenge-panel"><h2>Choose your OUTLOOK handle</h2><p class="note">Other players use this handle to send you an invitation.</p>
      <form class="form" data-challenge-form="profile"><label>Handle<input class="field" name="handle" maxlength="20" minlength="3" pattern="[A-Za-z0-9_]{3,20}" autocomplete="off" required></label><button class="primary">Save handle</button><p class="note challenge-feedback" role="status"></p></form></section>`;
  }
  function home(data){
    const list=data.challenges.map(item=>`<a class="challenge-row" href="${route(item.id)}"><div><strong>@${safe(item.creator)} vs ${item.opponent?"@"+safe(item.opponent):item.target?"@"+safe(item.target):"open invite"}</strong><small>${rules[item.metric][0]} · ${dayLabel(item.days)}</small></div><span class="challenge-state ${item.status}">${item.role===null?"Invitation":item.status==="pending"?"Waiting":item.status==="active"?"Active":"Finished"}</span></a>`).join("");
    const form=`<section class="panel challenge-panel"><div class="section-head"><h2>Set the terms</h2><span class="challenge-handle">@${safe(data.handle)}</span></div>
      <form class="form" data-challenge-form="create">
      <label>Who can accept?<select class="field" name="audience"><option value="open">Anyone with the link</option><option value="direct">An OUTLOOK player</option></select></label>
      <label data-target hidden>OUTLOOK handle <input class="field" name="target" pattern="[A-Za-z0-9_]{3,20}" list="challenge-handles" placeholder="Search by handle" autocomplete="off"><datalist id="challenge-handles"></datalist></label>
      <label>Win condition<select class="field" name="metric">${Object.entries(rules).map(([value,rule])=>`<option value="${value}">${rule[0]}</option>`).join("")}</select></label>
      <p class="note" data-rule>${rules.xp[1]}</p>
      <label>Duration (days)<input class="field" type="number" name="days" min="1" max="30" step="1" value="7" required></label>
      <button class="primary">Create challenge</button><p class="note challenge-feedback" role="status"></p></form></section>`;
    return page("Challenges","Pick your opponent, set the scoring rule, and compete for up to 30 days.",
      data.handle ? `<div class="two-column">${form}<section class="panel"><h2>Your challenges</h2><p class="note">Direct invitations and ongoing challenges appear here.</p><div class="challenge-list">${list||'<p class="note">Your first challenge will appear here once you create or accept one.</p>'}</div></section></div>` : profileForm());
  }
  function scoreCard(name,score,metric){
    return `<div><small>${name}</small><strong>${format(score??0)} <span>${scoreUnit(metric)}</span></strong></div>`;
  }
  function sharing(item){
    return `<section class="panel challenge-panel"><h2>Send the dare</h2><p class="note">${item.target?"Only the invited OUTLOOK account can accept.":"The first player to accept becomes your opponent."}</p>
    <form class="form" data-challenge-form="share">
    <label>X handle (optional)<input class="field" name="mention" maxlength="16" pattern="@?[A-Za-z0-9_]{1,15}" placeholder="@friend"></label>
    <div class="row-actions"><button class="secondary" type="button" data-challenge-action="copy">Copy invite link</button><button class="primary" type="submit">Open X draft</button></div><p class="note challenge-feedback" role="status"></p></form></section>`;
  }
  function scoreboard(item){
    if(!item.scores)return "";
    const {creator,opponent}=item.scores;
    const winner=creator===opponent?"Draw": "@"+safe(creator>opponent?item.creator:item.opponent)+" wins";
    return `<section class="panel challenge-scoreboard"><div class="section-head"><h2>Scoreboard</h2><span class="challenge-state ${item.status}">${item.pendingRounds&&item.status==="finished"?"Settlement pending":item.status==="finished"?winner:"In progress"}</span></div>
    <div class="challenge-scorepair">${scoreCard("@"+safe(item.creator),creator,item.metric)}${scoreCard("@"+safe(item.opponent),opponent,item.metric)}</div>
    <p class="note">${item.status==="finished"?"Ended":"Ends"} ${safe(date(item.ends))}</p></section>`;
  }
  function roundPanel(item){
    const round=item.round;
    if(!round)return "";
    return `<section class="panel challenge-panel"><div class="section-head"><h2>Round ${round.id+1} of ${round.total}</h2><span class="terminal-label" data-round-close>${safe(date(round.closes))}</span></div>
    <h3>${safe(round.question)}</h3><p class="note">Both players forecast the same SOL/USD price interval. Results use confirmed Kraken closes.</p>
    <form class="form" data-challenge-form="forecast">
    <label>Probability of YES <output data-challenge-probability>${round.probability??50}%</output><input name="probability" type="range" min="0" max="100" step="1" value="${round.probability??50}"></label>
    <button class="primary">${round.probability===null?"Lock forecast":"Update forecast"}</button><p class="note challenge-feedback" role="status"></p></form></section>`;
  }
  function detail(item,profile){
    const names="@"+safe(item.creator)+(item.opponent?" vs @"+safe(item.opponent):item.target?" vs @"+safe(item.target):" issued an open dare");
    const invitation=item.status==="pending" && item.role!=="creator" ? (profile
      ? `<section class="panel challenge-panel"><h2>Accept challenge</h2><p class="note">The challenge begins when you accept and lasts ${dayLabel(item.days)}.</p>
        <button class="primary" data-challenge-action="accept">Accept challenge</button><p class="note challenge-feedback" role="status"></p></section>`
      : profileForm()) : "";
    const history=item.history?.length?`<section class="panel"><h2>Your settled rounds</h2><div class="challenge-list">${item.history.map(row=>`<div class="challenge-row"><div><strong>Round ${row.round} · ${safe(row.question)}</strong><small>Your forecast ${row.probability}% YES · Resolved ${row.outcome?"YES":"NO"}</small></div><span class="score">${format(row.score)} ${scoreUnit(item.metric)}</span></div>`).join("")}</div></section>`:"";
    const info=`<section class="panel"><h2>Challenge rules</h2><p class="note">${rules[item.metric][1]}</p><p class="note">Forecast once per eight-hour UTC market window. Only forecasts made during the challenge count. Scores wait for confirmed price data.</p></section>`;
    return `<a class="back" href="#challenges">All challenges</a>`+page(names,rules[item.metric][0]+" · "+dayLabel(item.days),
      `<div class="two-column"><div class="stack">${scoreboard(item)}${roundPanel(item)}${history}${invitation}${item.role==="creator"&&item.status==="pending"?sharing(item):""}</div><div class="stack">${info}</div></div>`);
  }
  function setFeedback(root,message){
    const feedback=root.querySelector(".challenge-feedback");
    if(feedback)feedback.textContent=message;
  }
  async function mount(root,id){
    clearInterval(timer);
    let selected, profile;
    if(id&&!/^[a-f0-9-]{36}$/.test(id)){root.innerHTML=page("Challenge not found","Check the invitation link.",'<a class="back" href="#challenges">All challenges</a>');return;}
    root.innerHTML=page("Challenges","Loading challenges…","");
    try{
      [profile,selected]=await Promise.all([api(),id?api("/"+id):null]);
      if(!root.isConnected)return;
      root.innerHTML=selected?detail(selected,profile.handle):home(profile);
      if(selected?.round){
        const updateCountdown=()=>{
          if(!root.isConnected){clearInterval(timer);return;}
          const time=Math.max(0,Math.ceil((selected.round.closes-Date.now())/1000));
          const label=root.querySelector("[data-round-close]");
          if(!label)return;
          if(!time){
            label.textContent="ROUND CLOSED";
            clearInterval(timer);
            setTimeout(()=>{if(root.isConnected)mount(root,id);},1500);
            return;
          }
          label.textContent="CLOSES IN "+String(Math.floor(time/3600)).padStart(2,"0")+":"+String(Math.floor(time/60)%60).padStart(2,"0")+":"+String(time%60).padStart(2,"0");
        };
        updateCountdown();
        timer=setInterval(updateCountdown,1000);
      }else if(selected?.status==="pending" && selected.role==="creator"){
        timer=setInterval(async()=>{
          if(!root.isConnected){clearInterval(timer);return;}
          try{const next=await api("/"+id);if(root.isConnected&&next.status!=="pending")mount(root,id);}catch{/* Keep the current invitation visible. */}
        },15000);
      }
    }catch(error){
      if(!root.isConnected)return;
      const returnTo=id?"/?challenge="+encodeURIComponent(id):"/#challenges";
      root.innerHTML=page("Challenges",safe(error.message),error.status===401
        ? `<a class="primary" href="/signin-with-chatgpt?return_to=${encodeURIComponent(returnTo)}" target="_top">Sign in to compete</a>`
        : '<a href="#challenges" class="back">All challenges</a>');
      return;
    }
    let lookup;
    root.oninput=event=>{
      const form=event.target.form;
      if(event.target.name==="probability")root.querySelector("[data-challenge-probability]").textContent=event.target.value+"%";
      if(event.target.name==="target" && form?.dataset.challengeForm==="create"){
        const query=event.target.value;
        clearTimeout(lookup);
        if(query.length<3)return;
        lookup=setTimeout(async()=>{
          try{
            const {players}=await api("/players?q="+encodeURIComponent(query));
            if(root.isConnected&&query===event.target.value)root.querySelector("#challenge-handles").innerHTML=players.map(name=>`<option value="${safe(name)}">`).join("");
          }catch{/* An exact handle can still be entered. */}
        },220);
      }
    };
    root.onchange=event=>{
      if(event.target.name==="metric")root.querySelector("[data-rule]").textContent=rules[event.target.value][1];
      if(event.target.name==="audience"){
        const target=root.querySelector("[data-target]");
        target.hidden=event.target.value!=="direct";
        target.querySelector("input").required=!target.hidden;
      }
    };
    root.onclick=async event=>{
      const button=event.target.closest("[data-challenge-action]");
      if(!button)return;
      try{
        if(button.dataset.challengeAction==="copy"){
          await navigator.clipboard.writeText(uri(id));
          setFeedback(root,"Invite link copied.");
        }
        if(button.dataset.challengeAction==="accept"){
          button.disabled=true;
          await api("/"+id+"/accept",{});
          await mount(root,id);
        }
      }catch(error){setFeedback(root,error.message);button.disabled=false;}
    };
    root.onsubmit=async event=>{
      const form=event.target;
      const action=form.dataset.challengeForm;
      if(!action)return;
      event.preventDefault();
      const fields=new FormData(form);
      if(action==="share"){
        const raw=fields.get("mention").trim().replace(/^@/,"");
        const mention=raw?"@"+raw+" ":"";
        const text=mention+"I dare you to a "+dayLabel(selected.days)+" OUTLOOK forecasting challenge. Win condition: "+rules[selected.metric][0]+".";
        const link="https://twitter.com/intent/tweet?text="+encodeURIComponent(text)+"&url="+encodeURIComponent(uri(id));
        window.open(link,"_blank","noopener,noreferrer");
        return;
      }
      const button=form.querySelector("button[type=submit], button:not([type])");
      if(button)button.disabled=true;
      try{
        if(action==="profile"){await api("/profile",{handle:fields.get("handle")});await mount(root,id);}
        if(action==="create"){
          const result=await api("",{target:fields.get("audience")==="direct"?fields.get("target"):"",metric:fields.get("metric"),days:Number(fields.get("days"))});
          location.hash=route(result.id);
        }
        if(action==="forecast"){
          await api("/"+id+"/forecast",{round:selected.round.id,probability:Number(fields.get("probability"))});
          await mount(root,id);
          setFeedback(root,"Forecast saved.");
        }
      }catch(error){
        if(action==="forecast"&&error.status===409)await mount(root,id);
        setFeedback(root,error.message);
      }finally{if(button)button.disabled=false;}
    };
  }
  window.OutlookChallenges={mount};
})();
