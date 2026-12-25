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
function tradePlan(direction,entry,stop){
  if(direction*(entry-stop)<=0)return null;
  const target=Number((entry+2*(entry-stop)).toFixed(2));
  if(!Number.isFinite(target)||Math.min(entry,stop,target)<=0||target===entry)return null;
  return {entry,stop,target};
}
function priorRange(candles,end){
  const range=candles.slice(Math.max(0,end-20),end);
  return {support:Math.min(...range.map(bar=>bar.low)),
    resistance:Math.max(...range.map(bar=>bar.high)),rangeBars:range.length};
}
function retest(candles,direction,last){
  const end=candles.length-1;
  const long=direction===1;
  for(let index=end-1;index>=Math.max(5,end-5);index--){
    const {support,resistance}=priorRange(candles,index);
    const level=long?resistance:support;
    const breakout=candles[index];
    if(direction*(breakout.close-level)<=0)continue;
    if(candles.slice(index+1,end).some(bar=>direction*(bar.close-level)<0))continue;
    const extreme=long?last.low:last.high;
    if(direction*(extreme-level)<=0&&direction*(last.close-level)>0&&direction*(last.close-last.open)>0){
      return {kind:"Retest",level,stop:extreme};
    }
  }
  return null;
}
function pullback(candles,direction,shortWindow){
  const [before,prior,last]=candles.slice(-3);
  const priorFast=ema(candles.slice(0,-1).map(bar=>bar.close),shortWindow);
  const long=direction===1;
  const touched=long?prior.low<=priorFast:prior.high>=priorFast;
  const pulledBack=direction*(prior.close-before.close)<0&&direction*(before.close-priorFast)>0;
  const trigger=long?prior.high:prior.low;
  if(touched&&pulledBack&&direction*(last.close-trigger)>0){
    return {kind:"Pullback",level:trigger,stop:long?Math.min(prior.low,last.low):Math.max(prior.high,last.high)};
  }
  return null;
}
function study(candles){
  if(!Array.isArray(candles)||candles.length<6)return null;
  const closes=candles.map(bar=>bar.close), last=candles.at(-1), prior=candles.at(-2);
  const shortWindow=Math.min(20,Math.max(3,Math.floor(closes.length/3)));
  const longWindow=Math.min(50,Math.max(shortWindow+1,Math.floor(closes.length*2/3)));
  const fast=ema(closes,shortWindow), slow=ema(closes,longWindow), momentum=rsi(closes);
  const bias=last.close>fast&&fast>slow?"Bullish":last.close<fast&&fast<slow?"Bearish":"Neutral";
  const {support,resistance,rangeBars}=priorRange(candles,candles.length-1);
  const upEngulf=prior.close<prior.open&&last.close>last.open&&last.open<=prior.close&&last.close>=prior.open;
  const downEngulf=prior.close>prior.open&&last.close<last.open&&last.open>=prior.close&&last.close<=prior.open;
  const patterns=[];
  if(last.close>resistance)patterns.push("Close above prior range");
  if(last.close<support)patterns.push("Close below prior range");
  if(upEngulf)patterns.push("Bullish engulfing");
  if(downEngulf)patterns.push("Bearish engulfing");
  const direction=bias==="Bullish"?1:bias==="Bearish"?-1:0;
  const level=direction===1?resistance:support;
  const breakout=direction&&direction*(last.close-level)>0?
    {kind:"Breakout",level,stop:direction===1?Math.min(last.low,level):Math.max(last.high,level)}:null;
  const candidate=direction?(breakout||retest(candles,direction,last)||pullback(candles,direction,shortWindow)):null;
  const plan=candidate?tradePlan(direction,last.close,candidate.stop):null;
  const signal=plan?(direction===1?"Buy setup":"Sell setup"):"Wait";
  const setup=plan?{kind:candidate.kind,level:candidate.level}:null;
  const waitReason=signal!=="Wait"?null:candidate?"invalid-levels":direction===0?"trend-not-aligned":
    direction===1?"above-resistance-required":"below-support-required";
  const swing=candles.slice(-40);let hi=0,lo=0;
  for(let i=1;i<swing.length;i++){if(swing[i].high>swing[hi].high)hi=i;if(swing[i].low<swing[lo].low)lo=i;}
  const high=swing[hi].high,low=swing[lo].low;
  const swingDirection=hi>lo?"Up swing":hi<lo?"Down swing":"Ambiguous swing";
  const fib=hi!==lo&&high>low?[.236,.382,.5,.618,.786].map(ratio=>({ratio,price:hi>lo?high-(high-low)*ratio:low+(high-low)*ratio})):[];
  return {asOf:last.time,lastClose:last.close,bars:candles.length,rangeBars,fast,slow,shortWindow,longWindow,momentum,bias,
    signal,plan,setup,waitReason,patterns,support,resistance,
    swing:{direction:swingDirection,high,low,highAt:swing[hi].time,lowAt:swing[lo].time},fib};
}
module.exports={study};
