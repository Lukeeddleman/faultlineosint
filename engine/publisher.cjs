const {groupCoverage}=require("../coverage.js");
const {project}=require("./public.cjs");
const {feeds}=require("./feeds.cjs");
const x=require("./x.cjs");
const minute=60000, day=1440*minute;
const major=/\b(?:coup|martial law|state of emergency|assassinat\w*|invasion|cease[ -]?fire|mass shooting|massacre|terrorist attack|air ?strikes?|missile attacks?|dam collapse|tsunami|plane crash|earthquake|government shutdown|prime minister resigns|president resigns|internet shutdown|nationwide blackout|ransomware|cyberattack|data breach|mass casualties|dozens|hundreds|hostages|mine explosion|helicopter crash|bombing|fatalities|death toll|(?:[3-9]|[1-9][0-9]+|three|four|five|six|seven|eight|nine|ten) (?:people )?(?:killed|dead|wounded|arrested)|storm parliament|emergency declared|millions|thousands|declassified|spy ring)\b/i;
const exclude=/[?@\uff20#\u202a-\u202e\u2066-\u2069]|\b(?:honou?r|tribute|funeral|vigil|mourns|video|apparently|reportedly|analysis|explained|explains|could|may happen|might|what we know|how to|live updates|recap|rumou?rs?|denies|hoax|false|fact.check|correction|retracted|simulation|drill|alleged|suspected|forecast|warns|threatens|anniversary)\b|https?:|www\.|[\w-]+\.[a-z]{2,}\b/i;

function format(article,links=false){
  const {title,source,url}=article;
  if(!major.test(title)||exclude.test(title))return;
  const feed=feeds.find(f=>f[0]===source);
  const target=new URL(url);
  if(target.protocol!=="https:" || target.username || target.password ||
    !feed?.slice(2).some(d=>target.hostname===d || target.hostname.endsWith("."+d)))return;
  const text="UNCONFIRMED · "+source+" reports\n"+title;
  // Conservative weighted length. Never truncate a qualifying clause.
  if(Array.from(text).reduce((n,c)=>n+(c.codePointAt(0)>0x10ff?2:1),0)>250)return;
  return links ? text+"\n"+url : text;
}

function init(db){
  db.exec("CREATE TABLE IF NOT EXISTS outbox(slug TEXT PRIMARY KEY, created INTEGER, status TEXT, text TEXT, attempted INTEGER, xid TEXT);"+
    "CREATE TABLE IF NOT EXISTS aliases(slug TEXT PRIMARY KEY, event TEXT)");
}

function recent(db){
  return db.prepare("SELECT created,status,text,xid FROM outbox ORDER BY created DESC,rowid DESC LIMIT 8").all();
}

async function publish(db,rows,driver=x,now=Date.now()){
  const config=driver.mode();
  const draft=r=>format(r,config?.links===true);
  const groups=groupCoverage(project(rows.filter(r=>r.topic && r.published>=now-2*day))).reverse();
  const lookup=db.prepare("SELECT event FROM aliases WHERE slug=?");
  const link=db.prepare("INSERT OR IGNORE INTO aliases VALUES(?,?)");
  const eligible=new Map();
  db.exec("BEGIN IMMEDIATE");
  try{
    db.prepare("DELETE FROM outbox WHERE created<?").run(now-30*day);
    db.exec("DELETE FROM aliases WHERE event NOT IN (SELECT slug FROM outbox)");
    for(const {coverage} of groups){
      const known=[...new Set(coverage.map(r=>lookup.get(r.slug)?.event).filter(Boolean))];
      const previous=known[0];
      const candidate=coverage.find(r=>r.publishedAt<=now && r.publishedAt>=now-(config?20*minute:day)
        && (!config || (r.publishedAt>config.since && config.sources.includes(r.source))) && draft(r));
      if(!previous && !candidate)continue;
      const event=previous||candidate.slug;
      for(const r of coverage)link.run(r.slug,event);
      if(!previous){
        const fresh=config && coverage.every(r=>r.publishedAt>config.since && r.publishedAt>=now-20*minute);
        db.prepare("INSERT INTO outbox(slug,created,status,text) VALUES(?,?,?,?)")
          .run(event,now,fresh?"queued":"preview",draft(candidate));
      }
      // Only dispatch the exact headline reviewed by the rules, even after an edit.
      const original=coverage.find(r=>r.slug===event);
      if(config && known.length<=1 && original && original.publishedAt>config.since && original.publishedAt>=now-20*minute &&
          config.sources.includes(original.source)) eligible.set(event,draft(original));
    }
    for(const q of db.prepare("SELECT * FROM outbox WHERE status='queued'").all()){
      if(!config || q.created<config.since || eligible.get(q.slug)!==q.text)
        db.prepare("UPDATE outbox SET status='held' WHERE slug=?").run(q.slug);
    }
    db.exec("COMMIT");
  }catch(e){db.exec("ROLLBACK");throw e}
  if(!config)return;
  if(db.prepare("SELECT 1 FROM outbox WHERE status='sending' AND attempted<?").get(now-2*minute)){
    driver.pause();
    db.prepare("UPDATE outbox SET status='check X' WHERE status='sending' AND attempted<?").run(now-2*minute);
    return;
  }
  const next=db.prepare("SELECT * FROM outbox WHERE status='queued' ORDER BY created,rowid LIMIT 1").get();
  if(!next)return;
  let api;
  try{api=await driver.connect(config)}
  catch{driver.pause(); console.error("X disabled: account verification failed.");return}
  if(driver.mode()?.since!==config.since)return;
  // Reserve before network I/O. A lost reply or a crash must not resend a post.
  const claimed=db.prepare("UPDATE outbox SET status='sending', attempted=? WHERE slug=? AND status='queued' "+
    "AND NOT EXISTS(SELECT 1 FROM outbox WHERE attempted>?) "+
    "AND (SELECT count(*) FROM outbox WHERE attempted>?)<?").run(now,next.slug,now-2*minute,now-day,x.dailyLimit);
  if(!claimed.changes)return;
  try{
    const id=await api.post(next.text);
    db.prepare("UPDATE outbox SET status='sent',xid=? WHERE slug=?").run(id,next.slug);
  }catch(e){
    driver.pause();
    db.prepare("UPDATE outbox SET status='check X' WHERE slug=?").run(next.slug);
    console.error("X disabled. Check account before rearming.",/^X HTTP \d+$/.test(e.message)?e.message:"Uncertain response");
  }
}
module.exports={init,recent,publish,format};
