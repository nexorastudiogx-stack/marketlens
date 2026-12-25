"use strict";
(() => {
  const $=id=>document.getElementById(id);
  const ownerKey="market-lens.paper-owner.v1";
  const deviceKey="market-lens.paper-alert-device.v1";
  const linkKey="market-lens.paper-alert-link.v1";
  const supported="serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
  function getSecret(key){
    const read=()=>{
      const current=localStorage.getItem(key);
      if(current)return current;
      const value=Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,"0")).join("");
      localStorage.setItem(key,value);return value;
    };
    return navigator.locks?navigator.locks.request(key,read):Promise.resolve().then(read);
  }
  function update(message=""){
    const enabled=Boolean(localStorage.getItem(linkKey))&&supported&&Notification.permission==="granted";
    $("alertsState").textContent=enabled?"On":"Off";
    $("alertsEnable").disabled=!supported;
    $("alertsTest").disabled=!enabled;
    $("alertsDisable").disabled=!localStorage.getItem(linkKey);
    $("alertsNote").textContent=message;
  }
  async function request(action,fields={}){
    const headers={};
    const options={headers,cache:"no-store",signal:AbortSignal.timeout(18000)};
    if(action){
      headers["Content-Type"]="application/json";
      if(action==="pair"||(action==="subscribe"&&!fields.code))headers["X-Paper-Ledger"]=await getSecret(ownerKey);
      options.method="POST";options.body=JSON.stringify({action,...fields});
    }
    const response=await fetch("/api/paper-alerts",options);
    const data=await response.json();
    if(!response.ok)throw Object.assign(new Error(data.message||"Could not connect to paper alerts."),{status:response.status});
    return data;
  }
  async function worker(){
    await navigator.serviceWorker.register("/paper-alerts-sw.js");
    return navigator.serviceWorker.ready;
  }
  async function enable(){
    if(!supported)return;
    const enableButton=$("alertsEnable");enableButton.disabled=true;
    try{
      const permission=await Notification.requestPermission();
      if(permission!=="granted")throw new Error("Allow Market Lens notifications in this device's browser settings.");
      const [registration,keys,deviceToken]=await Promise.all([worker(),request(),getSecret(deviceKey)]);
      const key=Uint8Array.from(atob(keys.publicKey.replace(/-/g,"+").replace(/_/g,"/")),letter=>letter.charCodeAt(0));
      const existing=await registration.pushManager.getSubscription();
      const subscription=existing||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      const code=$("alertPairCode").value.trim();
      const previous=localStorage.getItem(linkKey);
      const data=await request("subscribe",{code,deviceToken,ledger:previous,subscription:subscription.toJSON()});
      localStorage.setItem(linkKey,data.ledger);
      if(previous&&previous!==data.ledger)await request("unsubscribe",{ledger:previous,deviceToken});
      $("alertPairCode").value="";
      update("Alerts are on. Send a test alert to check delivery.");
    }catch(error){update(error.message);}
    finally{enableButton.disabled=!supported;}
  }
  $("alertsEnable").onclick=enable;
  $("alertsGenerate").onclick=async()=>{
    try{
      const data=await request("pair");
      const output=$("alertGenerated");output.textContent=data.code;output.hidden=false;$("alertsCopy").hidden=false;
      update("Use this code on the phone within 10 minutes.");
    }catch(error){update(error.message);}
  };
  $("alertsCopy").onclick=async()=>{
    try{await navigator.clipboard.writeText($("alertGenerated").textContent);update("Pairing code copied.");}
    catch{update("Select and copy the pairing code above.");}
  };
  $("alertsTest").onclick=async()=>{
    $("alertsTest").disabled=true;
    try{await request("test",{ledger:localStorage.getItem(linkKey),deviceToken:await getSecret(deviceKey)});update("Test alert sent to this device.");}
    catch(error){
      if(error.status===410){
        const registration=await navigator.serviceWorker.getRegistration();
        await (await registration?.pushManager.getSubscription())?.unsubscribe();
        localStorage.removeItem(linkKey);
      }
      update(error.message);
    }
  };
  $("alertsDisable").onclick=async()=>{
    try{
      await request("unsubscribe",{ledger:localStorage.getItem(linkKey),deviceToken:await getSecret(deviceKey)});
      if(supported){const registration=await navigator.serviceWorker.getRegistration();await (await registration?.pushManager.getSubscription())?.unsubscribe();}
      localStorage.removeItem(linkKey);update("Alerts turned off on this device.");
    }catch(error){update(error.message);}
  };
  update(supported?"":"Push alerts are unavailable in this browser. On iPhone, open Market Lens from the Home Screen.");
})();
