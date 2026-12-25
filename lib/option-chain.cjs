"use strict";
const greekNames=["delta","gamma","theta","vega","iv"];
const finite=value=>Number.isFinite(value)?value:null;
const interest=value=>Number.isFinite(value)&&value>=0?value:null;
const ratio=(put,call)=>put!==null&&call>0?put/call:null;

function greeks(option){
  return Object.fromEntries(greekNames.map(name=>[name,finite(option?.option_greeks?.[name])]));
}

function optionSnapshot(items){
  const spot=items.find(row=>Number.isFinite(row.underlying_spot_price)&&row.underlying_spot_price>0)?.underlying_spot_price??null;
  const chain=items.filter(row=>Number.isFinite(row.strike_price)).map(row=>({
    strike:row.strike_price,
    call:finite(row.call_options?.market_data?.ltp),callKey:row.call_options?.instrument_key??null,
    put:finite(row.put_options?.market_data?.ltp),putKey:row.put_options?.instrument_key??null,
    callOi:interest(row.call_options?.market_data?.oi),putOi:interest(row.put_options?.market_data?.oi),
    callGreeks:greeks(row.call_options),putGreeks:greeks(row.put_options)
  })).sort((a,b)=>a.strike-b.strike);
  const atm=spot===null?null:chain.reduce((closest,row)=>
    !closest||Math.abs(row.strike-spot)<Math.abs(closest.strike-spot)?row:closest,null);
  const callRows=chain.filter(row=>row.callOi!==null);
  const putRows=chain.filter(row=>row.putOi!==null);
  const pcr=ratio(putRows.length?putRows.reduce((total,row)=>total+row.putOi,0):null,
    callRows.reduce((total,row)=>total+row.callOi,0));
  return {chain,spot,atmStrike:atm?.strike??null,atmPcr:atm?ratio(atm.putOi,atm.callOi):null,
    pcr,pcrSource:"Total put OI / total call OI for this expiry",pcrPartial:callRows.length!==chain.length||putRows.length!==chain.length};
}
module.exports={optionSnapshot};
