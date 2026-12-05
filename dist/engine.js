(() => {
  "use strict";
  const key="outlook-live-v1";
  const empty=()=>({predictions:{},watch:[],drafts:[],wallet:null});
  function load(){
    try{return {...empty(),...JSON.parse(localStorage.getItem(key)||"{}")};}catch{return empty();}
  }
  function save(state){
    try{localStorage.setItem(key,JSON.stringify(state));}catch{/* Browser storage may be unavailable. */}
  }
  const brier=(probability,outcome)=>(probability/100-Number(outcome))**2;
  function stats(state){
    const rows=Object.values(state.predictions);
    const resolved=rows.filter(m=>typeof m.outcome==="boolean");
    const wins=resolved.filter(m=>m.probability!==50&&(m.probability>50)===m.outcome).length;
    return {count:rows.length,settled:resolved.length,wins,accuracy:resolved.length?Math.round(wins/resolved.length*100):null,
      brier:resolved.length?resolved.reduce((sum,m)=>sum+brier(m.probability,m.outcome),0)/resolved.length:null,
      xp:resolved.length*40+wins*60};
  }
  function reconcile(state,markets){
    let changed=false;
    for(const market of markets){
      const record=state.predictions[market.id];
      if(!record||record.outcome!==null||record.status==="invalid")continue;
      if(market.status==="resolved"&&typeof market.outcome==="boolean"){record.outcome=market.outcome;changed=true;}
      if(market.status==="invalid"){record.status="invalid";changed=true;}
    }
    if(changed)save(state);
  }
  window.Outlook={load,save,stats,brier,reconcile};
})();
