const {setTimeout:wait}=require("node:timers/promises");
const {createHash}=require("node:crypto");
const {spawn}=require("node:child_process");
const imageLimit=4900000,videoLimit=32*1024*1024;
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const revision=r=>digest(JSON.stringify([r.slug||r.id,r.title,r.publishedAt??r.published,r.source,r.url]));
async function upload({bytes,type},access,request=fetch,signal=AbortSignal.timeout(40000)){
  const video=type==="video/mp4";
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>(video?videoLimit:imageLimit)||
    !["image/jpeg","image/png","video/mp4"].includes(type))throw Error("Invalid media");
  async function send(route,body,method="POST"){
    const response=await request("https://api.x.com/2/media/upload"+route,{
      method,headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},
      body:JSON.stringify(body),redirect:"error",signal});
    if(!response.ok)throw Error("Media HTTP "+response.status);
    const raw=await response.text();
    const result=raw?JSON.parse(raw):{};
    if(result.errors?.length)throw Error("Media error");
    return result.data;
  }
  let data=video?await send("/initialize",{media_type:type,media_category:"tweet_video",total_bytes:bytes.length}):
    await send("",{media:bytes.toString("base64"),media_category:"tweet_image",media_type:type});
  const id=data?.id;
  if(typeof id!=="string"||!/^\d+$/.test(id))throw Error("Missing media id");
  const key=data.media_key||id;
  if(video){
    const chunk=3*1024*1024;
    for(let pos=0;pos<bytes.length;pos+=chunk){
      await send("/"+id+"/append",{segment_index:pos/chunk,media:bytes.subarray(pos,pos+chunk).toString("base64")});
    }
    data=await send("/"+id+"/finalize");
  }
  if(!data||data.id&&data.id!==id)throw Error("Invalid upload result");
  let info=data.processing_info;
  for(let i=0;info&&info.state!=="succeeded";i++){
    if(i>=12||!["pending","in_progress"].includes(info.state))throw Error("Processing failed");
    const seconds=Number(info.check_after_secs??1);
    if(!Number.isFinite(seconds)||seconds>40)throw Error("Processing timed out");
    await wait(Math.max(1,seconds)*1000,undefined,{signal});
    data=await send("?media_id="+encodeURIComponent(key),undefined,"GET");
    if(!data?.processing_info||data.id&&data.id!==id)throw Error("Missing status");
    info=data.processing_info;
  }
  return id;
}
// Only use the preferred USGS product for the exact agency event. No arbitrary feed URLs.
async function shakeMap(r,request=fetch){
  if(r.source!=="USGS"||r.evidence!=="usgs-reviewed")return;
  const id=/^https:\/\/earthquake\.usgs\.gov\/earthquakes\/eventpage\/(us[a-z0-9]+)$/.exec(r.url)?.[1];
  if(!id)return;
  const signal=AbortSignal.timeout(6500);
  async function read(url,max){
    const response=await request(url,{signal,redirect:"error"});
    if(!response.ok)throw Error("Map unavailable");
    let n=0;const parts=[];
    for await(const chunk of response.body){
      if((n+=chunk.length)>max)throw Error("Map too large");
      parts.push(chunk);
    }
    return Buffer.concat(parts);
  }
  const detail=JSON.parse(await read("https://earthquake.usgs.gov/earthquakes/feed/v1.0/detail/"+id+".geojson",3000000));
  const p=detail.properties,product=p?.products?.shakemap?.[0];
  if(detail.id!==id||p.url!==r.url||p.time!==r.publishedAt||p.status!=="reviewed"||
    r.title!=="Magnitude "+p.mag+" earthquake. Location: "+p.place.trim()||
    product?.source!=="us"||product.code!==id||product.status!=="UPDATE")return;
  const file=product.contents?.["download/intensity.jpg"];
  if(!file||file.contentType!=="image/jpeg"||file.length>imageLimit)return;
  const url=new URL(file.url);
  if(url.origin!=="https://earthquake.usgs.gov"||url.username||url.password||
    !new RegExp("^/product/shakemap/"+id+"/us/[0-9]+/download/intensity[.]jpg$").test(url.pathname))return;
  const bytes=await read(url.href,imageLimit);
  if(bytes.length!==file.length||bytes.toString("hex",0,3)!=="ffd8ff")return;
  return {bytes,type:"image/jpeg",credit:"USGS ShakeMap"};
}
// A seekable input is necessary for MP4s whose index follows the video.
async function normalize(bytes,type,{automatic=false,signal}={}){
  const video=type==="video/mp4"||type==="video/webm";
  const format=type==="video/webm"?"matroska":video?"mov":type==="image/jpeg"?"mjpeg":type==="image/png"?"png_pipe":null;
  if(!format||!bytes.length||bytes.length>videoLimit)return Promise.reject(Error("Unsupported file"));
  const fs=require("node:fs/promises"),path=require("node:path");
  const tmp=await fs.mkdtemp(path.join(require("node:os").tmpdir(),"faultline-"));
  const input=path.join(tmp,"input");
  try{
  await fs.writeFile(input,bytes,{flag:"wx"});
  let duration;
  if(automatic&&video){
    const run=require("node:util").promisify(require("node:child_process").execFile);
    const {stdout}=await run("ffprobe",["-v","error","-protocol_whitelist","file","-f",format,
      "-show_entries","format=duration","-of","csv=p=0",input],{windowsHide:true,timeout:3000,signal});
    duration=Number(stdout.trim());
    if(!(duration>=1&&duration<=60))throw Error("Unsupported clip duration");
  }
  const args=["-v","error","-xerror","-protocol_whitelist","file","-max_pixels","26000000","-threads","2",
    "-f",format,"-i",input,"-map_metadata","-1","-map_chapters","-1","-map","0:v:0",
    "-vf","scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
    "-threads","2",...(video?[...(automatic?["-an","-t","60"]:["-map","0:a:0?"]),"-c:v","libx264","-preset","veryfast","-crf","23","-pix_fmt","yuv420p",
    "-r","30","-c:a","aac","-ac","2","-movflags","frag_keyframe+empty_moov","-f","mp4"]:
    ["-frames:v","1","-c:v","mjpeg","-q:v","3","-f","image2pipe"]),"pipe:1"];
  return await new Promise((resolve,reject)=>{
    const proc=spawn("ffmpeg",args,{windowsHide:true,timeout:automatic?10000:55000,signal,stdio:["pipe","pipe","ignore"]});
    const parts=[];let size=0;
    proc.on("error",reject);
    proc.stdout.on("data",b=>{
      if((size+=b.length)>(video?videoLimit:imageLimit))proc.kill();
      else parts.push(b);
    });
    proc.on("close",code=>code===0&&size?resolve({type:video?"video/mp4":"image/jpeg",duration,bytes:Buffer.concat(parts)}):reject(Error("Media conversion failed")));
    proc.stdin.end();
  });
  }finally{await fs.rm(input,{force:true});await fs.rmdir(tmp)}
}
module.exports={upload,shakeMap,normalize,revision,digest,videoLimit};
