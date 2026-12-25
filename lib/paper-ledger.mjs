import { get, put, BlobPreconditionFailedError } from "@vercel/blob";
import { send } from "@vercel/queue";
import { sessionWake } from "./paper-state.mjs";

export const configured=()=>process.env.VERCEL_ENV==="production"&&process.env.MARKET_PRIVATE_ACCESS==="confirmed"&&Boolean(process.env.BLOB_STORE_ID&&process.env.UPSTOX_ACCESS_TOKEN);
export const validLedger=id=>typeof id==="string"&&/^[a-f0-9]{64}$/.test(id);
export const segment=120000;
const path=id=>`paper-ledgers/${id}.json`;
export async function loadLedger(id){
  const result=await get(path(id),{access:"private",useCache:false});
  if(!result)return {positions:[],etag:null};
  const positions=await new Response(result.stream).json();
  return {positions,etag:result.blob.etag};
}
export async function mutateLedger(id,transform){
  for(let attempt=0;attempt<5;attempt++){
    const {positions,etag}=await loadLedger(id);
    const next=transform(positions);
    if(next===positions)return positions;
    try{
      await put(path(id),JSON.stringify(next),{access:"private",contentType:"application/json",
        addRandomSuffix:false,allowOverwrite:Boolean(etag),...(etag?{ifMatch:etag}:{})});
      return next;
    }catch(error){
      if(!(error instanceof BlobPreconditionFailedError)&&!(etag===null&&/already exists/i.test(error.message)))throw error;
    }
  }
  throw new Error("Paper ledger write conflict");
}
export async function enqueueMonitor(id,earliest=Date.now(),startKey=null){
  const wake=sessionWake(earliest);
  const bucket=Math.floor(wake/segment);
  await send("market-lens-paper-monitor",{id,bucket},{idempotencyKey:`${id}-${startKey||bucket}`,
    delaySeconds:Math.max(0,Math.ceil((wake-Date.now())/1000)),retentionSeconds:604800});
}
