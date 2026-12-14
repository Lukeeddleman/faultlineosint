const {DatabaseSync}=require("node:sqlite");
const {deskFeeds,feeds}=require("./feeds.cjs");
const publisher=require("./publisher.cjs");
const fs=require("node:fs"),path=require("node:path");
const dir=path.resolve(__dirname,"../.faultline");
const file=path.join(dir,"trial.db");
const day=86400000;
const reportPath=path.join(dir,"Fault-Line-Trial.html");

function createTrial(db,start){
  publisher.init(db);
  db.exec("PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS trial(id INTEGER PRIMARY KEY, start INTEGER, checked INTEGER, scans INTEGER, gap INTEGER, healthy INTEGER); CREATE TABLE IF NOT EXISTS replay(at INTEGER PRIMARY KEY)");
  db.prepare("INSERT OR IGNORE INTO trial VALUES(1,?,?,0,0,0)").run(start,start);
  const read=()=>db.prepare("SELECT * FROM trial").get();
  const since=read().start,end=since+day;
  const config={since,sources:deskFeeds.map(f=>f[0]),links:false};
  // No X client, token or HTTP request exists on this dispatch path.
  const driver={mode:()=>config,connect:async()=>({post:async()=>"simulated"}),pause(){throw Error("Simulation error")}};
  async function step(rows,healthy,at){
    const prev=read();
    if(at<prev.checked || prev.checked>=end)return;
    // Recover observed arrivals if the older collector remained up while the
    // simulator was offline. Never use a later revision in an earlier decision.
    if(at-prev.checked>120000){
      const times=[...new Set(rows.map(r=>r.changed||r.seen).filter(t=>t>prev.checked && t<Math.min(end,at)))].sort((a,b)=>a-b);
      for(const t of times){
        await publisher.publish(db,rows.filter(r=>(r.changed||r.seen)<=t),driver,t);
        db.prepare("INSERT OR IGNORE INTO replay VALUES(?)").run(t);
      }
    }
    if(at<end)await publisher.publish(db,rows,driver,at);
    else db.exec("UPDATE outbox SET status='held' WHERE status='queued'");
    const t=Math.min(at,end);
    db.prepare("UPDATE trial SET checked=?,scans=scans+1,gap=max(gap,?),healthy=?").run(t,t-prev.checked,healthy);
  }
  function summary(){
    const entries=db.prepare("SELECT o.created,o.attempted,o.status,o.text,d.url,d.published,d.root,d.article FROM outbox o JOIN drafts d USING(slug) ORDER BY o.created DESC").all();
    const simulated=entries.filter(e=>e.status==="sent");
    for(const item of simulated)item.status="simulated";
    const delays=simulated.filter(e=>!e.text.startsWith("UPDATE")).map(e=>e.attempted-e.published).sort((a,b)=>a-b);
    const recovered=db.prepare("SELECT count(*) n FROM replay").get().n;
    return {...read(),end,entries,recovered,count:simulated.length,cost:simulated.length*.015,median:delays.length?delays[Math.floor(delays.length/2)]:null};
  }
  return {step,summary};
}
function escape(s){return String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")}
const utc=t=>new Date(t).toISOString().slice(0,16).replace("T"," ")+" UTC";
function report(s,samples){
  const closed=s.checked>=s.end;
  const card=e=>'<article><small>'+escape(e.status.toUpperCase())+' &nbsp; '+utc(e.attempted||e.created)+'</small><p>'+escape(e.text)+'</p><a rel="noreferrer" href="'+escape(e.url)+'">Read original report ↗</a></article>';
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fault Line | Publishing review</title>'+
    '<style>body{background:#0d1116;color:#e8eef5;font:15px/1.55 system-ui;margin:5vh auto;padding:0 5vw;max-width:860px}b{color:#f98977;letter-spacing:.12em}small,a{color:#9ac5e8}h1{font-size:30px}article{padding:20px;margin:14px 0;background:#161c24;border:1px solid #303944;border-radius:10px}p{white-space:pre-line}strong{color:#80dac6}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:10px}</style>'+
    '<b>FAULT LINE &nbsp; / &nbsp; PRIVATE</b><h1>24-hour publishing review</h1><strong>'+ (closed?"Window ended":"Last recorded progress")+' · No posts sent by this simulation</strong>'+
    '<p>'+utc(s.start)+' to '+utc(s.end)+'<br>Last check '+utc(s.checked)+' · '+s.scans+(s.scans===1?' check':' checks')+' · '+s.healthy+' of '+deskFeeds.length+' feeds healthy · Longest gap '+Math.ceil(s.gap/60000)+' min</p>'+
    '<article><strong>'+s.count+' simulated posts · $'+s.cost.toFixed(3)+' estimated posting cost</strong><br>Median time from publication to simulated post '+(s.median===null?"unavailable":Math.round(s.median/60000)+" min")+
    '. The estimate assumes text only at $0.015 per post. Account checks are excluded.</article>'+
    '<p>All sources are evaluated for private review. This does not establish publication rights. Confirmed applies only to reviewed USGS earthquake observations. Developing indicates matching coverage, which can share a common source.</p>'+
    (s.recovered?'<p>Replayed '+s.recovered+' recorded arrivals after gaps. Earlier revisions may have been missed.</p>':'')+
    '<h2>Decisions</h2><section>'+(s.entries.map(card).join("")||"No qualifying new stories yet.")+'</section>'+
    '<h2>Earlier coverage · format samples</h2>These examples are excluded from the trial totals.<section>'+samples.map(card).join("")+'</section></html>';
}
async function samples(rows,now){
  const db=new DatabaseSync(":memory:");
  try{
    publisher.init(db);
    await publisher.publish(db,rows,{mode:()=>null},now);
    return db.prepare("SELECT 'sample' status, d.published created,o.text,d.url FROM outbox o JOIN drafts d USING(slug) ORDER BY d.published DESC LIMIT 8").all();
  } finally {db.close()}
}
async function tick(snapshot,now=Date.now()){
  const db=new DatabaseSync(file);
  try{
    const trial=createTrial(db,now);
    await trial.step(snapshot.reports,snapshot.feeds.filter(f=>f.success&&!f.error).length,now);
    const state=trial.summary();
    const html=report(state,await samples(snapshot.reports.filter(r=>r.published<=state.start),state.start));
    const tmp=reportPath+"."+process.pid+".tmp";
    fs.writeFileSync(tmp,html);fs.renameSync(tmp,reportPath);
    return state;
  }finally{db.close()}
}
function running(){
  if(!fs.existsSync(file))return false;
  const db=new DatabaseSync(file,{readOnly:true});
  try{return db.prepare("SELECT start FROM trial").get().start+day>Date.now()}finally{db.close()}
}
function summary(){
  if(!fs.existsSync(file))return null;
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    const s=db.prepare("SELECT * FROM trial").get();
    return {...s,end:s.start+day,count:db.prepare("SELECT count(*) n FROM outbox WHERE status='sent'").get().n};
  }catch{return null}finally{db.close()}
}
module.exports={tick,createTrial,report,running,file,summary};
if(require.main===module){
  fs.mkdirSync(dir,{recursive:true});
  const x=require("./x.cjs");
  if(x.mode())throw Error("Pause live publishing before starting a trial.");
  const store=require("./store.cjs").createStore(path.join(dir,"reports.db"));
  async function cycle(){
    if(x.mode())return store.close();
    let wait=60000;
    try{
      const local=await fetch("http://127.0.0.1:4317/data",{signal:AbortSignal.timeout(3000)}).then(r=>r.json()).catch(()=>null);
      if(local?.publishing?.handle)throw Error("Monitor must be paused");
      // An older running monitor owns the original feeds until it restarts.
      if(!local || local.feeds.length===feeds.length)await store.scan(local?deskFeeds.slice(feeds.length):deskFeeds);
      const snapshot=store.snapshot();
      const state=await tick(snapshot);
      console.log(utc(state.checked),state.healthy,"feeds",state.count,"simulated. Ends",utc(state.end));
      if(state.checked>=state.end || process.argv.includes("--once") || local?.publishing?.trial)return store.close();
      wait=Math.max(5000,Math.min(wait,...snapshot.feeds.map(f=>f.next-Date.now()+100)));
    }catch(e){
      console.error("Trial check failed",e.message);
      if(process.argv.includes("--once")){process.exitCode=1;return store.close()}
    }
    setTimeout(cycle,wait);
  }
  cycle();
}
