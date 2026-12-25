"use strict";
(() => {
  const $=id=>document.getElementById(id);
  const storageKey="market-lens.paper-positions.v1";
  const currency=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"});
  const clock=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"short",timeStyle:"short"});
  const money=value=>Number.isFinite(value)?currency.format(value):"—";
  function profit(position,price){
    const change=price-position.entry;
    return change===0?0:change*position.units*(position.side==="Long"?1:-1);
  }
  const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});

  function mount(request){
    let contract=null,setup=null,ticket=null,positions=[],rowViews=[];
    let stream,streaming=false,reconnect,signature="",refreshing=false;
    const quotes=new Map();
    const dialog=$("paperDialog"),form=$("paperForm"),button=$("paperOpen"),notice=$("paperStatus");

    function read(){
      try{
        const list=JSON.parse(localStorage.getItem(storageKey)||"[]");
        return Array.isArray(list)?list:[];
      }
      catch{return [];}
    }
    function change(transform){
      const write=()=>{
        const next=transform(read());
        localStorage.setItem(storageKey,JSON.stringify(next));
        positions=next;render();syncFeed();
      };
      return navigator.locks?navigator.locks.request(storageKey,write):Promise.resolve().then(write);
    }
    function row(values){
      const tr=document.createElement("tr");
      for(const value of values)tr.append(value instanceof HTMLElement?value:node("td",value));
      return tr;
    }
    function paintProfit(cell,value){
      cell.textContent=money(value);
      cell.className=value>0?"up":value<0?"down":"";
    }
    function render(){
      const open=positions.filter(position=>position.closedAt==null);
      const closed=positions.filter(position=>position.closedAt!=null);
      rowViews=[];
      $("paperOpenRows").replaceChildren(...open.map(position=>{
        const mark=node("td","—"),pnl=node("td","—"),actions=node("td","");
        const close=node("button","Square Off");close.type="button";
        close.setAttribute("aria-label","Square Off "+position.name+" paper position");
        close.onclick=()=>void squareOff(position.id);
        actions.append(close);rowViews.push({position,mark,pnl,close});
        return row([position.name,position.side,position.lots+" / "+position.units,money(position.entry),money(position.stop),money(position.target),mark,pnl,actions]);
      }));
      $("paperClosedRows").replaceChildren(...closed.map(position=>{
        const pnl=node("td","");paintProfit(pnl,profit(position,position.exit));
        return row([position.name,position.side,position.lots+" / "+position.units,money(position.entry),money(position.exit),pnl]);
      }));
      $("paperOpenTable").hidden=!open.length;
      $("paperClosedTable").hidden=!closed.length;
      renderMarks();
    }
    function renderMarks(){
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
      for(const quote of entries){
        const previous=quotes.get(quote.key);
        if(!Number.isFinite(quote.price)||quote.price<=0||(previous?.tradeTime||0)>(quote.tradeTime||0))continue;
        quotes.set(quote.key,quote);
      }
      renderMarks();
    }
    const openKeys=()=>[...new Set(positions.filter(position=>position.closedAt==null).map(position=>position.key))];
    async function refreshQuotes(){
      const keys=openKeys();
      if(!contract||!keys.length||refreshing||document.hidden)return;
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
      if(!contract||next===signature||document.hidden)return;
      stopFeed();
      if(!keys.length)return;
      signature=next;
      void refreshQuotes();
      const params=new URLSearchParams(keys.slice(0,400).map(key=>["key",key]));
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
      connection.addEventListener("quotes",event=>receive(JSON.parse(event.data)));
      connection.onerror=()=>restart(15000);
    }
    async function squareOff(id){
      const open=positions.find(position=>position.id===id&&position.closedAt==null);
      const mark=quotes.get(open?.key);
      if(!mark)return;
      try{
        await change(list=>list.map(position=>position.id===id&&position.closedAt==null?
          {...position,exit:mark.price,exitQuoteTime:mark.tradeTime,closedAt:Date.now()}:position));
        const closed=positions.find(position=>position.id===id);
        if(closed)notice.textContent="Squared off at "+money(closed.exit)+". Realized P&L "+money(profit(closed,closed.exit))+".";
      }catch{notice.textContent="This browser could not save the square-off.";}
    }
    function available(){
      button.hidden=!contract;$("paperPositions").hidden=!contract;
      const help=$("paperAvailability");help.hidden=!contract;
      button.disabled=!setup?.plan||!contract?.lotSize;
      help.textContent=!contract?"":!setup?.plan?"Paper Trade is available when the selected timeframe has a confirmed setup.":
        !contract.lotSize?"Waiting for the exchange lot size.":"Open a simulated position from this setup.";
    }
    function showUnits(){
      const units=Number($("paperLots").value)*ticket.lotSize;
      $("paperUnits").textContent=ticket.lotSize+" units per lot · "+(Number.isSafeInteger(units)&&units>0?units+" units total":"Choose a valid lot count");
    }
    button.onclick=()=>{
      if(button.disabled)return;
      ticket={...contract,...setup.plan,side:setup.signal==="Buy setup"?"Long":"Short",period:setup.period};
      $("paperContract").textContent=ticket.name+" · "+ticket.side+" · "+ticket.period;
      $("paperTicket").replaceChildren(...[["Entry",ticket.entry],["Stop loss",ticket.stop],["Target",ticket.target]].map(([label,price])=>{
        const entry=document.createElement("div");entry.append(node("dt",label),node("dd",money(price)));return entry;
      }));
      $("paperLots").value="1";$("paperError").textContent="";showUnits();dialog.showModal();$("paperLots").focus();
    };
    $("paperLots").oninput=showUnits;
    $("paperCancel").onclick=()=>dialog.close();
    form.onsubmit=async event=>{
      event.preventDefault();
      const submit=form.querySelector('button[type="submit"]');
      if(!ticket||submit.disabled)return;
      const lots=Number($("paperLots").value),units=lots*ticket.lotSize;
      if(!Number.isSafeInteger(lots)||lots<1||!Number.isSafeInteger(units)){
        $("paperError").textContent="Enter a valid whole number of lots.";return;
      }
      submit.disabled=true;
      try{
        const position={...ticket,id:crypto.randomUUID(),lots,units,openedAt:Date.now()};
        await change(list=>[position,...list]);
        notice.textContent="Paper position opened at "+money(position.entry)+".";dialog.close();
        $("paperPositions").scrollIntoView({block:"start"});
      }catch{$("paperError").textContent="This browser could not save the paper position.";}
      finally{submit.disabled=false;}
    };
    addEventListener("storage",event=>{
      if(event.key!==storageKey)return;
      positions=read();render();syncFeed();
    });
    document.addEventListener("visibilitychange",()=>{
      if(document.hidden){stopFeed();renderMarks();}
      else syncFeed();
    });
    setInterval(()=>{if(!streaming||openKeys().length>400)void refreshQuotes();},12000);
    positions=read();render();
    return {
      setContract(value){
        contract=value;available();
        if(value?.quote)receive([{key:value.key,price:value.quote.price,tradeTime:value.quote.asOf}]);
        if(value)syncFeed();
        else stopFeed();
      },
      setSetup(value){setup=value;available();}
    };
  }
  window.marketPaperTrades={mount};
})();
