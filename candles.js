"use strict";
(() => {
  const plot=document.getElementById("candlePlot");
  const message=document.getElementById("chartMessage");
  const status=document.getElementById("chartStatus");
  const source=document.getElementById("chartSource");
  const connect=document.getElementById("chartConnect");
  const attribution=document.getElementById("chartAttribution");
  let active="", request, chart, candleSeries, canvas, data=[], overlay=[], overlayLines=[];
  function display(text,canConnect=false){
    status.textContent=text;message.hidden=false;
    connect.hidden=!canConnect;
    source.textContent="Upstox candles";
  }
  function clear(){
    chart?.remove();chart=undefined;candleSeries=undefined;overlayLines=[];canvas=undefined;plot.replaceChildren();
  }
  const number=new Intl.NumberFormat("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const ist=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hour12:false,month:"short",day:"numeric"});
  function label(point){
    if(typeof point==="number")return ist.format(point*1000);
    return typeof point==="string"?point.slice(0,10):point?.year+"-"+String(point?.month).padStart(2,"0")+"-"+String(point?.day).padStart(2,"0");
  }
  function paint(){
    if(!canvas||!data.length||!plot.clientWidth)return;
    const w=plot.clientWidth,h=plot.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
    canvas.width=w*dpr;canvas.height=h*dpr;
    const c=canvas.getContext("2d");c.scale(dpr,dpr);c.font="11px Segoe UI, sans-serif";
    const bars=data.slice(-Math.max(10,Math.floor((w-91)/7)));
    const tradePrices=overlay.filter(level=>level.title).map(level=>level.price);
    const min=Math.min(...bars.map(bar=>bar.low),...tradePrices),max=Math.max(...bars.map(bar=>bar.high),...tradePrices);
    const pad=Math.max((max-min)*.1,max*.0001,.01);
    const y=value=>14+(max+pad-value)/(max-min+2*pad)*(h-52);
    const xStart=11,right=w-84,step=(right-xStart)/bars.length;
    for(let i=0;i<=4;i++){
      const value=max+pad-i*(max-min+2*pad)/4, yy=y(value);
      c.strokeStyle="#e8dff1";c.beginPath();c.moveTo(xStart,yy);c.lineTo(right,yy);c.stroke();
      c.fillStyle="#655776";c.fillText(number.format(value),right+6,yy+4);
    }
    bars.forEach((bar,i)=>{
      const x=xStart+step*(i+.5);
      c.strokeStyle=c.fillStyle=bar.close>=bar.open?"#1a8263":"#b74864";
      c.beginPath();c.moveTo(x,y(bar.high));c.lineTo(x,y(bar.low));c.stroke();
      const width=Math.max(1,Math.min(step*.62,14));
      c.fillRect(x-width/2,Math.min(y(bar.open),y(bar.close)),width,Math.max(1,Math.abs(y(bar.open)-y(bar.close))));
    });
    c.setLineDash([4,4]);
    for(const {price,title,color} of overlay){
      if(price<min||price>max)continue;
      const lineY=y(price);
      c.strokeStyle=color||"#765bab";
      c.beginPath();c.moveTo(xStart,lineY);c.lineTo(right,lineY);c.stroke();
      if(title){
        const text=title+" "+number.format(price);
        c.fillStyle="#fdfbff";c.fillRect(xStart,lineY-13,c.measureText(text).width+8,13);
        c.fillStyle=color;c.fillText(text,xStart+4,lineY-2);
      }
    }
    c.setLineDash([]);
    c.fillStyle="#655776";
    const dates=w>620?4:2;
    for(let i=0;i<dates;i++){
      const index=Math.round(i*(bars.length-1)/(dates-1));
      const text=label(bars[index].time);
      const x=xStart+index*step;
      c.fillText(text,Math.min(x,right-c.measureText(text).width),h-14);
    }
  }
  new ResizeObserver(paint).observe(plot);
  function render(){
    clear();
    const tv=window.LightweightCharts;
    if(tv?.createChart&&tv.CandlestickSeries){
      try{
        const intraday=typeof data[0].time==="number";
        chart=tv.createChart(plot,{
          autoSize:true,
          layout:{background:{type:"solid",color:"#fdfbff"},textColor:"#655776",attributionLogo:true},
          grid:{vertLines:{color:"#e8dff1"},horzLines:{color:"#e8dff1"}},
          rightPriceScale:{borderColor:"#d6c8e7"},
          timeScale:{timeVisible:intraday,borderColor:"#d6c8e7",...(intraday?{tickMarkFormatter:label}:{})},
          localization:{timeFormatter:point=>label(point)}
        });
        const series=chart.addSeries(tv.CandlestickSeries,{upColor:"#1a8263",downColor:"#b74864",borderVisible:false,wickUpColor:"#1a8263",wickDownColor:"#b74864"});
        candleSeries=series;series.setData(data);drawLevels();
        chart.timeScale().fitContent();
        attribution.textContent="Lightweight Charts™ by TradingView";
        return;
      }catch{clear();}
    }
    attribution.textContent="Open full charts on TradingView";
    canvas=document.createElement("canvas");plot.append(canvas);paint();
  }
  async function show(key,period,name){
    const id=(key||name)+"|"+period;
    if(id===active&&!message.hidden&&request)return;
    if(id===active&&message.hidden)return;
    active=id;request?.abort();request=undefined;clear();data=[];overlay=[];
    if(location.protocol==="file:"){display("Start the local Market Lens server to load exchange candles.");return;}
    if(!key){display("No Upstox chart key is available for "+name+". Choose a listed contract in the scanner.");return;}
    display("Loading "+name+" candles…");
    const controller=new AbortController();request=controller;
    try{
      const url=new URL("/api/market",location.origin);
      url.search=new URLSearchParams({action:"candles",key,period});
      const response=await fetch(url,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]),cache:"no-store"});
      const payload=await response.json();
      if(request!==controller)return;
      if(!response.ok){const error=payload.message||"The quote server could not load candles.";display(error,response.status===503||/token|access/i.test(error));window.dispatchEvent(new CustomEvent("market-candles",{detail:{period,error}}));return;}
      if(!Array.isArray(payload.candles)||!payload.candles.length){const error="Upstox returned no candles for this symbol and interval.";display(error);window.dispatchEvent(new CustomEvent("market-candles",{detail:{period,error}}));return;}
      data=payload.candles;
      source.textContent=payload.partial?"Upstox candles · partial history": "Upstox candles";
      render();message.hidden=true;window.dispatchEvent(new CustomEvent("market-candles",{detail:{period,analysis:payload.analysis,partial:payload.partial}}));
    }catch{
      if(request===controller){const error="Could not load market candles. Switch timeframe or reload the dashboard.";display(error);window.dispatchEvent(new CustomEvent("market-candles",{detail:{period,error}}));}
    }finally{if(request===controller)request=undefined;}
  }
  function drawLevels(){
    if(!candleSeries)return;
    for(const line of overlayLines)candleSeries.removePriceLine(line);
    const tradePrices=overlay.filter(level=>level.title).map(level=>level.price);
    candleSeries.applyOptions({autoscaleInfoProvider:original=>{
      const info=original();
      if(!info?.priceRange||!tradePrices.length)return info;
      return {...info,priceRange:{minValue:Math.min(info.priceRange.minValue,...tradePrices),maxValue:Math.max(info.priceRange.maxValue,...tradePrices)}};
    }});
    overlayLines=overlay.map(level=>candleSeries.createPriceLine({price:level.price,color:level.color||"#765bab",
      lineWidth:level.title?2:1,lineStyle:2,axisLabelVisible:true,title:level.title||(level.ratio*100).toFixed(1)+"%"}));
  }
  window.marketCandles={show,setLevels(levels){overlay=levels.filter(level=>Number.isFinite(level.price));drawLevels();paint();}};

})();
