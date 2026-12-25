"use strict";
// Upstox V3 FeedResponse, Feed and LTPC. The stream subscribes in LTPC mode.
const {randomUUID}=require("node:crypto");
function fields(buffer){
  const result=new Map();
  let i=0;
  function varint(){
    let value=0n;
    for(let shift=0n;shift<70n && i<buffer.length;shift+=7n){
      const byte=buffer[i++];
      value|=BigInt(byte&127)<<shift;
      if(byte<128)return Number(value);
    }
    throw Error("Invalid protobuf varint");
  }
  while(i<buffer.length){
    const tag=varint(), field=Math.floor(tag/8), wire=tag%8;
    if(!field)throw Error("Invalid protobuf field");
    let value;
    if(wire===0)value=varint();
    else if(wire===1){value=buffer.readDoubleLE(i);i+=8;}
    else if(wire===2){
      const length=varint();
      if(length>buffer.length-i)throw Error("Invalid protobuf length");
      value=buffer.subarray(i,i+length);i+=length;
    }else if(wire===5){i+=4;if(i>buffer.length)throw Error("Invalid protobuf width");continue;}
    else throw Error("Unsupported protobuf wire type");
    if(!result.has(field))result.set(field,[]);
    result.get(field).push(value);
  }
  return result;
}
const first=(map,index)=>map.get(index)?.[0];
function decode(buffer){
  const response=fields(buffer);
  return (response.get(2)||[]).flatMap(entry=>{
    const pair=fields(entry);
    const key=first(pair,1)?.toString("utf8");
    const feed=first(pair,2);
    if(!key||!feed)return [];
    const ltpc=first(fields(feed),1);
    if(!ltpc)return [];
    const values=fields(ltpc), price=first(values,1), tradeTime=first(values,2), close=first(values,4);
    if(!Number.isFinite(price)||price<=0)return [];
    return [{key,price,tradeTime:Number.isFinite(tradeTime)&&tradeTime>0?tradeTime:null,change:close>0?100*(price-close)/close:null}];
  });
}
async function serveStream(request,response,{maxMs=0}={}){
  const token=process.env.UPSTOX_ACCESS_TOKEN;
  if(!token||process.env.MARKET_PRIVATE_ACCESS!=="confirmed"){response.writeHead(503);response.end();return;}
  const params=new URL(request.url,"http://localhost").searchParams;
  const input=params.getAll("key"),allTicks=params.get("ticks")==="all";
  const keys=[...new Set(input)];
  if(!keys.length||keys.length>500||keys.some(key=>!/^(NSE|BSE|MCX)_(EQ|FO|INDEX)\|[\p{L}\p{N} ._&-]{1,80}$/u.test(key))){response.writeHead(400);response.end();return;}
  response.writeHead(200,{"Content-Type":"text/event-stream","Cache-Control":"private, no-store, no-transform","Connection":"keep-alive"});
  function send(event,data){if(!response.destroyed)response.write("event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n");}
  let socket, closed=false, flushTimer, heartbeat, connectTimer, usable=false;
  const buffer=new Map();
  let ticks=[];
  function flush(){
    if(ticks.length){send("quotes",ticks);ticks=[];}
    if(buffer.size){send("quotes",[...buffer.values()]);buffer.clear();}
  }
  const wanted=new Set(keys);
  const controller=new AbortController();
  const rollover=maxMs?setTimeout(()=>{flush();send("feed",{state:"rollover"});close();},maxMs):null;
  function close(){
    if(closed)return;
    closed=true;controller.abort();
    clearInterval(heartbeat);clearInterval(flushTimer);clearTimeout(connectTimer);clearTimeout(rollover);
    if(socket&&socket.readyState<2)socket.close();
    if(!response.destroyed)response.end();
  }
  function fail(){if(!closed){flush();send("feed",{state:"fallback"});close();}}
  response.on("close",close);
  send("feed",{state:"connecting"});
  heartbeat=setInterval(()=>{if(!response.destroyed)response.write(": heartbeat\n\n");},12000);
  try{
    const authorization=await fetch("https://api.upstox.com/v3/feed/market-data-feed/authorize",{
      headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])
    });
    if(!authorization.ok)throw Error("Upstox authorization refused");
    const destination=new URL((await authorization.json()).data.authorized_redirect_uri);
    if(destination.protocol!=="wss:"||!(destination.hostname==="upstox.com"||destination.hostname.endsWith(".upstox.com")))throw Error("Unexpected Upstox WebSocket URL");
    if(closed)return;
    socket=new WebSocket(destination);
    socket.binaryType="arraybuffer";
    connectTimer=setTimeout(fail,12000);
    socket.addEventListener("open",()=>{
      socket.send(Buffer.from(JSON.stringify({guid:randomUUID(),method:"sub",data:{mode:"ltpc",instrumentKeys:keys}})));
    });
    socket.addEventListener("message",event=>{
      try{
        if(!(event.data instanceof ArrayBuffer))return;
        for(const tick of decode(Buffer.from(event.data))){
          if(!wanted.has(tick.key))continue;
          if(allTicks)ticks.push(tick);
          else buffer.set(tick.key,tick);
        }
        if((ticks.length||buffer.size)&&!usable){usable=true;clearTimeout(connectTimer);send("feed",{state:"streaming"});}
      }catch{fail();}
    });
    socket.addEventListener("close",fail);
    socket.addEventListener("error",fail);
    flushTimer=setInterval(flush,250);
  }catch{fail();}
}
module.exports={serveStream,decode};
