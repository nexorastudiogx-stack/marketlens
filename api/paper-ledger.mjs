import { createHash } from "node:crypto";
import { configured, enqueueMonitor, loadLedger, mutateLedger } from "../lib/paper-ledger.mjs";
import { closePaper } from "../lib/paper-state.mjs";
import catalog from "../lib/catalog.js";

const idPattern=/^[a-f0-9-]{36}$/i;
const optionKey=/^(NSE|BSE)_FO\|[\p{L}\p{N} ._&-]{1,80}$/u;
const response=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const price=value=>Number.isFinite(value)&&value>0;
function positionFields(row){
  if(!row||!idPattern.test(row.id)||!optionKey.test(row.key)||typeof row.name!=="string"||
    !["Long","Short"].includes(row.side)||![row.entry,row.stop,row.target].every(price)||
    !Number.isSafeInteger(row.lots)||row.lots<1||!Number.isSafeInteger(row.lotSize)||row.lotSize<1||
    !Number.isSafeInteger(row.lots*row.lotSize))return null;
  if(row.side==="Long"?!(row.stop<row.entry&&row.entry<row.target):!(row.target<row.entry&&row.entry<row.stop))return null;
  const {id,key,side,lots,lotSize,entry,stop,target}=row;
  return {id,key,name:row.name.slice(0,100),side,lots,lotSize,entry,stop,target,units:lots*lotSize,period:String(row.period||"5m").slice(0,4)};
}
async function quote(key){
  const token=process.env.UPSTOX_ACCESS_TOKEN;
  const url=new URL("https://api.upstox.com/v3/market-quote/quotes");url.searchParams.set("instrument_key",key);
  const reply=await fetch(url,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(8000)});
  if(!reply.ok)throw new Error("Quote unavailable");
  const {data}=await reply.json();
  const match=Object.values(data||{}).find(item=>item.instrument_token===key);
  if(!price(match?.last_price))throw new Error("Quote unavailable");
  return {price:match.last_price,tradeTime:Number(match.last_trade_time)||null};
}
export default {async fetch(request){
  if(!configured())return response({mode:"browser"});
  const secret=request.headers.get("x-paper-ledger");
  if(!/^[a-f0-9]{64}$/.test(secret||""))return response({message:"Paper ledger identity missing."},401);
  const id=createHash("sha256").update(secret).digest("hex");
  try{
    if(request.method==="GET")return response({mode:"cloud",positions:(await loadLedger(id)).positions});
    if(request.method!=="POST")return response({message:"Method not allowed."},405);
    if(request.headers.get("origin")!==new URL(request.url).origin)return response({message:"Open the private Market Lens page to use paper trades."},403);
    const raw=await request.text();
    if(raw.length>180000)return response({message:"Paper ledger request is too large."},413);
    const {action,position,positions:imported,positionId}=JSON.parse(raw);
    let positions;
    if(action==="open"){
      const row=positionFields(position);
      if(!row)return response({message:"Invalid paper trade setup."},400);
      const exchange=row.key.split("_")[0];
      const listed=(await catalog.load(exchange)).find(item=>item.instrument_key===row.key);
      if(!listed||!["CE","PE"].includes(listed.instrument_type)||Number(listed.lot_size)!==row.lotSize)return response({message:"The listed option or lot size could not be verified."},422);
      positions=await mutateLedger(id,list=>list.some(item=>item.id===row.id)?list:[{...row,name:listed.trading_symbol||row.name,openedAt:Date.now()},...list]);
    }else if(action==="import"){
      if(!Array.isArray(imported))return response({message:"Invalid paper ledger import."},400);
      const rows=imported.flatMap(item=>{
        const row=positionFields(item);
        if(!row||!Number.isFinite(item.openedAt))return [];
        const result={...row,openedAt:item.openedAt};
        return item.closedAt!=null&&price(item.exit)?[closePaper(result,{price:item.exit,tradeTime:item.exitQuoteTime},item.exitReason||"Manual",item.closedAt)]:[result];
      });
      positions=await mutateLedger(id,list=>{
        const ids=new Set(list.map(item=>item.id));
        const additions=rows.filter(item=>!ids.has(item.id));
        return additions.length?[...additions,...list]:list;
      });
    }else if(action==="close"){
      const {positions:current}=await loadLedger(id);
      const row=current.find(item=>item.id===positionId);
      if(!row)return response({message:"Paper position not found."},404);
      if(row.closedAt!=null)return response({mode:"cloud",positions:current});
      const mark=await quote(row.key);
      positions=await mutateLedger(id,list=>list.map(item=>item.id===positionId?closePaper(item,mark,"Manual"):item));
    }else return response({message:"Unknown paper ledger action."},400);
    const active=positions.filter(row=>row.closedAt==null);
    if(active.length===1&&action!=="close")await enqueueMonitor(id,Date.now(),`start-${active[0].id}`);
    else if(active.length)await enqueueMonitor(id);
    return response({mode:"cloud",positions});
  }catch(error){
    console.error("Paper ledger:",error.name);
    return response({message:"Cloud paper ledger is temporarily unavailable. Please retry."},503);
  }
}};
