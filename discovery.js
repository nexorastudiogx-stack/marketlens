"use strict";
(() => {
  const $=id=>document.getElementById(id);
  const number=new Intl.NumberFormat("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  function el(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
  function link(item){
    const url=new URL("/instrument",location.href);
    url.search=new URLSearchParams({key:item.key,name:item.name,symbol:item.exchange+":"+item.tv});
    const a=el("a",item.name||item.symbol);
    a.href=url.href;
    return a;
  }
  async function ask(path,query,signal){
    const response=await fetch("/api/"+path+"?"+new URLSearchParams(query),{cache:"no-store",signal});
    const data=await response.json();
    if(!response.ok)throw new Error(data.message||"Market data unavailable.");
    return data;
  }
  let timer, controller, searchRun=0;
  $("stockSearch").addEventListener("input",()=>{
    clearTimeout(timer);controller?.abort();
    const text=$("stockSearch").value.trim(),run=++searchRun;
    $("searchResults").replaceChildren();
    if(text.length<2){$("searchNote").textContent="Search NSE and BSE together.";return;}
    $("searchNote").textContent="Searching stocks and indices…";
    timer=setTimeout(async()=>{
      const request=new AbortController();controller=request;
      try{
        const queries=["NSE","BSE"].flatMap(exchange=>["Stocks","Indices"].map(group=>ask("catalog",{exchange,group,q:text},request.signal)));
        const replies=await Promise.allSettled(queries);
        if(run!==searchRun)return;
        const wins=replies.filter(x=>x.status==="fulfilled");
        if(!wins.length)throw Error("The instrument catalogue is unavailable.");
        const items=wins.flatMap(x=>x.value.items),needle=text.toLowerCase();
        const rank=x=>x.symbol.toLowerCase()===needle?0:x.name.toLowerCase()===needle?1:x.symbol.toLowerCase().startsWith(needle)?2:3;
        items.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name));
        for(const item of items.slice(0,12)){
          const row=el("li"),url=link(item);
          url.append(el("small",item.exchange+" · "+item.symbol+" · "+item.group));
          row.append(url);$("searchResults").append(row);
        }
        $("searchNote").textContent=items.length?"Select a result to open its research page.":"No stock or index names match.";
      }catch(error){if(run===searchRun&&error.name!=="AbortError")$("searchNote").textContent=error.message;}
    },240);
  });
  let watch,mode="call",loading=false;
  function show(){
    for(const btn of document.querySelectorAll("[data-watch]"))btn.setAttribute("aria-pressed",String(btn.dataset.watch===mode));
    $("rankedRows").replaceChildren();
    if(!watch)return;
    const list=watch[mode]||[];
    $("rankedNote").textContent=watch.date?watch.date+" IST · "+watch.covered+" of "+watch.universe+" stocks had qualifying quotes."+(watch.partial?" Partial feed.":""):
      "Upstox returned no qualifying F&O stock quotes.";
    for(const [index,item] of list.entries()){
      const row=el("tr");
      const values=[String(index+1),link(item),number.format(item.price),(item.move>0?"+":"")+item.move.toFixed(2)+"%",mode==="call"?"Above previous close":"Below previous close"];
      for(const entry of values){const td=el("td");if(entry instanceof Node)td.append(entry);else td.textContent=entry;row.append(td);}
      $("rankedRows").append(row);
    }
    if(!list.length){const row=el("tr"),cell=el("td",mode==="call"?"No bullish stocks qualified.":"No bearish stocks qualified.");cell.colSpan=5;row.append(cell);$("rankedRows").append(row);}
  }
  async function refresh(){
    if(loading)return;
    loading=true;$("rankRefresh").disabled=true;$("rankedNote").textContent="Ranking F&O-eligible stocks from Upstox quotes…";
    try{watch=await ask("research",{action:"watchlist"},AbortSignal.timeout(23000));show();}
    catch(error){$("rankedNote").textContent=error.message;}
    finally{loading=false;$("rankRefresh").disabled=false;}
  }
  for(const btn of document.querySelectorAll("[data-watch]"))btn.onclick=()=>{mode=btn.dataset.watch;show();};
  $("rankRefresh").onclick=refresh;
  show();void refresh();
})();
