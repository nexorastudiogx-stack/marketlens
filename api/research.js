"use strict";
const {keyPattern,instrument,watchlist,technical,explain,scanSetups}=require("../lib/research.cjs");
const {validPeriod}=require("../lib/candles.cjs");
let nextLocalScan=0;
async function reserveScan(cost){
  // Reserve at most 1,500 candle calls per 30 minutes, leaving space for chart requests.
  const now=Date.now(), nextAt=now+cost*1200;
  if(process.env.VERCEL_ENV==="production"&&process.env.BLOB_STORE_ID){
    const {writePrivate}=await import("../lib/paper-ledger.mjs");
    const reservation={nextAt,reservedAt:now};
    const stored=await writePrivate("market-scanner/api-budget.json",null,current=>
      current?.nextAt>now?current:reservation);
    return stored===reservation?0:stored.nextAt;
  }
  if(nextLocalScan>now)return nextLocalScan;
  nextLocalScan=nextAt;
  return 0;
}
async function provider(path,params,token){
  const url=new URL(path,"https://api.upstox.com");
  url.search=new URLSearchParams(params);
  const result=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:AbortSignal.timeout(8000)});
  if(!result.ok)throw Object.assign(new Error("Market data request failed"),{status:result.status});
  const body=await result.json();
  if(body.status!=="success")throw new Error("Unexpected market data response");
  return body.data;
}
module.exports=async function research(request,response){
  response.setHeader("Cache-Control","private, no-store");
  const query=new URL(request.url,"http://localhost").searchParams;
  const action=query.get("action"),key=query.get("key"),period=query.get("period")||"1D";
  if(request.method!==(action==="ai"?"POST":"GET"))return response.status(405).json({message:"Method not allowed."});
  if(action==="ai"){
    const origin=request.headers?.origin;
    let same=false;
    try{same=new URL(origin).host===request.headers.host;}catch{}
    if(!same)return response.status(403).json({message:"Request AI analysis from your private Market Lens page."});
  }
  const token=process.env.UPSTOX_ACCESS_TOKEN;
  if(!token||process.env.MARKET_PRIVATE_ACCESS!=="confirmed")return response.status(503).json({message:"Private Upstox feed is not configured."});
  if(!["watchlist","setups"].includes(action)&&(!key||!keyPattern.test(key)))return response.status(400).json({message:"Select a valid instrument."});
  try{
    if(action==="watchlist")return response.status(200).json(await watchlist(provider,token));
    if(action==="setups"){
      const keys=[...new Set(query.getAll("key"))];
      const kind=query.get("kind")||"all";
      const cutoff=Number(query.get("cutoff"));
      if(!validPeriod(period)||!["all","Breakout","Pullback","Retest"].includes(kind)){
        return response.status(400).json({message:"Select a valid setup and timeframe."});
      }
      if(!keys.length||keys.length>25||keys.some(value=>!keyPattern.test(value))){
        return response.status(400).json({message:"Select up to 25 listed instruments for this scan."});
      }
      if(!Number.isSafeInteger(cutoff)||cutoff<Date.UTC(2022,0,1)||cutoff>Date.now()+60000){
        return response.status(400).json({message:"Start a new market scan to set its candle cutoff."});
      }
      const callsPerInstrument=["1W","1M","1Y"].includes(period)?1:2;
      const cost=keys.length*callsPerInstrument;
      const retryAt=await reserveScan(cost);
      if(retryAt)return response.status(200).json({retryAt});
      return response.status(200).json({...await scanSetups(keys,period,kind,provider,token,cutoff),
        nextAt:Date.now()+cost*1200});
    }
    if(action==="overview")return response.status(200).json(await instrument(key,provider,token));
    if(action==="technical"){
      const data=await technical(key,period,provider,token);
      return data?response.status(200).json(data):response.status(400).json({message:"Select a valid timeframe."});
    }
    if(action==="fundamentals"){
      if(!/^(NSE|BSE)_EQ\|[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(key))return response.status(200).json({ratios:[],unavailable:"Company ratios apply to stocks. This instrument has no company financial statements."});
      const ratios=await provider("/v2/fundamentals/"+key.split("|")[1]+"/key-ratios",{},token);
      return response.status(200).json({ratios:Array.isArray(ratios)?ratios:[]});
    }
    if(action==="news"){
      const data=await provider("/v2/news",{category:"instrument_keys",instrument_keys:key,page_size:"12"},token);
      const entries=Array.isArray(data)?data.flatMap(item=>item[key]||[]):data?.[key]||[];
      const articles=entries.flatMap(article=>{
        let link;
        try{link=new URL(article.article_link);}catch{return [];}
        if(link.protocol!=="https:"||typeof article.heading!=="string")return [];
        return [{heading:article.heading,link:link.href,published:Number(article.published_time)||null}];
      });
      return response.status(200).json({articles});
    }
    if(action==="ai"){
      if(!validPeriod(period))return response.status(400).json({message:"Select a valid timeframe."});
      const data=await explain(key,period,provider,token);
      if(data.missingKey)return response.status(503).json({message:"Automatic explanations are unavailable until the analysis service is configured."});
      if(data.noData)return response.status(422).json({message:"There are not enough candles for an AI explanation."});
      return response.status(200).json(data);
    }
    return response.status(400).json({message:"Choose an analysis section."});
  }catch(error){
    if(error.aiStatus===429)return response.status(429).json({message:"The explanation request limit was reached. Try again later. The trade setup above is still available."});
    const message=error.aiStatus===401||error.aiStatus===403?"The analysis service could not authenticate. The trade setup above is still available.":
      action==="ai"?"AI analysis is unavailable right now. The rule-based analysis is still available.":
      error.status===401||error.status===403?"Upstox did not authorize this data request.":
      "Upstox did not return data for this view. Try again or select another instrument.";
    return response.status(502).json({message});
  }
};
