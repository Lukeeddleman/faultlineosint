const { test } = require("node:test");
const assert = require("node:assert/strict");
const { classify, parse, deskFeeds:feeds } = require("./feeds.cjs");
const { createStore } = require("./store.cjs");
const now = Date.now();
const item = (link, title = "Peace talks resume", at = now) =>
  "<item><title><![CDATA[" +
  title +
  "]]></title><link>" +
  link +
  "</link><pubDate>" +
  new Date(at).toUTCString() +
  "</pubDate></item>";
const rss = (items) =>
  "<rss><channel><ttl>15</ttl>" + items + "</channel></rss>";
const url = "https://www.bbc.com/story";
test("rejects foreign links, executable URLs, future dates and old news", () => {
  const bad = [
    "javascript:alert(1)",
    "https://bbc.com.evil.example/",
    "https://www.bbc.com@evil.example/",
    "http://bbc.com/",
    "not-a-url",
  ];
  const { rows, ttl } = parse(
    rss(
      bad.map((s) => item(s)).join("") +
        item(url, undefined, now + 3600000) +
        item(url, undefined, now - 49 * 3600000) +
        item(url),
    ),
    feeds[0],
    now,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].url, url);
  assert.equal(ttl, 15);
});
test("rejects DTDs and malformed RSS", () => {
  for (const xml of [
    "<!DOCTYPE rss>" + rss(item(url)),
    "<rss>",
    "<html></html>",
  ])
    assert.throws(() => parse(xml, feeds[0]));
});
test("normalizes links and filters anniversary items", () => {
  const { rows } = parse(
    rss(item(url + "?utm_source=mail#part") + item(url + "?at_campaign=RSS")),
    feeds[0],
  );
  assert.equal(rows[0].id, rows[1].id);
  assert.equal(classify("Anniversary of mall shooting"), null);
  assert.equal(classify("Protesters gather in capital"), "Civil unrest");
  assert.equal(classify("Prime minister resigns"), "Politics");
  assert.equal(classify("Earthquake shuts down roads"), "Disasters");
  assert.equal(classify("Cyberattack disrupts service"), "Cyber");
  assert.equal(classify("Shooting under investigation"), "Violence");
  for(const title of ["Ransomware hits hospital","DDoS attack interrupts service","Ministry reports data breach"]) assert.equal(classify(title),"Cyber");
  assert.equal(classify("Regional grid blackout"),"Infrastructure");
  assert.equal(classify("Declassified files released"),"Intelligence");
  assert.equal(classify("Ceasefire announced"), "Conflict");
});
test("a corrected headline replaces its previous version and retains first detection", () => {
  const store = createStore(":memory:");
  try {
    const feed = feeds[0],
      name = feed[0];
    const first = parse(rss(item(url) + item(url)), feed);
    store.record(name, first, {}, now);
    store.record(
      name,
      parse(rss(item(url, "Peace talks delayed")), feed),
      store.snapshot().feeds[0],
      now + 1,
    );
    store.record(name, null, store.snapshot().feeds[0], now + 2);
    const { reports, feeds: s } = store.snapshot();
    assert.equal(reports.length, 1);
    assert.equal(reports[0].title, "Peace talks delayed");
    assert.equal(reports[0].seen, now);
    assert.equal(reports[0].changed, now + 1);
    assert.equal(s[0].next, now + 2 + 15 * 60000);
  } finally {
    store.close();
  }
});

test("one failed publisher cannot stop the others or cause a tight retry loop", async (t) => {
  const store = createStore(":memory:");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (address) => {
    calls++;
    if (address === feeds[0][1]) return new Response("", {status: 503});
    if(address.includes("earthquake.usgs.gov"))return Response.json({type:"FeatureCollection",features:[]});
    const domain = feeds.find(f => f[1] === address)[2];
    return new Response(rss(item("https://" + domain + "/story")));
  });
  try {
    await store.scan();
    const result = store.snapshot();
    assert.equal(result.feeds[0].error, "HTTP 503");
    assert.ok(result.feeds[0].next > Date.now());
    assert.equal(result.feeds.filter(f => f.success).length, feeds.length - 1);
    assert.ok(result.reports.length > 0);
    await store.scan();
    assert.equal(calls, feeds.length);
  } finally { store.close(); }
});

test("conditional requests use the previous publisher validators", async (t) => {
  const { fetchFeed } = require("./feeds.cjs");
  t.mock.method(globalThis, "fetch", async (address, options) => {
    assert.equal(options.headers["If-None-Match"], '"previous"');
    assert.equal(options.headers["If-Modified-Since"], "Sun, 13 Dec 2026 00:00:00 GMT");
    return new Response(null, { status: 304 });
  });
  assert.equal(await fetchFeed(feeds[0], {
    etag: '"previous"', modified: "Sun, 13 Dec 2026 00:00:00 GMT",
  }), null);
});

