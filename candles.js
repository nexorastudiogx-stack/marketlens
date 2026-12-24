"use strict";
(() => {
  const plot=document.getElementById("candlePlot");
  const message=document.getElementById("chartMessage");
  const status=document.getElementById("chartStatus");
  const source=document.getElementById("chartSource");
  const connect=document.getElementById("chartConnect");
  const attribution=document.getElementById("chartAttribution");
  let active="", request, chart, canvas, data=[], resolution="1D";
  function display(text,canConnect=false){
    status.textContent=text;message.hidden=false;
    connect.hidden=!canConnect;
    source.textContent="Upstox candles";
  }
  function clear(){
    chart?.remove();chart=undefined;canvas=undefined;plot.replaceChildren();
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
    const min=Math.min(...bars.map(bar=>bar.low)),max=Math.max(...bars.map(bar=>bar.high));
    const pad=Math.max((max-min)*.1,max*.0001,.01);
    const y=value=>14+(max+pad-value)/(max-min+2*pad)*(h-52);
    const xStart=11,right=w-84,step=(right-xStart)/bars.length;
    for(let i=0;i<=4;i++){
      const value=max+pad-i*(max-min+2*pad)/4, yy=y(value);
      c.strokeStyle="#25324a";c.beginPath();c.moveTo(xStart,yy);c.lineTo(right,yy);c.stroke();
      c.fillStyle="#a1acc0";c.fillText(number.format(value),right+6,yy+4);
    }
    bars.forEach((bar,i)=>{
      const x=xStart+step*(i+.5);
      c.strokeStyle=c.fillStyle=bar.close>=bar.open?"#5bd9c8":"#f08d9d";
      c.beginPath();c.moveTo(x,y(bar.high));c.lineTo(x,y(bar.low));c.stroke();
      const width=Math.max(1,Math.min(step*.62,14));
      c.fillRect(x-width/2,Math.min(y(bar.open),y(bar.close)),width,Math.max(1,Math.abs(y(bar.open)-y(bar.close))));
    });
    c.fillStyle="#a1acc0";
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
        chart=tv.createChart(plot,{
          autoSize:true,
          layout:{background:{type:"solid",color:"#0b111e"},textColor:"#a1acc0",attributionLogo:true},
          grid:{vertLines:{color:"#202c3e"},horzLines:{color:"#202c3e"}},
          rightPriceScale:{borderColor:"#31435d"},
          timeScale:{timeVisible:resolution==="1H",borderColor:"#31435d",...(resolution==="1H"?{tickMarkFormatter:point=>label(point)}:{})},
          localization:{timeFormatter:point=>label(point)}
        });
        const series=chart.addSeries(tv.CandlestickSeries,{upColor:"#5bd9c8",downColor:"#f08d9d",borderVisible:false,wickUpColor:"#5bd9c8",wickDownColor:"#f08d9d"});
        series.setData(data);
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
    active=id;request?.abort();request=undefined;clear();data=[];
    if(location.protocol==="file:"){display("Start the local Market Lens server to load exchange candles.");return;}
    if(!key){display("No Upstox chart key is available for "+name+". Choose a listed contract in the scanner.");return;}
    resolution=period;
    display("Loading "+name+" candles…");
    const controller=new AbortController();request=controller;
    try{
      const url=new URL("/api/market",location.origin);
      url.search=new URLSearchParams({action:"candles",key,period});
      const response=await fetch(url,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]),cache:"no-store"});
      const payload=await response.json();
      if(request!==controller)return;
      if(!response.ok){display(payload.message||"The quote server could not load candles.",response.status===503||/token|access/i.test(payload.message||""));return;}
      if(!Array.isArray(payload.candles)||!payload.candles.length){display("Upstox returned no candles for this symbol and interval.");return;}
      data=payload.candles;
      source.textContent=payload.partial?"Upstox candles · partial history": "Upstox candles";
      render();message.hidden=true;
    }catch{
      if(request===controller)display("Could not load market candles. Switch timeframe or reload the dashboard.");
    }finally{if(request===controller)request=undefined;}
  }
  window.marketCandles={show};
})();
