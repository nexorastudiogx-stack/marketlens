export function exitReason(position,quote){
  if(!Number.isFinite(quote.tradeTime)||quote.tradeTime<=position.openedAt||!Number.isFinite(quote.price)||quote.price<=0)return null;
  const long=position.side==="Long";
  if(long?quote.price<=position.stop:quote.price>=position.stop)return "Stop loss";
  if(long?quote.price>=position.target:quote.price<=position.target)return "Target";
  return null;
}

export function closePaper(position,quote,reason,now=Date.now()){
  return position.closedAt!=null?position:{...position,exit:quote.price,
    exitQuoteTime:quote.tradeTime??null,exitReason:reason,closedAt:now};
}

export function sessionWake(now){
  const hour=3600000,day=24*hour,offset=5.5*hour,local=now+offset;
  const start=Math.floor(local/day)*day;
  const mins=(local-start)/60000;
  const weekday=new Date(local).getUTCDay();
  if(weekday>=1&&weekday<=5&&mins>=540&&mins<960)return now;
  let wake=start+9*hour+(mins>=540?day:0);
  while([0,6].includes(new Date(wake).getUTCDay()))wake+=day;
  return wake-offset;
}
