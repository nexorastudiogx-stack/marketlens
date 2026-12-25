"use strict";
const $=id=>document.getElementById(id);
const defaults=[
  ["NSE:NIFTY","Nifty 50","Indices","NSE_INDEX|Nifty 50"],
  ["NSE:BANKNIFTY","Nifty Bank","Indices","NSE_INDEX|Nifty Bank"],
  ["BSE:SENSEX","Sensex","Indices","BSE_INDEX|SENSEX"],
  ["NSE:RELIANCE","Reliance","Stocks","NSE_EQ|INE002A01018"],
  ["NSE:HDFCBANK","HDFC Bank","Stocks","NSE_EQ|INE040A01034"],
  ["MCX:GOLD1!","Gold Futures","Metals"],
  ["MCX:SILVER1!","Silver Futures","Metals"]
].map(([symbol,name,group,key])=>({symbol,name,group,key}));
const periods={"1m":"1","5m":"5","15m":"15","30m":"30","1H":"60","1D":"D","1W":"W","1M":"M","1Y":"12M"};
const money=new Intl.NumberFormat("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
const clock=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"medium"});
const sessionDate=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium"});
const fmt=n=>Number.isFinite(n)?money.format(n):"—";
const percent=n=>Number.isFinite(n)?(n>0?"+":"")+n.toFixed(2)+"%":"—";
const time=n=>Number.isFinite(n)?clock.format(n):"—";
const cls=n=>Number.isFinite(n)?n>=0?"up":"down":"";
let active=defaults[0], exchange="NSE", period="1D", segment="All", page=0, total=0;
let watchData=new Map(), scanData=new Map(), catalog=[], catalogRequest=0, refreshRequest=0, expiryRequest=0, chainRequest=0;
let underlying=defaults[0].key, refreshBusy=false, catalogueReady=false;
let setupScan,setupState,quoteGroup="Stocks";
let chain=[], feedReady=false, streaming=false, stream, streamSignature="", streamRetry;
const controls=[];
const optionTable=window.marketOptionChain.mount($("homeOptionChain"));
optionTable.render(null);
function el(tag,text,className){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(className)node.className=className;
  return node;
}
function pills(id,labels,initial,onChange){
  const tray=$(id);
  const highlight=el("span",undefined,"pill-highlight");
  highlight.setAttribute("aria-hidden","true");
  tray.append(highlight);
  const buttons=labels.map(label=>{
    const button=el("button",label);
    button.type="button";
    tray.append(button);
    button.onclick=()=>{select(label);onChange(label);};
    return button;
  });
  function place(){
    const button=buttons.find(b=>b.getAttribute("aria-pressed")==="true");
    if(!button?.offsetWidth)return;
    highlight.style.transform="translateX("+button.offsetLeft+"px)";
    highlight.style.width=button.offsetWidth+"px";
    highlight.style.top=button.offsetTop+"px";
    highlight.style.height=button.offsetHeight+"px";
  }
  function select(label){
    buttons.forEach(button=>button.setAttribute("aria-pressed",String(button.textContent===label)));
    place();
  }
  controls.push(place);
  new ResizeObserver(place).observe(tray);
  select(initial);
}
async function api(name,params={},signal=AbortSignal.timeout(14000)){
  if(location.protocol==="file:")throw new Error("This file is open directly. Start the app server to load market data.");
  const response=await fetch("/api/"+name+"?"+new URLSearchParams(params),{cache:"no-store",signal});
  let data;
  try{data=await response.json();}catch{throw new Error("The market data server is unavailable.");}
  if(!response.ok)throw new Error(data.message||"Market data request failed.");
  return data;
}
function tableRow(values){
  const row=el("tr");
  for(const value of values){
    const cell=el("td");
    if(value instanceof Node)cell.append(value);else cell.textContent=value;
    row.append(cell);
  }
  return row;
}
function updateChart(){
  $("chartName").textContent=active.name;
  $("chartMarket").textContent=active.symbol.split(":")[0]+" · "+active.group.toUpperCase();
  const url=new URL("https://www.tradingview.com/chart/");
  url.searchParams.set("symbol",active.symbol);
  url.searchParams.set("interval",periods[period]);
  $("tvLink").href=url.href;
  window.marketCandles?.show(active.key||watchData.get(active.symbol)?.key,period,active.name);
}
function choose(item){
  active=item;
  updateChart();showWatch();
  if(["Stocks","Indices"].includes(item.group)&&item.key){
    underlying=item.key; resetChain(); updateUnderlying();
  }
}
function updateStatus(){
  $("feedStatus").textContent=streaming?"UPSTOX STREAM":watchData.size?"UPSTOX SNAPSHOTS":"FEED UNAVAILABLE";
}
function stopStream(){
  clearTimeout(streamRetry);
  stream?.close();stream=undefined;streamSignature="";streaming=false;
}
function syncStream(){
  if(!feedReady||document.hidden||location.protocol==="file:")return;
  const optionKeys=chain.flatMap(row=>[row.callKey,row.putKey]);
  const keys=[...new Set([...defaults.map(item=>item.key),...Array.from(watchData.values(),q=>q.key),...catalog.map(row=>row.key),...optionKeys].filter(Boolean))].slice(0,400);
  const signature=keys.join(",");
  if(!signature||signature===streamSignature)return;
  stopStream();updateStatus();
  streamSignature=signature;
  const url=new URL("/api/stream",location.origin);
  for(const key of keys)url.searchParams.append("key",key);
  const connection=new EventSource(url);
  stream=connection;
  const fallback=()=>{
    if(stream!==connection)return;
    stopStream();updateStatus();
    streamRetry=setTimeout(syncStream,20000);
  };
  connection.addEventListener("feed",event=>{
    const state=JSON.parse(event.data).state;
    if(state==="fallback")fallback();
    if(state==="rollover"&&stream===connection){stopStream();updateStatus();streamRetry=setTimeout(syncStream,900);}
    if(state==="streaming"&&stream===connection){
      streaming=true;updateStatus();
      $("feedNote").textContent="Upstox streaming connected. Last trade times are displayed in the scanner.";
    }
  });
  connection.onerror=fallback;
  connection.addEventListener("quotes",event=>{
    const incoming=new Map(JSON.parse(event.data).map(t=>[t.key,t]));
    for(const item of defaults){
      const old=watchData.get(item.symbol);
      const tick=incoming.get(old?.key||item.key);
      if(tick&&(!old?.tradeTime||!tick.tradeTime||tick.tradeTime>=old.tradeTime)){
        watchData.set(item.symbol,{...old,...tick,tradeTime:tick.tradeTime??old?.tradeTime??null});
      }
    }
    for(const row of catalog){
      const tick=incoming.get(row.key);
      if(tick)scanData.set(row.key,{...scanData.get(row.key),...tick});
    }
    let optionPriceChanged=false;
    for(const row of chain){
      const call=incoming.get(row.callKey),put=incoming.get(row.putKey);
      if(call&&row.call!==call.price){row.call=call.price;optionPriceChanged=true;}
      if(put&&row.put!==put.price){row.put=put.price;optionPriceChanged=true;}
    }
    showWatch();
    if(!setupMode())showCatalog();
    if(optionPriceChanged)optionTable.refreshPrices();
  });
}
function mergeQuotes(previous,quotes){
  const next=new Map();
  for(const quote of quotes){
    const old=previous.get(quote.symbol);
    next.set(quote.symbol,old?.key===quote.key&&(old?.tradeTime||0)>(quote.tradeTime||0)?old:quote);
  }
  return next;
}
function instrumentLink(item,key=item.key){
  const path=new URL("/instrument",location.href);
  path.search=new URLSearchParams({key,name:item.name,symbol:item.symbol});
  return path.href;
}
function showMarketCondition(){
  const [nifty,sensex,bank]=[defaults[0],defaults[2],defaults[1]].map(item=>({name:item.name,...watchData.get(item.symbol)}));
  const dateOf=index=>Number.isFinite(index.tradeTime)&&Number.isFinite(index.change)?sessionDate.format(index.tradeTime):null;
  const session=dateOf(nifty);
  const benchmark=session&&[sensex,bank].find(index=>dateOf(index)===session);
  const indices=[nifty,benchmark||sensex];
  const threshold=0.2;
  let bias="Unavailable",reason="Waiting for Nifty 50 and a second index quote from the same trading session.",tone="";
  if(benchmark){
    const ahead=indices.every(index=>index.change>=threshold),behind=indices.every(index=>index.change<=-threshold);
    bias=ahead?"Bullish":behind?"Bearish":"Neutral";
    tone=ahead?"up":behind?"down":"";
    const move=ahead?"Both indices are up at least 0.20%.":behind?"Both indices are down at least 0.20%.":"Index moves are mixed or do not both reach 0.20% in the same direction.";
    reason="Session "+session+" IST · "+move+" Compared with the previous close.";
  }
  const badge=$("marketBias");badge.textContent=bias;badge.className="watch-count "+tone;
  $("marketReason").textContent=reason;
  $("marketMoves").replaceChildren(...indices.map(index=>{
    const item=el("li",index.name+" ");item.append(el("strong",percent(index.change),cls(index.change)));return item;
  }));
}
function showWatch(){
  showMarketCondition();
  const items=defaults.filter(item=>segment==="All"||segment===item.group);
  $("watchCount").textContent=items.length+" symbols";
  $("watchRows").replaceChildren(...items.map(item=>{
    const q=watchData.get(item.symbol);
    const researchKey=item.key||q?.key;
    const btn=el(researchKey?"a":"button",undefined,"watch-row");
    if(researchKey)btn.href=instrumentLink(item,researchKey);
    else {btn.type="button";btn.onclick=()=>choose(item);}
    btn.setAttribute("aria-current",String(active.symbol===item.symbol));
    const identity=el("span");identity.append(el("strong",item.name),el("small",q?.contract||item.symbol));
    const quote=el("span",undefined,"quote");quote.append(el("strong",fmt(q?.price)),el("small",percent(q?.change),cls(q?.change)));
    btn.append(el("span",item.name.slice(0,2).toUpperCase(),"symbol-mark"),identity,quote);
    return btn;
  }));
  $("summary").replaceChildren(...[defaults[0],defaults[1],defaults[2],defaults[5],defaults[6]].map(item=>{
    const quote=watchData.get(item.symbol);
    const researchKey=item.key||quote?.key;
    const card=el(researchKey?"a":"div",undefined,"metric");
    if(researchKey)card.href=instrumentLink(item,researchKey);
    card.append(el("span",item.name),el("strong",fmt(quote?.price)),el("small",quote?percent(quote.change):"Quote unavailable",cls(quote?.change)));
    return card;
  }));
}
function setupMode(){return $("scanKind").value!=="quotes";}
function visibleSetups(){
  const kind=$("scanKind").value;
  return (setupState?.matches||[]).filter(item=>kind==="all"||item.kind===kind);
}
function showCatalog(){
  const setups=setupMode();
  const labels=setups?["Instrument","Setup","Entry","Stop loss","Target","Chart"]:
    ["Instrument","Last price","Change","Last trade (IST)","Chart"];
  if($("scanHead").dataset.mode!==String(setups)){
    $("scanHead").dataset.mode=String(setups);
    $("scanHead").replaceChildren(...labels.map(label=>{
      const heading=el("th",label);heading.scope="col";return heading;
    }));
  }
  const items=setups?visibleSetups():catalog;
  $("scanRows").replaceChildren(...items.map(item=>{
    const button=el("a","Open research ↗","external");
    const url=new URL(instrumentLink({...item,symbol:item.exchange+":"+item.tv}));
    if(["CE","PE"].includes(item.type))url.searchParams.set("side",item.type);
    if(setups)url.searchParams.set("period",$("scanPeriod").value);
    button.href=url.href;
    const identity=el("span",item.symbol,"scanner-symbol");
    if(setups||item.name!==item.symbol)identity.append(el("small",setups?
      [item.exchange,item.name!==item.symbol?item.name:null].filter(Boolean).join(" · "):item.name));
    let values;
    if(setups){
      const setup=el("span",item.kind+" · "+item.signal,item.signal==="Buy setup"?"up":"down");
      const confirmed=typeof item.asOf==="number"?time(item.asOf*1000)+" IST":item.asOf;
      setup.append(el("small",confirmed+(item.partial?" · Partial history":""),"scanner-confirmed"));
      values=[setup,...["entry","stop","target"].map(field=>"₹"+fmt(item.plan[field]))];
    }else{
      const q=scanData.get(item.key);
      values=[fmt(q?.price),el("span",percent(q?.change),cls(q?.change)),time(q?.tradeTime)];
    }
    const row=tableRow([identity,...values,button]);
    labels.forEach((label,index)=>{
      row.cells[index].dataset.label=label;
    });
    return row;
  }));
  $("prev").parentElement.hidden=setups;
  $("prev").disabled=page===0;
  $("next").disabled=(page+1)*25>=total;
  $("pageLabel").textContent=total?(page*25+1)+"–"+Math.min((page+1)*25,total)+" of "+total.toLocaleString("en-IN"):"";
}
function cancelSetupScan(){
  setupScan?.abort();
  setupScan=undefined;
}
function showSetupProgress(){
  const state=setupState;
  const progress=$("scanProgress");
  progress.hidden=!state;
  if(!state)return;
  if(state.total==null){
    progress.removeAttribute("value");
    $("catalogNote").textContent=state.phase==="paused"?"Scan paused.":"Loading the NSE and BSE instrument lists…";
    return;
  }
  progress.max=Math.max(1,state.total);
  const done=state.checked+state.unavailable;
  progress.value=done;
  const matches=visibleSetups().length;
  const status=state.phase==="complete"?"Scan complete.":state.phase==="paused"?"Scan paused.":
    state.phase==="cooldown"?"Waiting for the next data batch.":"Checking completed candles…";
  $("catalogNote").textContent=status+" "+matches.toLocaleString("en-IN")+" confirmed on "+state.period+
    " · "+done.toLocaleString("en-IN")+" of "+state.total.toLocaleString("en-IN")+" processed"+
    (state.unavailable?" · "+state.unavailable.toLocaleString("en-IN")+" unavailable":"")+
    (state.partial?" · "+state.partial.toLocaleString("en-IN")+" with partial history":"")+
    " · Candle cutoff "+time(state.cutoff)+" IST."+
    (state.saved===false?" Progress could not be saved on this browser.":"");
}
async function scanCatalogSetups(restart=false){
  cancelSetupScan();
  setupState={phase:"catalogue",matches:[]};
  showCatalog();
  showSetupProgress();
  const frame=$("scanPeriod").value,group=$("group").value;
  const scan=new AbortController();
  setupScan=scan;
  $("scanRefresh").textContent="Pause scan";
  try{
    await window.marketSetupScanner.run({request:api,period:frame,group,restart,signal:scan.signal,onUpdate:state=>{
      if(setupScan!==scan)return;
      setupState=state;
      showCatalog();showSetupProgress();
    }});
  }catch(error){
    if(setupScan===scan){
      setupState.phase="paused";
      $("catalogNote").textContent=error.name==="TimeoutError"?"Setup batch timed out. Resume scan to retry.":error.message;
    }
  }finally{
    if(setupScan===scan){
      setupScan=undefined;
      $("scanRefresh").textContent=setupState.phase==="complete"?"Rescan":"Resume scan";
    }
  }
}
function updateUnderlying(){
  const items=new Map();
  for(const item of [...defaults,...catalog,active]){
    if(item.key&&["Stocks","Indices"].includes(item.group))items.set(item.key,item.name);
    if(item.underlying && /^(NSE|BSE)_(EQ|INDEX)\|/.test(item.underlying))items.set(item.underlying,item.name);
  }
  if(!items.has(underlying))items.set(underlying,underlying.split("|")[1]);
  $("chainUnderlying").replaceChildren(...[...items].map(([key,name])=>new Option(name,key)));
  $("chainUnderlying").value=underlying;
}
async function loadCatalog(){
  const run=++catalogRequest;
  catalogueReady=false;catalog=[];scanData.clear();total=0;showCatalog();
  $("catalogNote").textContent="Loading instrument catalogue…";
  try{
    const reply=await api("catalog",{exchange,group:$("group").value,q:$("search").value.trim(),page});
    if(run!==catalogRequest)return;
    catalogueReady=true;catalog=reply.items;total=reply.total;showCatalog();updateUnderlying();syncStream();
    if(!setupMode()){
      $("catalogNote").textContent=total?"Instruments listed in the Upstox catalogue.":"No matching instruments.";
      await refreshCatalogQuotes();
    }
  }catch(error){if(run===catalogRequest&&!setupMode())$("catalogNote").textContent=error.message;}
}
async function refreshCatalogQuotes(){
  if(setupMode()||!catalogueReady||!catalog.length)return;
  const run=catalogRequest, keys=catalog.map(item=>item.key).join(",");
  try{
    const reply=await api("market",{keys});
    if(run!==catalogRequest||setupMode())return;
    scanData=mergeQuotes(scanData,reply.quotes);showCatalog();
    $("catalogNote").textContent="Quote snapshot received "+time(Date.parse(reply.receivedAt))+" IST.";
  }catch(error){
    if(run!==catalogRequest||setupMode())return;
    if(!streaming){scanData.clear();showCatalog();}
    $("catalogNote").textContent=error.message;
  }
}
async function refresh(){
  if(refreshBusy || document.hidden)return;
  refreshBusy=true;
  const run=++refreshRequest;
  $("refresh").disabled=true;
  try{
    const reply=await api("market");
    if(run!==refreshRequest)return;
    watchData=mergeQuotes(watchData,reply.quotes);feedReady=true;showWatch();updateStatus();syncStream();
    if(!active.key)window.marketCandles?.show(watchData.get(active.symbol)?.key,period,active.name);
    if(!streaming)$("feedNote").textContent="Snapshot received "+time(Date.parse(reply.receivedAt))+" IST. Last trade times are shown in the scanner.";
  }catch(error){
    if(run!==refreshRequest)return;
    if(!streaming){watchData.clear();showWatch();updateStatus();$("feedNote").textContent=error.message;}
  }finally{$("refresh").disabled=false;refreshBusy=false;}
}
function resetChain(){
  expiryRequest++;chainRequest++;
  $("expiry").replaceChildren();
  chain=[];optionTable.render(null);syncStream();
  $("chainNote").textContent="Find expiries for the selected underlying.";
}
async function getExpiries(){
  const run=++expiryRequest;
  $("chainNote").textContent="Loading listed expiries…";
  try{
    const data=await api("market",{action:"expiries",underlying});
    if(run!==expiryRequest)return;
    $("expiry").replaceChildren(...data.expiries.map(date=>new Option(date,date)));
    if(data.expiries.length)await loadHomeChain();
    else $("chainNote").textContent="No listed contracts returned.";
  }catch(error){if(run===expiryRequest)$("chainNote").textContent=error.message;}
}
async function loadHomeChain(){
  if(!$("expiry").value)return;
  const run=++chainRequest;
  chain=[];optionTable.render(null);syncStream();
  $("chainNote").textContent="Loading option chain…";
  try{
    const data=await api("market",{expiry:$("expiry").value,underlying});
    if(run!==chainRequest)return;
    chain=data.chain;optionTable.render(data,$("chainUnderlying").selectedOptions[0]?.textContent||"");syncStream();
    $("chainNote").textContent=data.chain.length?window.marketOptionChain.note(data):"No strikes returned.";
  }catch(error){if(run===chainRequest)$("chainNote").textContent=error.message;}
}
$("expiryForm").onsubmit=event=>{event.preventDefault();void loadHomeChain();};
$("expiry").onchange=loadHomeChain;
$("chainUnderlying").onchange=event=>{underlying=event.target.value;resetChain();void getExpiries();};
$("getExpiries").onclick=getExpiries;
$("refresh").onclick=()=>{void Promise.all([refresh(),refreshCatalogQuotes()]);};
$("group").onchange=()=>{page=0;if(setupMode())void scanCatalogSetups();else void loadCatalog();};
$("scanKind").onchange=()=>{
  const enabled=setupMode();
  const wasEnabled=!$("scanPeriod").disabled;
  $("scanPeriod").disabled=!enabled;
  $("scanRefresh").hidden=$("scanScope").hidden=!enabled;
  $("exchange").hidden=$("search").closest("label").hidden=enabled;
  if(enabled){
    if(!wasEnabled){
      quoteGroup=$("group").value;
      $("group").value="All";
      void scanCatalogSetups();
    }else{showCatalog();showSetupProgress();}
  }else{
    cancelSetupScan();
    setupState=undefined;
    $("scanProgress").hidden=true;
    $("group").value=quoteGroup;
    page=0;void loadCatalog();
  }
};
$("scanPeriod").onchange=()=>void scanCatalogSetups();
$("scanRefresh").onclick=()=>{
  if(setupScan){
    cancelSetupScan();
    setupState.phase="paused";
    $("scanRefresh").textContent="Resume scan";
    showSetupProgress();
  }else void scanCatalogSetups(setupState?.phase==="complete");
};
$("prev").onclick=()=>{if(page>0){page--;void loadCatalog();}};
$("next").onclick=()=>{if((page+1)*25<total){page++;void loadCatalog();}};
let searchTimer;
$("search").oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{page=0;void loadCatalog();},260);};
pills("periods",Object.keys(periods),period,label=>{period=label;updateChart();});
pills("segments",["All","Indices","Stocks","Metals"],segment,label=>{segment=label;showWatch();});
pills("exchange",["NSE","BSE","MCX"],exchange,label=>{exchange=label;page=0;if(label==="MCX"&&$("group").value==="Stocks")$("group").value="Futures";void loadCatalog();});
new ResizeObserver(()=>controls.forEach(place=>place())).observe(document.body);
updateChart();updateUnderlying();showWatch();showCatalog();
window.marketPaperTrades.mount(api);
void refresh();void loadCatalog();
const optionObserver=new IntersectionObserver(entries=>{
  if(!entries[0]?.isIntersecting)return;
  optionObserver.disconnect();
  if(expiryRequest===0)void getExpiries();
});
optionObserver.observe($("options"));
if(location.protocol!=="file:"){
  setInterval(()=>{if(!document.hidden&&!streaming)void Promise.all([refresh(),refreshCatalogQuotes()]);},15000);
  setInterval(()=>{if(!document.hidden&&streaming)void refresh();},300000);
}
document.addEventListener("visibilitychange",()=>{if(document.hidden){stopStream();updateStatus();}else{void refresh();syncStream();}});
