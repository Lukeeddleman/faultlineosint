const {test}=require("node:test");
const assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const {init,publish,format,recent}=require("./publisher.cjs");
const {client,exchange,authorize,protect}=require("./x.cjs");
const {feeds,parse}=require("./feeds.cjs");
const now=Date.now();
const auto=require("./automatic.cjs");
const cc0="https://creativecommons.org/publicdomain/zero/1.0/";
const rally={...article(50,"Thousands protest in Berlin over housing cuts"),city:"Berlin",topic:"Civil unrest",publishedAt:now};
const rights={caption:rally.title,created:new Date(now).toISOString(),credit:"Example",license:cc0,mime:"image/jpeg"};
test("feed clearance is file-specific, never inherited from channel or item",()=>{
  const xml='<rss><channel><item><title>'+rally.title+'</title><link>'+rally.url+'</link><pubDate>'+new Date(now).toUTCString()+
    '</pubDate><media:content type="image/jpeg" expression="full" created="'+rights.created+'" url="https://www.bbc.com/sample.jpg">'+
    '<media:license href="'+cc0+'"/><media:description>'+rally.title+'</media:description><media:credit>Example</media:credit></media:content></item></channel></rss>';
  const c=parse(xml,feeds[0],now).rows[0].candidates[0];
  assert.equal(auto.licensedFeed(rally,c,now).credit,"Example");
  for(const edited of [{license:"CC0"},{license:cc0+"fake"},{license:undefined},{credit:"@actor"},{caption:"Protest in Miami"},
     {caption:"File photo of protest in Berlin"},{created:"2018-01-01T01:00:00Z"}]){
    assert.equal(auto.licensedFeed(rally,{...c,rights:{...rights,...edited}},now),undefined);
  }
  assert.equal(auto.licensedFeed(rally,{...c,url:"https://unrelated.example/sample.jpg"},now),undefined);
  assert.equal(auto.licensedFeed(rally,{...c,type:"Thumbnail"},now),undefined);
});
test("Commons requires dated, original CC0 media and identical creator and uploader",()=>{
  const m={License:"cc0",LicenseUrl:cc0,AttributionRequired:"false",Credit:"Own work",Artist:"Example",
    ImageDescription:rally.title,DateTimeOriginal:rights.created.slice(0,10)};
  const info={size:1000,sha1:"a".repeat(40),timestamp:rights.created,user:"Example",mime:"video/webm",
    url:"https://upload.wikimedia.org/wikipedia/commons/a/a1/example.webm",extmetadata:Object.fromEntries(Object.entries(m).map(([k,value])=>[k,{value}]))};
  const page={ns:6,pageid:22,title:rally.title,imageinfo:[info]};
  assert.equal(auto.commonsFile(rally,page,now).type,"video/webm");
  for(const [k,value] of Object.entries({Credit:"Agency",Restrictions:"personality rights",License:"cc-by",Artist:"Another",DateTimeOriginal:"2019-01-01"})){
    info.extmetadata[k]={value};
    assert.equal(auto.commonsFile(rally,page,now),undefined);
    info.extmetadata[k]={value:m[k]};
  }
});
test("Qwen verdicts fail closed for missing, ambiguous, or negative checks",async()=>{
  const checks=Object.fromEntries(auto.checks.map(k=>[k,true]));
  for(const [value,expected] of [[checks,true],[{},false],[{...checks,specificEvent:"true"},false],[{...checks,consistentTime:false},false]]){
    const ok=await auto.inspect(Buffer.from("sample"),{},undefined,async(url,opts)=>{
      assert.equal(url,"http://127.0.0.1:11434/api/chat");
      assert.equal(JSON.parse(opts.body).messages[1].images.length,1);
      return Response.json({done:true,message:{content:JSON.stringify(value)}});
    });
    assert.equal(ok,expected);
  }
});
for(const scenario of ["approved","no rights","timeout","pause"]){
  test("automatic publisher "+scenario,async t=>{
    const {db,driver,sent}=setup(t);
    driver.config.format="original-v1";
    driver.generate=async(_,line)=>line?true:"Housing cuts brought thousands of protesters to Berlin.";
    driver.automatic=async r=>{
      assert.equal(r.city,"Berlin");
      if(scenario==="pause")driver.pause();
      if(scenario==="timeout")throw new DOMException("timeout","TimeoutError");
      if(scenario==="no rights")return {reason:"no license"};
      return {asset:{bytes:Buffer.from("example"),type:"video/mp4",credit:"Example",verification:"Qwen checked",proof:rights}};
    };
    let uploads=0;
    driver.connect=async()=>({async upload(){uploads++;return "30"},async post(text,id){sent.push({text,id});return "11"}});
    await publish(db,[rally],driver,now);
    assert.equal(uploads,scenario==="approved"?1:0);
    if(scenario==="pause")return assert.equal(sent.length,0);
    assert.equal(sent.length,1);
    assert.equal(sent[0].id,scenario==="approved"?"30":undefined);
    assert.equal(sent[0].text.includes("Media: Example"),scenario==="approved");
    assert.equal(db.prepare("SELECT count(*) n FROM media_evidence").get().n,scenario==="approved"?1:0);
  });
}
test("feed candidates remain external review links and never become automatic attachments",()=>{
  const xml='<rss><channel><item><title>Earthquake</title><link>https://www.bbc.com/a</link><pubDate>'+new Date(now).toUTCString()+
    '</pubDate><media:thumbnail url="https://example.org/x.jpg"/><media:content medium="video" url="https://example.org/x.mp4"/><enclosure type="image/jpeg" url="http://127.0.0.1/x.jpg"/></item></channel></rss>';
  const row=parse(xml,feeds[0],now).rows[0];
  assert.deepEqual(row.candidates.map(c=>c.type),["Video","Thumbnail"]);
  assert.equal(require("./public.cjs").project([row])[0].candidates,undefined);
});
test("only a matching reviewed USGS product can be attached automatically",async()=>{
  const {shakeMap}=require("./media.cjs");
  const r={source:"USGS",evidence:"usgs-reviewed",publishedAt:now,title:"Magnitude 6 earthquake. Location: Example",url:"https://earthquake.usgs.gov/earthquakes/eventpage/usabc"};
  const product={source:"us",code:"usabc",status:"UPDATE",contents:{"download/intensity.jpg":{
    contentType:"image/jpeg",length:3,url:"https://earthquake.usgs.gov/product/shakemap/usabc/us/123/download/intensity.jpg"}}};
  const request=async url=>url.endsWith(".jpg")?new Response(Buffer.from("ffd8ff","hex")):
    Response.json({id:"usabc",properties:{status:"reviewed",time:now,url:r.url,mag:6,place:"Example",products:{shakemap:[product]}}});
  assert.equal((await shakeMap(r,request)).credit,"USGS ShakeMap");
  assert.equal(await shakeMap({...r,publishedAt:now-1},request),undefined);
  product.source="other";
  assert.equal(await shakeMap(r,request),undefined);
});
test("X image and chunked video use native media IDs and wait for processing",async()=>{
  for(const video of [false,true]){
    const paths=[],bytes=Buffer.alloc(video?3200000:30);
    const api=client("dummy",async (url,opts)=>{
      const path=url.split("/2/")[1];paths.push(path);
      const body=opts.body&&JSON.parse(opts.body);
      if(path==="tweets"){
        assert.deepEqual(body,{text:"Test",media:{media_ids:["55"]}});
        return Response.json({data:{id:"77"}});
      }
      if(path.endsWith("/append")){
        assert.equal(body.segment_index,paths.length-2);
        return new Response(null,{status:204});
      }
      if(path.endsWith("/finalize"))return Response.json({data:{id:"55",processing_info:{state:"pending",check_after_secs:1}}});
      if(opts.method==="GET")return Response.json({data:{id:"55",processing_info:{state:"succeeded"}}});
      assert.equal(body.media_category,video?"tweet_video":"tweet_image");
      return Response.json({data:{id:"55",media_key:"7_55"}});
    });
    const id=await api.upload({bytes,type:video?"video/mp4":"image/jpeg"});
    assert.equal(await api.post("Test",id),"77");
    assert.deepEqual(paths,video?["media/upload/initialize","media/upload/55/append","media/upload/55/append","media/upload/55/finalize","media/upload?media_id=7_55","tweets"]:["media/upload","tweets"]);
  }
});
for(const stage of ["success","revised","pause","upload failure","uncertain post","expired"]){
  test("media dispatch "+stage,async t=>{
    const {db,driver,sent}=setup(t);
    driver.config.format="original-v1";
    driver.generate=async(_,line)=>line?true:"A suspected cyberattack disrupted rail service across France.";
    const row={...article(82,"French trains halted by suspected cyberattack"),topic:"Cyber"};
    const storage=require("./desk.cjs").desk(db);
    storage.put({...row,...(stage==="revised"?{title:"Older headline"}:{})},"Local Agency",{bytes:Buffer.from("jpg"),type:"image/jpeg"},now);
    if(stage==="expired")storage.list(now+5400000);
    let uploads=0;
    driver.connect=async()=>({
      async upload(){uploads++;if(stage==="pause")driver.pause();if(stage==="upload failure")throw Error();return "22"},
      async post(text,id){sent.push({text,id});if(stage==="uncertain post")throw Error();return "11"}
    });
    await publish(db,[row],driver,now);
    assert.equal(uploads,["revised","expired"].includes(stage)?0:1);
    if(stage==="pause")return assert.equal(sent.length,0);
    assert.equal(sent.length,1);
    const attached=["success","uncertain post"].includes(stage);
    assert.equal(sent[0].id,attached?"22":undefined);
    assert.equal(sent[0].text.includes("Media: Local Agency"),attached);
    assert.ok(sent[0].text.endsWith("More in bio."));
    if(stage==="uncertain post")assert.equal(recent(db)[0].status,"check X");
  });
}
test("score 60 and 90 minutes are inclusive for live dispatch",async t=>{
  const {db,driver,sent}=setup(t);
  driver.config.format="original-v1";
  driver.config.since=now-120*60000;
  driver.assess=async a=>({topic:a.topic,impact:"regional",reach:"regional",timing:"breaking",reason:"Regional disruption"});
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
    return {topic:a.topic,impact,reach:"international",timing:"breaking",reason:"Test assessment"};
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
    assess:async a=>({topic:a.topic,impact:"major",reach:"national",timing:"breaking",reason:"National incident"}),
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
  assert.ok(format(article(),true).endsWith(article().url+"\n\nMore in bio."));
});
test("updates keep their source and fit the bio footer without truncation",()=>{
  const a=article();
  const update=brief=>format({...a,brief},false,[a],a.id,true);
  const weight=text=>Array.from(text).reduce((n,c)=>n+(c.codePointAt(0)>0x10ff?2:1),0);
  assert.ok(update("A").endsWith("\n\nMore in bio."));
  const base=update("A").split("\n\nMore in bio.")[0];
  const brief="A".repeat(281-weight(base)-"\n\nMore in bio.".length);
  assert.equal(weight(update(brief)),280);
  assert.ok(update(brief).includes(brief+"\n\nSource: BBC"));
  assert.ok(update(brief).endsWith("\n\nMore in bio."));
  assert.equal(update(brief+"A"),undefined);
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
    assert.equal(params.get("redirect_uri"),"http://127.0.0.1:4318/callback");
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
    assert.ok(params.get("scope").split(" ").includes("media.write"));
    await fetch(params.get("redirect_uri")+"?code=demo&state="+params.get("state"));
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
test("a restart resumes from still-fresh news instead of from zero",t=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const x=require("./x.cjs");
  const {maxAgeMinutes}=require("./publisher.cjs");
  // The window a restart reaches back over must match the window dispatch
  // accepts. Shorter brings back the dead air after a power cycle; longer
  // admits stories that dispatch then discards as stale.
  assert.equal(x.lookback,maxAgeMinutes*60000,
    "resume lookback and dispatch freshness window must stay in step");

  // The cutoff a restart produces has to leave a story published just inside
  // the freshness window eligible, which is the whole point of the change.
  const poweredOn=now;
  const cutoff=poweredOn-x.lookback;
  const stillFresh=poweredOn-(maxAgeMinutes-5)*60000;
  const tooOld=poweredOn-(maxAgeMinutes+5)*60000;
  assert.ok(stillFresh>cutoff,"a story published minutes before power on still publishes");
  assert.ok(tooOld<cutoff,"a story already past the freshness window stays skipped");
});

test("corroboration no longer depends on matching country or hazard label",()=>{
  const {status}=require("./editorial.cjs");
  // Both fields are derived per article: country is often absent and outlets
  // label one incident differently. Requiring them to agree sent every alert
  // to Unconfirmed, which is what made the field carry no information.
  const a=article(1,"Akira ransomware disrupted in global takedown of 300 servers");
  const b={...a,id:"article2",source:"SecurityWeek",title:"Akira Ransomware Disrupted, 300 Servers Seized"};
  assert.equal(status({...a,country:null},[{...a,country:null},{...b,country:null}]),"Developing");
  assert.equal(status({...a,country:"Japan"},[{...a,country:"Japan"},{...b,country:"Russia"}]),"Developing");
  assert.equal(status({...a,topic:"Cyber"},[{...a,topic:"Cyber"},{...b,topic:"Conflict"}]),"Developing");
});

test("a source tally is stated from two publishers up and never overrides the alert",()=>{
  const {status}=require("./editorial.cjs");
  const a={...article(1,"China earthquake kills 10"),country:"China"};
  const b={...a,id:"article2",title:"10 dead in China earthquake",source:"NPR"};
  const c={...a,id:"article3",title:"China earthquake leaves 10 dead",source:"France 24"};
  assert.equal(status(a,[a]),"Unconfirmed");
  assert.ok(!/sources/.test(format(a,false,[a])),"one desk adds nothing to Unconfirmed");
  assert.match(format(a,false,[a,b]),/Status: Developing · 2 sources · FL-/);
  assert.match(format(a,false,[a,b,c]),/Status: Developing · 3 sources · FL-/);

  // The tally is provenance, the alert is the product. A brief that leaves no
  // room must still publish, without the tally rather than not at all. Find
  // the first brief length at which the tally no longer fits.
  const at=n=>format({...a,brief:"A".repeat(n)},false,[a,b,c]);
  let n=40;
  while(n<260 && /sources/.test(at(n)||""))n++;
  assert.ok(n<260,"a long brief eventually crowds out the tally");
  const tight=at(n);
  assert.ok(tight,"the alert still composes");
  assert.ok(!/sources/.test(tight),"and drops the tally to fit");
  assert.match(tight,/Status: Developing · FL-/);
});

test("a reviewed official record is never given a source tally",()=>{
  const data={type:"FeatureCollection",features:[{id:"usxyz",properties:{
    net:"us",type:"earthquake",place:"Lima, Peru",mag:6.5,time:now,status:"reviewed",
    url:"https://earthquake.usgs.gov/earthquakes/eventpage/usxyz"}}]};
  const usgs=require("./feeds.cjs").deskFeeds.find(f=>f[0]==="USGS");
  const record=parse(JSON.stringify(data),usgs,now).rows[0];
  const echo={...record,id:"article9",source:"NPR",title:"Magnitude 6.5 earthquake strikes Lima Peru"};
  const text=format({...record,publishedAt:now},false,[record,echo]);
  assert.match(text,/Status: Confirmed · FL-/);
  assert.ok(!/sources/.test(text),"an observation is not corroborated by outlets repeating it");
});

test("a toll first reported by another outlet follows the original under its reference",async t=>{
  const {db,sent,driver}=setup(t);
  driver.config.sources=["BBC World","NPR"];
  const first={...article(1,"China earthquake kills 10"),country:"China"};
  await publish(db,[first],driver,now);
  const later=now+12*60000;
  // A different newsroom reports the raised toll. Previously impossible: an
  // update required the same outlet revising the same article.
  const other={...article(2,"China earthquake death toll rises to 100"),
    source:"NPR",url:"https://www.npr.org/2",country:"China",published:later};
  await publish(db,[first,other],driver,later);
  assert.equal(sent.length,2);
  assert.match(sent[1],/^UPDATE/);
  assert.match(sent[1],/Source: NPR/,"attribution follows whoever reported the rise");
  assert.equal(sent[0].slice(-9),sent[1].slice(-9),"same FL reference as the original");
});

test("an update still requires the same event, whoever reports it",()=>{
  const {significant}=require("./editorial.cjs");
  // The stored draft of the alert already sent.
  const previous={article:"article1",source:"BBC World",kind:"Earthquake",country:"China",deaths:10};
  const rise=title=>({...article(2,title),source:"NPR",url:"https://www.npr.org/2",country:"China"});

  assert.ok(significant(previous,rise("China earthquake death toll rises to 100")),
    "a different outlet may report the rise");
  assert.ok(!significant(previous,{...rise("China earthquake death toll rises to 100"),country:"Peru"}),
    "a contradicted country is a different event");
  assert.ok(!significant(previous,rise("China flood death toll rises to 100")),
    "a different hazard is a different event");
  assert.ok(!significant(previous,rise("Another China earthquake kills 100")),
    "an explicitly separate incident is not an update");
  assert.ok(!significant(previous,rise("China earthquake death toll rises to 14")),
    "a rise under half again is a minor edit");
  assert.ok(!significant(previous,rise("China earthquake rescue continues")),
    "no stated toll, no update");
  // Country absent on either side is silence, not contradiction.
  assert.ok(significant(previous,{...rise("China earthquake death toll rises to 100"),country:null}));
  assert.ok(significant({...previous,country:""},rise("China earthquake death toll rises to 100")));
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
  assert.equal(new Set(driver.config.sources).size,45);
  driver.config.format="original-v1";
  const brief="A nationwide blackout has left millions in Nigeria without power.";
  driver.generate=async(_,proposed)=>proposed?true:brief;
  const row={...article(1,"Millions lose power as nationwide blackout hits Nigeria"),source:"Premium Times",url:"https://www.premiumtimesng.com/1"};
  await publish(db,[row],driver,now);
  assert.equal(sent.length,1);
  assert.ok(sent[0].includes(brief)&&!sent[0].includes(row.title));
  assert.ok(sent[0].endsWith("\n\nMore in bio."));
  assert.doesNotMatch(sent[0],/https?:/);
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

test("Qwen overrides a stale topic, persists the final label and never resends a relabeled article",async t=>{
  const {db,driver,sent}=setup(t);
  driver.config.format="original-v1";
  const row={...article(92,"Explosion after drone strike damages a factory in Kyiv"),topic:"Violence"};
  driver.assess=async()=>({topic:"Conflict",impact:"major",reach:"national",timing:"breaking",reason:"Strike"});
  driver.generate=async(_,line)=>line?{pass:true,topic:"Conflict"}:"A drone strike caused an explosion at a Kyiv factory.";
  await publish(db,[row],driver,now);
  assert.match(sent[0],/CONFLICT\n/);
  assert.equal(db.prepare("SELECT kind FROM drafts").get().kind,"Conflict");
  init(db);
  await publish(db,[{...row,topic:"Conflict"}],driver,now+180000);
  assert.equal(sent.length,1);
});

test("category disagreement holds the rewritten alert and never calls X",async t=>{
  const {db,driver,sent}=setup(t);
  driver.config.format="original-v1";
  driver.generate=async(_,line)=>line?{pass:true,topic:"Violence"}:"Dozens died when a quake struck China.";
  await publish(db,[article()],driver,now);
  assert.equal(sent.length,0);
  assert.equal(recent(db)[0].status,"held");
});

test("legacy rating schema migrates without modifying history",t=>{
  const db=new DatabaseSync(":memory:");t.after(()=>db.close());
  db.exec("CREATE TABLE ratings(slug TEXT PRIMARY KEY,score INTEGER,reason TEXT);INSERT INTO ratings VALUES('old',84,'old rating')");
  init(db);init(db);
  assert.equal(db.prepare("SELECT score FROM ratings WHERE topic IS NULL").get().score,84);
  for(const topic of ["Invalid",undefined])assert.throws(()=>require("./score.cjs").grade({topic,impact:"major",reach:"national",timing:"breaking",reason:"Test"}));
});

test("newly matched historical articles never create a dispatch",async t=>{
  const {db,driver,sent}=setup(t);
  await publish(db,[{...article(),historyOnly:1}],driver,now);
  assert.equal(sent.length,0);
  assert.equal(recent(db).length,0);
});
