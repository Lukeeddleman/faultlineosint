const {test}=require("node:test");
const assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const {init,publish}=require("./publisher.cjs");
const {approvals}=require("./approvals.cjs");
const {desk}=require("./desk.cjs");
const {revision}=require("./media.cjs");
const {feeds}=require("./feeds.cjs");

const now=Date.now();
const minute=60000;
// A real JPEG, so normalize() and ffmpeg behave as they do in production. It
// has to be detailed rather than a flat colour: a solid fill compresses to
// about 3 KB and would be discarded by the 25 KB floor that screens out
// thumbnails, so the hold would never open and every test would pass
// vacuously.
const jpeg=(()=>{
  const {execFileSync}=require("node:child_process");
  return execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","testsrc2=s=1280x720","-frames:v","1",
    "-c:v","mjpeg","-q:v","2","-f","image2pipe","pipe:1"],{maxBuffer:8e6,windowsHide:true});
})();

const story=(n=1,title="Major earthquake in China kills dozens")=>({
  id:"article"+n,slug:"article"+n,title,source:feeds[0][0],topic:"Disasters",
  url:"https://www.bbc.com/"+n,published:now-minute,publishedAt:now-minute,
  candidates:[{type:"Photo",url:"https://example.test/photo.jpg"}],
});

// A bot that records what it was asked and answers however the test wants.
function fakeBot(opts={}){
  const sent=[];
  let queue=[];
  return {
    sent,
    reply(id,approve){queue.push({id,approve,messageId:11})},
    available:()=>opts.available!==false,
    async fetchImage(){return opts.image===null?null:{bytes:jpeg,type:"image/jpeg"}},
    async offer(id,s){if(opts.offerFails)return null;sent.push({id,story:s});return {message_id:11}},
    async decisions(offset){const d=queue;queue=[];return {offset:offset+d.length,decisions:d}},
    async settle(){return null},
    async say(){return null},
  };
}
function fresh(t){
  const db=new DatabaseSync(":memory:");
  init(db);t.after(()=>db.close());
  return db;
}

test("a photo candidate holds the alert and offers it to the phone",async t=>{
  const db=fresh(t),bot=fakeBot();
  const gate=approvals(db,bot);
  const r=story();
  assert.equal(await gate.consider(r,{title:r.title,source:r.source},now,r.candidates),"wait");
  assert.equal(bot.sent.length,1,"the operator was asked");
  assert.equal(bot.sent[0].story.title,r.title);
  // The prepared file is parked so an approval attaches exactly what was shown.
  assert.equal(desk(db).get(r,now),undefined,"pending photo must be inaccessible to dispatch");
  assert.equal(db.prepare("SELECT count(*) n FROM pending_media").get().n,1);
});

test("approving releases the alert with the approved file",async t=>{
  const db=fresh(t),bot=fakeBot();
  const gate=approvals(db,bot);
  const r=story();
  await gate.consider(r,{title:r.title,source:r.source},now,r.candidates);
  bot.reply(bot.sent[0].id,true);
  await gate.poll(now);
  assert.equal(await gate.consider(r,{title:r.title,source:r.source},now,r.candidates),"ready");
  assert.ok(desk(db).get(r,now),"the file is still available to attach");
});

test("denying releases the alert and withdraws the file",async t=>{
  const db=fresh(t),bot=fakeBot();
  const gate=approvals(db,bot);
  const r=story();
  await gate.consider(r,{title:r.title,source:r.source},now,r.candidates);
  bot.reply(bot.sent[0].id,false);
  await gate.poll(now);
  assert.equal(await gate.consider(r,{title:r.title,source:r.source},now,r.candidates),"go");
  assert.equal(desk(db).get(r,now),undefined,"a rejected photo must not remain attachable");
});

test("an unanswered hold lapses to text and withdraws the file",async t=>{
  const db=fresh(t),bot=fakeBot();
  const gate=approvals(db,bot);
  const r=story();
  await gate.consider(r,{title:r.title,source:r.source},now,r.candidates);
  const later=now+(gate.holdMinutes+1)*minute;
  assert.equal(await gate.consider(r,{title:r.title,source:r.source},later,r.candidates),"go");
  assert.equal(desk(db).get(r,later),undefined,
    "an unanswered card must never attach a photo to a later dispatch");
});

