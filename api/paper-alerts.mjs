import { configured, enqueueMonitor, loadLedger, segment, validLedger } from "../lib/paper-ledger.mjs";
import { claimPair,hash,loadDevices,loadVapid,makePair,removeDevices,saveDevice,sendPush,subscriptionData,validSecret } from "../lib/paper-push.mjs";

const json=(value,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
export default {async fetch(request){
  if(!configured())return json({message:"Cloud paper alerts are unavailable."},503);
  try{
    if(request.method==="GET")return json({publicKey:(await loadVapid()).publicKey});
    if(request.method!=="POST")return json({message:"Method not allowed."},405);
    if(request.headers.get("origin")!==new URL(request.url).origin)return json({message:"Open Market Lens to manage paper alerts."},403);
    const raw=await request.text();
    if(raw.length>4096)return json({message:"Request is too large."},413);
    let body;
    try{body=JSON.parse(raw);}catch{return json({message:"Invalid request."},400);}
    const owner=request.headers.get("x-paper-ledger");
    const ownLedger=validSecret(owner)?hash(owner):null;
    if(body.action==="pair"){
      if(!ownLedger)return json({message:"Paper ledger identity missing."},401);
      return json({code:await makePair(ownLedger)});
    }
    if(!validSecret(body.deviceToken))return json({message:"Alert device identity missing."},401);
    const device=hash(body.deviceToken);
    if(body.action==="subscribe"){
      const subscription=subscriptionData(body.subscription);
      if(!subscription)return json({message:"This browser's push service is unsupported."},400);
      let id=body.code?await claimPair(body.code,device):ownLedger;
      if(!body.code&&validLedger(body.ledger)&&body.ledger!==ownLedger){
        id=(await loadDevices(body.ledger)).some(row=>row.tokenHash===device)?body.ledger:null;
      }
      if(!id)return json({message:"Pairing code expired or invalid. Generate a new code."},400);
      await saveDevice(id,device,subscription);
      const {positions}=await loadLedger(id);
      if(positions.some(row=>row.closedAt==null))await enqueueMonitor(id,Date.now(),`alerts-${Math.floor(Date.now()/segment)}`);
      return json({ledger:id});
    }
    if(!validLedger(body.ledger))return json({message:"Invalid alert device registration."},400);
    if(body.action==="unsubscribe"){
      await removeDevices(body.ledger,new Set([device]));return json({ok:true});
    }
    if(body.action==="test"){
      const active=(await loadDevices(body.ledger)).find(row=>row.tokenHash===device);
      if(!active)return json({message:"Enable alerts on this device first."},404);
      const result=await sendPush(active.subscription,{title:"Market Lens · Test alert",body:"Paper trade alerts are active on this device.",url:"/paper-alerts",tag:"paper-alert-test"});
      if(result==="gone"){
        await removeDevices(body.ledger,new Set([device]));
        return json({message:"This notification subscription expired. Enable it again."},410);
      }
      return json({ok:true});
    }
    return json({message:"Unknown alerts action."},400);
  }catch(error){
    console.error("Paper alerts:",error.name);
    return json({message:"Paper alerts are temporarily unavailable. Please retry."},503);
  }
}};
