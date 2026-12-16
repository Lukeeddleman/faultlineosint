const { createHash, randomBytes }=require("node:crypto");
const { execFileSync,execFile }=require("node:child_process");
const fs=require("node:fs");
const http=require("node:http");
const path=require("node:path");
const dir=path.resolve(__dirname,"../.faultline");
const armed=path.join(dir,"live.json");
const dailyLimit=30;
// How far back a restart may reach. Must stay equal to the publisher's
// maxAgeMinutes: shorter would reintroduce dead air after a restart, longer
// would let the cutoff admit stories that dispatch then rejects as stale.
// Declared here rather than imported because publisher.cjs requires this
// module, and publishing.test.cjs asserts the two remain in step.
const lookback=90*60000;
const expected="faultlineosint";
const redirect="http://127.0.0.1:4318/callback";
const tokenFile=path.join(dir,"x.dpapi");
const scope="tweet.read tweet.write users.read media.write offline.access";

function protect(input,decrypt=false){
  // Use the current Windows user's data protection key. No secrets on the command line.
  const script="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $s=[Console]::In.ReadToEnd(); "+
    (decrypt?"[Console]::Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($s),$null,'CurrentUser')))":
      "[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($s),$null,'CurrentUser')))");
  return execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",script],
    {input,windowsHide:true,encoding:"utf8",stdio:["pipe","pipe","ignore"]});
}
function save(tokens){
  fs.writeFileSync(tokenFile+".tmp",protect(JSON.stringify(tokens)));
  fs.renameSync(tokenFile+".tmp",tokenFile);
}
function load(){return JSON.parse(protect(fs.readFileSync(tokenFile,"utf8"),true))}

async function exchange(fields,request=fetch){
  const response=await request("https://api.x.com/2/oauth2/token",{
    method:"POST",body:new URLSearchParams(fields),redirect:"error",signal:AbortSignal.timeout(15000)
  });
  if(!response.ok)throw Error("X HTTP "+response.status);
  const t=await response.json();
  const refresh=t.refresh_token||fields.refresh_token;
  if(!refresh||!t.access_token||!(t.expires_in>0))throw Error("Missing tokens");
  return {client_id:fields.client_id,access:t.access_token,refresh,scope:t.scope,expires:Date.now()+t.expires_in*1000};
}

