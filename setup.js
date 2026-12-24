"use strict";
const form=document.getElementById("connect");
const input=document.getElementById("token");
const status=document.getElementById("result");
const button=form.querySelector("button");
const remember=document.getElementById("remember");
let nonce;
fetch("/api/local-setup",{cache:"no-store"}).then(response=>response.json()).then(info=>{
  nonce=info.nonce;
  if(!nonce)throw Error();
  button.disabled=false;
  remember.disabled=!info.canRemember;
  remember.checked=Boolean(info.canRemember&&(!info.connected||info.remembered));
  if(info.connected)status.textContent=info.remembered?"Saved Upstox sign-in is loaded. Open the dashboard or replace the token.":"Upstox is connected for this session. To use it after restarting, connect once with Remember on this PC checked.";
}).catch(()=>{status.textContent="The local setup service is unavailable.";});
form.addEventListener("submit",async event=>{
  event.preventDefault();
  if(!nonce)return;
  button.disabled=true;status.textContent="Verifying with Upstox…";
  let payload=JSON.stringify({token:input.value,remember:!remember.disabled&&remember.checked});
  input.value="";
  try{
    const response=await fetch("/api/local-setup",{method:"POST",cache:"no-store",headers:{
      "Content-Type":"application/json","X-Market-Lens-Setup":nonce
    },body:payload});
    const result=await response.json();
    status.textContent=result.message;
    if(response.ok&&result.redirect)location.replace("/");
  }catch{
    status.textContent="Could not reach the local setup service.";
  }finally{payload="";button.disabled=false;}
});