test("the hold never outlasts the story's freshness window",async t=>{
  const db=fresh(t),bot=fakeBot();
  const gate=approvals(db,bot);
  // Published 87 minutes ago: a 7-minute hold would expire the alert.
  const r={...story(),published:now-87*minute,publishedAt:now-87*minute};
  assert.equal(await gate.consider(r,{title:r.title,source:r.source},now,r.candidates),"go");
  assert.equal(bot.sent.length,0,"no point asking about a story that will expire first");
});

test("every unavailable path falls through to text",async t=>{
  const cases={
    "no token / bot disabled":fakeBot({available:false}),
    "image will not download":fakeBot({image:null}),
    "phone unreachable":fakeBot({offerFails:true}),
  };
  for(const [why,bot] of Object.entries(cases)){
    const db=new DatabaseSync(":memory:");
    init(db);
    const gate=approvals(db,bot);
    const r=story();
    assert.equal(await gate.consider(r,{title:r.title,source:r.source},now,r.candidates),"go",why);
    assert.equal(desk(db).get(r,now),undefined,why+": nothing parked");
    db.close();
  }
});

test("a story with no photo candidate is never held",async t=>{
  const db=fresh(t),bot=fakeBot();
  const gate=approvals(db,bot);
  const r={...story(),candidates:[{type:"Thumbnail",url:"https://example.test/t.jpg"}]};
  assert.equal(await gate.consider(r,{title:r.title,source:r.source},now,r.candidates),"go");
  assert.equal(bot.sent.length,0,"thumbnails are review leads, not publishable media");
});

test("a tap from anyone other than the operator is ignored",async t=>{
  const db=fresh(t),bot=fakeBot();
  const gate=approvals(db,bot);
  const r=story();
  await gate.consider(r,{title:r.title,source:r.source},now,r.candidates);
  // A decision quoting an unknown handle, as a stranger's tap would arrive.
  bot.reply("notarealtoken",true);
  await gate.poll(now);
  assert.equal(await gate.consider(r,{title:r.title,source:r.source},now,r.candidates),"wait",
    "an unrecognised tap must not approve anything");
});

test("a decision is applied once and cannot be replayed",async t=>{
  const db=fresh(t),bot=fakeBot();
  const gate=approvals(db,bot);
  const r=story();
  await gate.consider(r,{title:r.title,source:r.source},now,r.candidates);
  const id=bot.sent[0].id;
  bot.reply(id,true);
  assert.equal(await gate.poll(now),1);
  bot.reply(id,false);
  assert.equal(await gate.poll(now),0,"a later tap cannot overturn a recorded decision");
  assert.equal(await gate.consider(r,{title:r.title,source:r.source},now,r.candidates),"ready");
});

test("the live publisher is never given the real phone by a test driver",async t=>{
  // Guards the wiring in publisher.cjs: a driver that is not the live X client
  // gets a disabled bot, so a run can neither message the operator nor park a file.
  const db=fresh(t);
  const sent=[];
  const driver={config:{since:now-60*minute,sources:[feeds[0][0]],format:"original-v1"},
    mode(){return this.config},pause(){this.config=null},
    assess:async a=>({topic:a.topic,impact:"major",reach:"national",timing:"breaking",reason:"National incident"}),
    generate:async(_,line)=>line?true:"A major earthquake struck China.",
    async connect(){return {post:async text=>{sent.push(text);return "1"},upload:async()=>"9"}}};
  await publish(db,[{...story(),published:now-minute}],driver,now);
  assert.equal(db.prepare("SELECT count(*) c FROM media_holds").get().c,0,"no hold was created");
  assert.equal(desk(db).get(story(),now),undefined,"no file was parked");
});

function dispatchFixture(t){
  const db=fresh(t),bot=fakeBot(),posts=[],uploads=[],settled=[];
  bot.settle=async(id,text)=>settled.push(text);
  const config={since:now-100*minute,sources:[feeds[0][0]],format:"original-v1"};
  const driver={bot,mode:()=>config,pause(){throw Error("unexpected pause")},
    assess:async a=>({topic:a.topic,impact:"major",reach:"national",timing:"breaking",reason:"National incident"}),
    generate:async(title,line)=>line?true:title.includes("Berlin")?
      "Housing cuts brought thousands of protesters to Berlin.":"Dozens died when a major earthquake struck China.",
    connect:async()=>({upload:async a=>{uploads.push(a);return "9"},
      post:async(text,id)=>{posts.push({text,id});return "1"}})};
  const {slug,publishedAt,...raw}=story();
  return {db,bot,posts,uploads,settled,driver,raw};
}

