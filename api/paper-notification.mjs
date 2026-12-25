import { QueueClient } from "@vercel/queue";
import { configured, loadLedger, mutateLedger, validLedger } from "../lib/paper-ledger.mjs";
import { exitMessage,loadDevices,removeDevices,sendPush } from "../lib/paper-push.mjs";

export default new QueueClient().handleNodeCallback(async ({id,positionId})=>{
  if(!configured()||!validLedger(id)||typeof positionId!=="string")return;
  const {positions}=await loadLedger(id);
  const position=positions.find(row=>row.id===positionId);
  if(!position?.exitAlert?.pending||!["Stop loss","Target"].includes(position.exitReason))return;
  const processed=new Set(position.exitAlert.processed||[]);
  const devices=(await loadDevices(id)).filter(device=>!processed.has(device.tokenHash)&&device.enabledAt<=position.closedAt);
  const message=exitMessage(position);
  const results=await Promise.allSettled(devices.map(device=>sendPush(device.subscription,message,positionId.replace(/-/g,"").slice(0,32))));
  const expired=new Set();
  let pending=false;
  results.forEach((result,index)=>{
    if(result.status==="rejected"){pending=true;return;}
    const token=devices[index].tokenHash;
    processed.add(token);
    if(result.value==="gone")expired.add(token);
  });
  if(expired.size)await removeDevices(id,expired);
  await mutateLedger(id,list=>list.map(item=>item.id===positionId&&item.exitAlert?.pending?
    {...item,exitAlert:{pending,processed:[...new Set([...item.exitAlert.processed,...processed])]}}:item));
  if(pending)throw new Error("Paper notification delivery will retry");
});
