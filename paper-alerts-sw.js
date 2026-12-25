"use strict";
self.addEventListener("push",event=>{
  if(!event.data)return;
  let data;
  try{data=event.data.json();}catch{return;}
  if(typeof data.title!=="string"||typeof data.body!=="string")return;
  event.waitUntil(self.registration.showNotification(data.title,{
    body:data.body,tag:data.tag,icon:"/market-lens-192.png",badge:"/market-lens-192.png",data:{url:data.url}
  }));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const url=new URL(event.notification.data?.url||"/paper-alerts",self.location.origin);
  if(url.origin===self.location.origin)event.waitUntil(self.clients.openWindow(url.href));
});
