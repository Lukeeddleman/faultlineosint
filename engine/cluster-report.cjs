// Read-only clustering report over the stored reports.
//
// Answers two questions: which stories are being covered more than once, and
// how long it takes independent publishers to agree. The second is the test of
// whether a newly added source actually made the desk faster — adding outlets
// that file hours after everyone else moves none of these numbers.
//
//   node engine/cluster-report.cjs <reports.db> [regional.db] [--window=hours]
//
// Opens the databases read-only and writes nothing. Safe to run against the
// live files while the worker is running.
const {DatabaseSync}=require("node:sqlite");
const {cluster}=require("./cluster.cjs");

const args=process.argv.slice(2);
const paths=args.filter(a=>!a.startsWith("--"));
const hours=Number((args.find(a=>a.startsWith("--window="))||"").split("=")[1]||48);
if(!paths.length){
  console.error("usage: node engine/cluster-report.cjs <reports.db> [regional.db] [--window=hours]");
  process.exit(2);
}

const query="SELECT id,title,url,source,topic,published FROM reports WHERE topic IS NOT NULL";
const seen=new Set();
const rows=[];
for(const path of paths){
  let db;
  try{db=new DatabaseSync(path,{readOnly:true})}
  catch(e){console.error("cannot open "+path+": "+e.message);process.exit(1)}
  try{
    for(const r of db.prepare(query).all())if(!seen.has(r.id)){seen.add(r.id);rows.push(r)}
  }finally{db.close()}
}
if(!rows.length){console.error("no classified reports found");process.exit(1)}

const now=Math.max(...rows.map(r=>r.published));
const started=process.hrtime.bigint();
const clusters=cluster(rows,{now,window:hours*3600000});
const ms=Number(process.hrtime.bigint()-started)/1e6;

const multi=clusters.filter(c=>c.size>1);
const corroborated=clusters.filter(c=>c.corroborationMinutes!=null)
  .map(c=>c.corroborationMinutes).sort((a,b)=>a-b);
const at=p=>corroborated.length?corroborated[Math.min(corroborated.length-1,Math.floor(corroborated.length*p))]:null;

console.log("reports "+rows.length+" over "+hours+"h, newest "+new Date(now).toISOString());
console.log("clustered in "+ms.toFixed(0)+" ms");
console.log("");
console.log("events              "+clusters.length+"  ("+multi.length+" covered more than once)");
console.log("largest event       "+Math.max(...clusters.map(c=>c.size))+" reports from "+
  Math.max(...clusters.map(c=>c.publisherCount))+" publishers");
console.log("duplicate reports   "+(rows.length-clusters.length)+
  "  (reports that restate an event already held)");
console.log("");

if(corroborated.length){
  console.log("TIME TO INDEPENDENT CORROBORATION  (" + corroborated.length + " multi-publisher events)");
  console.log("  fastest "+corroborated[0]+"m   p25 "+at(.25)+"m   median "+at(.5)+"m   p75 "+at(.75)+
    "m   slowest "+corroborated[corroborated.length-1]+"m");
  const within=n=>corroborated.filter(v=>v<=n).length;
  console.log("  within 15m "+within(15)+"   30m "+within(30)+"   60m "+within(60)+"   3h "+within(180));
  console.log("");
}

const breaking=clusters.filter(c=>c.breaking);
console.log("BREAKING  (3+ independent publishers inside 30 minutes)");
console.log("  "+breaking.length+" of "+clusters.length+" events");
if(!breaking.length){
  console.log("  No event reached three independent publishers within half an hour.");
  console.log("  That is a property of the source mix, not of the detector: a desk");
  console.log("  reading only international outlets learns of an event after the");
  console.log("  newsrooms do. Adding faster sources is what moves this number.");
}
for(const c of breaking.slice(0,10)){
  console.log("  "+String(c.burst)+" publishers/"+String(c.corroborationMinutes)+"m  "+c.lead.title.slice(0,78));
}
console.log("");

console.log("MOST COVERED EVENTS");
for(const c of multi.slice().sort((a,b)=>b.publisherCount-a.publisherCount||b.size-a.size).slice(0,12)){
  console.log("  "+String(c.publisherCount).padStart(2)+" publishers, "+String(c.size).padStart(2)+" reports, "+
    "corroborated "+(c.corroborationMinutes==null?"never":c.corroborationMinutes+"m")+
    "\n     "+c.lead.source+": "+c.lead.title.slice(0,86));
}
