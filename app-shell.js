"use strict";
(() => {
  const page=document.body.dataset.page;
  const home=page==="markets";
  const mobile=matchMedia("(max-width: 720px)");
  const refresh=document.createElement("button");
  refresh.type="button";
  refresh.className="app-refresh";
  refresh.setAttribute("aria-label","Refresh page");
  const refreshIcon=document.createElement("span");
  refreshIcon.className="app-refresh-icon";
  refreshIcon.textContent="↻";
  refreshIcon.setAttribute("aria-hidden","true");
  const refreshLabel=document.createElement("span");
  refreshLabel.className="app-refresh-label";
  refreshLabel.textContent="Refresh";
  refresh.append(refreshIcon,refreshLabel);
  const header=document.querySelector(".top");
  const reload=()=>window.location.reload();
  refresh.addEventListener("click",reload);
  header?.append(refresh);

  const pullIndicator=document.createElement("div");
  pullIndicator.className="app-pull-refresh";
  pullIndicator.hidden=true;
  pullIndicator.setAttribute("role","status");
  const pullIcon=refreshIcon.cloneNode(true);
  const pullLabel=document.createElement("span");
  pullIndicator.append(pullIcon,pullLabel);
  document.body.append(pullIndicator);

  const pullThreshold=84;
  let start=null,distance=0,reloading=false;
  function resetPull(){
    start=null;
    distance=0;
    if(reloading)return;
    pullIndicator.hidden=true;
    pullIndicator.classList.remove("pull-ready");
  }
  function startPull(event){
    resetPull();
    if(reloading||!mobile.matches||window.scrollY>1||event.touches.length!==1||
      document.querySelector("dialog[open]")||
      event.target.closest("a,button,input,select,textarea,label,summary,[contenteditable],.chart-stage,.summary,.table-wrap,.app-nav"))return;
    const {clientX:x,clientY:y}=event.touches[0];
    start={x,y};
    pullIndicator.style.top=(header?.getBoundingClientRect().bottom||0)+8+"px";
  }
  function movePull(event){
    if(!start||reloading)return;
    if(event.touches.length!==1||window.scrollY>1){resetPull();return;}
    const touch=event.touches[0];
    const dy=touch.clientY-start.y,dx=Math.abs(touch.clientX-start.x);
    if(dy<0||dx>Math.max(12,dy*.65)){resetPull();return;}
    if(dy<12&&pullIndicator.hidden)return;
    if(event.cancelable)event.preventDefault();
    distance=dy;
    const ready=distance>=pullThreshold;
    const message=ready?"Release to refresh":"Pull to refresh";
    if(pullLabel.textContent!==message)pullLabel.textContent=message;
    pullIndicator.classList.toggle("pull-ready",ready);
    pullIndicator.style.setProperty("--pull-offset",Math.min(14,distance/6)+"px");
    pullIndicator.hidden=false;
  }
  function endPull(event){
    if(start&&event.touches.length===0&&distance>=pullThreshold&&!reloading){
      reloading=true;
      pullLabel.textContent="Refreshing…";
      window.setTimeout(reload,170);
    }
    resetPull();
  }
  document.addEventListener("touchstart",startPull,{passive:true});
  document.addEventListener("touchmove",movePull,{passive:false});
  document.addEventListener("touchend",endPull,{passive:true});
  document.addEventListener("touchcancel",resetPull,{passive:true});
  window.addEventListener("pageshow",()=>{reloading=false;resetPull();});
  const destinations=[["markets","Markets",home?"#overview":"/"],["scanner","Scanner",home?"#scanner":"/#scanner"],
    ["options","Options",home?"#options":"/#options"],["alerts","Alerts","/paper-alerts"]];
  const navigation=document.createElement("nav");
  navigation.className="app-nav";
  navigation.setAttribute("aria-label","Market Lens navigation");
  const tabs=destinations.map(([view,label,href])=>{
    const tab=document.createElement("a");tab.href=href;tab.dataset.view=view;
    const icon=document.createElement("span");icon.className=`app-icon icon-${view}`;icon.setAttribute("aria-hidden","true");
    tab.append(icon,document.createTextNode(label));navigation.append(tab);
    return tab;
  });
  document.body.append(navigation);
  function update(){
    const target=location.hash.slice(1);
    const view=home?(["scanner","options"].includes(target)?target:"markets"):page;
    const moved=home&&document.body.dataset.mobileView!==view;
    if(home)document.body.dataset.mobileView=view;
    for(const tab of tabs){
      if(tab.dataset.view===view)tab.setAttribute("aria-current","page");
      else tab.removeAttribute("aria-current");
    }
    if(mobile.matches&&moved)window.scrollTo({top:0,behavior:"instant"});
  }
  addEventListener("hashchange",update);
  update();
})();
