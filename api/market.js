"use strict";
const {load,exchanges}=require("../lib/catalog");
const {loadCandles,closedCandles}=require("../lib/candles.cjs");
const {study}=require("../lib/technicals.cjs");
const {marketMetals}=require("../lib/metals.cjs");
const keys={
  "NSE:NIFTY":"NSE_INDEX|Nifty 50",
  "NSE:BANKNIFTY":"NSE_INDEX|Nifty Bank",
  "NSE:RELIANCE":"NSE_EQ|INE002A01018",
  "NSE:HDFCBANK":"NSE_EQ|INE040A01034",
  "NSE:INFY":"NSE_EQ|INE009A01021",
  "NSE:TCS":"NSE_EQ|INE467B01029",
  "NSE:SBIN":"NSE_EQ|INE062A01020"
};
async function upstox(path,params,token){
  const url=new URL(path,"https://api.upstox.com");
  url.search=new URLSearchParams(params);
  const result=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:AbortSignal.timeout(8000)});
  if(!result.ok) throw Object.assign(new Error("Upstox request failed"),{status:result.status});
  const body=await result.json();
  if(body.status!=="success") throw new Error("Unexpected Upstox response");
  return body.data;
}
module.exports=async function market(request,response){
  response.setHeader("Cache-Control","private, no-store");
  if(request.method!=="GET")return response.status(405).json({message:"Method not allowed."});
  const token=process.env.UPSTOX_ACCESS_TOKEN;
  if(!token || process.env.MARKET_PRIVATE_ACCESS!=="confirmed")return response.status(503).json({message:"Upstox feed is not configured."});
  const query=new URL(request.url,"http://localhost").searchParams;
  try {
    if(query.get("action")==="candles"){
      const chart=await loadCandles(query,token,upstox);
      if(!chart)return response.status(400).json({message:"Choose a supported chart symbol and interval."});
      return response.status(200).json({...chart,analysis:study(closedCandles(chart.candles,query.get("period")))});
    }
    const underlying=query.get("underlying")||keys["NSE:NIFTY"];
    if(!/^(NSE|BSE)_(EQ|INDEX)\|[\p{L}\p{N} ._&-]{1,75}$/u.test(underlying))return response.status(400).json({message:"Select an NSE or BSE underlying."});
    if(query.get("action")==="expiries"){
      const items=await upstox("/v2/option/contract",{instrument_key:underlying},token);
      const expiries=[...new Set(items.map(row=>row.expiry).filter(date=>typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)))].sort();
      return response.status(200).json({expiries});
    }
    if(query.has("expiry")){
      const expiry=query.get("expiry");
      if(!/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return response.status(400).json({message:"Select a contract expiry date."});
      const items=await upstox("/v2/option/chain",{instrument_key:underlying,expiry_date:expiry},token);
      const chain=items.flatMap(row=>typeof row.strike_price==="number"?[{
        strike:row.strike_price,
        call:row.call_options?.market_data?.ltp??null,
        callKey:row.call_options?.instrument_key??null,
        put:row.put_options?.market_data?.ltp??null,
        putKey:row.put_options?.instrument_key??null,
        callOi:row.call_options?.market_data?.oi??null,
        putOi:row.put_options?.market_data?.oi??null
      }]:[]);
      const totals=chain.reduce((sum,row)=>{
        if(Number.isFinite(row.callOi)&&row.callOi>=0){sum.calls+=row.callOi;sum.callRows++;}
        if(Number.isFinite(row.putOi)&&row.putOi>=0){sum.puts+=row.putOi;sum.putRows++;}
        return sum;
      },{calls:0,puts:0,callRows:0,putRows:0});
      const pcr=totals.calls>0&&totals.putRows>0?totals.puts/totals.calls:null;
      return response.status(200).json({chain,pcr,pcrSource:"Total put OI / total call OI for this expiry",
        pcrPartial:totals.callRows!==chain.length||totals.putRows!==chain.length,receivedAt:new Date().toISOString()});
    }
    const instruments={...keys};
    const requested=query.get("keys");
    if(requested){
      const unique=[...new Set(requested.split(","))];
      if(unique.length>25 || unique.some(key=>key.length>110 || !exchanges.has(key.split("_")[0])))return response.status(400).json({message:"Invalid quote selection."});
      const files=new Map(await Promise.all([...new Set(unique.map(key=>key.split("_")[0]))].map(async exchange=>[exchange,new Set((await load(exchange)).map(row=>row.instrument_key))])));
      for(const key of Object.keys(instruments))delete instruments[key];
      for(const key of unique)if(files.get(key.split("_")[0])?.has(key))instruments[key]=key;
      if(!Object.keys(instruments).length)return response.status(200).json({quotes:[],receivedAt:new Date().toISOString()});
    }
    const quoteSet=selection=>upstox("/v3/market-quote/quotes",{instrument_key:Object.values(selection).join(",")},token);
    const metalsRequest=requested?Promise.resolve({}):marketMetals().then(async selection=>{
      const bounded={...selection};
      if(!Object.keys(bounded).length)return {};
      const data=await quoteSet(bounded);
      Object.assign(instruments,bounded);
      return data;
    }).catch(()=>({}));
    const [data,metals]=await Promise.all([quoteSet(instruments),metalsRequest]);
    const byInstrument=new Map([...Object.values(data),...Object.values(metals)].map(q=>[q.instrument_token,q]));
    const quotes=Object.entries(instruments).flatMap(([symbol,key])=>{
      const q=byInstrument.get(key);
      if(!q || !Number.isFinite(q.last_price) || q.last_price<=0)return [];
      const change=Number.isFinite(q.net_change) && q.prev_close_price>0 ? 100*q.net_change/q.prev_close_price : null;
      const timestamp=Number(q.last_trade_time);
      return [{symbol,key,price:q.last_price,change,tradeTime:Number.isFinite(timestamp)&&timestamp>=Date.UTC(2000,0,1)?timestamp:null,contract:q.symbol??null}];
    });
    return response.status(200).json({quotes,receivedAt:new Date().toISOString()});
  }catch(error){
    const message=error.status===401||error.status===403?"Upstox rejected access. Check the server token and market permissions.":
      error.status===429?"Upstox rate limit reached. Try again shortly.":
      error.status===400 && query.has("expiry")?"Upstox could not load that expiry. Check the contract date.":
      "Market data could not be refreshed.";
    return response.status(502).json({message});
  }
};
