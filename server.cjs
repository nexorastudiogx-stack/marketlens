"use strict";
const http=require("node:http");
const fs=require("node:fs/promises");
const path=require("node:path");
const {randomBytes}=require("node:crypto");
const {serveStream}=require("./lib/stream.cjs");
const vault=require("./lib/token-vault.cjs");
const routes={"/api/market":require("./api/market"),"/api/catalog":require("./api/catalog"),"/api/research":require("./api/research")};
const files={"/":["index.html","text/html; charset=utf-8"],"/index.html":["index.html","text/html; charset=utf-8"],"/app.js":["app.js","text/javascript; charset=utf-8"],"/candles.js":["candles.js","text/javascript; charset=utf-8"],"/instrument":["instrument.html","text/html; charset=utf-8"],"/detail.js":["detail.js","text/javascript; charset=utf-8"],"/discovery.js":["discovery.js","text/javascript; charset=utf-8"],"/style.css":["style.css","text/css; charset=utf-8"],"/setup":["setup.html","text/html; charset=utf-8"],"/setup.js":["setup.js","text/javascript; charset=utf-8"]};
files["/option-chain.js"]=["option-chain.js","text/javascript; charset=utf-8"];
files["/paper-trades.js"]=["paper-trades.js","text/javascript; charset=utf-8"];
files["/app-shell.js"]=["app-shell.js","text/javascript; charset=utf-8"];
files["/setup-scanner.js"]=["setup-scanner.js","text/javascript; charset=utf-8"];
files["/paper-alerts"]=["paper-alerts.html","text/html; charset=utf-8"];
files["/paper-alerts.js"]=["paper-alerts.js","text/javascript; charset=utf-8"];
files["/paper-alerts-sw.js"]=["paper-alerts-sw.js","text/javascript; charset=utf-8"];
files["/market-lens.webmanifest"]=["market-lens.webmanifest","application/manifest+json"];
routes["/api/paper-alerts"]=(_request,response)=>response.status(503).json({message:"Phone alerts are available on the hosted Market Lens."});
const port=Number(process.env.PORT)||4187;
let boundPort=port;
const nonce=randomBytes(32).toString("hex");
let remembered=false;

function json(response,code,value){
  response.writeHead(code,{"Content-Type":"application/json","Cache-Control":"no-store"});
  response.end(JSON.stringify(value));
}
async function setup(request,response){
  if(request.method==="GET")return json(response,200,{nonce,connected:Boolean(process.env.UPSTOX_ACCESS_TOKEN),remembered,canRemember:vault.available});
  if(request.method!=="POST"||request.headers.origin!=="http://"+request.headers.host||
    request.headers["x-market-lens-setup"]!==nonce||request.headers["content-type"]!=="application/json"){
    return json(response,403,{message:"Open the local setup page to connect."});
  }
  let body="";
  for await(const chunk of request){
    body+=chunk;
    if(body.length>8192)return json(response,413,{message:"Token is too long."});
  }
  let token, remember;
  try{const data=JSON.parse(body);token=data.token?.trim();remember=data.remember===true;}catch{}
  if(typeof token!=="string"||!vault.tokenPattern.test(token)){
    return json(response,400,{message:"Paste the complete Analytics Token from Upstox."});
  }
  try{
    const upstream=await fetch("https://api.upstox.com/v3/market-quote/quotes?instrument_key=NSE_INDEX%7CNifty+50",{
      headers:{Authorization:"Bearer "+token,Accept:"application/json"},
      signal:AbortSignal.timeout(8000)
    });
    if(!upstream.ok){
      return json(response,502,{message:upstream.status===401||upstream.status===403?
        "Upstox rejected this token. Check that you copied your active Analytics Token.":
        "Upstox could not verify the token right now. Try again shortly."});
    }
    const reply=await upstream.json();
    if(reply.status!=="success"||!Object.values(reply.data||{}).some(quote=>Number.isFinite(quote.last_price))){
      return json(response,502,{message:"Upstox did not return a valid Nifty 50 quote."});
    }
    process.env.UPSTOX_ACCESS_TOKEN=token;
    process.env.MARKET_PRIVATE_ACCESS="confirmed";
    try{
      if(remember&&vault.available){await vault.write(token);remembered=true;}
      else {await vault.forget();remembered=false;}
      return json(response,200,{message:"Upstox quote verified. Opening Market Lens.",redirect:true});
    }catch{
      return json(response,200,{message:"Connected for this session. Windows could not update saved sign-in. Open the dashboard to continue.",redirect:false});
    }
  }catch{
    return json(response,502,{message:"The local server could not reach Upstox. Check connectivity and try again."});
  }
}
const server=http.createServer(async(request,response)=>{
  try{
    if(!["127.0.0.1:"+boundPort,"localhost:"+boundPort].includes(request.headers.host)){response.writeHead(403);response.end();return;}
    const route=new URL(request.url,"http://localhost").pathname;
    if(route==="/api/local-setup"){await setup(request,response);return;}
    if(route==="/api/stream"&&request.method==="GET"){await serveStream(request,response);return;}
    if(routes[route]){
      response.status=function(code){this.statusCode=code;return this;};
      response.json=function(value){this.setHeader("Content-Type","application/json");this.end(JSON.stringify(value));};
      await routes[route](request,response);
      return;
    }
    if(!files[route]||request.method!=="GET"){response.writeHead(404);response.end();return;}
    const [file,mime]=files[route];
    response.writeHead(200,{"Content-Type":mime,"Cache-Control":"no-store",
      "Content-Security-Policy":"default-src 'self'; script-src 'self'"+(route==="/setup"?"":" https://unpkg.com")+"; style-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"});
    response.end(await fs.readFile(path.join(__dirname,file)));
  }catch{
    if(!response.headersSent)response.writeHead(500);
    response.end();
  }
});
const maxPort=process.env.MARKET_OPEN_SETUP==="1"?Math.min(port+12,65535):port;
function tryListen(candidate){
  boundPort=candidate;
  server.listen(candidate,"127.0.0.1");
}
server.on("error",error=>{
  if((error.code==="EADDRINUSE"||error.code==="EACCES")&&boundPort<maxPort){
    tryListen(boundPort+1);
    return;
  }
  console.error("Market Lens could not start on port "+boundPort+" ("+error.code+").");
  process.exitCode=1;
});
server.on("listening",()=>{
  const home="http://127.0.0.1:"+boundPort;
  const url=home+(process.env.UPSTOX_ACCESS_TOKEN?"/":"/setup");
  console.log("Market Lens: "+url);
  console.log("Keep this window open.");
  if(process.platform==="win32"&&process.env.MARKET_OPEN_SETUP==="1"&&process.env.MARKET_NO_BROWSER!=="1"){
    const app=require("node:child_process").spawn("rundll32.exe",["url.dll,FileProtocolHandler",url],{detached:true,stdio:"ignore",windowsHide:true});
    app.on("error",()=>console.log("Open the address above in your browser."));
    app.unref();
  }
});
async function start(){
  if(!process.env.UPSTOX_ACCESS_TOKEN){
    const token=await vault.read();
    if(token){
      process.env.UPSTOX_ACCESS_TOKEN=token;
      process.env.MARKET_PRIVATE_ACCESS="confirmed";
      remembered=true;
    }
  }
  tryListen(port);
}
void start();
