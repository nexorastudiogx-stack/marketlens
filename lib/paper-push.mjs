import { createHash, randomBytes } from "node:crypto";
import { send } from "@vercel/queue";
import webPush from "web-push";
import { readPrivate, writePrivate } from "./paper-ledger.mjs";

export const hash=value=>createHash("sha256").update(value).digest("hex");
export const validSecret=value=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
const keysPath="paper-push/vapid.json";
let keyPromise;
export function loadVapid(){
  if(!keyPromise)keyPromise=writePrivate(keysPath,null,current=>current||webPush.generateVAPIDKeys()).catch(error=>{
    keyPromise=null;throw error;
  });
  return keyPromise;
}
function pushEndpoint(endpoint){
  if(typeof endpoint!=="string"||endpoint.length>2000)return false;
  try{
    const url=new URL(endpoint),host=url.hostname;
    return url.protocol==="https:"&&!url.port&&!url.username&&!url.password&&!url.hash&&
      (host==="fcm.googleapis.com"||host==="updates.push.services.mozilla.com"||host==="web.push.apple.com"||
        host.endsWith(".push.apple.com")||host.endsWith(".notify.windows.com"));
  }catch{return false;}
}
function decodedKey(value,bytes){return typeof value==="string"&&/^[A-Za-z0-9_-]+$/.test(value)&&Buffer.from(value,"base64url").length===bytes;}
export function subscriptionData(value){
  if(!pushEndpoint(value?.endpoint)||!decodedKey(value?.keys?.p256dh,65)||!decodedKey(value?.keys?.auth,16))return null;
  return {endpoint:value.endpoint,keys:{p256dh:value.keys.p256dh,auth:value.keys.auth}};
}
const devicesPath=id=>`paper-push/devices/${id}.json`;
export const loadDevices=async id=>(await readPrivate(devicesPath(id),[])).value;
export const removeDevices=(id,tokens)=>writePrivate(devicesPath(id),[],current=>
  current.some(device=>tokens.has(device.tokenHash))?current.filter(device=>!tokens.has(device.tokenHash)):current);
export async function saveDevice(id,tokenHash,subscription){
  await writePrivate(devicesPath(id),[],current=>{
    const enabledAt=current.find(device=>device.tokenHash===tokenHash)?.enabledAt??Date.now();
    const others=current.filter(device=>device.tokenHash!==tokenHash&&device.subscription.endpoint!==subscription.endpoint);
    if(others.length>=10)throw new Error("Paper alerts device limit reached.");
    return [...others,{tokenHash,subscription,enabledAt}];
  });
}
const pairPath=code=>`paper-push/pair/${hash(code)}.json`;
export async function makePair(id){
  const code=randomBytes(16).toString("base64url");
  await writePrivate(pairPath(code),null,current=>current||{id,expires:Date.now()+600000,usedBy:null},{ttlDays:1});
  return code;
}
export async function claimPair(code,tokenHash){
  if(typeof code!=="string"||!/^[A-Za-z0-9_-]{22}$/.test(code))return null;
  const result=await writePrivate(pairPath(code),null,current=>{
    if(!current||current.expires<Date.now()||current.usedBy)return current;
    return {...current,usedBy:tokenHash};
  },{ttlDays:1});
  return result?.expires>=Date.now()&&result.usedBy===tokenHash?result.id:null;
}
const currency=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"});
export function exitMessage(position){
  const delta=position.exit-position.entry;
  const pnl=delta===0?0:delta*position.units*(position.side==="Long"?1:-1);
  const query=new URLSearchParams({key:position.key,name:position.name,side:/\bPE\b/.test(position.name)?"PE":"CE"});
  return {title:`${position.name} · ${position.exitReason}`,body:`Exit ${currency.format(position.exit)} · Realized P&L ${currency.format(pnl)}`,
    url:`/instrument?${query}`,tag:`paper-exit-${position.id}`};
}
export async function sendPush(subscription,payload,topic){
  if(!subscriptionData(subscription))return "gone";
  const {publicKey,privateKey}=await loadVapid();
  try{
    await webPush.sendNotification(subscription,JSON.stringify(payload),{
      vapidDetails:{subject:"https://marketlens1.vercel.app/",publicKey,privateKey},TTL:7200,urgency:"high",timeout:8000,
      ...(topic?{topic}:{})
    });
    return "sent";
  }catch(error){
    if([400,404,410].includes(error.statusCode))return "gone";
    throw error;
  }
}
export async function enqueuePaperAlerts(id,positions){
  const pending=positions.filter(position=>position.exitAlert?.pending);
  await Promise.all(pending.map(position=>send("market-lens-paper-notifications",{id,positionId:position.id},
    {idempotencyKey:`paper-exit-${id}-${position.id}`,retentionSeconds:86400})));
}
