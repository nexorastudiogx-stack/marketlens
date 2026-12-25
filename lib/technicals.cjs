"use strict";
function ema(values,window){
  if(values.length<window)return null;
  let value=values.slice(0,window).reduce((a,b)=>a+b,0)/window;
  const alpha=2/(window+1);
  for(const price of values.slice(window))value+=alpha*(price-value);
  return value;
}
function rsi(values){
  if(values.length<15)return null;
  let gain=0,loss=0;
  for(let index=1;index<values.length;index++){
    const delta=values[index]-values[index-1];
    if(index<=14){gain+=Math.max(delta,0)/14;loss+=Math.max(-delta,0)/14;}
    else{gain=(gain*13+Math.max(delta,0))/14;loss=(loss*13+Math.max(-delta,0))/14;}
  }
  return loss===0?(gain===0?50:100):100-100/(1+gain/loss);
}
function tradePlan(signal,last,support,resistance){
  if(signal==="Wait")return null;
  const long=signal==="Buy setup";
  const entry=last.close;
  const stop=long?Math.min(last.low,resistance):Math.max(last.high,support);
  const target=Number((entry+2*(entry-stop)).toFixed(2));
  if(!Number.isFinite(target)||Math.min(entry,stop,target)<=0||target===entry)return null;
  return {entry,stop,target};
}
function study(candles){
  if(!Array.isArray(candles)||candles.length<6)return null;
  const closes=candles.map(bar=>bar.close), last=candles.at(-1), prior=candles.at(-2);
  const shortWindow=Math.min(20,Math.max(3,Math.floor(closes.length/3)));
  const longWindow=Math.min(50,Math.max(shortWindow+1,Math.floor(closes.length*2/3)));
  const fast=ema(closes,shortWindow), slow=ema(closes,longWindow), momentum=rsi(closes);
  const bias=last.close>fast&&fast>slow?"Bullish":last.close<fast&&fast<slow?"Bearish":"Neutral";
  const range=candles.slice(-21,-1);
  const resistance=Math.max(...range.map(bar=>bar.high)),support=Math.min(...range.map(bar=>bar.low));
  const upEngulf=prior.close<prior.open&&last.close>last.open&&last.open<=prior.close&&last.close>=prior.open;
  const downEngulf=prior.close>prior.open&&last.close<last.open&&last.open>=prior.close&&last.close<=prior.open;
  const patterns=[];
  if(last.close>resistance)patterns.push("Close above prior range");
  if(last.close<support)patterns.push("Close below prior range");
  if(upEngulf)patterns.push("Bullish engulfing");
  if(downEngulf)patterns.push("Bearish engulfing");
  const breakout=bias==="Bullish"&&last.close>resistance?"Buy setup":bias==="Bearish"&&last.close<support?"Sell setup":"Wait";
  const plan=tradePlan(breakout,last,support,resistance);
  const signal=plan?breakout:"Wait";
  const swing=candles.slice(-40);let hi=0,lo=0;
  for(let i=1;i<swing.length;i++){if(swing[i].high>swing[hi].high)hi=i;if(swing[i].low<swing[lo].low)lo=i;}
  const high=swing[hi].high,low=swing[lo].low;
  const direction=hi>lo?"Up swing":hi<lo?"Down swing":"Ambiguous swing";
  const fib=hi!==lo&&high>low?[.236,.382,.5,.618,.786].map(ratio=>({ratio,price:hi>lo?high-(high-low)*ratio:low+(high-low)*ratio})):[];
  return {asOf:last.time,bars:candles.length,rangeBars:range.length,fast,slow,shortWindow,longWindow,momentum,bias,signal,plan,patterns,support,resistance,
    swing:{direction,high,low,highAt:swing[hi].time,lowAt:swing[lo].time},fib};
}
module.exports={study};