const {groupCoverage}=require("../coverage.js");
test("one earthquake with changing figures and multiple articles per outlet",()=>{
 const articles=[
  ["NPR","Earthquake in China kills at least 61"],
  ["Al Jazeera","Earthquake in northwest China kills at least 39"],
  ["Al Jazeera","Death toll rises after earthquake hits northwest China"],
  ["France 24","5.4 magnitude earthquake in northwestern China"]
 ].map(([source,title],i)=>({country:"China",topic:"Disasters",source,title,publishedAt:now-i*3600000}));
 const events=groupCoverage(articles);
 assert.equal(events.length,1);
 assert.equal(events[0].sourceCount,3);
 assert.deepEqual(events[0].coverage,articles);
});
test("different places, magnitudes and later events remain separate",()=>{
 const quake={source:"BBC World",topic:"Disasters",country:"China",title:"5.4 magnitude earthquake in northwest China",publishedAt:now};
 for(const update of [{title:"Earthquake in southern China"},{title:"Magnitude 7.0 earthquake in northwest China"},{country:"Japan"},{publishedAt:now-86400000},{title:"Second earthquake in northwest China"}]){
   assert.equal(groupCoverage([quake,{...quake,...update}]).length,2);
 }
});

test("country-only headlines stay unpinned, named places use approximate geography",()=>{
 const {location}=require("./public.cjs");
 const bloomington=location("Shooting at Indiana mall","Police are investigating in Bloomington.");
 assert.equal(bloomington.city,"Bloomington");
 assert.equal(bloomington.division,"Indiana");
 assert.equal(location("Protests in Milwaukee").city,"Milwaukee");
 assert.equal(location("Transit shutdown in Austin, Texas").division,"Texas");
 assert.equal(location("Parliament meets in Oslo, Norway").city,"Oslo");
 assert.equal(location("Fighting in Khartoum, Sudan").city,"Khartoum");
 assert.equal(location("Disruption in Texas").precision,"region");
 assert.equal(location("US government shutdown").lat,undefined);
 assert.equal(location("Rallies across the US").lon,undefined);
 assert.equal(location("Protests in Bloomington").city,undefined);
});
test("grouped coverage retains the best supported location",()=>{
 const a={topic:"Disasters",title:"Earthquake in China",country:"China",source:"NPR",publishedAt:now};
 const b={...a,source:"BBC World",precision:"region",division:"Gansu",lat:36,lon:103};
 const [event]=groupCoverage([a,b]);
 assert.equal(event.division,"Gansu");
 assert.equal(event.sourceCount,2);
 assert.equal(groupCoverage([b,{...b,division:"Sichuan"}]).length,2);
});
test("regional sources preserve the core when private monitor URLs match",async t=>{
  const regional=require("./regional.cjs").createRegional(":memory:");
  t.after(()=>regional.close());
  const sources=require("./regional.json");
  const {deskFeeds}=require("./feeds.cjs");
  assert.equal(sources.length,29);
  assert.equal(new Set([...deskFeeds,...sources].map(f=>f[1])).size,45);
  t.mock.method(globalThis,"fetch",async address=>{
    const feed=sources.find(f=>f[1]===address);
    return new Response(rss(item("https://"+feed[2]+"/report","Earthquake disrupts city&#8217;s power")));
  });
  await regional.scan();
  const core={reports:[],feeds:[],publishing:{recent:[]}};
  const combined=regional.combine(core);
  assert.equal(combined.reports.length,29);
  assert.ok(combined.reports.every(r=>r.regional && !r.title.includes("&#")));
  assert.deepEqual(core,{reports:[],feeds:[],publishing:{recent:[]}});
  core.reports.push({...combined.reports[0],regional:false});
  const merged=regional.combine(core);
  assert.equal(merged.reports.length,29);
  assert.equal(merged.reports.filter(r=>r.regional).length,28);
  assert.equal(merged.publishing.recent.length,0);
});
test("public collector uses the publisher roster, isolates failures and shares simultaneous refreshes",async t=>{
  const {publishingFeeds}=require("./feeds.cjs");
  const {collect}=require("./public.cjs");
  const calls=[];
  t.mock.method(globalThis,"fetch",async address=>{
    calls.push(address);
    const [name,,host]=publishingFeeds.find(f=>f[1]===address);
    if(name==="NPR")return new Response("",{status:503});
    if(name==="USGS")return Response.json({type:"FeatureCollection",features:[]});
    return new Response(rss(item("https://"+host+"/news","Earthquake disrupts city&#8217;s power")));
  });
  const [result,second]=await Promise.all([collect(),collect()]);
  assert.deepEqual(calls,publishingFeeds.map(f=>f[1]));
  assert.equal(result,second);
  assert.equal(result.total,45);
  assert.equal(result.healthy,44);
  assert.deepEqual(result.unavailable,[{source:"NPR",reason:"HTTP 503"}]);
  for(const source of ["BBC World","CNA","Dawn","The Kyiv Independent"]){
    assert.ok(result.reports.some(r=>r.source===source && r.title.includes("city’s")));
  }
  assert.ok(result.reports.every(r=>!("summary" in r || "evidence" in r || "seen" in r)));
});
