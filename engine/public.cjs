const {resolvePlace}=require("./places.cjs");
const countries=require("world-countries");
const { publishingFeeds:feeds,fetchFeed }=require("./feeds.cjs");
const aliases = { KWT:["Kuwaiti"],JPN:["Japanese"],IRN:["Iranian"],ISR:["Israeli"],SAU:["Saudi"], USA:["US","USA","U.S.","Milwaukee","NYC","Indiana","Washington DC","New York City"],GBR:["UK","U.K."],PSE:["Gaza","West Bank"],CZE:["Czech Republic"],TUR:["Turkey","Türkiye"],KOR:["Seoul"],PRK:["Pyongyang"],COD:["DR Congo","DRC"],IND:["New Delhi","Indian"],UKR:["Kyiv"],AUS:["Sydney"],NOR:["Oslo"],SDN:["Khartoum"] };
const patterns=[];
for(const c of countries){
 const name=c.name.common;
 // Avoid ambiguous names and cases where a state name is part of another country.
 const names=["Georgia","Jordan","Chad","Jersey","Turkey","Congo","Guinea","Dominica","Niger","Sudan","Ireland","South Georgia"].includes(name)?[]:[name];
 for(const n of [...names,...(aliases[c.cca3]||[])]){
   patterns.push([new RegExp("(?<![\\w])"+n.replaceAll(".","\\.")+"(?![\\w])"),c]);
 }
}
function location(title,summary=""){
 const found=new Set();
 for(const [re,c] of patterns)if(re.test(title))found.add(c);
 for(const [re,id] of [[/(?<!South )\bSudan\b/,"SDN"],[/(?<!Northern )\bIreland\b/,"IRL"],[/\bNiger\b/,"NER"],[/\bDominica\b/,"DMA"]]){
   if(re.test(title))found.add(countries.find(c=>c.cca3===id));
 }
 if(found.size>1)return {};
 return resolvePlace(title,summary,[...found][0]);
}
function project(rows){
 const unique=new Map();
 for(const {id,title,source,published,topic,url,summary} of rows){
   if(!topic||unique.has(id))continue;
   unique.set(id,{slug:id,title,source,publishedAt:published,topic,url,...location(title,summary)});
 }
 return [...unique.values()].sort((a,b)=>b.publishedAt-a.publishedAt);
}
const cache=new Map();
let pending;
async function collect(){
 if(pending)return pending;
 pending=Promise.all(feeds.map(async feed=>{
  const old=cache.get(feed[0]);
  if(old?.next>Date.now())return old;
  try{
   const result=await fetchFeed(feed,old);
   const entry={...(result||old),next:Date.now()+(result||old).ttl*60000};
   cache.set(feed[0],entry);
   return entry;
  }catch(error){
   const reason=/^HTTP \d{3}$|^Invalid XML$|^No RSS items$|^Feed too large$/.test(error.message)?error.message:
     error.name==="TimeoutError"?"Timeout":"Unavailable";
   return {failure:{source:feed[0],reason}};
  }
 })).then(results=>{
   const ok=results.filter(r=>!r.failure);
   const unavailable=results.filter(r=>r.failure).map(r=>r.failure);
   const checked=Date.now();
   const rows=ok.flatMap(r=>r.rows).filter(r=>r.published>=checked-48*3600000);
   return {checked,healthy:ok.length,total:feeds.length,unavailable,reports:project(rows)};
 }).finally(()=>{pending=null});
 return pending;
}
module.exports={collect,project,location};
