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
  function mount(container){
    const toolbar=node("div",undefined,"option-toolbar");
    const toggles=node("div",undefined,"pills option-modes");
    toggles.setAttribute("role","group");toggles.setAttribute("aria-label","Option chain columns");
    const prices=node("button","Prices & OI"),greeks=node("button","Greeks");
    prices.type=greeks.type="button";toggles.append(prices,greeks);
    const windowSelect=node("select");
    windowSelect.add(new Option("Near ATM","near"));windowSelect.add(new Option("All strikes","all"));
    const windowLabel=node("label","Strikes ");windowLabel.append(windowSelect);
    const summary=node("div",undefined,"option-summary");
    toolbar.append(toggles,windowLabel);
    const wrap=node("div",undefined,"table-wrap option-table-wrap");
    wrap.tabIndex=0;wrap.setAttribute("aria-label","Scrollable option chain strikes");
    const table=node("table",undefined,"option-table"),head=node("thead"),body=node("tbody");
    table.setAttribute("aria-label","Call and put contracts by strike");
    table.append(head,body);wrap.append(table);container.append(summary,toolbar,wrap);
    let snapshot=null,greekMode=false;
    function buildHead(){
      const names=greekMode?greekColumns.map(([,label])=>label):["LTP","Open interest"];
      const top=node("tr"),bottom=node("tr");
      const calls=cell("th","Calls (CE)","option-calls","colgroup");calls.colSpan=names.length+1;
      const strike=cell("th","Strike","option-strike","col");strike.rowSpan=2;
      const puts=cell("th","Puts (PE)","option-puts","colgroup");puts.colSpan=names.length+1;
      top.append(calls,strike,puts);
      for(const label of ["Type",...names,...names,"Type"])bottom.append(cell("th",label,undefined,"col"));
      head.replaceChildren(top,bottom);
    }
    function renderRows(){
      const {chain=[],atmStrike=null}=snapshot||{};
      const atmIndex=chain.findIndex(row=>row.strike===atmStrike);
      const rows=windowSelect.value==="near"&&atmIndex>=0?chain.slice(Math.max(0,atmIndex-7),atmIndex+8):chain;
      body.replaceChildren(...rows.map(row=>{
        const selected=row.strike===atmStrike;
        const callType=atmStrike===null?"—":selected?"ATM":row.strike<atmStrike?"ITM":"OTM";
        const putType=atmStrike===null?"—":selected?"ATM":row.strike>atmStrike?"ITM":"OTM";
        const values=(side,sideGreeks,oi)=>greekMode?greekColumns.map(([name])=>format(sideGreeks?.[name],name==="iv"?currency:precision)):[format(side),format(oi,whole)];
        const tr=node("tr",undefined,selected?"option-atm":"");
        tr.append(cell("td",callType,"option-type type-"+callType),...values(row.call,row.callGreeks,row.callOi).map(value=>cell("td",value)),
          cell("th",format(row.strike),"option-strike","row"),...values(row.put,row.putGreeks,row.putOi).map(value=>cell("td",value)),cell("td",putType,"option-type type-"+putType));
        return tr;
      }));
    }
    function mode(value){
      greekMode=value;
      prices.setAttribute("aria-pressed",String(!value));greeks.setAttribute("aria-pressed",String(value));
      buildHead();renderRows();
    }
    prices.onclick=()=>mode(false);greeks.onclick=()=>mode(true);windowSelect.onchange=renderRows;
    mode(false);
    return {
      render(data){
        snapshot=data;
        summary.replaceChildren(...[["Spot",data?.spot],["ATM strike",data?.atmStrike],["ATM PCR",data?.atmPcr],["Expiry PCR",data?.pcr]].map(([label,value])=>{
          const metric=node("div",undefined,"option-metric");metric.append(node("span",label),node("strong",format(value)));return metric;
        }));
        windowSelect.disabled=data?.atmStrike==null;
        toolbar.hidden=!data?.chain?.length;wrap.hidden=toolbar.hidden;
        renderRows();
      },
      refreshPrices(){if(!greekMode)renderRows();}
    };
  }
  window.marketOptionChain={mount,note};
})();
