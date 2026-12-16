const {test}=require("node:test");
const assert=require("node:assert/strict");
const {cluster,coverageGroups,tokenize,entities,publisherOf,weigh,vector,similarity}=require("./cluster.cjs");

const now=Date.now();
const minute=60000;
let seq=0;
// Reports as the store holds them: published is the outlet's own timestamp.
const at=(minutes,source,title)=>({id:"r"+(++seq),title,source,url:"https://example.test/"+seq,topic:"Conflict",published:now-minutes*minute});
const sizes=cs=>cs.map(c=>c.size).sort((a,b)=>b-a);
const find=(cs,re)=>cs.find(c=>c.members.some(m=>re.test(m.title)));

test("terms fold demonyms onto their place names",()=>{
  // The place is usually the most discriminative term in a breaking headline
  // and outlets rarely agree on its form.
  for(const [a,b] of [["Haitian","Haiti"],["Ukrainian","Ukraine"],["Russian","Russia"],["Indian","India"],["Israeli","Israel"]]){
    assert.deepEqual(tokenize(a),tokenize(b),a+" should match "+b);
  }
});

test("grouped numerals stay one term",()=>{
  // "1,000 prisoners" must not become the unrelated terms 1 and 000.
  assert.ok(tokenize("Russia and Ukraine free 1,000 prisoners of war").includes("#1000"));
  assert.ok(!tokenize("1,000 freed").includes("#000"));
});

test("entities come from capitalisation and figures, not frequency",()=>{
  const e=entities("Nearly 300 killed in security operation against Haitian gangs in Carrefour");
  assert.ok(e.has("haiti"),"demonym reduces into the place");
  assert.ok(e.has("carre"));
  assert.ok(e.has("#300"));
  assert.ok(!e.has("secur"),"lowercase words are not entities");
});

test("one newsroom's regional editions are a single publisher",()=>{
  // Counting them separately would manufacture corroboration that does not
  // exist, which is the number the whole burst measure rests on.
  assert.equal(publisherOf("BBC World"),publisherOf("BBC US & Canada"));
  assert.equal(publisherOf("Guardian World"),publisherOf("Guardian US"));
  assert.notEqual(publisherOf("BBC World"),publisherOf("Al Jazeera"));
});

test("independent reports on one event become a single cluster",()=>{
  const cs=cluster([
    at(50,"France 24","About 40 Indian miners trapped after explosion in coal mine"),
    at(40,"Al Jazeera","Two killed, dozens trapped after Indian coal mine explosion"),
    at(20,"CNA","At least 50 remain trapped in Indian coal mine after Sunday explosion"),
  ],{now});
  assert.equal(cs.length,1);
  assert.equal(cs[0].size,3);
  assert.equal(cs[0].publisherCount,3);
});

test("unrelated stories sharing a generic vocabulary stay apart",()=>{
  // Similarity cannot decide this: measured on the live corpus these score
  // higher than genuine corroboration does. Only the absence of a shared
  // entity separates them.
  const cs=cluster([
    at(90,"SecurityWeek","Five European Airlines Disclose Customer Data Breaches"),
    at(60,"BleepingComputer","Barnes & Noble discloses data breach exposing customer info"),
    at(30,"The Hacker News","Trend Micro discloses data breach after NemesIIS attacks"),
  ],{now});
  assert.equal(cs.length,3,"three different victims are three events");
});

test("near-identical boilerplate from one desk stays apart",()=>{
  const cs=cluster([
    at(80,"UK FCDO","Cyber: list of designations and sanctions notices"),
    at(70,"UK FCDO","South Sudan: list of designations and sanctions notices"),
  ],{now});
  assert.equal(cs.length,2);
});

test("an explicitly separate incident never joins the first",()=>{
  const cs=cluster([
    at(60,"BBC World","Explosion at Kabul airport kills 12"),
    at(30,"Al Jazeera","Second explosion at Kabul airport kills 4 more"),
  ],{now});
  assert.equal(cs.length,2,"reporting a second blast as an update would misstate it");
});

