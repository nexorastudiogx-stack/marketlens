"use strict";
const $=id=>document.getElementById(id);
const qs=new URLSearchParams(location.search);
const key=qs.get("key")||"NSE_INDEX|Nifty 50";
const valid=/^(NSE|BSE|MCX)_(EQ|FO|INDEX)\|[\p{L}\p{N} ._&-]{1,80}$/u.test(key);
const exchange=key.split("_")[0];
const timeframes={"1H":"60","1D":"D","1W":"W","1M":"M","1Y":"12M"};
const horizon={"1H":"Day trade","1D":"Short-term","1W":"Swing","1M":"Long-term","1Y":"Multi-year"};
const value=new Intl.NumberFormat("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
const volume=new Intl.NumberFormat("en-IN");
const clock=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"});
const num=x=>Number.isFinite(x)?value.format(x):"—";
const date=x=>typeof x==="string"?x:Number.isFinite(x)?clock.format(x):"—";
let name=(qs.get("name")||key.split("|")[1]||"Instrument").slice(0,100);
let symbol=(qs.get("symbol")||"").slice(0,120),period="1D",section="analysis",fib=[],quotes=null,pcr=null,optionsReady=false,chainRequest=0,aiRequest=0;
const loaded=new Set();
function el(tag,text,cls){const elem=document.createElement(tag);if(text!==undefined)elem.textContent=text;if(cls)elem.className=cls;return elem;}
function tableRow(values){const tr=el("tr");for(const v of values)tr.append(el("td",v));return tr;}
function facts(container,pairs){
  $(container).replaceChildren(...pairs.map(([label,text])=>{const block=el("div");block.append(el("dt",label),el("dd",text));return block;}));
}
function renderMetrics(){
  const entries=[["Last price",num(quotes?.price)],["Day high",num(quotes?.high)],["Day low",num(quotes?.low)],["Previous close",num(quotes?.previous)],["Options PCR",num(pcr)]];
  $("detailMetrics").replaceChildren(...entries.map(([label,v])=>{const card=el("article",undefined,"metric");card.append(el("span",label),el("strong",v));return card;}));
}
function renderIdentity(){
  $("instrumentName").textContent=name;
  $("instrumentIdentity").textContent=exchange+" · "+(/_INDEX\|/.test(key)?"INDEX":/_FO\|/.test(key)?"CONTRACT":"STOCK RESEARCH");
  document.title=name+" · Market Lens";
  const link=$("tradingView");
  link.hidden=!symbol;
  if(symbol){
    const url=new URL("https://www.tradingview.com/chart/");
    url.searchParams.set("symbol",symbol);
    url.searchParams.set("interval",timeframes[period]);link.href=url.href;
  }
}
async function request(path,params,method="GET"){
  const response=await fetch("/api/"+path+"?"+new URLSearchParams(params),{method,cache:"no-store",signal:AbortSignal.timeout(method==="POST"?58000:19000)});
  const data=await response.json();
  if(!response.ok)throw new Error(data.message||"Data could not be loaded.");
  return data;
}
function renderStudy(analysis,partial){
  $("studyContent").hidden=!analysis;
  $("bias").textContent=analysis?.bias||"";
  fib=analysis?.fib||[];
  applyFib();
  $("fibNote").textContent=fib.length?analysis.swing.direction+" from "+num(analysis.swing.low)+" to "+num(analysis.swing.high)+". Uses the last 40 candles or all available candles if fewer.":"No qualifying swing to plot.";
  facts("fibResults",fib.map(level=>[(level.ratio*100).toFixed(1)+"%",num(level.price)]));
  if(!analysis){$("studyState").textContent="Not enough candles for a reliable calculation on this timeframe.";return;}
  $("studyState").textContent=horizon[period]+" view · "+analysis.bars+" candles · latest "+date(typeof analysis.asOf==="number"?analysis.asOf*1000:analysis.asOf)+(partial?" · partial history":"");
  $("signal").textContent=analysis.signal;
  $("signal").className=analysis.signal==="Buy setup"?"up":analysis.signal==="Sell setup"?"down":"";
  $("signalReason").textContent=analysis.signal==="Buy setup"?"An uptrend and a break above the prior range agree. A close back inside the range weakens the setup.":
    analysis.signal==="Sell setup"?"A downtrend and a break below the prior range agree. A close back inside the range weakens the setup.":
    "Trend and a confirmed range break do not currently align for this timeframe.";
  facts("technicalFacts",[
    ["Chart patterns",analysis.patterns.join(" · ")||"No tracked pattern detected"],["RSI (14)",num(analysis.momentum)],
    ["EMA "+analysis.shortWindow+" / "+analysis.longWindow,num(analysis.fast)+" / "+num(analysis.slow)],
    ["Range high / low",num(analysis.resistance)+" / "+num(analysis.support)]
  ]);
}
function applyFib(){window.marketCandles?.setLevels($("plotFib").checked?fib:[]);}
function chartPeriod(next){
  if(!Object.hasOwn(timeframes,next)||!valid)return;
  if(next!==period){
    aiRequest++;
    $("aiRun").disabled=false;
    $("aiOutput").replaceChildren();
    $("aiStatus").textContent="Explain the current timeframe with the broader market context.";
  }
  period=next;renderIdentity();
  for(const btn of document.querySelectorAll("[data-period]"))btn.setAttribute("aria-pressed",String(btn.dataset.period===period));
  $("studyState").textContent="Loading "+horizon[period].toLowerCase()+" technicals…";
  $("studyContent").hidden=true;$("bias").textContent="";$("fibResults").replaceChildren();
  $("fibNote").textContent="Waiting for candles…";
  window.marketCandles?.show(key,period,name);
}
window.addEventListener("market-candles",event=>{
  const data=event.detail;
  if(data.period!==period)return;
  if(data.error){renderStudy(null,false);$("studyState").textContent=data.error;return;}
  renderStudy(data.analysis,data.partial);
});
$("plotFib").onchange=applyFib;
for(const btn of document.querySelectorAll("[data-period]"))btn.onclick=()=>{
  if(btn.dataset.period!==period||!$("chartMessage").hidden)chartPeriod(btn.dataset.period);
};
async function fetchChain(){
  const expiry=$("detailExpiry").value;
  if(!expiry)return;
  const call=++chainRequest;
  pcr=null;renderMetrics();$("chainPcr").textContent="PCR —";
  $("detailChainRows").replaceChildren();$("detailChainNote").textContent="Loading chain…";
  try{
    const data=await request("market",{underlying:key,expiry});
    if(call!==chainRequest)return;
    pcr=data.pcr;renderMetrics();
    $("chainPcr").textContent="PCR "+num(pcr);
    $("detailChainNote").textContent=data.chain.length?"Total Put OI ÷ total Call OI · "+date(Date.parse(data.receivedAt))+" IST"+(data.pcrPartial?" · some strike OI missing":""):"No strikes for this expiry.";
    $("detailChainRows").replaceChildren(...data.chain.map(row=>tableRow([num(row.call),row.callOi==null?"—":volume.format(row.callOi),num(row.strike),num(row.put),row.putOi==null?"—":volume.format(row.putOi)])));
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
  void loadPanel(view);
}
for(const btn of document.querySelectorAll("[data-section]"))btn.onclick=()=>showSection(btn.dataset.section);
$("aiRun").onclick=async()=>{
  if(!valid)return;
  const run=++aiRequest;
  $("aiRun").disabled=true;$("aiOutput").replaceChildren();$("aiStatus").textContent="Checking timeframe signals and preparing an AI explanation…";
  try{
    const data=await request("research",{action:"ai",key,period},"POST");
    if(run!==aiRequest)return;
    for(const [id,label] of [["summary","Overview"],["dayTrade","Day trade"],["shortTerm","Short-term"],["longTerm","Long-term"],["risks","What could invalidate the setup"]]){
      const block=el("article",undefined,"ai-note");block.append(el("h3",label),el("p",data.explanation[id]));$("aiOutput").append(block);
    }
    $("aiStatus").textContent="AI explanation of calculated signals. It can be wrong and does not place orders.";
  }catch(error){if(run===aiRequest)$("aiStatus").textContent=error.message;}
  finally{if(run===aiRequest)$("aiRun").disabled=false;}
};
async function overview(){
  if(!valid){$("quoteAsOf").textContent="This symbol is invalid. Return to the market search.";return;}
  try{
    const data=await request("research",{action:"overview",key});
    if(data.item){name=data.item.name;symbol=data.item.exchange+":"+data.item.tv;renderIdentity();}
    quotes=data.quote;
    $("quoteAsOf").textContent=quotes?.asOf?"Last trade "+date(quotes.asOf)+" IST":"Exchange quote timestamp unavailable.";
    renderMetrics();
    if(data.options)void primeChain();
  }catch(error){$("quoteAsOf").textContent=error.message;}
}
renderIdentity();renderMetrics();showSection("analysis");chartPeriod("1D");void overview();
