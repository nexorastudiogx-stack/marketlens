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
  refresh.addEventListener("click",()=>window.location.reload());
  document.querySelector(".top")?.append(refresh);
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
