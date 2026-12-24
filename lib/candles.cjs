"use strict";
const intervals={"1H":["hours",35],"1D":["days",180],"1W":["weeks",730],"1M":["months",1826],"1Y":["months",4383]};
const day=86400000;
function istDate(time){return new Date(time+330*60000).toISOString().slice(0,10);}
function parse(rows,intraday){
  return (rows||[]).flatMap(([stamp,open,high,low,close])=>{
    const date=Date.parse(stamp);
    if(!Number.isFinite(date)||![open,high,low,close].every(Number.isFinite)||low>Math.min(open,close)||high<Math.max(open,close))return [];
    return [{time:intraday?Math.floor(date/1000):istDate(date),open,high,low,close}];
  });
}
function yearly(candles){
  const groups=new Map();
  for(const candle of candles){
    const year=candle.time.slice(0,4);
    const current=groups.get(year);
    if(!current)groups.set(year,{...candle,time:year+"-01-01"});
    else {current.high=Math.max(current.high,candle.high);current.low=Math.min(current.low,candle.low);current.close=candle.close;}
  }
  return [...groups.values()];
}
async function loadCandles(query,token,upstox){
  const key=query.get("key"), period=query.get("period");
  if(!key||!/^(NSE|BSE|MCX)_(EQ|FO|INDEX)\|[\p{L}\p{N} ._&-]{1,80}$/u.test(key)||!Object.hasOwn(intervals,period))return null;
  const [unit,days]=intervals[period];
  const now=Date.now(), prefix="/v3/historical-candle/", instrument=encodeURIComponent(key);
  const requests=[upstox(prefix+instrument+"/"+unit+"/1/"+istDate(now)+"/"+istDate(now-days*day),{},token)];
  if(unit==="hours"||unit==="days")requests.push(upstox(prefix+"intraday/"+instrument+"/"+unit+"/1",{},token));
  const results=await Promise.allSettled(requests);
  if(results.every(result=>result.status==="rejected"))throw results[0].reason;
  const entries=results.flatMap(result=>result.status==="fulfilled"?parse(result.value?.candles,unit==="hours"):[]);
  const unique=new Map(entries.map(candle=>[candle.time,candle]));
  const sorted=[...unique.values()].sort((a,b)=>a.time>b.time?1:a.time<b.time?-1:0);
  return {candles:(period==="1Y"?yearly(sorted):sorted).slice(-350),partial:results.some(result=>result.status==="rejected"),source:"Upstox"};
}
module.exports={loadCandles};
