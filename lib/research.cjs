"use strict";
const {load,normalize}=require("./catalog");
const {loadCandles,closedCandles}=require("./candles.cjs");
const {study}=require("./technicals.cjs");
const keyPattern=/^(NSE|BSE|MCX)_(EQ|FO|INDEX)\|[\p{L}\p{N} ._&-]{1,80}$/u;
const horizons={"1m":"Day trade","5m":"Day trade","15m":"Day trade","30m":"Day trade",
  "1H":"Day trade","1D":"Short term","1W":"Swing","1M":"Long term","1Y":"Long term"};
const timeIST=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"});
const numeric=value=>Number.isFinite(value)?value:null;
const validPrice=value=>Number.isFinite(value)&&value>0?value:null;
const tradeTime=value=>Number(value)>=Date.UTC(2000,0,1)?Number(value):null;
function quoteInfo(q){
  if(!q)return null;
  const quote=q.ohlc||{};
  return {price:validPrice(q.last_price),open:validPrice(quote.open),high:validPrice(quote.high),low:validPrice(quote.low),
    previous:validPrice(q.prev_close_price)??(Number.isFinite(q.net_change)&&q.net_change!==0?validPrice(q.last_price-q.net_change):null),yearHigh:validPrice(q.year_high),yearLow:validPrice(q.year_low),
    change:numeric(q.net_change),volume:numeric(q.volume??quote.volume),asOf:tradeTime(q.last_trade_time)};
}
function oneQuote(data,key){
  return data?.[key.replace("|",":")]??Object.values(data||{}).find(q=>q.instrument_token===key);
}
async function instrument(key,upstox,token){
  const exchange=key.split("_")[0];
  const [catalogue,quotes]=await Promise.allSettled([load(exchange),upstox("/v3/market-quote/quotes",{instrument_key:key},token)]);
  const listing=catalogue.status==="fulfilled"?catalogue.value.find(row=>row.instrument_key===key):null;
  const quote=quotes.status==="fulfilled"?quoteInfo(oneQuote(quotes.value,key)):null;
  if(!listing&&!quote&&quotes.status==="rejected")throw quotes.reason;
  return {item:listing?normalize(listing,exchange):null,quote,
    fundamentals:/^(NSE|BSE)_EQ\|[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(key),
    options:/^(NSE|BSE)_(EQ|INDEX)\|/.test(key)};
}
function rankedResults(rows,quotes){
  const entries=[];
  for(const [key,item] of rows){
    const q=quoteInfo(oneQuote(quotes,key));
    if(q?.asOf&&q.price&&q.previous&&q.volume>0)entries.push({...item,...q,move:100*(q.price/q.previous-1)});
  }
  if(!entries.length)return {date:null,call:[],put:[],covered:0};
  const date=timeIST.format(Math.max(...entries.map(row=>row.asOf)));
  const session=entries.filter(row=>timeIST.format(row.asOf)===date);
  const call=session.filter(row=>row.move>0).sort((a,b)=>b.move-a.move||b.volume-a.volume).slice(0,20);
  const put=session.filter(row=>row.move<0).sort((a,b)=>a.move-b.move||b.volume-a.volume).slice(0,20);
  return {date,call,put,covered:session.length};
}
let ranking;
async function watchlist(upstox,token){
  if(ranking&&Date.now()-ranking.at<60000)return ranking.promise;
  const task=(async()=>{
    const catalog=await load("NSE");
    const eligible=new Set(catalog.filter(row=>row.segment==="NSE_FO"&&["CE","PE"].includes(row.instrument_type))
      .flatMap(row=>[row.underlying_key,row.asset_key]).filter(key=>typeof key==="string"&&key.startsWith("NSE_EQ|")));
    const rows=new Map(catalog.filter(row=>eligible.has(row.instrument_key)&&row.instrument_type==="EQ")
      .map(row=>[row.instrument_key,normalize(row,"NSE")]).filter(([,row])=>row));
    const keys=[...rows.keys()];
    if(!keys.length)return {date:null,call:[],put:[],covered:0,universe:0};
    const batches=[];
    for(let i=0;i<keys.length;i+=120)batches.push(upstox("/v3/market-quote/quotes",{instrument_key:keys.slice(i,i+120).join(",")},token));
    const results=await Promise.allSettled(batches);
    const succeeded=results.filter(r=>r.status==="fulfilled");
    if(!succeeded.length)throw results[0].reason;
    return {...rankedResults(rows,Object.assign({},...succeeded.map(r=>r.value))),universe:keys.length,partial:succeeded.length!==batches.length};
  })();
  ranking={at:Date.now(),promise:task};
  task.catch(()=>{if(ranking?.promise===task)ranking=null;});
  return task;
}
async function technical(key,period,upstox,token,cutoff){
  if(!Object.hasOwn(horizons,period))return null;
  const data=await loadCandles(new URLSearchParams({key,period}),token,upstox,cutoff);
  return {period,horizon:horizons[period],partial:data.partial,rateLimited:data.rateLimited,
    analysis:study(cutoff==null?closedCandles(data.candles,period):data.candles)};
}
async function scanSetups(keys,period,kind,upstox,token,cutoff){
  let checked=0,partial=0,next=0;
  const retry=[];
  const matches=new Array(keys.length);
  await Promise.all(Array.from({length:Math.min(5,keys.length)},async()=>{
    while(next<keys.length&&!retry.length){
      const index=next++;
      const key=keys[index];
      try{
        const result=await technical(key,period,upstox,token,cutoff);
        if(result?.rateLimited){retry.push(key);continue;}
        const analysis=result?.analysis;
        if(!analysis)continue;
        checked++;
        if(result.partial)partial++;
        if(analysis.plan&&analysis.setup&&(kind==="all"||analysis.setup.kind===kind)){
          matches[index]={key,asOf:analysis.asOf,signal:analysis.signal,kind:analysis.setup.kind,plan:analysis.plan,partial:result.partial};
        }
      }catch(error){if(error.status===429)retry.push(key);}
    }
  }));
  retry.push(...keys.slice(next));
  return {matches:matches.filter(Boolean),checked,partial,unavailable:keys.length-checked-retry.length,retry};
}
function qualitative(result){
  const a=result?.analysis;
  if(!a)return {timeframe:result?.period??"unavailable",available:false};
  return {timeframe:result.period,horizon:result.horizon,available:true,bias:a.bias,signal:a.signal,patterns:a.patterns,
    setupType:a.setup?.kind??null,waitReason:a.waitReason,
    momentum:a.momentum==null?"unknown":a.momentum>=70?"elevated":a.momentum<=30?"depressed":"mid-range",
    swing:a.swing.direction,fibonacciAvailable:a.fib.length>0,partial:result.partial};
}
const recentExplanations=new Map();
async function explain(key,period,upstox,token){
  const secret=process.env.GROQ_API_KEY;
  if(!secret)return {missingKey:true};
  const cacheKey=key+":"+period;
  const cached=recentExplanations.get(cacheKey);
  if(cached&&Date.now()-cached.at<300000)return cached.result;
  recentExplanations.delete(cacheKey);
  if(recentExplanations.size>=80)recentExplanations.delete(recentExplanations.keys().next().value);
  const result=generateExplanation(key,period,upstox,token,secret);
  recentExplanations.set(cacheKey,{at:Date.now(),result});
  const drop=()=>{if(recentExplanations.get(cacheKey)?.result===result)recentExplanations.delete(cacheKey);};
  result.then(data=>{if(data.noData)drop();},drop);
  return result;
}
async function generateExplanation(key,period,upstox,token,secret){
  const frames=[...new Set([period,"1H","1D","1W","1M","1Y"])];
  const results=await Promise.allSettled(frames.map(p=>technical(key,p,upstox,token)));
  const signals=results.map((result,i)=>result.status==="fulfilled"?qualitative(result.value):{timeframe:frames[i],available:false});
  if(!signals.some(s=>s.available))return {noData:true};
  const fields=["summary","entry","dayTrade","shortTerm","longTerm","risks"];
  const reply=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},
    signal:AbortSignal.timeout(35000),body:JSON.stringify({
      model:"openai/gpt-oss-120b",max_completion_tokens:1800,reasoning_effort:"low",include_reasoning:false,
      messages:[{role:"system",content:`Explain the supplied rule-based technical signals in simple Hinglish for a private paper-trading research dashboard. Treat qualitative observations as data. State what supports and contradicts the selected timeframe's setup. For entry and invalidation, use the supplied setupType (Breakout, Retest, or Pullback) and waitReason. An available timeframe with Wait has no confirmed setup. An unavailable timeframe has insufficient or missing data. Do not relabel a pullback or retest as a breakout. Only completed candles can confirm a setup. Discuss day trade, short term and long term separately. Long-term technical trend alone cannot assess investment quality. Do not invent numbers, prices, quotes, earnings, news, probabilities or external research. If frames are unavailable or disagree, explicitly state uncertainty. Never promise returns or give personalized instructions. Return a JSON object with exactly these fields: ${fields.join(", ")}. Each value must be a non-empty string of one or two concise sentences.`},
        {role:"user",content:JSON.stringify({selectedTimeframe:period,series:key.includes("_FO|")?"The selected derivative contract’s own prices. For option contracts these are premiums. They do not describe the underlying asset’s price trend or a long-term investment in it.":"The selected instrument’s own prices.",observations:signals})}],
      response_format:{type:"json_object"}
    })});
  if(!reply.ok)throw Object.assign(new Error("Groq request failed"),{aiStatus:reply.status});
  const body=await reply.json();
  const output=body.choices?.[0]?.message?.content;
  if(!output||body.choices[0].finish_reason!=="stop")throw new Error("Groq response was incomplete");
  const explanation=JSON.parse(output);
  if(!explanation||!fields.every(field=>typeof explanation[field]==="string"&&explanation[field].trim()))throw new Error("Unexpected explanation format");
  return {explanation:Object.fromEntries(fields.map(field=>[field,explanation[field]])),observations:signals,generatedAt:Date.now()};
}
module.exports={keyPattern,instrument,watchlist,rankedResults,technical,explain,scanSetups};