function client(access,request=fetch) {
  async function call(method,route,body){
    const headers={Authorization:"Bearer "+access};
    if(body) headers["Content-Type"]="application/json";
    const response=await request("https://api.x.com/2/"+route,{method,headers,body:JSON.stringify(body),
      redirect:"error",signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error("X HTTP "+response.status);
    const {data}=await response.json();
    if(!/^\d+$/.test(data?.id)) throw Error("Missing X ID");
    return data;
  }
  return {
    async verify(handle){
      const account=await call("GET","users/me");
      if(account.username?.toLowerCase()!==handle)throw Error("X handle mismatch");
      return account.id;
    },
    upload:(asset,signal)=>require("./media.cjs").upload(asset,access,request,signal),
    async post(text,id){
      if(id!==undefined && !/^\d+$/.test(id))throw Error("Invalid media ID");
      return (await call("POST","tweets",id?{text,media:{media_ids:[id]}}:{text})).id;
    }
  };
}
function mode(){
  try{
    if(fs.existsSync(path.join(dir,"power.off")))return null;
    const v=JSON.parse(fs.readFileSync(armed,"utf8"));
    const resumed=path.join(dir,"resumed");
    // The resume cutoff is relaxed by one freshness window.
    //
    // Power on writes the current time, which previously discarded everything
    // published before that instant — so a restart began with nothing eligible
    // and stayed silent until the world produced a fresh story, routinely half
    // an hour or more of dead air, and any event breaking during downtime was
    // skipped for good.
    //
    // Backing it off by the dispatch window costs nothing in protection:
    // dispatch independently requires a story to be newer than maxAgeMinutes,
    // so anything older than this is unpublishable regardless and the cutoff
    // was only ever redundant inside the window. What it buys is that a
    // restart resumes from news that is still current instead of from zero.
    // Stories already alerted keep their aliases across a restart, so nothing
    // republishes.
    if(fs.existsSync(resumed)){
      const at=Number(fs.readFileSync(resumed,"utf8"));
      if(Number.isSafeInteger(at))v.since=Math.max(v.since,at-lookback);
    }
    if(v.format==="original-v1" && v.handle===expected && /^\d+$/.test(v.id) && Number.isSafeInteger(v.since) && Array.isArray(v.sources))return v;
  }catch{}
  return null;
}
function pause(){fs.rmSync(armed,{force:true})}
let session;
async function connect(config){
  if(session?.since!==config.since || session.expires<Date.now()+120000 || session.version!==fs.statSync(tokenFile).mtimeMs){
    let t=load();
    if(t.expires<Date.now()+120000){
      const old=t;
      t=await exchange({client_id:t.client_id,grant_type:"refresh_token",refresh_token:t.refresh});
      t.scope??=old.scope;
      t.uploadVerified=old.uploadVerified;
      if(load().refresh!==old.refresh)throw Error("X authorization changed");
      save(t);
    }
    const api=client(t.access);
    const id=await api.verify(expected);
    if(config.id && id!==config.id)throw Error("X identity changed");
    if(!t.uploadVerified&&!t.scope?.split(" ").includes("media.write"))delete api.upload;
    session={api,id,since:config.since,expires:t.expires,version:fs.statSync(tokenFile).mtimeMs};
  }
  return session.api;
}
function authorize(client_id,open){
  const verifier=randomBytes(48).toString("base64url");
  const state=randomBytes(32).toString("base64url");
  const params=new URLSearchParams({client_id,redirect_uri:redirect,response_type:"code",scope,state,
    code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256"});
  return new Promise((resolve,reject)=>{
    const server=http.createServer((req,res)=>{
      res.setHeader("Cache-Control","no-store");
      res.setHeader("Referrer-Policy","no-referrer");
      const url=new URL("http://127.0.0.1"+req.url);
      if(req.method!=="GET" || req.headers.host!=="127.0.0.1:4318" ||
        url.pathname!=="/callback" || url.searchParams.get("state")!==state){
        res.writeHead(403);return res.end("Invalid callback");
      }
      res.end("Return to Fault Line to check verification. You can close this tab.");
      const code=url.searchParams.get("code");
      if(code)resolve({client_id,code,grant_type:"authorization_code",redirect_uri:redirect,code_verifier:verifier});
      else reject(Error("Access declined"));
      server.close();
    });
    const timer=setTimeout(()=>{server.close();reject(Error("Timeout"))},300000);
    server.once("error",err=>{clearTimeout(timer);reject(err)});
    server.once("close",()=>clearTimeout(timer));
    server.listen(4318,"127.0.0.1",()=>open("https://x.com/i/oauth2/authorize?"+params));
  });
}
async function enableMedia(open){
  const before=mode();
  if(!before)throw Error("Publisher offline");
  const fields=await authorize(load().client_id,open);
  let step="Token exchange";
  try{
    const t=await exchange(fields);
    step="Account verification";
    const id=await client(t.access).verify(expected);
    if(id!==before.id || mode()?.id!==id)throw Error("X identity changed");
    const granted=t.scope?.split(/[ ,]+/)||[];
    const missing=["tweet.read","tweet.write","users.read"].filter(s=>!granted.includes(s));
    if(missing.length)throw Error("Missing "+missing.join(", "));
    t.scope=granted.join(" ");
    // Validate actual upload access. This creates expiring, unattached media only.
    step="Image upload check";
    const bytes=execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","testsrc2=size=320x180:rate=1",
      "-frames:v","1","-c:v","png","-f","image2pipe","pipe:1"],{windowsHide:true,timeout:8000});
    await client(t.access).upload({bytes,type:"image/png"});
    t.uploadVerified=true;
    step="Encrypted save";
    save(t);
  }catch(error){
    const reason=/^((?:X|Media) HTTP \d+|Missing [a-z., ]+|X identity changed|X handle mismatch|fetch failed)$/i.test(error.message)?error.message:"failed";
    throw Object.assign(Error(step+" · "+reason),{safe:true});
  }
}
function mediaEnabled(){
  try{const t=load();return t.uploadVerified||!!t.scope?.split(" ").includes("media.write")}catch{return false}
}
module.exports={dailyLimit,lookback,mode,pause,client,connect,exchange,authorize,protect,enableMedia,mediaEnabled};

if(require.main===module){
  const {publishingFeeds:feeds}=require("./feeds.cjs");
  const rl=require("node:readline/promises").createInterface({input:process.stdin,output:process.stdout});
  (async()=>{
    fs.mkdirSync(dir,{recursive:true});
    pause();
    if(process.argv[2]==="configure"){
      console.log("At https://console.x.com create a Native App with callback "+redirect);
      const id=(await rl.question("OAuth 2.0 Client ID (not the secret): ")).trim();
      if(!/^[\w.=-]{5,200}$/.test(id))throw Error("Invalid Client ID");
      const fields=await authorize(id,url=>{
        console.log("Authorize @"+expected+" in the browser. If needed, open "+url);
        execFile("explorer.exe",[url],{windowsHide:true},()=>{});
      });
      const t=await exchange(fields);
      await client(t.access).verify(expected);
      save(t);
      console.log("Verified @"+expected+". Preview only until you run Enable-X.cmd.");
      return;
    }
    if(require("./trial.cjs").running()){
      console.log("A private 24-hour trial is active. Posting stays paused.");
      return;
    }
    await connect({since:0});
    console.log("Verified @"+expected+". Original briefs only. Select feeds permitted for automated access and processing.");
    feeds.forEach(([name],i)=>console.log(i+1,name,name==="USGS"?"(agency observations)":"(check automated use terms)"));
    const input=await rl.question("Allowed feed numbers, separated by spaces, or ALL: ");
    const sources=input.trim().toUpperCase()==="ALL"?feeds.map(f=>f[0]):[...new Set(input.trim().split(/\s+/).map(x=>feeds[Number(x)-1]?.[0]))];
    if(sources.some(x=>!x))throw Error("Invalid source selection");
    const links=(await rl.question("Type LINKS for higher-cost URLs, or Enter for source names only: "))==="LINKS";
    console.log("Automated X posts incur charges. One source is enough. Up to "+dailyLimit+" attempts per rolling day.");
    if(await rl.question("Type LIVE @"+expected+" to enable new posts: ")==="LIVE @"+expected){
      fs.writeFileSync(armed,JSON.stringify({format:"original-v1",handle:expected,id:session.id,sources,links,since:Date.now()}),{flag:"wx"});
      console.log("Enabled. Use Pause-X.cmd to stop new posts.");
    } else console.log("Still in preview.");
  })().catch(e=>{console.error("Preview only.",/^(X HTTP \d+|Invalid .*|X handle mismatch)$/.test(e.message)?e.message:"Check Configure-X.cmd and app access.");process.exitCode=1})
    .finally(()=>rl.close());
}
