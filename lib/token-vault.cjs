"use strict";
const fs=require("node:fs/promises");
const path=require("node:path");
const {execFile}=require("node:child_process");
const {randomUUID}=require("node:crypto");
const tokenPattern=/^[A-Za-z0-9._~+\/-]{20,4096}$/;
const vault=process.platform==="win32"&&process.env.LOCALAPPDATA
  ?path.join(process.env.LOCALAPPDATA,"MarketLens","upstox.protected"):null;
function transform(mode,input){
  const script="$ErrorActionPreference='Stop'; $null=[Reflection.Assembly]::Load('System.Security, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a'); $value=[Console]::In.ReadToEnd();"+(mode==="encrypt"
    ?"$bytes=[Text.Encoding]::UTF8.GetBytes($value); $protected=[Security.Cryptography.ProtectedData]::Protect($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Convert]::ToBase64String($protected));"
    :"$bytes=[Convert]::FromBase64String($value); $plain=[Security.Cryptography.ProtectedData]::Unprotect($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Text.Encoding]::UTF8.GetString($plain));");
  const encoded=Buffer.from(script,"utf16le").toString("base64");
  return new Promise((resolve,reject)=>{
    const child=execFile("powershell.exe",["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",encoded],
      {windowsHide:true,timeout:8000,maxBuffer:32768},(error,out)=>{
      if(error)return reject(new Error("Windows token protection failed"));
      resolve(out.trim());
    });
    child.stdin.on("error",()=>{});
    child.stdin.end(input);
  });
}
async function read(){
  if(!vault)return null;
  try{
    const encrypted=(await fs.readFile(vault,"utf8")).trim();
    if(!/^[A-Za-z0-9+/]{32,26000}={0,2}$/.test(encrypted))return null;
    const token=await transform("decrypt",encrypted);
    return tokenPattern.test(token)?token:null;
  }catch{return null;}
}
async function write(token){
  if(!vault||!tokenPattern.test(token))throw new Error("Cannot save token");
  const encrypted=await transform("encrypt",token);
  if(!/^[A-Za-z0-9+/]{32,26000}={0,2}$/.test(encrypted))throw new Error("Invalid protected token");
  await fs.mkdir(path.dirname(vault),{recursive:true});
  const staging=vault+"."+randomUUID()+".tmp";
  try{
    await fs.writeFile(staging,encrypted,{flag:"wx"});
    await fs.rename(staging,vault);
  }finally{await fs.rm(staging,{force:true}).catch(()=>{});}
}
async function forget(){if(vault)await fs.rm(vault,{force:true});}
module.exports={available:Boolean(vault),tokenPattern,read,write,forget};
