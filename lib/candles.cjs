"use strict";
const intervals={"1m":["minutes",7,1],"5m":["minutes",7,5],"15m":["minutes",28,15],"30m":["minutes",28,30],
  "1H":["hours",35],"1D":["days",180],"1W":["weeks",730],"1M":["months",1826],"1Y":["months",4383]};
const validPeriod=period=>Object.hasOwn(intervals,period);
const day=86400000;
function istDate(time){return new Date(time+330*60000).toISOString().slice(0,10);}
function closedCandles(candles,period,now=Date.now()){
  const today=istDate(now);
  const utcDay=new Date(today+"T00:00:00Z").getUTCDay();
  const weekStart=istDate(now-((utcDay+6)%7)*day);
  const minutes=period==="1H"?60:Number.parseInt(period,10);
  return candles.filter(({time})=>typeof time==="number"?now>=time*1000+minutes*60000:
    period==="1D"?time<today:period==="1W"?time<weekStart:
    period==="1M"?time.slice(0,7)<today.slice(0,7):time.slice(0,4)<today.slice(0,4));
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
async function loadCandles(query,token,upstox,cutoff){
  const key=query.get("key"), period=query.get("period");
  if(!key||!/^(NSE|BSE|MCX)_(EQ|FO|INDEX)\|[\p{L}\p{N} ._&-]{1,80}$/u.test(key)||!validPeriod(period))return null;
  const [unit,days,interval=1]=intervals[period];
  const intraday=unit==="minutes"||unit==="hours";
  const now=Date.now(), snapshot=cutoff??now, prefix="/v3/historical-candle/", instrument=encodeURIComponent(key);
  const timeframe=`/${unit}/${interval}`;
  const requests=[upstox(prefix+instrument+timeframe+"/"+istDate(snapshot)+"/"+istDate(snapshot-days*day),{},token)];
  if((intraday||unit==="days")&&istDate(snapshot)===istDate(now))requests.push(upstox(prefix+"intraday/"+instrument+timeframe,{},token));
  const results=await Promise.allSettled(requests);
  if(results.every(result=>result.status==="rejected")){
    throw (results.find(result=>result.reason?.status===429)||results[0]).reason;
  }
  const entries=results.flatMap(result=>result.status==="fulfilled"?parse(result.value?.candles,intraday):[]);
  const unique=new Map(entries.map(candle=>[candle.time,candle]));
  const sorted=[...unique.values()].sort((a,b)=>a.time>b.time?1:a.time<b.time?-1:0);
  const candles=period==="1Y"?yearly(sorted):sorted;
  return {candles:(cutoff==null?candles:closedCandles(candles,period,cutoff)).slice(-350),
    partial:results.some(result=>result.status==="rejected"),rateLimited:results.some(result=>result.status==="rejected"&&result.reason?.status===429),source:"Upstox"};
}
module.exports={loadCandles,validPeriod,closedCandles};
