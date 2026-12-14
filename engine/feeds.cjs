const { XMLParser, XMLValidator } = require("fast-xml-parser");
const { createHash } = require("node:crypto");

const feeds = [
  [
    "BBC World",
    "https://feeds.bbci.co.uk/news/world/rss.xml",
    "bbc.co.uk",
    "bbc.com",
  ],
  [
    "BBC US & Canada",
    "https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml",
    "bbc.co.uk",
    "bbc.com",
  ],
  [
    "Guardian World",
    "https://www.theguardian.com/world/rss",
    "theguardian.com",
  ],
  ["Guardian US", "https://www.theguardian.com/us-news/rss", "theguardian.com"],
  ["France 24", "https://www.france24.com/en/rss", "france24.com"],
  ["Al Jazeera", "https://www.aljazeera.com/xml/rss/all.xml", "aljazeera.com"],
  ["NPR", "https://feeds.npr.org/1001/rss.xml", "npr.org"],
  [
    "UN News",
    "https://news.un.org/feed/subscribe/en/news/all/rss.xml",
    "news.un.org",
  ],
  ["BleepingComputer","https://www.bleepingcomputer.com/feed/","bleepingcomputer.com"],
  ["The Hacker News","https://feeds.feedburner.com/TheHackersNews","thehackernews.com"],
  ["SecurityWeek","https://www.securityweek.com/feed/","securityweek.com"],
];
// The core monitor collects these 16 feeds. The regional worker collects the rest.
const deskFeeds=[...feeds,
  ["USGS","https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson","earthquake.usgs.gov"],
  ["GDACS","https://www.gdacs.org/xml/rss.xml","gdacs.org"],
  ["CISA","https://www.cisa.gov/cybersecurity-advisories/all.xml","cisa.gov"],
  ["UK FCDO","https://www.gov.uk/government/organisations/foreign-commonwealth-development-office.atom","gov.uk"],
  ["CNA","https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=6511","channelnewsasia.com"]
];
const rules = [
  ["Cyber",/\b(cyber[ -]?(attacks?|incidents?|espionage|crime|intrusions?)|ransomware|ddos|distributed denial.of.service|(?:data|security|network) breach(?:es)?|data leaks?|stolen (?:customer )?data|hackers?|hacked|malware|phishing|spyware|botnets?)\b/i],
  ["Intelligence",/\b(declassif(?:ied|ication)|whistleblowers?|leaked (?:files|documents?|memos?|records?|reports?)|intelligence (?:disclosures?|leaks?|reports?|agenc(?:y|ies))|espionage|classified (?:files|documents?|information)|spy ring)\b/i],
  [
    "Civil unrest",
    /\b(protests?|protesters?|protesting|demonstrat(?:ors?|ions?)|riots?|unrest|uprising|general strike|crackdown|mass march)\b/i,
  ],
  [
    "Disasters",
    /\b(earthquake|tsunami|mine explosion|miners? trapped|helicopter crash|plane crash|dam collapse|bridge collapse)\b/i,
  ],
  [
    "Infrastructure",
    /\b(blackouts?|power (?:grid|outages?)|internet shutdown|major outage|pipeline explosion)\b/i,
  ],
  [
    "Conflict",
    /\b(air ?strikes?|drone attacks?|missiles?|bombardment|shelling|invasion|cease[ -]?fire|truce|war|military offensive|troops|armed conflict|peace talks|hostages?|nuclear weapons?|blockade|militants?|clashes|fighting|strikes? on)\b/i,
  ],
  [
    "Violence",
    /\b(shoot(?:ing|ings|er)|shot dead|massacre|terroris(?:m|t|ts)|bombings?|explosions?|attacks?|assassinat(?:ed|ion|e)|killed|kills|stabbing|gunmen|gunman|kidnapp(?:ed|ing))\b/i,
  ],
  [
    "Politics",
    /\b(coup|martial law|impeach\w*|resigns?|resignation|no.confidence|state of emergency|sanctions|elections?|coalition collapses|government shutdown|political crisis|constitutional crisis|ousted|overthrown|snap vote|corruption scandal)\b/i,
  ],
];
function classify(title) {
  if (
    /\b(anniversary|years? (?:after|ago|on)|remembers|mourns|look back|in pictures|explainer|opinion|podcast|crossword|obituary|quiz|sports|premier league|football|film review|book review)\b/i.test(
      title,
    )
  )
    return null;
  return rules.find(([, re]) => re.test(title))?.[0] || null;
}
function parse(xml, feed, now = Date.now()) {
  if(feed[0]==="USGS"){
    const data=JSON.parse(xml);
    if(data.type!=="FeatureCollection" || !Array.isArray(data.features))throw Error("Invalid USGS feed");
    const rows=[];
    for(const {properties:p,id} of data.features){
      if(!p || p.type!=="earthquake" || !/^[a-z0-9]+$/i.test(id) ||
         p.url!=="https://earthquake.usgs.gov/earthquakes/eventpage/"+id ||
         !Number.isFinite(p.mag) || p.mag>10 || p.mag<4.5 ||
         !Number.isSafeInteger(p.time) || p.time>now || now-p.time>86400000 ||
         typeof p.place!=="string" || !p.place.trim() || p.place.length>130) continue;
      const serious=p.mag>=6 || ["orange","red"].includes(p.alert);
      const reviewed=p.net==="us" && p.status==="reviewed";
      rows.push({id:createHash("sha256").update(p.url).digest("hex"),url:p.url,source:"USGS",
        topic:serious?"Disasters":null,published:p.time,
        title:"Magnitude "+p.mag+" earthquake. Location: "+p.place.trim(),
        evidence:reviewed?"usgs-reviewed":"usgs-preliminary"});
    }
    return {rows,total:data.features.length,ttl:1};
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true)
    throw Error("Invalid XML");
  const parsed = new XMLParser({ parseTagValue: false }).parse(xml);
  let channel=parsed.rss?.channel;
  if(feed[0]==="UK FCDO" && parsed.feed?.entry){
    channel={item:[parsed.feed.entry].flat().map(e=>({title:e.title,link:e.id,
      pubDate:e.updated,description:e.summary}))};
  }
  if (!channel?.item) throw Error("No RSS items");
  const items = [channel.item].flat(),
    rows = [];
  for (const item of items) {
    if(feed[0]==="GDACS"){
      if(!/^(red|orange)$/i.test(item["gdacs:alertlevel"]))continue;
      if(typeof item.link==="string")item.link=item.link.replace(/^http:\/\/www\.gdacs\.org\//,"https://www.gdacs.org/");
    }
    if (
      typeof item?.title !== "string" ||
      typeof item.pubDate !== "string" ||
      typeof item.link !== "string"
    )
      continue;
    const title = item.title
      .replace(/<[^>]*>/g, "")
      .replace(/&#(821[126789]|822[01]);/g,(_,n)=>String.fromCharCode(Number(n)))
      .replace(/\s+/g, " ")
      .trim();
    const published = Date.parse(item.pubDate);
    if (
      !title ||
      title.length > 500 ||
      !Number.isFinite(published) ||
      published > now ||
      now - published > 48 * 3600000
    )
      continue;
    let url;
    try {
      url = new URL(item.link);
    } catch {
      continue;
    }
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !feed
        .slice(2)
        .some(
          (domain) =>
            url.hostname === domain || url.hostname.endsWith("." + domain),
        )
    )
      continue;
    url.hash = "";
    for (const key of [...url.searchParams.keys()])
      if (/^(utm_|at_|CMP$|outputType$)/i.test(key))
        url.searchParams.delete(key);
    const topic = feed[0]==="GDACS"?"Disasters":feed[0]==="CISA"?"Cyber":classify(title);
    const id = createHash("sha256").update(url.href).digest("hex");
    const summary = typeof item.description === "string"
      ? item.description.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,600) : "";
    rows.push({ id, title, url: url.href, topic, published, source: feed[0], summary });
  }
  return {
    rows,
    total: items.length,
    ttl: Math.max(1, Math.ceil(Number(channel.ttl) || 5)),
  };
}
async function fetchFeed(feed, previous) {
  const headers = {
    "User-Agent": "FaultLineOSINT/0.1 (+https://faultlineosint.org)",
  };
  if (previous?.etag) headers["If-None-Match"] = previous.etag;
  if (previous?.modified) headers["If-Modified-Since"] = previous.modified;
  const res = await fetch(feed[1], {
    headers,
    signal: AbortSignal.timeout(18000),
    redirect: "error",
  });
  if (res.status === 304) return null;
  if (!res.ok) throw Error("HTTP " + res.status);
  const parts = [];
  let size = 0;
  for await (const part of res.body) {
    if ((size += part.length) > 3000000) throw Error("Feed too large");
    parts.push(part);
  }
  const parsed=parse(Buffer.concat(parts).toString(), feed);
  const maxAge=Number(res.headers.get("cache-control")?.match(/\bmax-age=(\d+)/i)?.[1] || 0);
  return {
    ...parsed, ttl: Math.max(parsed.ttl,Math.ceil(maxAge/60)),
    etag: res.headers.get("etag"),
    modified: res.headers.get("last-modified"),
  };
}
const publishingFeeds=[...deskFeeds,...require("./regional.json")];
module.exports = { feeds, deskFeeds, publishingFeeds, parse, classify, fetchFeed };
