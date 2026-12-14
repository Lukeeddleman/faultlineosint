const {test}=require("node:test");
const assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const {init,publish,format,recent}=require("./publisher.cjs");
const {client,exchange,authorize,protect}=require("./x.cjs");
const {feeds,parse}=require("./feeds.cjs");
const now=Date.now();
test("score 60 and 90 minutes are inclusive for live dispatch",async t=>{
  const {db,driver,sent}=setup(t);
  driver.config.format="original-v1";
  driver.config.since=now-120*60000;
  driver.assess=async()=>({impact:"regional",reach:"regional",timing:"breaking",reason:"Regional disruption"});
  driver.generate=async(_,line)=>line?true:"A suspected cyberattack disrupted rail service across France.";
  const row={...article(82,"French trains halted by suspected cyberattack"),topic:"Cyber",published:now-90*60000};
  await publish(db,[{...row,published:row.published-1}],driver,now);
  assert.equal(recent(db).length,0);
  await publish(db,[row],driver,now);
  assert.equal(recent(db)[0].score,60);
  assert.equal(sent.length,1);
  assert.match(sent[0],/suspected cyberattack/);
});
test("qualified news is eligible only with preserved uncertainty",()=>{
  const {valid}=require("./brief.cjs");
  for(const word of ["reportedly","apparently","alleged","allegedly","suspected"]){
    const title=["reportedly","apparently","allegedly"].includes(word)?
      "Cyberattack "+word+" halts rail service in France":"French trains halted by "+word+" cyberattack";
    const line=title.startsWith("Cyberattack")?"Rail services in France were "+word+" disrupted by a cyberattack.":
      "A "+word+" cyberattack disrupted rail services in France.";
    assert.ok(format(article(1,title)));
    assert.ok(valid(title,line));
    assert.equal(valid(title,line.replace(word+" ","")),false);
  }
  for(const term of ["rumor","recap","retracted","drill","forecast"])
    assert.equal(format(article(1,"Earthquake "+term)),undefined);
});
test("live ranking promotes exceptional events, caches decisions and respects cooldown",async t=>{
  const {db,driver,sent}=setup(t);
  driver.config.format="original-v1";
  const rows=[article(1,"Earthquake kills dozens in Peru"),article(2,"Two nations sign historic peace accord"),article(3,"Local road reopens after flood")];
  let calls=0;
  driver.assess=async a=>{
    calls++;
    const impact=["major","exceptional","local"][rows.findIndex(r=>r.title===a.title)];
    return {impact,reach:"international",timing:"breaking",reason:"Test assessment"};
  };
  driver.generate=async(title,line)=>line?true:title.includes("accord")?"A peace agreement was signed by both countries.":"Dozens died when a quake struck Peru.";
  await publish(db,rows,driver,now);
  assert.equal(sent.length,1);
  assert.match(sent[0],/peace agreement/);
  assert.equal(recent(db).find(r=>r.status==="sent").score,100);
  assert.equal(recent(db).find(r=>r.status==="below threshold").score,44);
  await publish(db,rows,driver,now+60000);
  assert.equal(sent.length,1);
  await publish(db,rows,driver,now+120000);
  assert.equal(sent.length,2);
  assert.equal(calls,3);
});
test("missing and invalid ratings never reach X, fresh reports can retry",async t=>{
  const {db,driver,sent}=setup(t);
  driver.config.format="original-v1";
  const assess=driver.assess;
  driver.generate=async(title,line)=>line?true:"Dozens died when a quake struck China.";
  driver.assess=async()=>({score:100});
  await publish(db,[article()],driver,now);
  assert.equal(sent.length,0);
  assert.equal(recent(db)[0].score,null);
  driver.assess=assess;
  await publish(db,[article()],driver,now+60000);
  assert.equal(sent.length,1);
});
function article(n=1,title="Major earthquake in China kills dozens"){
  return {title,published:now-1000,id:"article"+n,source:feeds[0][0],url:"https://www.bbc.com/"+n,topic:"Disasters"};
}
function setup(t){
  const db=new DatabaseSync(":memory:");
  init(db);t.after(()=>db.close());
  const sent=[];
  const driver={config:{since:now-60000,sources:["BBC World"]},
    assess:async()=>({impact:"major",reach:"national",timing:"breaking",reason:"National incident"}),
    mode(){return this.config},pause(){this.config=null},
    async connect(){return {post:async text=>{sent.push(text);return "123"}}}};
  return {db,sent,driver};
}
test("preview, account activation, and a restart never flush old news",async t=>{
  const {db,sent,driver}=setup(t);
  await publish(db,[article()],{mode:()=>null},now);
  assert.equal(recent(db)[0].status,"preview");
  await publish(db,[article()],driver,now);
  init(db);
  await publish(db,[{...article(3,"Tsunami in Japan"),published:now-65000}],driver,now);
  assert.equal(sent.length,0);
});
test("one event, one X post, persistent id, no default link",async t=>{
  const {db,sent,driver}=setup(t);
  const rows=[article(),article(2,"Death toll rises after China earthquake")];
  await publish(db,rows,driver,now);
  init(db);
  await publish(db,rows.slice(1),driver,now+180000);
  assert.equal(sent.length,1); assert.match(sent[0],/^CHINA \| EARTHQUAKE[\s\S]*Source: BBC\nStatus: Unconfirmed · FL-/);
  assert.equal(recent(db)[0].xid,"123");
  assert.ok(format(article(),true).endsWith(article().url));
});
test("pause during account verification prevents dispatch",async t=>{
  const {db,sent,driver}=setup(t);
  const connect=driver.connect;
  driver.connect=async()=>{driver.pause();return connect()};
  await publish(db,[article()],driver,now);
  await publish(db,[article()],driver,now+60000);
  assert.equal(sent.length,0);
  assert.equal(recent(db)[0].status,"held");
});
test("uncertain response disables sending and blocks retry after rearming",async t=>{
  const {db,driver}=setup(t);
  let attempts=0;
  const config=driver.config;
  driver.connect=async()=>({post(){attempts++;throw Error("timeout")}});
  await publish(db,[article()],driver,now);
  assert.equal(driver.mode(),null);
  driver.config=config;
  await publish(db,[article()],driver,now+180000);
  assert.equal(recent(db)[0].status,"check X");
  assert.equal(attempts,1);
});
test("budget, cooldown, source restrictions and staleness",async t=>{
  const {db,driver,sent}=setup(t);
  await publish(db,[{...article(),source:"BBC US & Canada"}],driver,now);
  await publish(db,[{...article(),published:now-3600000}],driver,now);
  assert.equal(sent.length,0);
  for(let i=0;i<31;i++){
    const at=now+i*120000;
    const row={...article(i),published:at-1};
    await publish(db,[row],driver,at);
    if(!i)await publish(db,[article(99,"Tsunami in Japan")],driver,at+1000);
  }
  assert.equal(sent.length,30);
  assert.equal(recent(db)[0].status,"queued");
  const later=now+86400000;
  await publish(db,[{...article(101),published:later-1}],driver,later);
  assert.equal(sent.length,31);
});
test("rejects mention injection, speculative and overlength headlines",()=>{
  for(const title of ["Earthquake @test","Earthquake rumor?","Earthquake "+ "x".repeat(300),"Earthquake analysis","Earthquake example.com"])
    assert.equal(format(article(1,title)),undefined);
});

