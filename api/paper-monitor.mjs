import { EventEmitter } from "node:events";
import { setTimeout as pause } from "node:timers/promises";
import { QueueClient } from "@vercel/queue";
import streamModule from "../lib/stream.cjs";
import { configured, enqueueMonitor, loadLedger, mutateLedger, segment, validLedger } from "../lib/paper-ledger.mjs";
import { exitReason, closePaper, sessionWake } from "../lib/paper-state.mjs";

const {serveStream}=streamModule;

async function watchSegment(positions,deadline,receive){
  const keys=[...new Set(positions.map(row=>row.key))];
  const url="/api/stream?"+new URLSearchParams([["ticks","all"],...keys.map(key=>["key",key])]);
  const channel=new EventEmitter();
  const finished=new Promise(resolve=>channel.once("finish",resolve));
  let writes=Promise.resolve(),writeError;
  channel.writeHead=()=>{};
  channel.write=chunk=>{
    const prefix="event: quotes\ndata: ";
    if(chunk.startsWith(prefix)){
      const ticks=JSON.parse(chunk.slice(prefix.length));
      writes=writes.then(()=>writeError?undefined:receive(ticks)).catch(error=>{writeError=error;});
    }
  };
  channel.end=()=>channel.emit("finish");
  const maxMs=Math.max(1,deadline-Date.now());
  await serveStream({url},channel,{maxMs});
  await finished;
  await writes;
  if(writeError)throw writeError;
}

export default new QueueClient().handleNodeCallback(async ({id,bucket})=>{
  if(!configured()||!validLedger(id)||!Number.isSafeInteger(bucket))return;
  const now=Date.now();
  const {positions}=await loadLedger(id);
  const current=positions.filter(row=>row.closedAt==null);
  if(!current.length)return;
  const wake=sessionWake(now);
  if(wake>now||bucket!==Math.floor(now/segment)){
    await enqueueMonitor(id,wake);
    return;
  }
  const end=(bucket+1)*segment;
  await enqueueMonitor(id,end);
  if(end-now<2000)return;
  console.info("Paper monitor started for the active trading window.");
  const hit=new Map();
  const applyQuotes=async ticks=>{
    for(const tick of ticks){
      for(const position of current){
        if(position.key!==tick.key||hit.has(position.id))continue;
        const reason=exitReason(position,tick);
        if(reason)hit.set(position.id,{tick,reason});
      }
    }
    if(!hit.size)return;
    await mutateLedger(id,list=>{
      let changed=false;
      const next=list.map(position=>{
        const match=hit.get(position.id);
        if(!match||position.closedAt!=null)return position;
        changed=true;
        return closePaper(position,match.tick,match.reason);
      });
      return changed?next:list;
    });
    for(let i=current.length-1;i>=0;i--)if(hit.has(current[i].id))current.splice(i,1);
    hit.clear();
  };
  while(current.length&&Date.now()<end-2000){
    await watchSegment(current,end,applyQuotes);
    if(current.length&&Date.now()<end-3000)await pause(2000);
  }
});
