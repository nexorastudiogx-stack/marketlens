"use strict";
const {writeFileSync}=require("node:fs");
const {join}=require("node:path");
const {deflateSync,crc32}=require("node:zlib");

function chunk(type,data){
  const content=Buffer.concat([Buffer.from(type),data]);
  const size=Buffer.alloc(4),checksum=Buffer.alloc(4);
  size.writeUInt32BE(data.length);checksum.writeUInt32BE(crc32(content));
  return Buffer.concat([size,content,checksum]);
}
function icon(size){
  const header=Buffer.alloc(13);
  header.writeUInt32BE(size);header.writeUInt32BE(size,4);header[8]=8;header[9]=2;
  const pixels=Buffer.alloc(size*(1+size*3));
  for(let y=0;y<size;y++){
    for(let x=0;x<size;x++){
      const u=x/size,v=y/size,distance=Math.abs(u-.5)+Math.abs(v-.5);
      const t=(u+v)/2;
      const diamond=distance<.31&&distance>.26||distance<.145;
      const color=diamond?[9,33,39]:[Math.round(147-36*t),Math.round(255-90*t),Math.round(240+8*t)];
      pixels.set(color,y*(1+size*3)+1+x*3);
    }
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),chunk("IDAT",deflateSync(pixels)),chunk("IEND",Buffer.alloc(0))]);
}
module.exports=function buildAlertIcons(directory){
  for(const size of [192,512])writeFileSync(join(directory,`market-lens-${size}.png`),icon(size));
};
