const {createHash}=require("node:crypto");
const {publishingFeeds}=require("./feeds.cjs");
const {sourceName}=require("../coverage.js");
const hazards=[
  ["Earthquake",/\bearthquake\b/i],["Mine explosion",/\bmine explosion\b/i],
  ["Helicopter crash",/\bhelicopter crash\b/i],["Plane crash",/\bplane crash\b/i],
  ["Explosion",/\bexplosion\b/i],["Mass shooting",/\bmass shooting\b/i],["Ceasefire",/\bcease[ -]?fire\b/i],
  ["Tsunami",/\btsunami\b/i],["Coup",/\bcoup\b/i],["Data breach",/\bdata breach\b/i]
];
function label(a){return hazards.find(([,pattern])=>pattern.test(a.title))?.[0]||a.topic}
function reference(key){return "FL-"+createHash("sha256").update(key).digest("hex").slice(0,6).toUpperCase()}
function deaths(title){
  if(/\b(?:feared|estimated|could|may|missing|denies|injured or|up to|wounded or|more than|over|at most|nearly)\b/i.test(title))return null;
  const text=title.toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g,
    w=>"zero one two three four five six seven eight nine ten".split(" ").indexOf(w));
  const matches=[...text.matchAll(/\b(?:kills?|killing|death toll (?:rises to|climbs to|hits|reaches|at)) (?:at least )?(\d{1,6})\b(?![,.]\d| (?:million|thousand|or|to)\b)|(?<![\d,.])\b(\d{1,6}) (?:people )?(?:dead|killed)\b/g)];
  return matches.length===1?Number(matches[0][1]||matches[0][2]):null;
}
function reviewed(a){
  return a.source==="USGS" && a.evidence==="usgs-reviewed" &&
    /^Magnitude [0-9.]+ earthquake\. Location: /.test(a.title);
}
function status(a,coverage){
  if(reviewed(a))return "Confirmed";
  // Developing describes coverage of the incident, never confirmation of a toll.
  const count=deaths(a.title);
  const other=coverage.some(b=>a.country && a.country===b.country &&
    sourceName(a.source)!==sourceName(b.source) && label(a)===label(b) &&
    a.title.toLowerCase()!==b.title.toLowerCase() &&
    (count===null || deaths(b.title)===count));
  return other?"Developing":"Unconfirmed";
}
function compose(a,coverage,key,update,links){
  const feed=publishingFeeds.find(f=>f[0]===a.source);
  if(!feed || !URL.canParse(a.url))return;
  const url=new URL(a.url);
  if(url.protocol!=="https:" || url.username || url.password || url.port ||
    !feed.slice(2).some(d=>url.hostname===d||url.hostname.endsWith("."+d)))return;
  const region=a.country && a.title.toLowerCase().includes(a.country.toLowerCase())?a.country:null;
  const header=[region,label(a)].filter(Boolean).join(" | ").toUpperCase();
  let headline=a.title;
  if(a.source==="USGS")headline=a.title.replace(". Location: "," · ");
  // Convert only the narrow, unambiguous construction. Preserve qualifiers.
  const quake=a.title.match(/^Earthquake in ([\p{L} -]+) kills (at least )?(\d{1,6})(?: as (rescuers (?:search|work)[^.!?]+))?$/iu);
  if(quake && quake[1]===a.country && Number(quake[3])>1){
    headline=(quake[2]?"At least ":"")+quake[3]+" people have been reported killed in an earthquake in "+a.country+".";
    if(quake[4])headline+=" R"+quake[4].slice(1)+".";
  }
  if(a.brief)headline=a.brief;
  const text=(update?"UPDATE · ":"")+header+"\n\n"+headline+"\n\nSource: "+sourceName(a.source)+
    "\nStatus: "+status(a,coverage)+" · "+reference(key);
  const weight=Array.from(text).reduce((n,c)=>n+(c.codePointAt(0)>0x10ff?2:1),0);
  if(weight+(links?24:0)>280)return;
  return text+(links?"\n"+url.href:"");
}
function significant(previous,a){
  const before=previous.deaths,after=deaths(a.title);
  if(before===null||after===null||after-before<Math.max(5,Math.ceil(before*.5)))return false;
  return a.source===previous.source && a.slug===previous.article &&
    label(a)===previous.kind && (a.country||"")===previous.country &&
    !/\b(another (?:earthquake|crash|explosion)|separate|second|earlier|previous|aftershock)\b/i.test(a.title);
}
module.exports={compose,significant,reference,label,deaths,reviewed,status};
