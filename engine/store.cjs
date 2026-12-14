const { DatabaseSync } = require("node:sqlite");
const { feeds, fetchFeed, classify } = require("./feeds.cjs");
const minute = 60000;
const publisher=require("./publisher.cjs");
const x=require("./x.cjs");
function createStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, title TEXT, url TEXT UNIQUE, source TEXT, topic TEXT, published INTEGER, seen INTEGER, changed INTEGER);
 CREATE TABLE IF NOT EXISTS sources(name TEXT PRIMARY KEY, state TEXT);`);
  publisher.init(db);
  const updateTopic = db.prepare("UPDATE reports SET topic=? WHERE id=?");
  for (const r of db.prepare("SELECT id,title,topic FROM reports").all()) {
    const topic = classify(r.title);
    if (topic !== r.topic) updateTopic.run(topic, r.id);
  }
  const put = db.prepare(`INSERT INTO reports VALUES(?,?,?,?,?,?,?,?)
 ON CONFLICT(id) DO UPDATE SET title=excluded.title,topic=excluded.topic,published=excluded.published,changed=excluded.changed
 WHERE excluded.title<>reports.title OR excluded.published<>reports.published`);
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
      for (const r of result?.rows || [])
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
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  async function scan() {
    const old = states();
    await Promise.all(
      feeds.map(async (feed) => {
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
    db.prepare("DELETE FROM reports WHERE published<?").run(
      Date.now() - 30 * 24 * 60 * minute,
    );
  }
  function snapshot() {
    const all = states();
    return {
      publishing:{handle:x.mode()?.handle||null, recent:publisher.recent(db)},
      feeds: feeds.map(([name]) => ({
        name,
        ...all[name],
        etag: undefined,
        modified: undefined,
      })),
      reports: db
        .prepare(
          "SELECT * FROM reports WHERE published>=? ORDER BY published DESC LIMIT 3000",
        )
        .all(Date.now() - 48 * 60 * minute),
    };
  }
  return { scan, record, snapshot, publish:()=>publisher.publish(db,snapshot().reports), close: () => db.close() };
}
module.exports = { createStore };
