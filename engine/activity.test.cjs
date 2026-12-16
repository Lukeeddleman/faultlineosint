const {test}=require("node:test");
const assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const {activity}=require("./activity.cjs");

const fresh=t=>{const db=new DatabaseSync(":memory:");t.after(()=>db.close());return db};

test("events come back newest first",t=>{
  const log=activity(fresh(t));
  log.log("collected","first",1000);
  log.log("posted","second",2000);
  const got=log.recent();
  assert.equal(got[0].text,"second");
  assert.equal(got[1].text,"first");
  assert.equal(got[0].kind,"posted");
});

test("a repeated recurring message is not logged twice in a row",t=>{
  const log=activity(fresh(t));
  log.once("site","Website updated",1000);
  log.once("site","Website updated",2000);
  assert.equal(log.recent().length,1,"an unchanged five-minute heartbeat must not bury real events");
  log.once("site","Website refresh unavailable",3000);
  log.once("site","Website updated",4000);
  assert.equal(log.recent().length,3,"but a genuine change is recorded");
});

test("the log is bounded so it cannot grow without limit",t=>{
  const log=activity(fresh(t));
  for(let i=0;i<260;i++)log.log("collected","report "+i,1000+i);
  const got=log.recent(400);
  assert.ok(got.length<=200,"kept to the cap, got "+got.length);
  assert.equal(got[0].text,"report 259","the newest survive");
});

test("text is flattened and truncated",t=>{
  const log=activity(fresh(t));
  log.log("posted","line one\n\nline  two",1000);
  assert.equal(log.recent()[0].text,"line one line two");
  log.log("posted","A".repeat(400),2000);
  assert.ok(log.recent()[0].text.length<=200);
});

test("logging never throws into the caller",t=>{
  const db=fresh(t);
  const log=activity(db);
  // A collection or dispatch must not fail because its log line failed.
  db.exec("DROP TABLE activity");
  assert.doesNotThrow(()=>log.log("posted","after the table vanished"));
  assert.doesNotThrow(()=>log.once("site","also fine"));
  assert.deepEqual(log.recent(),[],"and reading a broken log returns nothing rather than throwing");
});
