"use strict";
const {load}=require("./catalog");
const symbols={GOLD:"MCX:GOLD1!",SILVER:"MCX:SILVER1!"};
function dateKey(value){
  if(typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
  const time=typeof value==="number"||typeof value==="string"&&/^\d{10,13}$/.test(value)
    ?Number(value):typeof value==="string"?Date.parse(value):NaN;
  if(!Number.isFinite(time))return null;
  const millis=time<1e11?time*1000:time;
  const date=new Date(millis+330*60000);
  return Number.isFinite(date.getTime())?date.toISOString().slice(0,10):null;
}
function nearestMetals(rows,now=Date.now()){
  const asOf=dateKey(now);
  const nearest=new Map();
  for(const row of rows){
    if(row.segment!=="MCX_FO"||row.instrument_type!=="FUT"||!/^MCX_FO\|\d+$/.test(row.instrument_key||""))continue;
    const metal=(row.underlying_symbol||row.asset_symbol||row.trading_symbol?.split(/\s+/)[0]||"").trim().toUpperCase();
    if(!Object.hasOwn(symbols,metal))continue;
    const expiry=dateKey(row.expiry);
    if(!expiry||expiry<asOf||nearest.get(metal)?.expiry<=expiry)continue;
    nearest.set(metal,{key:row.instrument_key,expiry});
  }
  return Object.fromEntries([...nearest].map(([metal,item])=>[symbols[metal],item.key]));
}
async function marketMetals(){
  const selected={};
  if(/^MCX_FO\|\d+$/.test(process.env.UPSTOX_GOLD_KEY||""))selected[symbols.GOLD]=process.env.UPSTOX_GOLD_KEY;
  if(/^MCX_FO\|\d+$/.test(process.env.UPSTOX_SILVER_KEY||""))selected[symbols.SILVER]=process.env.UPSTOX_SILVER_KEY;
  if(Object.keys(selected).length===2)return selected;
  try{return {...nearestMetals(await load("MCX")),...selected};}
  catch{return selected;}
}
module.exports={nearestMetals,marketMetals};
