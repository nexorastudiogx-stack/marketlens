"use strict";
const $=id=>document.getElementById(id);
const qs=new URLSearchParams(location.search);
const key=qs.get("key")||"NSE_INDEX|Nifty 50";
const valid=/^(NSE|BSE|MCX)_(EQ|FO|INDEX)\|[\p{L}\p{N} ._&-]{1,80}$/u.test(key);
const exchange=key.split("_")[0];
const timeframes={"1m":"1","5m":"5","15m":"15","30m":"30","1H":"60","1D":"D","1W":"W","1M":"M","1Y":"12M"};
const horizon={"1m":"Day trade","5m":"Day trade","15m":"Day trade","30m":"Day trade",
  "1H":"Day trade","1D":"Short-term","1W":"Swing","1M":"Long-term","1Y":"Multi-year"};
const value=new Intl.NumberFormat("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
const clock=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"});
const num=x=>Number.isFinite(x)?value.format(x):"—";
const date=x=>typeof x==="string"?x:Number.isFinite(x)?clock.format(x):"—";
let name=(qs.get("name")||key.split("|")[1]||"Instrument").slice(0,100);
const side=qs.get("side");
let isOption=/^(NSE|BSE)_FO\|/.test(key)&&/^(CE|PE)$/.test(side);
let lotSize=null;
let symbol=(qs.get("symbol")||"").slice(0,120),period="1D",section="analysis",fib=[],quotes=null,pcr=null,optionsReady=false,chainRequest=0,analysisTimer;
const loaded=new Set();
const explanations=new Map();
const optionTable=window.marketOptionChain.mount($("detailOptionChain"));
optionTable.render(null);
const paperTrades=window.marketPaperTrades.mount(request);
let tradeLevels=[];
function el(tag,text,cls){const elem=document.createElement(tag);if(text!==undefined)elem.textContent=text;if(cls)elem.className=cls;return elem;}
function tableRow(values){const tr=el("tr");for(const v of values)tr.append(el("td",v));return tr;}
function facts(container,pairs){
  $(container).replaceChildren(...pairs.map(([label,text])=>{const block=el("div");block.append(el("dt",label),el("dd",text));return block;}));
}
function renderMetrics(){
  const entries=[[isOption?"Last premium":"Last price",num(quotes?.price)],["Day high",num(quotes?.high)],["Day low",num(quotes?.low)],["Previous close",num(quotes?.previous)]];
  if(!isOption)entries.push(["Options PCR",num(pcr)]);
  $("detailMetrics").replaceChildren(...entries.map(([label,v])=>{const card=el("article",undefined,"metric");card.append(el("span",label),el("strong",v));return card;}));
}
function renderIdentity(){
  $("instrumentName").textContent=name;
  $("instrumentIdentity").textContent=exchange+" · "+(isOption?"OPTION PREMIUM":/_INDEX\|/.test(key)?"INDEX":/_FO\|/.test(key)?"CONTRACT":"STOCK RESEARCH");
  $("priceChartHeading").textContent=isOption?"Option premium chart":"Price chart";
  $("candlePlot").setAttribute("aria-label",isOption?"Option premium candlestick chart":"Instrument candlestick chart");
  for(const view of ["options","fundamentals"])document.querySelector(`[data-section="${view}"]`).hidden=isOption;
  document.title=name+" · Market Lens";
  const link=$("tradingView");
  link.hidden=!symbol||isOption;
  if(!link.hidden){
    const url=new URL("https://www.tradingview.com/chart/");
    url.searchParams.set("symbol",symbol);
    url.searchParams.set("interval",timeframes[period]);link.href=url.href;
  }
  paperTrades.setContract(isOption?{key,name,lotSize,quote:quotes}:null);
}
async function request(path,params,method="GET"){
  const response=await fetch("/api/"+path+"?"+new URLSearchParams(params),{method,cache:"no-store",signal:AbortSignal.timeout(method==="POST"?58000:19000)});
  const data=await response.json();
  if(!response.ok)throw new Error(data.message||"Data could not be loaded.");
  return data;
}
function renderStudy(analysis,partial,error){
  $("studyContent").hidden=!analysis;
  $("bias").textContent=analysis?.bias||"";
  fib=analysis?.fib||[];
  renderPlan(analysis,false,error);
  $("fibNote").textContent=fib.length?analysis.swing.direction+" from "+num(analysis.swing.low)+" to "+num(analysis.swing.high)+". Uses the last 40 candles or all available candles if fewer.":"No qualifying swing to plot.";
  facts("fibResults",fib.map(level=>[(level.ratio*100).toFixed(1)+"%",num(level.price)]));
  if(!analysis){$("studyState").textContent=error||"Not enough completed candles on this timeframe.";return;}
  $("studyState").textContent=horizon[period]+" view · "+analysis.bars+" closed candles · latest "+date(typeof analysis.asOf==="number"?analysis.asOf*1000:analysis.asOf)+(partial?" · partial history":"");
  $("signal").textContent=analysis.signal;
  $("signal").className=analysis.signal==="Buy setup"?"up":analysis.signal==="Sell setup"?"down":"";
  $("signalReason").textContent=analysis.plan?setupReason(analysis):waitReason(analysis);
  facts("technicalFacts",[
    ["Chart patterns",analysis.patterns.join(" · ")||"No tracked pattern detected"],["RSI (14)",num(analysis.momentum)],
    ["EMA "+analysis.shortWindow+" / "+analysis.longWindow,num(analysis.fast)+" / "+num(analysis.slow)],
    ["Range high / low",num(analysis.resistance)+" / "+num(analysis.support)]
  ]);
}
function waitReason(analysis){
  const alternatives=" No pullback or retest confirmed on the latest completed candle.";
  switch(analysis.waitReason){
    case "invalid-levels":
      return "A pattern qualified, but its entry, stop and target did not form valid positive prices.";
    case "above-resistance-required":
      return "Bullish trend. The last close of ₹"+num(analysis.lastClose)+" did not break above ₹"+num(analysis.resistance)+"."+alternatives;
    case "below-support-required":
      return "Bearish trend. The last close of ₹"+num(analysis.lastClose)+" did not break below ₹"+num(analysis.support)+"."+alternatives;
    default:
      return "Trend is neutral. Close ₹"+num(analysis.lastClose)+", fast EMA ₹"+num(analysis.fast)+
        " and slow EMA ₹"+num(analysis.slow)+" did not align. All three setups require a directional trend.";
  }
}
function setupReason(analysis){
  const direction=analysis.signal==="Buy setup"?"above":"below";
  const level="₹"+num(analysis.setup?.level);
  switch(analysis.setup?.kind){
    case "Retest": return "Price revisited the earlier breakout at "+level+" and closed back "+direction+" it.";
    case "Pullback": return "The prior candle reached the fast moving average. The latest candle closed "+direction+" the pullback trigger at "+level+".";
    default: return "The latest candle closed "+direction+" the prior range at "+level+" with the trend aligned.";
  }
}
function renderPlan(analysis,loading=false,error){
  const plan=analysis?.plan;
  paperTrades.setSetup(plan?{plan,signal:analysis.signal,period}:null);
  tradeLevels=plan?[
    {title:"Entry",price:plan.entry,color:"#6342c1"},
    {title:"Stop loss",price:plan.stop,color:"#a93655"},
    {title:"Target",price:plan.target,color:"#247458"}
  ]:[];
  $("planSignal").textContent=loading?"Paper trade levels":!analysis?"Data unavailable":
    plan?analysis.setup.kind+" · "+analysis.signal:"Wait";
  $("planNote").textContent=loading?"Checking the "+period+" timeframe…":!analysis?
    (error||"At least six completed candles are needed for this timeframe.") :plan?
    setupReason(analysis)+(isOption?" Levels use the contract premium per unit.":"")+" Target uses 2× the entry-to-stop distance.":
    waitReason(analysis);
  $("planLevels").hidden=!analysis;
  const levels=plan?tradeLevels:[
    {title:"Last completed close",price:analysis?.lastClose},
    {title:"Bullish breakout above",price:analysis?.resistance},
    {title:"Bearish breakout below",price:analysis?.support}
  ];
  facts("planLevels",analysis?levels.map(({title,price})=>[title,"₹"+num(price)]):[]);
  applyFib();
}
function applyFib(){window.marketCandles?.setLevels([...($("plotFib").checked?fib:[]),...tradeLevels]);}
function chartPeriod(next){
  if(!Object.hasOwn(timeframes,next)||!valid)return;
  period=next;renderIdentity();
  scheduleExplanation();
  for(const btn of document.querySelectorAll("[data-period]"))btn.setAttribute("aria-pressed",String(btn.dataset.period===period));
  $("studyState").textContent="Loading "+horizon[period].toLowerCase()+" technicals…";
  $("studyContent").hidden=true;$("bias").textContent="";$("fibResults").replaceChildren();
  $("fibNote").textContent="Waiting for candles…";
  fib=[];
  renderPlan(null,true);
  window.marketCandles?.show(key,period,name);
}
window.addEventListener("market-candles",event=>{
  const data=event.detail;
  if(data.period!==period)return;
  renderStudy(data.analysis,data.partial,data.error);
});
$("plotFib").onchange=applyFib;
for(const btn of document.querySelectorAll("[data-period]"))btn.onclick=()=>{
  if(btn.dataset.period!==period||!$("chartMessage").hidden)chartPeriod(btn.dataset.period);
};
async function fetchChain(){
  const expiry=$("detailExpiry").value;
  if(!expiry)return;
  const call=++chainRequest;
  pcr=null;renderMetrics();optionTable.render(null);
  $("detailChainNote").textContent="Loading chain…";
  try{
    const data=await request("market",{underlying:key,expiry});
    if(call!==chainRequest)return;
    pcr=data.pcr;renderMetrics();
    optionTable.render(data,name);
    $("detailChainNote").textContent=data.chain.length?window.marketOptionChain.note(data):"No strikes for this expiry.";
  }catch(error){if(call===chainRequest)$("detailChainNote").textContent=error.message;}
}
async function primeChain(){
  if(optionsReady||!valid)return; optionsReady=true;
  if(!/^(NSE|BSE)_(EQ|INDEX)\|/.test(key)){$("detailExpiry").disabled=true;$("detailChainNote").textContent="The provider does not offer an option chain for this instrument.";return;}
  $("detailChainNote").textContent="Finding listed expiries…";
  try{
    const data=await request("market",{action:"expiries",underlying:key});
    $("detailExpiry").replaceChildren(...data.expiries.map(expiry=>new Option(expiry,expiry)));
    if(data.expiries.length)await fetchChain();
    else {$("detailExpiry").disabled=true;$("detailChainNote").textContent="No listed option contracts for this instrument.";}
  }catch(error){optionsReady=false;$("detailChainNote").textContent=error.message;}
}
$("detailExpiry").onchange=fetchChain;
async function loadPanel(view){
  if(view==="options"){await primeChain();return;}
  if(!valid||loaded.has(view)||!["fundamentals","news"].includes(view))return;
  loaded.add(view);
  const note=$(view==="news"?"newsNote":"fundNote");
  note.textContent="Loading…";
  try{
    const data=await request("research",{action:view,key});
    if(view==="fundamentals"){
      $("fundRows").replaceChildren(...data.ratios.map(row=>tableRow([row.name,row.company_value??"—",row.sector_value??"—"])));
      note.textContent=data.ratios.length?"Company ratios compared with the sector.":data.unavailable||"Upstox has no ratios for this company.";
    }else{
      $("newsRows").replaceChildren(...data.articles.map(article=>{
        const link=el("a",article.heading);link.href=article.link;link.target="_blank";link.rel="noopener noreferrer";
        const row=el("article",undefined,"news-item");row.append(link,el("small",date(article.published)));return row;
      }));
      note.textContent=data.articles.length?"Headlines supplied by Upstox for this instrument.":"No instrument headlines were returned for the last seven days.";
    }
  }catch(error){loaded.delete(view);note.textContent=error.message;}
}
function showSection(view){
  section=view;
  for(const btn of document.querySelectorAll("[data-section]")){
    const selected=btn.dataset.section===section;
    btn.setAttribute("aria-pressed",String(selected));
    $(btn.dataset.section+"Panel").hidden=!selected;
  }
  if(view==="analysis")scheduleExplanation();
  else clearTimeout(analysisTimer);
  void loadPanel(view);
}
for(const btn of document.querySelectorAll("[data-section]"))btn.onclick=()=>showSection(btn.dataset.section);
function scheduleExplanation(){
  clearTimeout(analysisTimer);
  if(section!=="analysis")return;
  $("aiOutput").replaceChildren();
  $("aiOutput").setAttribute("aria-busy",String(valid));
  $("aiStatus").textContent=valid?"Preparing the "+period+" analysis…":"Select a valid instrument to see analysis.";
  if(valid)analysisTimer=setTimeout(loadExplanation,350,period);
}
async function loadExplanation(frame){
  try{
    let cached=explanations.get(frame);
    if(!cached||Date.now()-cached.at>=300000){
      const pending=request("research",{action:"ai",key,period:frame},"POST");
      cached={at:Date.now(),pending};
      explanations.set(frame,cached);
      pending.catch(()=>{if(explanations.get(frame)?.pending===pending)explanations.delete(frame);});
    }
    const data=await cached.pending;
    if(frame!==period||section!=="analysis")return;
    const fields=[["summary","Setup and reasoning"],["entry","Entry confirmation"],["risks","When the setup breaks"],["dayTrade","Day trade"],["shortTerm","Short term"],["longTerm","Long term"]];
    $("aiOutput").replaceChildren(...fields.map(([id,label])=>{
      const block=el("article",undefined,"ai-note");block.append(el("h3",label),el("p",data.explanation[id]));return block;
    }));
    $("aiStatus").textContent=frame+" view · Generated "+date(data.generatedAt)+" IST · Paper-trade analysis";
  }catch(error){if(frame===period&&section==="analysis")$("aiStatus").textContent=error.message;}
  finally{if(frame===period&&section==="analysis")$("aiOutput").setAttribute("aria-busy","false");}
}
async function overview(){
  if(!valid){$("quoteAsOf").textContent="This symbol is invalid. Return to the market search.";return;}
  try{
    const data=await request("research",{action:"overview",key});
    quotes=data.quote;
    if(data.item){
      isOption=data.item.group==="Options";
      lotSize=data.item.lotSize;
      name=isOption?data.item.symbol:data.item.name;
      symbol=data.item.exchange+":"+data.item.tv;
    }
    renderIdentity();
    $("quoteAsOf").textContent=quotes?.asOf?"Last trade "+date(quotes.asOf)+" IST":"Exchange quote timestamp unavailable.";
    renderMetrics();
    if(data.options)void primeChain();
  }catch(error){$("quoteAsOf").textContent=error.message;}
}
renderIdentity();renderMetrics();showSection("analysis");
if(valid)chartPeriod(Object.hasOwn(timeframes,qs.get("period"))?qs.get("period"):isOption?"5m":"1D");
else renderStudy(null,false,"Select a valid instrument to load completed candles.");
void overview();
