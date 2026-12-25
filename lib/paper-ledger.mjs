import { get, put, BlobPreconditionFailedError } from "@vercel/blob";
import { send } from "@vercel/queue";
import { sessionWake } from "./paper-state.mjs";

export const configured=()=>process.env.VERCEL_ENV==="production"&&process.env.MARKET_PRIVATE_ACCESS==="confirmed"&&Boolean(process.env.BLOB_STORE_ID&&process.env.UPSTOX_ACCESS_TOKEN);
export const validLedger=id=>typeof id==="string"&&/^[a-f0-9]{64}$/.test(id);
export const segment=120000;
const path=id=>`paper-ledgers/${id}.json`;
export async function readPrivate(pathname,fallback){
  const result=await get(pathname,{access:"private",useCache:false});
  if(!result)return {value:fallback,etag:null};
  return {value:await new Response(result.stream).json(),etag:result.blob.etag};
}
export async function writePrivate(pathname,fallback,transform,options={}){
  for(let attempt=0;attempt<5;attempt++){
    const {value,etag}=await readPrivate(pathname,fallback);
    const next=transform(value);
    if(next===value)return value;
    try{
      await put(pathname,JSON.stringify(next),{access:"private",contentType:"application/json",
        addRandomSuffix:false,allowOverwrite:Boolean(etag),...(etag?{ifMatch:etag}:{}),...options});
      return next;
    }catch(error){
      if(!(error instanceof BlobPreconditionFailedError)&&!(etag===null&&/already exists/i.test(error.message)))throw error;
    }
  }
  throw new Error("Paper ledger write conflict");
}
export async function loadLedger(id){
  const {value,etag}=await readPrivate(path(id),[]);
  return {positions:value,etag};
}
export const mutateLedger=(id,transform)=>writePrivate(path(id),[],transform);
export async function enqueueMonitor(id,earliest=Date.now(),startKey=null){
  const wake=sessionWake(earliest);
  const bucket=Math.floor(wake/segment);
  await send("market-lens-paper-monitor",{id,bucket},{idempotencyKey:`${id}-${startKey||bucket}`,
    delaySeconds:Math.max(0,Math.ceil((wake-Date.now())/1000)),retentionSeconds:604800});
}
