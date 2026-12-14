const {test}=require("node:test");
const assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const {init,publish,format,recent}=require("./publisher.cjs");
const {client,exchange,authorize,protect}=require("./x.cjs");
const {feeds,parse}=require("./feeds.cjs");
const now=Date.now();
function article(n=1,title="Major earthquake in China kills dozens"){
  return {title,published:now-1000,id:"article"+n,source:feeds[0][0],url:"https://www.bbc.com/"+n,topic:"Disasters"};
}
function setup(t){
  const db=new DatabaseSync(":memory:");
  init(db);t.after(()=>db.close());
  const sent=[];
  const driver={config:{since:now-60000,sources:["BBC World"]},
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
  assert.deepEqual(sent,["UNCONFIRMED · BBC World reports\n"+article().title]);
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
