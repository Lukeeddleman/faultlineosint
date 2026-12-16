const { DatabaseSync } = require("node:sqlite");
const { deskFeeds, fetchFeed, classify } = require("./feeds.cjs");
const minute = 60000;
const publisher=require("./publisher.cjs");
const x=require("./x.cjs");
function createStore(path,feeds=deskFeeds) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, title TEXT, url TEXT UNIQUE, source TEXT, topic TEXT, published INTEGER, seen INTEGER, changed INTEGER);
 CREATE TABLE IF NOT EXISTS evidence(id TEXT PRIMARY KEY, kind TEXT);
 CREATE TABLE IF NOT EXISTS media_links(id TEXT PRIMARY KEY, links TEXT);
 CREATE TABLE IF NOT EXISTS sources(name TEXT PRIMARY KEY, state TEXT);`);
  publisher.init(db);
  // Keep newly discovered historical matches visible without queuing them on restart.
  db.exec("CREATE TABLE IF NOT EXISTS recategorized(id TEXT PRIMARY KEY,title TEXT,published INTEGER)");
  const history=db.prepare("INSERT OR REPLACE INTO recategorized VALUES(?,?,?)");
  const updateTopic = db.prepare("UPDATE reports SET topic=? WHERE id=?");
  for (const r of db.prepare("SELECT id,title,topic,source,published FROM reports").all()) {
    if(["USGS","GDACS","CISA"].includes(r.source))continue;
    const topic = classify(r.title,r.source);
    if(topic&&!r.topic)history.run(r.id,r.title,r.published);
    if (topic !== r.topic) updateTopic.run(topic, r.id);
  }
  const put = db.prepare(`INSERT INTO reports VALUES(?,?,?,?,?,?,?,?)
 ON CONFLICT(id) DO UPDATE SET title=excluded.title,topic=excluded.topic,published=excluded.published,changed=excluded.changed
 WHERE excluded.title<>reports.title OR excluded.published<>reports.published OR excluded.topic IS NOT reports.topic`);
  const setEvidence=db.prepare("INSERT OR REPLACE INTO evidence VALUES(?,?)");
  const setLinks=db.prepare("INSERT OR REPLACE INTO media_links VALUES(?,?)");
  const clearLinks=db.prepare("DELETE FROM media_links WHERE id=?");
  const save = db.prepare("INSERT OR REPLACE INTO sources VALUES(?,?)");
  const states = () =>
    Object.fromEntries(
      db
        .prepare("SELECT * FROM sources")
        .all()
        .map((r) => [r.name, JSON.parse(r.state)]),
    );
  function record(name, result, prev = {}, now = Date.now()) {
    db.exec("BEGIN IMMEDIATE");
    try {
      let changes = 0;
      for (const r of result?.rows || []){
        if(r.evidence)setEvidence.run(r.id,r.evidence);
        if(r.candidates)setLinks.run(r.id,JSON.stringify(r.candidates));
        else clearLinks.run(r.id);
        changes += put.run(
          r.id,
          r.title,
          r.url,
          r.source,
          r.topic,
          r.published,
          now,
          now,
        ).changes;
      }
      const { rows, ...meta } = result || {};
      const state = {
        ...prev,
        ...meta,
        checked: now,
        success: now,
        failures: 0,
        error: null,
        changes,
        next: now + (result?.ttl || prev.ttl || 5) * minute,
      };
      save.run(name, JSON.stringify(state));
      db.exec("COMMIT");
      // Operator-facing note: this is the moment material actually enters the
      // database and therefore the public site. Logged outside the editorial
      // path so a logging fault cannot roll back a scan.
      if(changes)require("./activity.cjs").activity(db).log("collected",
        changes+(changes===1?" new report from ":" new reports from ")+name,now);
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  async function scan(selected=feeds) {
    const old = states();
    await Promise.all(
      selected.map(async (feed) => {
        const name = feed[0],
          prev = old[name] || {};
        if (prev.next > Date.now()) return;
        try {
          record(name, await fetchFeed(feed, prev), prev);
        } catch (e) {
          const failures = (prev.failures || 0) + 1;
          const next =
            Date.now() +
            Math.max(prev.ttl || 5, Math.min(120, 5 * 2 ** failures)) * minute;
          save.run(
            name,
            JSON.stringify({
              ...prev,
              failures,
              checked: Date.now(),
              error: e.message,
              next,
            }),
          );
        }
      }),
    );
    db.prepare("DELETE FROM recategorized WHERE published<?").run(Date.now()-48*60*minute);
    db.prepare("DELETE FROM media_links WHERE id NOT IN (SELECT id FROM reports WHERE published>=?)").run(Date.now()-48*60*minute);
    db.prepare("DELETE FROM reports WHERE published<?").run(
      Date.now() - 30 * 24 * 60 * minute,
    );
  }
  function snapshot() {
    const all = states();
    const live=x.mode();
    return {
      publishing:{handle:live?.handle||null, sources:live?.sources||[],recent:publisher.recent(db),
        maxAgeMinutes:publisher.maxAgeMinutes,threshold:require("./score.cjs").threshold,priority:require("./score.cjs").priority,
        trial:path===":memory:"?null:require("./trial.cjs").summary()},
      feeds: feeds.map(([name]) => ({
        name,
        ...all[name],
        etag: undefined,
        modified: undefined,
      })),
      reports: db
        .prepare(
          "SELECT reports.*,kind AS evidence,links,EXISTS(SELECT 1 FROM recategorized h WHERE h.id=reports.id AND h.title=reports.title AND h.published=reports.published) AS historyOnly FROM reports LEFT JOIN evidence USING(id) LEFT JOIN media_links USING(id) WHERE published>=? ORDER BY published DESC LIMIT 3000",
        )
        .all(Date.now() - 48 * 60 * minute).map(({links,...r})=>links?{...r,candidates:JSON.parse(links)}:r),
    };
  }
  const note=()=>require("./activity.cjs").activity(db);
  return { scan, record, snapshot, media:require("./desk.cjs").desk(db),
    publish:(rows)=>publisher.publish(db,rows||snapshot().reports),
    // Read by the control panel. Kept separate from snapshot() because that
    // payload carries every stored report and is far too heavy to poll often.
    activity:(n)=>note().recent(n), log:(kind,text)=>note().log(kind,text),
    logOnce:(kind,text)=>note().once(kind,text),
    close: () => db.close() };
}
module.exports = { createStore };
