// Plain-language activity log for the control panel.
//
// The background log is a developer artefact — scan summaries and stack
// traces. This is the operator's view: a short list of things that happened,
// written to be read at a glance. One line per event, newest first.
//
// It is deliberately cheap. The dashboard payload is several hundred kilobytes
// because it carries every stored report; the panel polls this every few
// seconds instead, so it has to stay small and must never block a scan or a
// dispatch. Every write is best-effort: a logging failure is swallowed rather
// than allowed to disturb collection or publishing.
const limit=200;

function activity(db){
  db.exec("CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, kind TEXT, text TEXT)");
  const insert=db.prepare("INSERT INTO activity(at,kind,text) VALUES(?,?,?)");
  const trim=db.prepare("DELETE FROM activity WHERE id <= (SELECT max(id)-? FROM activity)");
  const read=db.prepare("SELECT at,kind,text FROM activity ORDER BY id DESC LIMIT ?");
  const last=db.prepare("SELECT text FROM activity WHERE kind=? ORDER BY id DESC LIMIT 1");
  return {
    log(kind,text,now=Date.now()){
      try{
        insert.run(now,String(kind).slice(0,24),String(text).replace(/\s+/g," ").trim().slice(0,200));
        trim.run(limit);
      }catch{}
    },
    // For recurring counters, only record a line when the message actually
    // changed, so a quiet hour does not bury real events under identical rows.
    once(kind,text,now=Date.now()){
      try{
        if(last.get(kind)?.text===String(text).replace(/\s+/g," ").trim().slice(0,200))return;
      }catch{}
      this.log(kind,text,now);
    },
    recent(n=40){
      try{return read.all(Math.min(limit,Math.max(1,n)))}catch{return []}
    },
  };
}

module.exports={activity};
