"use strict";
(() => {
  const exchanges=["NSE","BSE"];
  const batchSize=25;
  let database;
  function openDatabase(){
    if(!database)database=new Promise((resolve,reject)=>{
      const request=indexedDB.open("market-lens-setup-scanner",1);
      request.onupgradeneeded=()=>request.result.createObjectStore("scan");
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    return database;
  }
  async function restore(){
    try{
      const store=(await openDatabase()).transaction("scan").objectStore("scan");
      const entries=await Promise.all(["universe","progress"].map(key=>new Promise((resolve,reject)=>{
        const request=store.get(key);
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error);
      })));
      const [saved,state]=entries;
      return state&&saved?.cutoff===state.cutoff?{state,universe:saved.items}:null;
    }catch{return null;}
  }
  async function checkpoint(state,universe){
    try{
      const transaction=(await openDatabase()).transaction("scan","readwrite");
      const store=transaction.objectStore("scan");
      if(universe)store.put({cutoff:state.cutoff,items:universe},"universe");
      store.put(state,"progress");
      await new Promise((resolve,reject)=>{
        transaction.oncomplete=resolve;
        transaction.onabort=()=>reject(transaction.error);
      });
      return true;
    }catch{return false;}
  }
  function delay(milliseconds,signal){
    if(milliseconds<=0)return Promise.resolve();
    return new Promise((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(signal.reason);};
      const timer=setTimeout(()=>{signal.removeEventListener("abort",abort);resolve();},milliseconds);
      signal.addEventListener("abort",abort,{once:true});
      if(signal.aborted)abort();
    });
  }
  async function listExchange(request,exchange,group,signal){
    const rows=[];
    for(let page=0;;page++){
      const batch=await request("catalog",{scan:1,exchange,group,page},signal);
      rows.push(...batch.items);
      if((page+1)*batch.size>=batch.total)return rows;
    }
  }
  async function run({request,period,group,restart,signal,onUpdate}){
    const within=(emit)=>{signal.throwIfAborted();onUpdate(emit);};
    const saved=restart?null:await restore();
    let state,universe;
    if(saved?.state.period===period&&saved.state.group===group){
      ({state,universe}=saved);
    }else{
      within({phase:"catalogue",matches:[]});
      const [nse,bse]=await Promise.all(exchanges.map(exchange=>
        listExchange(request,exchange,group,AbortSignal.any([signal,AbortSignal.timeout(180000)]))));
      const byKey=new Map();
      for(let index=0;index<Math.max(nse.length,bse.length);index++){
        if(nse[index])byKey.set(nse[index].key,nse[index]);
        if(bse[index])byKey.set(bse[index].key,bse[index]);
      }
      universe=[...byKey.values()];
      state={period,group,cutoff:Date.now(),offset:0,retry:[],nextAt:0,backoff:0,total:universe.length,
        checked:0,unavailable:0,partial:0,matches:[]};
      signal.throwIfAborted();
      state.saved=await checkpoint(state,universe);
    }
    const byKey=new Map(universe.map(item=>[item.key,item]));
    while(state.offset<universe.length||state.retry.length){
      const until=state.nextAt-Date.now();
      if(until>0){
        within({...state,phase:"cooldown"});
        await delay(until,signal);
      }
      within({...state,phase:"scanning"});
      const fromRetry=state.retry.length>0;
      const keys=fromRetry?state.retry.slice(0,batchSize):universe.slice(state.offset,state.offset+batchSize).map(item=>item.key);
      const query=new URLSearchParams({action:"setups",period,cutoff:state.cutoff});
      for(const key of keys)query.append("key",key);
      const data=await request("research",query,AbortSignal.any([signal,AbortSignal.timeout(55000)]));
      signal.throwIfAborted();
      if(data.retryAt){
        state.nextAt=data.retryAt;
        state.saved=await checkpoint(state);
        continue;
      }
      if(!fromRetry)state.offset+=keys.length;
      state.retry=[...data.retry,...(fromRetry?state.retry.slice(keys.length):state.retry)];
      state.checked+=data.checked;
      state.unavailable+=data.unavailable;
      state.partial+=data.partial;
      state.matches.push(...data.matches.map(match=>({...byKey.get(match.key),...match})));
      state.backoff=data.retry.length?Math.min(1800000,state.backoff?state.backoff*2:120000):0;
      state.nextAt=Math.max(data.nextAt,Date.now()+state.backoff);
      state.saved=await checkpoint(state);
    }
    within({...state,phase:"complete"});
  }
  window.marketSetupScanner={async run(options){
    if(!navigator.locks)return run(options);
    return navigator.locks.request("market-lens-universe-scan",{signal:options.signal},()=>run(options));
  }};
})();
