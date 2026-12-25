"use strict";
(() => {
  const $=id=>document.getElementById(id);
  const storageKey="market-lens.paper-positions.v1";
  const cloudKey="market-lens.paper-cloud.v1";
  const ownerKey="market-lens.paper-owner.v1";
  const currency=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"});
  const clock=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"short",timeStyle:"short"});
  const money=value=>Number.isFinite(value)?currency.format(value):"—";
  function profit(position,price){
    const change=price-position.entry;
    return change===0?0:change*position.units*(position.side==="Long"?1:-1);
  }
  function trigger(position,quote){
    if(!Number.isFinite(quote.tradeTime)||quote.tradeTime<=position.openedAt)return null;
    const long=position.side==="Long";
    if(long?quote.price<=position.stop:quote.price>=position.stop)return "Stop loss";
    if(long?quote.price>=position.target:quote.price<=position.target)return "Target";
    return null;
  }
  const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});

  function mount(request){
    let contract=null,setup=null,ticket=null,positions=[],rowViews=[];
    let stream,streaming=false,reconnect,signature="",refreshing=false;
    let cloud=false,ready=false,ledgerCheck=false,mutating=false,owner;
    const quotes=new Map();
    const dialog=$("paperDialog"),form=$("paperForm"),button=$("paperOpen"),notice=$("paperStatus");

    async function cloudRequest(action,fields={}){
      const headers={"X-Paper-Ledger":owner};
      const options={headers,cache:"no-store",signal:AbortSignal.timeout(35000)};
      if(action){
        headers["Content-Type"]="application/json";
        options.method="POST";
        options.body=JSON.stringify({action,...fields});
      }
      const response=await fetch("/api/paper-ledger",options);
      const result=await response.json();
      if(!response.ok)throw new Error(result.message||"Cloud paper ledger unavailable.");
      return result;
    }
    function showPositions(next){positions=next;render();syncFeed();}
    async function connectLedger(){
      if(ledgerCheck||mutating)return;
      ledgerCheck=true;
      try{
        if(location.hostname==="127.0.0.1"||location.hostname==="localhost"){
          ready=true;showPositions(read());return;
        }
        const migrated=localStorage.getItem(cloudKey)==="yes";
        if(!dialog&&!migrated&&!positions.length){ready=true;return;}
        cloud||=migrated;
        const getOwner=()=>{
          const existing=localStorage.getItem(ownerKey);
          if(existing)return existing;
          const next=Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,"0")).join("");
          localStorage.setItem(ownerKey,next);return next;
        };
        owner=navigator.locks?await navigator.locks.request(ownerKey,getOwner):getOwner();
        let result=await cloudRequest();
        if(result.mode!=="cloud"){
          if(cloud)throw new Error("Cloud paper monitoring is unavailable.");
          showPositions(read());ready=true;return;
        }
        if(!migrated&&positions.length)result=await cloudRequest("import",{positions:read()});
        cloud=true;ready=true;
        localStorage.setItem(cloudKey,"yes");
        if(!dialog)stopFeed();
        showPositions(result.positions);
      }catch(error){
        if(notice)notice.textContent=error.message||"Could not reach the paper ledger.";
        if(!cloud){showPositions(read());ready=location.hostname==="127.0.0.1"||location.hostname==="localhost";}
      }finally{ledgerCheck=false;if(dialog)available();}
    }

    function read(){
      try{
        const list=JSON.parse(localStorage.getItem(storageKey)||"[]");
        return Array.isArray(list)?list:[];
      }
      catch{return [];}
    }
    function change(transform){
      const write=()=>{
        const current=read(),next=transform(current);
        if(next!==current)localStorage.setItem(storageKey,JSON.stringify(next));
        positions=next;render();syncFeed();
      };
      return navigator.locks?navigator.locks.request(storageKey,write):Promise.resolve().then(write);
    }
    function row(values,labels){
      const tr=document.createElement("tr");
      values.forEach((value,index)=>{
        const cell=value instanceof HTMLElement?value:node("td",value);
        if(labels[index])cell.dataset.label=labels[index];
        tr.append(cell);
      });
      return tr;
    }
    function paintProfit(cell,value){
      cell.textContent=money(value);
      cell.className=value>0?"up":value<0?"down":"";
    }
    function render(){
      if(!dialog)return;
      const open=positions.filter(position=>position.closedAt==null);
      const closed=positions.filter(position=>position.closedAt!=null);
      rowViews=[];
      $("paperOpenRows").replaceChildren(...open.map(position=>{
        const mark=node("td","—"),pnl=node("td","—"),actions=node("td","");
        const close=node("button","Square Off");close.type="button";
        close.setAttribute("aria-label","Square Off "+position.name+" paper position");
        close.onclick=()=>void squareOff(position.id);
        actions.append(close);rowViews.push({position,mark,pnl,close});
        return row([position.name,position.side,position.lots+" / "+position.units,money(position.entry),money(position.stop),money(position.target),mark,pnl,actions],
          ["","Side","Lots / units","Entry","Stop loss","Target","Last premium","Open P&L"]);
      }));
      $("paperClosedRows").replaceChildren(...closed.map(position=>{
        const pnl=node("td","");paintProfit(pnl,profit(position,position.exit));
        return row([position.name,position.side,position.lots+" / "+position.units,money(position.entry),money(position.exit),position.exitReason||"Manual",pnl],
          ["","Side","Lots / units","Entry","Exit","Exit reason","Realized P&L"]);
      }));
      $("paperOpenTable").hidden=!open.length;
      $("paperClosedTable").hidden=!closed.length;
      renderMarks();
    }
    function renderMarks(){
      if(!dialog)return;
      $("paperFeedStatus").textContent=rowViews.length?(streaming?"Upstox stream":"Upstox snapshots"):"No open positions";
      for(const {position,mark,pnl,close} of rowViews){
        const quote=quotes.get(position.key);
        mark.textContent=quote?money(quote.price):"—";
        if(quote?.tradeTime){const time=node("small",clock.format(quote.tradeTime)+" IST");mark.append(time);}
        paintProfit(pnl,quote?profit(position,quote.price):null);
        close.disabled=!quote;
      }
    }
    function receive(entries){
      const exits=new Map();
      const open=cloud||ledgerCheck?[]:positions.filter(position=>position.closedAt==null);
      for(const quote of entries){
        const previous=quotes.get(quote.key);
        if(!Number.isFinite(quote.price)||quote.price<=0||(previous?.tradeTime||0)>(quote.tradeTime||0))continue;
        quotes.set(quote.key,quote);
        for(const position of open){
          if(position.key!==quote.key||exits.has(position.id))continue;
          const reason=trigger(position,quote);
          if(reason)exits.set(position.id,{quote,reason});
        }
      }
      renderMarks();
      if(exits.size)void closePositions(exits);
    }
    const openKeys=()=>[...new Set(positions.filter(position=>position.closedAt==null).map(position=>position.key))];
    async function refreshQuotes(){
      const keys=openKeys();
      if(!keys.length||refreshing||(!dialog&&cloud))return;
      refreshing=true;
      try{
        const requests=[];
        for(let i=0;i<keys.length;i+=25)requests.push(request("market",{keys:keys.slice(i,i+25).join(",")}));
        const replies=await Promise.allSettled(requests);
        receive(replies.flatMap(result=>result.status==="fulfilled"?result.value.quotes:[]));
      }finally{refreshing=false;}
    }
    function stopFeed(){
      clearTimeout(reconnect);stream?.close();stream=undefined;streaming=false;signature="";
    }
    function syncFeed(){
      const keys=openKeys(),next=keys.join(",");
      if(next===signature||(!dialog&&cloud))return;
      stopFeed();
      if(!keys.length)return;
      signature=next;
      void refreshQuotes();
      const params=new URLSearchParams(keys.slice(0,400).map(key=>["key",key]));
      params.set("ticks","all");
      const connection=new EventSource("/api/stream?"+params);
      stream=connection;
      const restart=delay=>{
        if(stream!==connection)return;
        stopFeed();renderMarks();void refreshQuotes();
        reconnect=setTimeout(syncFeed,delay);
      };
      connection.addEventListener("feed",event=>{
        const state=JSON.parse(event.data).state;
        if(state==="streaming"){streaming=true;renderMarks();}
        if(state==="rollover"||state==="fallback")restart(state==="rollover"?1000:15000);
      });
      connection.addEventListener("quotes",event=>{if(stream===connection)receive(JSON.parse(event.data));});
      connection.onerror=()=>restart(15000);
    }
    async function squareOff(id){
      const open=positions.find(position=>position.id===id&&position.closedAt==null);
      const mark=quotes.get(open?.key);
      if(!mark)return;
      if(cloud){
        if(mutating)return;
        mutating=true;
        try{
          const result=await cloudRequest("close",{positionId:id});
          showPositions(result.positions);
          const closed=positions.find(position=>position.id===id);
          if(closed)notice.textContent=`${closed.exitReason} · Exit ${money(closed.exit)}. Realized P&L ${money(profit(closed,closed.exit))}.`;
        }catch(error){notice.textContent=error.message;}
        finally{mutating=false;}
        return;
      }
      await closePositions(new Map([[id,{quote:mark,reason:"Manual"}]]));
    }
    async function closePositions(exits){
      const closed=[];
      try{
        await change(list=>{
          const next=list.map(position=>{
            const order=exits.get(position.id);
            if(!order||position.closedAt!=null)return position;
            const result={...position,exit:order.quote.price,exitQuoteTime:order.quote.tradeTime,
              exitReason:order.reason,closedAt:Date.now()};
            closed.push(result);return result;
          });
          return closed.length?next:list;
        });
        if(notice&&closed.length){
          const first=closed[0];
          notice.textContent=first.exitReason+" · "+first.name+" squared off at "+money(first.exit)+
            ". Realized P&L "+money(profit(first,first.exit))+"."+(closed.length>1?" "+closed.length+" positions closed.":"");
        }
      }catch{if(notice)notice.textContent="This browser could not save the square-off.";}
    }
    function available(){
      button.hidden=!contract;$("paperPositions").hidden=!contract;
      const help=$("paperAvailability");help.hidden=!contract;
      button.disabled=!ready||!setup?.plan||!contract?.lotSize;
      $("paperMonitoring").textContent=cloud?"Cloud monitoring runs with your browser closed while the Upstox feed is available. Exits use the first qualifying premium received. P&L excludes fees.":
        "Saved in this browser. Keep Market Lens running for automatic exits. P&L excludes fees.";
      help.textContent=!contract?"":!setup?.plan?"Paper Trade is available when the selected timeframe has a confirmed setup.":
        !contract.lotSize?"Waiting for the exchange lot size.":!ready?"Connecting to the paper ledger…":"Open a simulated position from this setup.";
    }
    function showUnits(){
      const units=Number($("paperLots").value)*ticket.lotSize;
      $("paperUnits").textContent=ticket.lotSize+" units per lot · "+(Number.isSafeInteger(units)&&units>0?units+" units total":"Choose a valid lot count");
    }
    function openTicket(){
      if(button.disabled)return;
      const {key,name,lotSize}=contract;
      ticket={key,name,lotSize,...setup.plan,id:crypto.randomUUID(),side:setup.signal==="Buy setup"?"Long":"Short",period:setup.period};
      $("paperContract").textContent=ticket.name+" · "+ticket.side+" · "+ticket.period;
      $("paperTicket").replaceChildren(...[["Entry",ticket.entry],["Stop loss",ticket.stop],["Target",ticket.target]].map(([label,price])=>{
        const entry=document.createElement("div");entry.append(node("dt",label),node("dd",money(price)));return entry;
      }));
      $("paperLots").value="1";$("paperError").textContent="";showUnits();dialog.showModal();$("paperLots").focus();
    }
    async function submitTicket(event){
      event.preventDefault();
      const submit=form.querySelector('button[type="submit"]');
      if(!ticket||submit.disabled||mutating||!ready)return;
      const lots=Number($("paperLots").value),units=lots*ticket.lotSize;
      if(!Number.isSafeInteger(lots)||lots<1||!Number.isSafeInteger(units)){
        $("paperError").textContent="Enter a valid whole number of lots.";return;
      }
      submit.disabled=true;
      mutating=true;
      try{
        const position={...ticket,lots,units,openedAt:Date.now()};
        if(cloud){const result=await cloudRequest("open",{position});showPositions(result.positions);}
        else await change(list=>[position,...list]);
        notice.textContent="Paper position opened at "+money(position.entry)+".";dialog.close();
        $("paperPositions").scrollIntoView({block:"start"});
      }catch(error){$("paperError").textContent=cloud?error.message:"This browser could not save the paper position.";}
      finally{submit.disabled=false;mutating=false;}
    }
    if(dialog){
      button.onclick=openTicket;
      $("paperLots").oninput=showUnits;
      $("paperCancel").onclick=()=>dialog.close();
      form.onsubmit=submitTicket;
    }
    addEventListener("storage",event=>{
      if(event.key===cloudKey){void connectLedger();return;}
      if(event.key===storageKey&&!cloud)showPositions(read());
    });
    document.addEventListener("visibilitychange",()=>{if(!document.hidden){syncFeed();void refreshQuotes();if(dialog)void connectLedger();}});
    addEventListener("pagehide",stopFeed);
    addEventListener("pageshow",syncFeed);
    setInterval(()=>{if(!streaming||openKeys().length>400)void refreshQuotes();},12000);
    setInterval(()=>{if(dialog&&!document.hidden)void connectLedger();},60000);
    positions=read();render();void connectLedger();
    return {
      setContract(value){
        contract=value;available();
        if(value?.quote)receive([{key:value.key,price:value.quote.price,tradeTime:value.quote.asOf}]);
      },
      setSetup(value){setup=value;available();}
    };
  }
  window.marketPaperTrades={mount};
})();
