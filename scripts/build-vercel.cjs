"use strict";
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const out=path.join(root,"dist");
fs.mkdirSync(out,{recursive:true});
for(const file of ["index.html","app.js","candles.js","style.css","instrument.html","detail.js","discovery.js","option-chain.js","paper-trades.js",
  "paper-alerts.html","paper-alerts.js","paper-alerts-sw.js","market-lens.webmanifest","app-shell.js","setup-scanner.js"]){
  fs.copyFileSync(path.join(root,file),path.join(out,file));
}
fs.copyFileSync(path.join(root,"hosted-setup.html"),path.join(out,"setup.html"));
fs.mkdirSync(path.join(out,".well-known"),{recursive:true});
fs.copyFileSync(path.join(root,".well-known","assetlinks.json"),path.join(out,".well-known","assetlinks.json"));
require("./build-alert-icons.cjs")(out);