test("earthquakes of different magnitude are different events",()=>{
  const cs=cluster([
    at(60,"BBC World","Magnitude 6.1 earthquake strikes near Antofagasta Chile"),
    at(55,"Al Jazeera","Magnitude 4.8 earthquake strikes near Antofagasta Chile"),
  ],{now});
  assert.equal(cs.length,2,"magnitude identifies a quake rather than counting victims");
  const same=cluster([
    at(60,"BBC World","Magnitude 6.1 earthquake strikes near Antofagasta Chile"),
    at(55,"Al Jazeera","Magnitude 6.2 earthquake strikes near Antofagasta Chile"),
  ],{now});
  assert.equal(same.length,1,"a revised magnitude is the same quake");
});

test("a burst counts independent publishers, never repeat filings",()=>{
  const repeats=cluster([
    at(30,"Al Jazeera","Gunmen kill at least 13 people in Tumaco Colombia"),
    at(25,"Al Jazeera","Gunmen kill at least 13 people in Tumaco Colombia as toll rises"),
    at(20,"Al Jazeera","Gunmen attack in Tumaco Colombia leaves at least 13 dead"),
  ],{now});
  assert.equal(repeats[0].size,3);
  assert.equal(repeats[0].burst,1,"one desk filing three times is not corroboration");
  assert.equal(repeats[0].breaking,false);

  const independent=cluster([
    at(30,"Al Jazeera","Gunmen kill at least 13 people in Tumaco Colombia"),
    at(25,"BBC World","At least 13 killed in armed attack in Tumaco Colombia"),
    at(20,"France 24","Colombia: 13 dead in Tumaco guerrilla attack"),
  ],{now});
  assert.equal(independent[0].burst,3);
  assert.equal(independent[0].breaking,true);
});

test("corroboration time measures the first independent confirmation",()=>{
  const cs=cluster([
    at(120,"Al Jazeera","Gunmen kill at least 13 people in Tumaco Colombia"),
    at(115,"Al Jazeera","Tumaco Colombia attack death toll holds at 13"),
    at(75,"BBC World","At least 13 killed in armed attack in Tumaco Colombia"),
  ],{now});
  // 45 minutes to the BBC, not 5 to Al Jazeera's own follow-up.
  assert.equal(cs[0].corroborationMinutes,45);
});

test("a single publisher yields no corroboration time",()=>{
  const cs=cluster([at(30,"Al Jazeera","Gunmen kill at least 13 people in Tumaco Colombia")],{now});
  assert.equal(cs[0].corroborationMinutes,null);
  assert.equal(cs[0].publisherCount,1);
});

test("reports outside the window are excluded",()=>{
  const cs=cluster([
    at(30,"BBC World","Gunmen kill at least 13 people in Tumaco Colombia"),
    at(60*80,"Al Jazeera","At least 13 killed in armed attack in Tumaco Colombia"),
  ],{now,window:48*3600000});
  assert.equal(cs.length,1,"the older report falls outside 48 hours");
});

test("future-dated and untitled reports are dropped",()=>{
  const cs=cluster([
    {id:"a",title:"Gunmen kill 13 in Tumaco Colombia",source:"BBC World",published:now+3600000},
    {id:"b",title:"",source:"Al Jazeera",published:now-minute},
  ],{now});
  assert.equal(cs.length,0);
});

test("the lead report is the earliest, so attribution follows who filed first",()=>{
  const cs=cluster([
    at(20,"BBC World","At least 13 killed in armed attack in Tumaco Colombia"),
    at(90,"Al Jazeera","Gunmen kill at least 13 people in Tumaco Colombia"),
  ],{now});
  assert.equal(cs[0].lead.source,"Al Jazeera");
  assert.equal(cs[0].firstAt,now-90*minute);
});

test("clustering is deterministic regardless of input order",()=>{
  const rows=[
    at(90,"France 24","About 40 Indian miners trapped after explosion in coal mine"),
    at(60,"Al Jazeera","Two killed, dozens trapped after Indian coal mine explosion"),
    at(30,"CNA","At least 50 remain trapped in Indian coal mine after Sunday explosion"),
    at(45,"SecurityWeek","Deloitte Notifies US Employees of Payroll Data Breach"),
  ];
  const forward=sizes(cluster(rows,{now}));
  const reversed=sizes(cluster(rows.slice().reverse(),{now}));
  assert.deepEqual(forward,reversed);
});

