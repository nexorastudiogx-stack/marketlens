"use strict";
const {gunzipSync}=require("node:zlib");
const exchanges=new Set(["NSE","BSE","MCX"]);
const cache=new Map();
async function load(exchange){
  if(!exchanges.has(exchange))throw new Error("Unknown exchange");
  const hit=cache.get(exchange);
  if(hit && Date.now()-hit.at<3600000)return hit.promise;
  const promise=(async()=>{
    const response=await fetch("https://assets.upstox.com/market-quote/instruments/exchange/"+exchange+".json.gz",{signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw new Error("Instrument catalogue unavailable");
    const data=Buffer.from(await response.arrayBuffer());
    return JSON.parse((data[0]===31&&data[1]===139?gunzipSync(data):data).toString("utf8"));
  })();
  cache.set(exchange,{at:Date.now(),promise});
  promise.catch(()=>{if(cache.get(exchange)?.promise===promise)cache.delete(exchange);});
  return promise;
}
const aliases={"NSE_INDEX|Nifty 50":"NIFTY","NSE_INDEX|Nifty Bank":"BANKNIFTY","NSE_INDEX|Nifty Fin Service":"FINNIFTY","NSE_INDEX|NIFTY MID SELECT":"MIDCPNIFTY","BSE_INDEX|SENSEX":"SENSEX","BSE_INDEX|BANKEX":"BANKEX"};
function normalize(row,exchange){
  const key=row.instrument_key;
  const symbol=row.trading_symbol||row.name;
  if(typeof key!=="string"||typeof symbol!=="string")return null;
  const type=row.instrument_type;
  const group=/^(CE|PE)$/.test(type)?"Options":type==="FUT"?"Futures":row.segment?.endsWith("_INDEX")?"Indices":row.segment?.endsWith("_EQ")?"Stocks":null;
  if(!group)return null;
  const lotSize=Number(row.lot_size);
  return {key,exchange,symbol,name:row.name||symbol,group,type,tv:aliases[key]||symbol,underlying:row.underlying_key||null,
    lotSize:Number.isSafeInteger(lotSize)&&lotSize>0?lotSize:null};
}
module.exports={load,normalize,exchanges};
