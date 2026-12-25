"use strict";
const {load,normalize,exchanges}=require("../lib/catalog");
module.exports=async function catalogue(request,response){
  if(request.method!=="GET")return response.status(405).json({message:"Method not allowed."});
  const params=new URL(request.url,"http://localhost").searchParams;
  const exchange=params.get("exchange")||"NSE";
  if(!exchanges.has(exchange))return response.status(400).json({message:"Unknown exchange."});
  const term=(params.get("q")||"").trim().slice(0,80).toLowerCase();
  const group=params.get("group")||"Stocks";
  const rawPage=Number(params.get("page")||0);
  const page=Number.isSafeInteger(rawPage)&&rawPage>=0?rawPage:0;
  const scan=params.get("scan")==="1";
  const size=scan?750:25;
  try {
    const matches=(await load(exchange)).map(row=>normalize(row,exchange)).filter(row=>row&&
      (!scan||row.key.startsWith(exchange+"_")&&/^(NSE|BSE)_(EQ|FO|INDEX)\|[\p{L}\p{N} ._&-]{1,80}$/u.test(row.key))&&
      (group==="All"||row.group===group)&&(!term||[row.symbol,row.name,row.tv].some(value=>value.toLowerCase().includes(term))));
    if(term){
      const rank=row=>row.symbol.toLowerCase()===term||row.tv.toLowerCase()===term?0:
        row.name.toLowerCase()===term?1:row.symbol.toLowerCase().startsWith(term)||row.tv.toLowerCase().startsWith(term)?2:3;
      matches.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name));
    }
    return response.status(200).json({items:matches.slice(page*size,(page+1)*size),total:matches.length,page,size});
  } catch {
    return response.status(502).json({message:"Upstox instrument catalogue could not be loaded."});
  }
};
