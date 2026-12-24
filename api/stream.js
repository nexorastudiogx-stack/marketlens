"use strict";
const {serveStream}=require("../lib/stream.cjs");
module.exports=async function stream(request,response){
  if(request.method!=="GET"){response.setHeader("Allow","GET");response.status(405).end();return;}
  await new Promise(resolve=>{
    response.once("finish",resolve);
    response.once("close",resolve);
    void serveStream(request,response,{maxMs:50000}).catch(()=>{
      if(!response.headersSent)response.statusCode=502;
      if(!response.destroyed)response.end();
    });
  });
};
