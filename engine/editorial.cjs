const {createHash}=require("node:crypto");
const {publishingFeeds}=require("./feeds.cjs");
const {sourceName}=require("../coverage.js");
const {publisherOf}=require("./cluster.cjs");
const hazards=[
  ["Earthquake",/\bearthquake\b/i],
  ["Helicopter crash",/\bhelicopter crash\b/i],["Plane crash",/\bplane crash\b/i],
  ["Explosion",/\bexplosion\b/i],["Mass shooting",/\bmass shooting\b/i],["Ceasefire",/\bcease[ -]?fire\b/i],
  ["Tsunami",/\btsunami\b/i],["Coup",/\bcoup\b/i],["Data breach",/\bdata breach\b/i]
];
const parent={"Earthquake":"Disasters","Tsunami":"Disasters","Helicopter crash":"Disasters","Plane crash":"Disasters",
  "Ceasefire":"Conflict","Coup":"Politics","Data breach":"Cyber","Mass shooting":"Violence","Explosion":"Violence"};
function label(a){
  return hazards.find(([name,pattern])=>parent[name]===a.topic&&pattern.test(a.title))?.[0]||a.topic;
}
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
// Publishers in the group that independently carry the same account.
//
// The group arriving here is a clustered event, so sameness of incident is
// already established and no longer has to be re-derived from matching country
// and hazard label. Those two tests were proxies for "same event" and they
// failed constantly: country is derived per article and is frequently absent,
// and outlets label the same incident differently, so every alert fell through
// to Unconfirmed. Every test that guards honesty is kept — identical wire copy
// is not a second witness, and outlets disagreeing on a toll do not corroborate
// that toll.
function corroborating(a,coverage){
  const count=deaths(a.title);
  const mine=publisherOf(a.source);
  const others=new Set();
  for(const b of coverage){
    const who=publisherOf(b.source);
    if(!who || who===mine)continue;
    if(a.title.toLowerCase()===b.title.toLowerCase())continue;
    if(count!==null && deaths(b.title)!==count)continue;
    others.add(who);
  }
  return others;
}
function status(a,coverage){
  if(reviewed(a))return "Confirmed";
  // Developing describes coverage of the incident, never confirmation of a toll.
  return corroborating(a,coverage).size?"Developing":"Unconfirmed";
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
  const state=status(a,coverage);
  const build=tally=>(update?"UPDATE · ":"")+header+"\n\n"+headline+"\n\nSource: "+sourceName(a.source)+
    (a.credit?"\nMedia: "+a.credit:"")+"\nStatus: "+state+tally+" · "+reference(key);
  const footer="\n\nMore in bio.";
  const weigh=text=>Array.from(text).reduce((n,c)=>n+(c.codePointAt(0)>0x10ff?2:1),0)+
    footer.length+(links?24:0);
  // How many independent desks carry the account, which is the one piece of
  // provenance a reader cannot otherwise check. It is dropped rather than
  // allowed to push a post over the limit: an alert that fits without the
  // tally is worth more than a tally that costs the alert. A single desk adds
  // nothing to "Unconfirmed", so it is only stated from two upward.
  const count=state==="Confirmed"?0:corroborating(a,coverage).size+1;
  const text=count>1&&weigh(build(" · "+count+" sources"))<=280?build(" · "+count+" sources"):build("");
  if(weigh(text)>280)return;
  return text+(links?"\n"+url.href:"")+footer;
}
// A significant update to an alert already sent.
//
// The threshold is unchanged: a reported toll up by at least five AND by half.
// What changed is who may report it. This previously required the SAME outlet
// revising the SAME article, so an update could only come from a newsroom
// editing its own headline — which is why no UPDATE had ever been published.
// The candidate now only has to belong to the event's cluster, which the
// caller passes as that event's coverage, so a rise first reported elsewhere
// can follow the original under its reference.
//
// The toll rule carries more weight under this change, and holds up: it is a
// rise of half again, not a few casualties, so two outlets merely disagreeing
// over a count cannot present as a development.
function significant(previous,a){
  const before=previous.deaths,after=deaths(a.title);
  if(before===null||after===null||after-before<Math.max(5,Math.ceil(before*.5)))return false;
  // Country is evidence, not identity: it is absent on many reports and
  // outlets disagree on it, so only a genuine contradiction disqualifies.
  const where=a.country||"";
  if(where && previous.country && where!==previous.country)return false;
  // "another" no longer has to sit directly against the hazard noun: "Another
  // China earthquake kills 100" announces a second incident just as plainly as
  // "another earthquake" does, and reporting it as a rising toll on the first
  // would misstate both. Broadening only ever withholds an update, which is
  // the safe direction, and it matters more now that any outlet may file one.
  return label(a)===previous.kind &&
    !/\b(another|separate|second|earlier|previous|aftershock)\b/i.test(a.title);
}
module.exports={compose,significant,reference,label,deaths,reviewed,status};