test("loopback rejects wrong state and exchanges a valid PKCE callback",async()=>{
  let params;
  const fields=await authorize("demo",async u=>{
    params=new URL(u).searchParams;
    assert.equal(params.get("redirect_uri"),"https://www.faultlineosint.org/api/x-callback");
    const callback=require("../api/x-callback.js");
    function relay(state){
      let result;
      callback({method:"GET",url:params.get("redirect_uri")+"?code=demo&next=https://example.org&state="+state},
        {setHeader(){},writeHead(status,h){result={status,url:h?.Location}},end(){}});
      return result;
    }
    assert.equal(relay("bad").status,400);
    assert.equal((await fetch(relay("a".repeat(43)).url)).status,403);
    const target=relay(params.get("state"));
    assert.equal(target.status,303);
    assert.equal(new URL(target.url).origin,"http://127.0.0.1:4318");
    assert.equal(new URL(target.url).searchParams.has("next"),false);
    await fetch(target.url);
  });
  assert.equal(require("node:crypto").createHash("sha256").update(fields.code_verifier).digest("base64url"),params.get("code_challenge"));
  const t=await exchange(fields,async(url,o)=>{
    assert.equal(url,"https://api.x.com/2/oauth2/token");
    assert.equal(o.body.get("grant_type"),"authorization_code");
    return Response.json({access_token:"a",refresh_token:"r",expires_in:7200});
  });
  const next=await exchange({grant_type:"refresh_token",client_id:t.client_id,refresh_token:t.refresh},
    async()=>Response.json({access_token:"b",refresh_token:"new",expires_in:7200}));
  assert.equal(next.refresh,"new");
});
test("Windows DPAPI round trip",{skip:process.platform!=="win32"},()=>{
  const value=protect("dummy-test-value");
  assert.notEqual(value,"dummy-test-value");
  assert.equal(protect(value,true),"dummy-test-value");
});
test("simulated X verifies the exact account and receives only text",async()=>{
  const api=client("demo",async(url,opt)=>{
    assert.equal(opt.headers.Authorization,"Bearer demo");
    if(opt.method==="GET"){
      assert.equal(url,"https://api.x.com/2/users/me");
      return Response.json({data:{id:"99",username:"FaultLineOSINT"}});
    }
    assert.equal(url,"https://api.x.com/2/tweets");
    assert.deepEqual(JSON.parse(opt.body),{text:"example"});
    return Response.json({data:{id:"42"}});
  });
  await assert.rejects(api.verify("fualtlineosint"));
  assert.equal(await api.verify("faultlineosint"),"99");
  assert.equal(await api.post("example"),"42");
});
test("one minute checks only when explicitly indicated",()=>{
  function ttl(value){
    return parse("<rss><channel>"+value+"<item><title>news</title></item></channel></rss>",feeds[0]).ttl;
  }
  assert.equal(ttl("<ttl>1</ttl>"),1);
  assert.equal(ttl(""),5);
  assert.equal(ttl("<ttl>15</ttl>"),15);
});
test("source labels distinguish editions, unchanged copy, conflicting counts and official records",()=>{
  const {status}=require("./editorial.cjs");
  const a={...article(1,"China earthquake kills 10"),country:"China"};
  const b={...a,title:"10 dead in China earthquake",source:"NPR"};
  assert.equal(status(a,[a,b]),"Developing");
  assert.equal(status(a,[a,{...b,source:"BBC US & Canada"}]),"Unconfirmed");
  assert.equal(status(a,[a,{...b,title:a.title}]),"Unconfirmed");
  assert.equal(status(a,[a,{...b,title:"15 dead in China earthquake"}]),"Unconfirmed");
  assert.equal(status(a,[a,{...b,title:"Death toll uncertain in China earthquake"}]),"Unconfirmed");
  const data={type:"FeatureCollection",features:[{id:"usabc",properties:{
    net:"us",type:"earthquake",place:"Lima, Peru",mag:6.5,time:now,status:"reviewed",
    url:"https://earthquake.usgs.gov/earthquakes/eventpage/usabc"}}]};
  const usgs=require("./feeds.cjs").deskFeeds.find(f=>f[0]==="USGS");
  const record=()=>parse(JSON.stringify(data),usgs,now).rows[0];
  assert.equal(status(record(),[]),"Confirmed");
  data.features[0].properties.status="automatic";
  assert.equal(status(record(),[]),"Unconfirmed");
  data.features[0].properties.mag=4.8;
  assert.equal(record().topic,null);
  data.features[0].properties.url="https://bad.example/";
  assert.equal(record(),undefined);
});
test("a major same-source revision follows the original once without reposting a minor edit",async t=>{
  const {db,sent,driver}=setup(t);
  const first=article(1,"China earthquake kills 10");
  await publish(db,[first],driver,now);
  for(const [minutes,count] of [[4,11],[10,100],[15,100],[18,89]]){
    const changed=now+minutes*60000;
    await publish(db,[{...first,changed,title:"China earthquake death toll rises to "+count}],driver,changed);
  }
  assert.equal(sent.length,2);
  assert.match(sent[1],/^UPDATE/);
  assert.equal(sent[0].slice(-9),sent[1].slice(-9));
});
test("separate casualty phrasing does not split an otherwise matching report",()=>{
  const {groupCoverage}=require("../coverage.js");
  const a={...article(1,"Indonesia military helicopter crash kills six"),country:"Indonesia",publishedAt:now};
  const b={...a,title:a.title+" soldiers, injures another",source:"CNA"};
  assert.equal(groupCoverage([a,b]).length,1);
  assert.equal(groupCoverage([a,{...b,title:"Another Indonesia military helicopter crash kills six"}]).length,2);
});
test("24-hour simulation survives restarts, excludes old posts and stops at the boundary",async t=>{
  const {createTrial,report}=require("./trial.cjs");
  const db=new DatabaseSync(":memory:");t.after(()=>db.close());
  let trial=createTrial(db,now);
  await trial.step([article()],16,now);
  assert.equal(trial.summary().count,0);
  const r={...article(4,"Tsunami in Japan"),published:now+1000};
  await trial.step([r],16,now+2000);
  assert.equal(trial.summary().count,1);
  trial=createTrial(db,now+80000);
  await trial.step([r],15,now+180000);
  await trial.step([{...article(3),published:now+86399500}],15,now+86400000);
  const s=trial.summary();
  assert.equal(s.count,1);assert.equal(s.cost,.015);
  assert.equal(s.entries[0].status,"simulated");
  assert.equal(s.end,now+86400000);
  s.entries[0].text="<script>bad</script>";
  assert.ok(!report(s,[]).includes("<script>"));
});
test("a gap recovers observed stories without sending or counting earlier material",async t=>{
  const db=new DatabaseSync(":memory:");t.after(()=>db.close());
  const trial=require("./trial.cjs").createTrial(db,now);
  await trial.step([{...article(),published:now+10000,changed:now+30000}],11,now+3600000);
  assert.equal(trial.summary().count,1);
  assert.equal(trial.summary().recovered,1);
});
test("headline templates preserve lower bounds and cannot confirm casualties",()=>{
  const a={...article(1,"Earthquake in China kills at least 61 as rescuers search in freezing temperatures"),country:"China"};
  assert.match(format(a),/At least 61 people have been reported killed/);
  assert.match(format(a),/Status: Unconfirmed/);
});

