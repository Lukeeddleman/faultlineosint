const {groupCoverage}=require("../coverage.js");
const {project}=require("./public.cjs");
const {compose,significant,label,deaths}=require("./editorial.cjs");
const x=require("./x.cjs");
const minute=60000, day=1440*minute;
const major=/\b(?:mass protests?|protests? erupt|riots?|violent clashes|drone strikes?|cyber attacks?|nationwide outage|coup|martial law|state of emergency|assassinat\w*|invasion|cease[ -]?fire|mass shooting|massacre|terrorist attack|air ?strikes?|missile attacks?|dam collapse|tsunami|plane crash|earthquake|government shutdown|prime minister resigns|president resigns|internet shutdown|nationwide blackout|ransomware|cyberattack|data breach|mass casualties|dozens|hundreds|hostages|mine explosion|helicopter crash|bombing|fatalities|death toll|(?:[3-9]|[1-9][0-9]+|three|four|five|six|seven|eight|nine|ten) (?:people )?(?:killed|dead|wounded|arrested)|storm parliament|emergency declared|millions|thousands|declassified|spy ring)\b/i;
const exclude=/[?@\uff20#\u202a-\u202e\u2066-\u2069]|\b(?:honou?r|tribute|funeral|vigil|mourns|video|apparently|reportedly|analysis|explained|explains|could|may happen|might|what we know|how to|live updates|recap|rumou?rs?|denies|hoax|false|fact.check|correction|retracted|simulation|drill|alleged|suspected|forecast|warns|threatens|anniversary)\b|https?:|www\.|[\w-]+\.[a-z]{2,}\b/i;

function format(article,links=false,coverage=[article],key=article.slug||article.id,update=false){
  if(!article.title || exclude.test(article.title) ||
    (!major.test(article.title) && !update && article.source!=="GDACS"))return;
  if(article.source==="USGS" && !article.evidence)return;
  return compose(article,coverage,key,update,links);
}

function init(db){
  db.exec("CREATE TABLE IF NOT EXISTS drafts(slug TEXT PRIMARY KEY, root TEXT, article TEXT, source TEXT, kind TEXT, country TEXT, deaths INTEGER, headline TEXT, url TEXT, published INTEGER);"+
    "CREATE TABLE IF NOT EXISTS outbox(slug TEXT PRIMARY KEY, created INTEGER, status TEXT, text TEXT, attempted INTEGER, xid TEXT);"+
    "CREATE TABLE IF NOT EXISTS aliases(slug TEXT PRIMARY KEY, event TEXT)");
}

function recent(db){
  return db.prepare("SELECT created,status,text,xid FROM outbox ORDER BY created DESC,rowid DESC LIMIT 8").all();
}

async function publish(db,rows,driver=x,now=Date.now()){
  const config=driver.mode();
  const index=new Map(rows.map(r=>[r.id,r]));
  const groups=groupCoverage(project(rows.filter(r=>r.topic && r.published>=now-2*day))).reverse();
  const lookup=db.prepare("SELECT event FROM aliases WHERE slug=?");
  const link=db.prepare("INSERT OR IGNORE INTO aliases VALUES(?,?)");
  const eligible=new Map(), inputs=new Map();
  db.exec("BEGIN IMMEDIATE");
  try{
    db.exec("DELETE FROM outbox WHERE status='preview' AND slug NOT IN (SELECT slug FROM drafts)");
    db.prepare("DELETE FROM outbox WHERE created<?").run(now-30*day);
    db.exec("DELETE FROM drafts WHERE slug NOT IN (SELECT slug FROM outbox)");
    db.exec("DELETE FROM aliases WHERE event NOT IN (SELECT slug FROM outbox)");
    for(const {coverage} of groups){
      for(const r of coverage)r.evidence=index.get(r.slug)?.evidence;
      const allowed=r=>!config||config.sources.includes(r.source);
      const context=coverage.filter(r=>allowed(r)&&!exclude.test(r.title));
      const draft=(r,key=r.slug,update=false)=>format(r,config?.links===true,context,key,update);
      const known=[...new Set(coverage.map(r=>lookup.get(r.slug)?.event).filter(Boolean))];
      const previous=known[0];
      const candidate=coverage.find(r=>r.publishedAt<=now && r.publishedAt>=now-(config?20*minute:day)
        && (!config || (r.publishedAt>config.since && config.sources.includes(r.source))) && draft(r));
      if(!previous && !candidate)continue;
      const event=previous||candidate.slug;
      for(const r of coverage)link.run(r.slug,event);
      const add=(slug,r,text,state)=>{
        db.prepare("INSERT INTO outbox(slug,created,status,text) VALUES(?,?,?,?)").run(slug,now,state,text);
        db.prepare("INSERT INTO drafts VALUES(?,?,?,?,?,?,?,?,?,?)")
          .run(slug,event,r.slug,r.source,label(r),r.country||"",deaths(r.title),r.title,r.url,r.publishedAt);
      };
      if(!previous){
        const fresh=config && coverage.every(r=>r.publishedAt>config.since && r.publishedAt>=now-20*minute);
        add(event,candidate,draft(candidate),fresh?"queued":"preview");
      }
      if(!config || known.length>1)continue;
      const last=db.prepare("SELECT d.*,o.attempted FROM drafts d JOIN outbox o USING(slug) WHERE root=? AND status='sent' ORDER BY attempted DESC LIMIT 1").get(event);
      if(last && last.attempted>=config.since){
        const change=coverage.find(r=>allowed(r) && significant(last,r));
        if(change){
          const slug=event+"-update-"+deaths(change.title);
          const at=index.get(change.slug).changed || change.publishedAt;
          const text=draft(change,event,true);
          if(text && at>last.attempted && at>=now-20*minute && at<=now &&
             !db.prepare("SELECT 1 FROM outbox WHERE slug=?").get(slug))add(slug,change,text,"queued");
        }
      }
      const queued=db.prepare("SELECT d.* FROM drafts d JOIN outbox o USING(slug) WHERE root=? AND status='queued'").all(event);
      for(const q of queued){
        const r=coverage.find(a=>a.slug===q.article && allowed(a) && a.title===q.headline);
        if(!r)continue;
        const update=q.slug!==event;
        const at=update?index.get(r.slug).changed||r.publishedAt:r.publishedAt;
        if(at>config.since && at>=now-20*minute && at<=now){
          const text=draft(r,event,update);
          if(text){
            db.prepare("UPDATE outbox SET text=? WHERE slug=? AND status='queued'").run(text,q.slug);
            eligible.set(q.slug,text);
            inputs.set(q.slug,{r,context,event,update,at});
          }
        }
      }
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
  if(db.prepare("SELECT 1 FROM outbox WHERE attempted>?").get(now-2*minute) ||
     db.prepare("SELECT count(*) AS n FROM outbox WHERE attempted>?").get(now-day).n>=x.dailyLimit)return;
  const input=inputs.get(next.slug);
  if(!input)return;
  if(driver===x || config.format==="original-v1"){
    const {r,context,event,update}=input;
    let brief;
    try{brief=await require("./brief.cjs").rewrite(r,driver.generate)}
    catch{console.error("Local editor unavailable. Retrying fresh reports only.");return}
    const text=brief && compose({...r,brief},context,event,update,config.links);
    if(!text || db.prepare("SELECT 1 FROM outbox WHERE status='sent' AND instr(text,?)>0 AND attempted>?").get("\n\n"+brief+"\n\n",now-day)){
      db.prepare("UPDATE outbox SET status='held' WHERE slug=? AND status='queued'").run(next.slug);
      return;
    }
    next.text=text;
    if(driver.mode()?.since!==config.since)return;
  }
  let api;
  try{api=await driver.connect(config)}
  catch{driver.pause(); console.error("X disabled: account verification failed.");return}
  if(driver.mode()?.since!==config.since)return;
  if(driver===x)now=Date.now();
  if(input.at<now-20*minute)return;
  // Reserve before network I/O. A lost reply or a crash must not resend a post.
  const claimed=db.prepare("UPDATE outbox SET status='sending', text=?, attempted=? WHERE slug=? AND status='queued' "+
    "AND NOT EXISTS(SELECT 1 FROM outbox WHERE attempted>?) "+
    "AND (SELECT count(*) FROM outbox WHERE attempted>?)<?").run(next.text,now,next.slug,now-2*minute,now-day,x.dailyLimit);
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
