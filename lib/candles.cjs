"use strict";
const intervals={"1m":["minutes",7,1],"5m":["minutes",7,5],"15m":["minutes",28,15],"30m":["minutes",28,30],
  "1H":["hours",35],"1D":["days",180],"1W":["weeks",730],"1M":["months",1826],"1Y":["months",4383]};
const validPeriod=period=>Object.hasOwn(intervals,period);
const day=86400000;
function istDate(time){return new Date(time+330*60000).toISOString().slice(0,10);}
function closedCandles(candles,period,now=Date.now()){
  const last=candles.at(-1);
  if(!last)return candles;
  const today=istDate(now);
  const utcDay=new Date(today+"T00:00:00Z").getUTCDay();
  const weekStart=istDate(now-((utcDay+6)%7)*day);
  const complete=typeof last.time==="number"?now>=last.time*1000+(period==="1H"?60:Number.parseInt(period,10))*60000:
    period==="1D"?last.time<today:period==="1W"?last.time<weekStart:
    period==="1M"?last.time.slice(0,7)<today.slice(0,7):last.time.slice(0,4)<today.slice(0,4);
  return complete?candles:candles.slice(0,-1);
}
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
  if(!key||!/^(NSE|BSE|MCX)_(EQ|FO|INDEX)\|[\p{L}\p{N} ._&-]{1,80}$/u.test(key)||!validPeriod(period))return null;
  const [unit,days,interval=1]=intervals[period];
  const intraday=unit==="minutes"||unit==="hours";
  const now=Date.now(), prefix="/v3/historical-candle/", instrument=encodeURIComponent(key);
  const timeframe=`/${unit}/${interval}`;
  const requests=[upstox(prefix+instrument+timeframe+"/"+istDate(now)+"/"+istDate(now-days*day),{},token)];
  if(intraday||unit==="days")requests.push(upstox(prefix+"intraday/"+instrument+timeframe,{},token));
  const results=await Promise.allSettled(requests);
  if(results.every(result=>result.status==="rejected"))throw results[0].reason;
  const entries=results.flatMap(result=>result.status==="fulfilled"?parse(result.value?.candles,intraday):[]);
  const unique=new Map(entries.map(candle=>[candle.time,candle]));
  const sorted=[...unique.values()].sort((a,b)=>a.time>b.time?1:a.time<b.time?-1:0);
  return {candles:(period==="1Y"?yearly(sorted):sorted).slice(-350),partial:results.some(result=>result.status==="rejected"),source:"Upstox"};
}
module.exports={loadCandles,validPeriod,closedCandles};