test("original live format across regional inputs stores only the approved dispatch",async t=>{
  const {db,sent,driver}=setup(t);
  driver.config.sources=require("./feeds.cjs").publishingFeeds.map(f=>f[0]);
  assert.equal(new Set(driver.config.sources).size,32);
  driver.config.format="original-v1";
  const brief="A nationwide blackout has left millions in Nigeria without power.";
  driver.generate=async(_,proposed)=>proposed?true:brief;
  const row={...article(1,"Millions lose power as nationwide blackout hits Nigeria"),source:"Premium Times",url:"https://www.premiumtimesng.com/1"};
  await publish(db,[row],driver,now);
  assert.equal(sent.length,1);
  assert.ok(sent[0].includes(brief)&&!sent[0].includes(row.title));
  assert.equal(recent(db)[0].text,sent[0]);
});
for(const reason of ["copied","changed amount","lost qualifier","failed review","pause","offline"]){
  test("no live fallback for "+reason,async t=>{
    const {db,sent,driver}=setup(t);
    driver.config.format="original-v1";
    const row=article(1,"Earthquake in China kills at least 15");
    driver.generate=async(title,proposed)=>{
      if(reason==="offline")throw Error();
      if(reason==="pause")driver.pause();
      if(proposed)return reason!=="failed review";
      if(reason==="copied")return title;
      return (reason==="lost qualifier"?"":"At least ")+(reason==="changed amount"?16:15)+" people died when a quake struck China.";
    };
    await publish(db,[row],driver,now);
    assert.equal(sent.length,0);
    assert.equal(recent(db)[0].status,["offline","pause"].includes(reason)?"queued":"held");
  });
}