test("publisher projects raw reports, accepts phone approval on the next scan and uploads the preview",async t=>{
  const {db,bot,posts,uploads,settled,driver,raw}=dispatchFixture(t);
  let preview;
  const offer=bot.offer;
  bot.offer=async(id,s,image)=>{preview=image.bytes;return offer(id,s)};
  await publish(db,[raw],driver,now);
  assert.equal(bot.sent.length,1);
  assert.equal(posts.length,0);
  assert.equal(desk(db).get(raw,now),undefined);
  bot.reply(bot.sent[0].id,true);
  await publish(db,[raw],driver,now+minute);
  assert.equal(posts[0].id,"9");
  assert.deepEqual(uploads[0].bytes,preview);
  assert.deepEqual(settled,["Posted with this photo."]);
  assert.equal(desk(db).get(raw,now),undefined);
});

test("a held photo does not block the next eligible report",async t=>{
  const {db,bot,posts,driver,raw}=dispatchFixture(t);
  await publish(db,[raw],driver,now);
  const other={...story(2,"Thousands protest in Berlin over housing cuts"),topic:"Civil unrest",candidates:[]};
  await publish(db,[raw,other],driver,now+minute);
  assert.equal(bot.sent.length,1);
  assert.equal(posts.length,1);
  assert.match(posts[0].text,/Berlin/);
  bot.reply(bot.sent[0].id,true);
  await publish(db,[raw,other],driver,now+minute+1000);
  assert.ok(desk(db).get(raw,now+minute+1000));
  assert.equal(posts.length,1,"cooldown still enforced");
});

test("cleared media bypasses Telegram",async t=>{
  const {db,bot,posts,driver,raw}=dispatchFixture(t);
  driver.automatic=async()=>({asset:{bytes:jpeg,type:"image/jpeg",credit:"Example"}});
  await publish(db,[raw],driver,now);
  assert.equal(posts[0].id,"9");
  assert.equal(bot.sent.length,0);
});

test("late approval cannot resurrect a pending file",async t=>{
  const db=fresh(t),bot=fakeBot(),gate=approvals(db,bot),r=story();
  await gate.consider(r,r,now,r.candidates);
  bot.reply(bot.sent[0].id,true);
  const deadline=now+7*minute;
  assert.equal(await gate.poll(deadline),0);
  gate.sweep(deadline);
  assert.equal(await gate.consider(r,r,deadline,r.candidates),"go");
  assert.equal(desk(db).get(r,deadline),undefined);
  assert.equal(db.prepare("SELECT count(*) n FROM pending_media").get().n,0);
});

test("no phone prompt when projected report expires soon or storage rejects the photo",async t=>{
  const db=fresh(t),bot=fakeBot(),gate=approvals(db,bot);
  const {id,published,...r}=story();
  assert.equal(await gate.consider({...r,publishedAt:now-87*minute},r,now,r.candidates),"go");
  assert.equal(await gate.consider(r,{...r,credit:"!"},now,r.candidates),"go");
  assert.equal(bot.sent.length,0);
  assert.equal(gate.pending(r),null);
});

test("legacy parked bytes are quarantined once and survive a new approval session",async t=>{
  const db=fresh(t),bot=fakeBot(),r=story();
  desk(db).put(r,r.source,{bytes:jpeg,type:"image/jpeg"},now);
  db.exec("CREATE TABLE media_holds(rev TEXT PRIMARY KEY,token TEXT UNIQUE,created INTEGER,deadline INTEGER,decision TEXT,message INTEGER,url TEXT)");
  db.prepare("INSERT INTO media_holds VALUES(?,?,?,?,NULL,11,NULL)").run(revision(r),"prev",now,now+7*minute);
  approvals(db,bot);
  assert.equal(desk(db).get(r,now),undefined);
  const gate=approvals(db,bot);
  bot.reply("prev",true);
  assert.equal(await gate.poll(now+minute),1);
  assert.deepEqual(desk(db).get(r,now+minute).bytes,jpeg);
});

test("restart after interrupted offer releases the story without the file",async t=>{
  const {db,bot,posts,driver,raw}=dispatchFixture(t);
  await publish(db,[raw],driver,now);
  assert.equal(bot.sent.length,1);
  db.exec("UPDATE media_holds SET message=NULL");
  bot.reply(bot.sent[0].id,true);
  await publish(db,[raw],driver,now+minute);
  assert.equal(posts.length,1);
  assert.equal(posts[0].id,undefined);
  assert.equal(db.prepare("SELECT count(*) n FROM pending_media").get().n,0);
});