test("term weighting demotes words common to the corpus",()=>{
  const docs=[["attack","akira"],["attack","deloitte"],["attack","mailbird"],["attack","woolworths"]];
  const w=weigh(docs);
  assert.ok(w.get("akira")>w.get("attack"),"a term in every document carries little identity");
});

test("similarity is bounded and self-consistent",()=>{
  const docs=[tokenize("Akira ransomware disrupted in global takedown"),tokenize("Deloitte discloses payroll data breach")];
  const w=weigh(docs);
  const a=vector(docs[0],w),b=vector(docs[1],w);
  assert.ok(Math.abs(similarity(a,a)-1)<1e-9,"a report is identical to itself");
  assert.ok(similarity(a,b)>=0&&similarity(a,b)<1);
});

test("an empty input produces no clusters",()=>{
  assert.deepEqual(cluster([],{now}),[]);
  assert.deepEqual(coverageGroups([],{now}),[]);
});

// coverageGroups sits in the live publish path in place of groupCoverage, so
// the shape it returns is a contract: the publisher reads coverage order,
// inherited fields and geography straight off it.
const projected=(minutes,source,title,extra={})=>
  ({slug:"s"+(++seq),title,source,url:"https://example.test/p"+seq,topic:"Conflict",
    publishedAt:now-minutes*minute,...extra});

test("coverage groups keep the shape the publisher consumes",()=>{
  const rows=[
    projected(10,"BBC World","At least 13 killed in armed attack in Tumaco Colombia",{precision:"region",city:null,division:"Narino"}),
    projected(90,"Al Jazeera","Gunmen kill at least 13 people in Tumaco Colombia",{precision:"city",city:"Tumaco",lat:1.8,lon:-78.8}),
  ].sort((a,b)=>b.publishedAt-a.publishedAt);
  const [group,...rest]=coverageGroups(rows,{now});
  assert.equal(rest.length,0,"one event");
  assert.equal(group.coverage.length,2);
  // Newest first, inside the group and in the group's own fields.
  assert.equal(group.coverage[0].source,"BBC World");
  assert.equal(group.slug,group.coverage[0].slug);
  assert.equal(group.title,group.coverage[0].title);
  // Geography comes from the best supported member, not the newest one.
  assert.equal(group.city,"Tumaco");
  assert.equal(group.precision,"city");
  // Publishers, not feeds.
  assert.equal(group.sourceCount,2);
});

test("coverage groups partition the input exactly once",()=>{
  const rows=[
    projected(10,"BBC World","At least 13 killed in armed attack in Tumaco Colombia"),
    projected(40,"Al Jazeera","Gunmen kill at least 13 people in Tumaco Colombia"),
    projected(70,"SecurityWeek","Deloitte Notifies US Employees of Payroll Data Breach"),
    projected(100,"CNA","India coal mine explosion kills two and leaves 53 trapped"),
  ].sort((a,b)=>b.publishedAt-a.publishedAt);
  const groups=coverageGroups(rows,{now});
  const slugs=groups.flatMap(g=>g.coverage.map(r=>r.slug));
  assert.equal(slugs.length,rows.length,"every report is placed");
  assert.equal(new Set(slugs).size,rows.length,"and placed only once");
  assert.equal(new Set(groups.map(g=>g.id)).size,groups.length,"group ids are unique");
  // Groups arrive newest first so the publisher's reverse() still yields oldest first.
  assert.ok(groups.every((g,i)=>i===0||groups[i-1].publishedAt>=g.publishedAt));
});

test("coverage groups expose the convergence measure without disturbing dispatch",()=>{
  const rows=[
    projected(10,"France 24","Colombia: 13 dead in Tumaco guerrilla attack"),
    projected(20,"BBC World","At least 13 killed in armed attack in Tumaco Colombia"),
    projected(30,"Al Jazeera","Gunmen kill at least 13 people in Tumaco Colombia"),
  ];
  const [group]=coverageGroups(rows,{now});
  assert.equal(group.cluster.burst,3);
  assert.equal(group.cluster.breaking,true);
  assert.equal(group.cluster.corroborationMinutes,10);
  assert.deepEqual(group.cluster.publishers.slice().sort(),group.cluster.publishers.slice().sort());
});
