"use strict";
(() => {
  const currency=new Intl.NumberFormat("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const whole=new Intl.NumberFormat("en-IN");
  const precision=new Intl.NumberFormat("en-IN",{maximumFractionDigits:4});
  const clock=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"});
  const format=(number,formatter=currency)=>Number.isFinite(number)?formatter.format(number):"—";
  const greekColumns=[["delta","Delta"],["gamma","Gamma"],["theta","Theta"],["vega","Vega"],["iv","IV %"]];
  function note(data){
    return "ATM PCR = put OI ÷ call OI at the ATM strike. Expiry PCR uses all strikes. OI and Greeks as of "+
      clock.format(Date.parse(data.receivedAt))+" IST"+(data.pcrPartial?" · some OI unavailable":"")+".";
  }
  function node(tag,text,className){
    const element=document.createElement(tag);
    if(text!==undefined)element.textContent=text;
    if(className)element.className=className;
    return element;
  }
  function cell(tag,text,className,scope){
    const element=node(tag,text,className);
    if(scope)element.scope=scope;
    return element;
  }
  function contractCell(key,side,strike,moneyness,underlying,expiry){
    const cellElement=cell("td",undefined,"option-contract");
    const sideName=format(strike,precision)+" "+side;
    if(/^(NSE|BSE)_FO\|[\p{L}\p{N} ._&-]{1,80}$/u.test(key||"")){
      const name=[underlying,sideName,expiry].filter(Boolean).join(" ");
      const link=node("a",sideName+" ↗","option-contract-link");
      link.href="/instrument?"+new URLSearchParams({key,name,side});
      link.setAttribute("aria-label","Open premium chart for "+name);
      cellElement.append(link);
    }else cellElement.append(node("span",sideName));
    cellElement.append(node("small",moneyness,"option-type type-"+moneyness));
    return cellElement;
  }
  function mount(container){
    const toolbar=node("div",undefined,"option-toolbar");
    const toggles=node("div",undefined,"pills option-modes");
    toggles.setAttribute("role","group");toggles.setAttribute("aria-label","Option chain columns");
    const prices=node("button","Prices & OI"),greeks=node("button","Greeks");
    prices.type=greeks.type="button";toggles.append(prices,greeks);
    const sides=node("div",undefined,"pills option-modes option-mobile-sides");
    sides.setAttribute("role","group");sides.setAttribute("aria-label","Contract side");
    const callMode=node("button","Calls"),putMode=node("button","Puts");
    callMode.type=putMode.type="button";sides.append(callMode,putMode);
    const windowSelect=node("select");
    windowSelect.add(new Option("Near ATM","near"));windowSelect.add(new Option("All strikes","all"));
    const windowLabel=node("label","Strikes ");windowLabel.append(windowSelect);
    const summary=node("div",undefined,"option-summary");
    toolbar.append(toggles,windowLabel,sides);
    const wrap=node("div",undefined,"table-wrap option-table-wrap");
    wrap.tabIndex=0;wrap.setAttribute("aria-label","Scrollable option chain strikes");
    const table=node("table",undefined,"option-table"),head=node("thead"),body=node("tbody");
    table.setAttribute("aria-label","Call and put contracts by strike");
    table.append(head,body);wrap.append(table);container.append(summary,toolbar,wrap);
    let snapshot=null,underlying="",greekMode=false;
    let premiumCells=[];
    function buildHead(){
      const names=greekMode?greekColumns.map(([,label])=>label):["LTP","Open interest"];
      const top=node("tr"),bottom=node("tr");
      const calls=cell("th","Calls (CE)","option-calls side-call","colgroup");calls.colSpan=names.length+1;
      const strike=cell("th","Strike","option-strike","col");strike.rowSpan=2;
      const puts=cell("th","Puts (PE)","option-puts side-put","colgroup");puts.colSpan=names.length+1;
      top.append(calls,strike,puts);
      for(const label of ["Contract",...names])bottom.append(cell("th",label,"side-call","col"));
      for(const label of [...names,"Contract"])bottom.append(cell("th",label,"side-put","col"));
      head.replaceChildren(top,bottom);
    }
    function renderRows(){
      const {chain=[],atmStrike=null}=snapshot||{};
      const atmIndex=chain.findIndex(row=>row.strike===atmStrike);
      const rows=windowSelect.value==="near"&&atmIndex>=0?chain.slice(Math.max(0,atmIndex-7),atmIndex+8):chain;
      premiumCells=[];
      body.replaceChildren(...rows.map(row=>{
        const selected=row.strike===atmStrike;
        const callType=atmStrike===null?"—":selected?"ATM":row.strike<atmStrike?"ITM":"OTM";
        const putType=atmStrike===null?"—":selected?"ATM":row.strike>atmStrike?"ITM":"OTM";
        const values=(side,sideGreeks,oi)=>greekMode?greekColumns.map(([name])=>format(sideGreeks?.[name],name==="iv"?currency:precision)):[format(side),format(oi,whole)];
        const tr=node("tr",undefined,selected?"option-atm":"");
        const makeCells=(values,side)=>values.map((value,index)=>{
          const valueCell=cell("td",value,side);
          if(greekMode)valueCell.dataset.label=greekColumns[index][1];
          return valueCell;
        });
        const calls=makeCells(values(row.call,row.callGreeks,row.callOi),"side-call");
        const puts=makeCells(values(row.put,row.putGreeks,row.putOi),"side-put");
        if(!greekMode)premiumCells.push({row,call:calls[0],put:puts[0]});
        const call=contractCell(row.callKey,"CE",row.strike,callType,underlying,snapshot?.expiry);
        const put=contractCell(row.putKey,"PE",row.strike,putType,underlying,snapshot?.expiry);
        call.classList.add("side-call");put.classList.add("side-put");
        tr.append(call,...calls,cell("th",format(row.strike),"option-strike","row"),...puts,put);
        return tr;
      }));
    }
    function mode(value){
      greekMode=value;
      wrap.classList.toggle("option-greek-view",value);
      prices.setAttribute("aria-pressed",String(!value));greeks.setAttribute("aria-pressed",String(value));
      buildHead();renderRows();
    }
    function showSide(side){
      wrap.dataset.side=side;
      callMode.setAttribute("aria-pressed",String(side==="call"));
      putMode.setAttribute("aria-pressed",String(side==="put"));
      wrap.scrollLeft=0;
    }
    function animateRows(){
      if(!matchMedia("(max-width: 720px) and (prefers-reduced-motion: no-preference)").matches)return;
      body.getAnimations().forEach(animation=>animation.cancel());
      body.animate([{opacity:.6,transform:"translateY(4px)"},{opacity:1,transform:"translateY(0)"}],
        {duration:180,easing:"ease-out"});
    }
    prices.onclick=()=>{if(greekMode){mode(false);animateRows();}};
    greeks.onclick=()=>{if(!greekMode){mode(true);animateRows();}};
    windowSelect.onchange=()=>{renderRows();animateRows();};
    callMode.onclick=()=>{if(wrap.dataset.side!=="call"){showSide("call");animateRows();}};
    putMode.onclick=()=>{if(wrap.dataset.side!=="put"){showSide("put");animateRows();}};
    showSide("call");
    mode(false);
    return {
      render(data,name=""){
        snapshot=data;
        underlying=name;
        summary.replaceChildren(...[["Spot",data?.spot],["ATM strike",data?.atmStrike],["ATM PCR",data?.atmPcr],["Expiry PCR",data?.pcr]].map(([label,value])=>{
          const metric=node("div",undefined,"option-metric");metric.append(node("span",label),node("strong",format(value)));return metric;
        }));
        windowSelect.disabled=data?.atmStrike==null;
        toolbar.hidden=!data?.chain?.length;wrap.hidden=toolbar.hidden;
        renderRows();
      },
      refreshPrices(){
        for(const {row,call,put} of premiumCells){
          call.textContent=format(row.call);
          put.textContent=format(row.put);
        }
      }
    };
  }
  window.marketOptionChain={mount,note};
})();
