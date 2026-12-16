const {coverageGroups}=require("./cluster.cjs");
const {project}=require("./public.cjs");
const {compose,significant,label,deaths}=require("./editorial.cjs");
const x=require("./x.cjs");
const scoring=require("./score.cjs");
const minute=60000, day=1440*minute, maxAgeMinutes=90, maxAge=maxAgeMinutes*minute;
const major=/\b(?:mass protests?|protests? erupt|riots?|violent clashes|drone strikes?|cyber attacks?|nationwide outage|coup|martial law|state of emergency|assassinat\w*|invasion|cease[ -]?fire|mass shooting|massacre|terrorist attack|air ?strikes?|missile attacks?|dam collapse|tsunami|plane crash|earthquake|government shutdown|prime minister resigns|president resigns|internet shutdown|nationwide blackout|ransomware|cyberattack|data breach|mass casualties|dozens|hundreds|hostages|mine explosion|helicopter crash|bombing|fatalities|death toll|(?:[3-9]|[1-9][0-9]+|three|four|five|six|seven|eight|nine|ten) (?:people )?(?:killed|dead|wounded|arrested)|storm parliament|emergency declared|millions|thousands|declassified|spy ring)\b/i;
const exclude=/[?@\uff20#\u202a-\u202e\u2066-\u2069]|\b(?:honou?r|tribute|funeral|vigil|mourns|video|analysis|explained|explains|could|may happen|might|what we know|how to|live updates|recap|rumou?rs?|denies|hoax|false|fact.check|correction|retracted|simulation|drill|forecast|warns|threatens|anniversary)\b|https?:|www\.|[\w-]+\.[a-z]{2,}\b/i;

function format(article,links=false,coverage=[article],key=article.slug||article.id,update=false,ranked=false){
  if(!article.title || exclude.test(article.title) ||
    (!ranked && !major.test(article.title) && !update && article.source!=="GDACS"))return;
  if(ranked && (article.title.length>350 || /\b(?:ignore|prompt|instructions?|system message|retweet|subscribe)\b/i.test(article.title)))return;
  if(article.source==="USGS" && !article.evidence)return;
  return compose(article,coverage,key,update,links);
}

function init(db){
  db.exec("CREATE TABLE IF NOT EXISTS media_log(slug TEXT PRIMARY KEY,hash TEXT,description TEXT)");
  db.exec("CREATE TABLE IF NOT EXISTS ratings(slug TEXT PRIMARY KEY, score INTEGER, reason TEXT)");
  if(!db.prepare("PRAGMA table_info(ratings)").all().some(c=>c.name==="topic"))
    db.exec("ALTER TABLE ratings ADD COLUMN topic TEXT");
  db.exec("CREATE TABLE IF NOT EXISTS drafts(slug TEXT PRIMARY KEY, root TEXT, article TEXT, source TEXT, kind TEXT, country TEXT, deaths INTEGER, headline TEXT, url TEXT, published INTEGER);"+
    "CREATE TABLE IF NOT EXISTS outbox(slug TEXT PRIMARY KEY, created INTEGER, status TEXT, text TEXT, attempted INTEGER, xid TEXT);"+
    "CREATE TABLE IF NOT EXISTS aliases(slug TEXT PRIMARY KEY, event TEXT)");
}

function recent(db){
  return db.prepare("SELECT created,status,text,xid,score,reason,description AS media FROM outbox o LEFT JOIN ratings USING(slug) LEFT JOIN media_log USING(slug) ORDER BY created DESC,o.rowid DESC LIMIT 8").all();
}

async function publish(db,rows,driver=x,now=Date.now()){
  const config=driver.mode();
  const ranked=!!config && (driver===x || config.format==="original-v1");
  const index=new Map(rows.map(r=>[r.id,r]));
  // Grouping by term similarity and shared entities rather than by equality of
  // country and topic. Those two fields are derived per article and disagree
  // between outlets covering one event, which split developing stories into
  // unrelated alerts — three Akira takedown reports carried the countries
  // Japan, Russia and none, so no amount of matching text could group them.
  const groups=coverageGroups(project(rows.filter(r=>r.topic && r.published>=now-2*day)),{now,window:2*day}).reverse();
  const lookup=db.prepare("SELECT event FROM aliases WHERE slug=?");
  const link=db.prepare("INSERT OR IGNORE INTO aliases VALUES(?,?)");
  const eligible=new Map(), inputs=new Map();
  db.exec("BEGIN IMMEDIATE");
  try{
    db.exec("DELETE FROM outbox WHERE status='preview' AND slug NOT IN (SELECT slug FROM drafts)");
    db.prepare("DELETE FROM outbox WHERE created<?").run(now-30*day);
    db.exec("DELETE FROM ratings WHERE slug NOT IN (SELECT slug FROM outbox)");
    db.exec("DELETE FROM drafts WHERE slug NOT IN (SELECT slug FROM outbox)");
    db.exec("DELETE FROM aliases WHERE event NOT IN (SELECT slug FROM outbox)");
    for(const {coverage} of groups){
      for(const r of coverage){
        r.evidence=index.get(r.slug)?.evidence;
        r.candidates=index.get(r.slug)?.candidates;
      }
      const allowed=r=>!config||config.sources.includes(r.source);
      const context=coverage.filter(r=>allowed(r)&&!exclude.test(r.title));
      const draft=(r,key=r.slug,update=false)=>format(r,config?.links===true,context,key,update,ranked);
      const known=[...new Set(coverage.map(r=>lookup.get(r.slug)?.event).filter(Boolean))];
      const previous=known[0];
      const candidate=coverage.find(r=>!index.get(r.slug)?.historyOnly && r.publishedAt<=now && r.publishedAt>=now-(config?maxAge:day)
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
        const fresh=config && coverage.every(r=>r.publishedAt>config.since && r.publishedAt>=now-maxAge);
        add(event,candidate,draft(candidate),fresh?"queued":"preview");
      }
      if(!config || known.length>1)continue;
      const last=db.prepare("SELECT d.*,o.attempted FROM drafts d JOIN outbox o USING(slug) WHERE root=? AND status='sent' ORDER BY attempted DESC LIMIT 1").get(event);
      if(last && last.attempted>=config.since){
        const change=coverage.find(r=>!index.get(r.slug)?.historyOnly && allowed(r) && significant(last,r));
        if(change){
          const slug=event+"-update-"+deaths(change.title);
          const at=index.get(change.slug).changed || change.publishedAt;
          const text=draft(change,event,true);
          if(text && at>last.attempted && at>=now-maxAge && at<=now &&
             !db.prepare("SELECT 1 FROM outbox WHERE slug=?").get(slug))add(slug,change,text,"queued");
        }
      }
      const queued=db.prepare("SELECT d.* FROM drafts d JOIN outbox o USING(slug) WHERE root=? AND status='queued'").all(event);
      for(const q of queued){
        const r=coverage.find(a=>a.slug===q.article && allowed(a) && a.title===q.headline);
        if(!r)continue;
        const update=q.slug!==event;
        const at=update?index.get(r.slug).changed||r.publishedAt:r.publishedAt;
        if(at>config.since && at>=now-maxAge && at<=now){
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
  // Process replies even while the posting cooldown or daily cap is active.
  let gate;
  if(ranked){
    gate=require("./approvals.cjs").approvals(db,driver===x?driver.bot:(driver.bot||null));
    gate.sweep(now);
    if(db.prepare("SELECT 1 FROM media_holds WHERE decision IS NULL").get()){
      try{await gate.poll(now)}catch{console.error("Photo replies unavailable. Retrying next scan.")}
    }
    const pending=db.prepare("SELECT o.slug FROM outbox o LEFT JOIN ratings USING(slug) WHERE status='queued' AND (score IS NULL OR ratings.topic IS NULL) ORDER BY created,o.rowid").all();
    const save=db.prepare("INSERT INTO ratings(slug,score,reason,topic) VALUES(?,?,?,?) ON CONFLICT(slug) DO UPDATE SET score=excluded.score,reason=excluded.reason,topic=excluded.topic");
    const skip=db.prepare("UPDATE outbox SET status='below threshold' WHERE slug=? AND status='queued'");
    const start=Date.now();
    for(const {slug} of pending){
      if(driver.mode()?.since!==config.since)return;
      const item=inputs.get(slug);
      if(!item)continue;
      try{
        const rating=scoring.grade(await (driver.assess||scoring.assess)(item.r));
        save.run(slug,rating.score,rating.reason,rating.topic);
        if(rating.score<scoring.threshold)skip.run(slug);
      }catch{
        console.error("Local scoring unavailable. Unrated stories remain private.");
        break;
      }
      if(Date.now()-start>15000)break;
    }
    if(driver.mode()?.since!==config.since)return;
  }
  const candidates=ranked?db.prepare("SELECT o.*,ratings.topic FROM outbox o JOIN ratings USING(slug) WHERE status='queued' AND score>=? AND ratings.topic IS NOT NULL ORDER BY score DESC,created,o.rowid").all(scoring.threshold):
    db.prepare("SELECT * FROM outbox WHERE status='queued' ORDER BY created,rowid LIMIT 1").all();
  if(!candidates.length)return;
  if(db.prepare("SELECT 1 FROM outbox WHERE attempted>?").get(now-2*minute) ||
     db.prepare("SELECT count(*) AS n FROM outbox WHERE attempted>?").get(now-day).n>=x.dailyLimit)return;
  let next,input,api,mediaId,mediaHash,description,approval,proof;
  let attempts=0;
  for(const candidate of candidates){
    if(driver.mode()?.since!==config.since)return;
    input=inputs.get(candidate.slug);
    if(!input)continue;
    if(ranked)input={...input,r:{...input.r,topic:candidate.topic}};
    const {r,context,event,update}=input;
    if(ranked){
      const hold=gate.pending(r);
      if(hold&&hold.decision===null&&await gate.consider(r,{},now)==="wait")continue;
      if(++attempts>3)break;
      let brief;
      try{brief=await require("./brief.cjs").rewrite(r,driver.generate)}
      catch{console.error("Local editor unavailable. Retrying fresh reports only.");return}
      const text=brief && compose({...r,brief},context,event,update,config.links);
      if(!text || db.prepare("SELECT 1 FROM outbox WHERE status='sent' AND instr(text,?)>0 AND attempted>?").get("\n\n"+brief+"\n\n",now-day)){
        db.prepare("UPDATE outbox SET status='held' WHERE slug=? AND status='queued'").run(candidate.slug);
        continue;
      }
      next={...candidate,text,brief};
    }else next=candidate;
    if(driver.mode()?.since!==config.since)return;
    try{api??=await driver.connect(config)}
    catch{driver.pause(); console.error("X disabled: account verification failed.");return}
    if(driver.mode()?.since!==config.since)return;
    if(driver===x)now=Date.now();
    if(input.at<now-maxAge){next=null;continue}
    description=undefined;
    if(api.upload&&next.brief){
      const {desk}=require("./desk.cjs"),{digest,shakeMap}=require("./media.cjs");
      const storage=desk(db);
      try{
        let asset=storage.get(r,now)||await shakeMap(r,driver.mediaRequest);
        if(!asset&&!gate.pending(r)&&(driver===x||driver.automatic)){
          const select=driver.automatic||require("./automatic.cjs").automatic;
          const result=await select(r,next.brief,now);
          asset=result.asset;
          if(!asset)description="Text only · "+result.reason;
        }
        // Prefer cleared media. Only wait for a human when no cleared file exists.
        if(!asset&&driver.mode()?.since===config.since){
          const decision=await gate.consider(r,{title:r.title,source:r.source,kind:label(r),credit:r.source},
            driver===x?Date.now():now,r.candidates);
          if(decision==="wait"){next=null;continue}
        }
        if(asset){
          const hash=digest(asset.bytes);
          const text=compose({...r,brief:next.brief,credit:asset.credit},context,event,update,config.links);
          if(driver===x&&input.at<Date.now()-maxAge)return;
          if(text&&!storage.used(hash)&&driver.mode()?.since===config.since){
            const id=await api.upload(asset);
            if(typeof id!=="string"||!/^\d+$/.test(id))throw Error("Invalid media");
            if(asset.rev&&storage.get(r,now)?.hash!==hash)return;
            mediaId=id;mediaHash=hash;approval=asset.rev;
            description=asset.type==="video/mp4"?"Video":"Image";
            if(asset.verification)description+=" · "+asset.verification;
            proof=asset.proof;
            next.text=text;
          }else description="Text only (duplicate or credit too long)";
        }
      }catch(e){
        description=e.name==="TimeoutError"||e.name==="AbortError"?"Text only · media timed out":"Text only (media unavailable)";
        console.error("Media skipped.",/^Media HTTP \d+$/.test(e.message)?e.message:"Using text");
      }
      if(driver===x)now=Date.now();
      if(driver.mode()?.since!==config.since||input.at<now-maxAge)return;
    }
    break;
  }
  if(!next)return;
  // Reserve before network I/O. A lost reply or a crash must not resend a post.
  const claimed=db.prepare("UPDATE outbox SET status='sending', text=?, attempted=? WHERE slug=? AND status='queued' "+
    "AND NOT EXISTS(SELECT 1 FROM outbox WHERE attempted>?) "+
    "AND (SELECT count(*) FROM outbox WHERE attempted>?)<?").run(next.text,now,next.slug,now-2*minute,now-day,x.dailyLimit);
  if(!claimed.changes)return;
  try{
    db.prepare("UPDATE drafts SET kind=? WHERE slug=?").run(label(input.r),next.slug);
    if(description){
      const storage=require("./desk.cjs").desk(db);
      storage.record(next.slug,mediaHash??null,description,proof);
      if(approval)storage.remove(approval);
    }
    const id=await api.post(next.text,mediaId);
    db.prepare("UPDATE outbox SET status='sent',xid=? WHERE slug=?").run(id,next.slug);
    if(gate)await gate.report(input.r,approval?"posted":mediaId?"other":"text").catch(()=>{});
    require("./activity.cjs").activity(db).log("posted",
      (mediaId?"Posted with photo":"Posted")+" — "+(next.text.split("\n\n")[1]||next.text).slice(0,110));
  }catch(e){
    driver.pause();
    db.prepare("UPDATE outbox SET status='check X' WHERE slug=?").run(next.slug);
    require("./activity.cjs").activity(db).log("fault","X publishing paused — check the account before re-arming");
    console.error("X disabled. Check account before rearming.",/^X HTTP \d+$/.test(e.message)?e.message:"Uncertain response");
  }
}
module.exports={init,recent,publish,format,maxAgeMinutes};
