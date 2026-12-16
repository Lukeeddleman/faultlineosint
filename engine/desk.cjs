const {revision,digest,normalize,videoLimit}=require("./media.cjs");
const x=require("./x.cjs");
function desk(db){
  db.exec("CREATE TABLE IF NOT EXISTS media_evidence(slug TEXT PRIMARY KEY,proof TEXT)");
  db.exec("CREATE TABLE IF NOT EXISTS approved_media(rev TEXT PRIMARY KEY,expires INTEGER,type TEXT,credit TEXT,bytes BLOB,hash TEXT UNIQUE);"+
    "CREATE TABLE IF NOT EXISTS media_log(slug TEXT PRIMARY KEY,hash TEXT,description TEXT)");
  db.exec("CREATE TABLE IF NOT EXISTS pending_media(rev TEXT PRIMARY KEY,expires INTEGER,type TEXT,credit TEXT,bytes BLOB,hash TEXT UNIQUE)");
  const sent=db.prepare("SELECT 1 FROM drafts JOIN outbox USING(slug) WHERE article=? AND status IN ('sent','sending','check X')");
  return {
    used:hash=>!!db.prepare("SELECT 1 FROM media_log WHERE hash=?").get(hash),
    record(slug,hash,description,proof){
      db.prepare("INSERT OR REPLACE INTO media_log VALUES(?,?,?)").run(slug,hash,description);
      if(proof)db.prepare("INSERT OR REPLACE INTO media_evidence VALUES(?,?)").run(slug,JSON.stringify(proof));
    },
    get(r,now){
      const a=db.prepare("SELECT * FROM approved_media WHERE rev=? AND expires>?").get(revision(r),now);
      return a&&{...a,bytes:Buffer.from(a.bytes)};
    },
    list(now){
      db.prepare("DELETE FROM approved_media WHERE expires<=?").run(now);
      db.exec("DELETE FROM media_log WHERE slug NOT IN (SELECT slug FROM outbox)");
      db.exec("DELETE FROM media_evidence WHERE slug NOT IN (SELECT slug FROM outbox)");
      return db.prepare("SELECT rev,credit FROM approved_media").all();
    },
    sent:r=>!!sent.get(r.slug??r.id),
    remove:rev=>db.prepare("DELETE FROM approved_media WHERE rev=?").run(rev),
    put(r,credit,asset,now,pending=false){
      const published=r.publishedAt??r.published;
      if(!Number.isFinite(published)||!(r.slug??r.id))throw Error("Invalid report");
      const expires=published+90*60000;
      if(!/^[\p{L}\p{N}][\p{L}\p{N} &'-]{0,33}$/u.test(credit)||!r.topic||expires<=now||
        published>now||this.sent(r)||this.used(digest(asset.bytes))||this.list(now).length+db.prepare("SELECT count(*) n FROM pending_media WHERE expires>?").get(now).n>=12)throw Error("Ineligible");
      db.prepare("INSERT INTO "+(pending?"pending_media":"approved_media")+" VALUES(?,?,?,?,?,?)").run(revision(r),expires,asset.type,credit,asset.bytes,digest(asset.bytes));
    }
  };
}
function routes(storage,dashboard){
  let enabled=x.mediaEnabled(),state="",busy=false,connecting=false;
  function snapshot(){
    const data=dashboard(),now=Date.now(),approved=new Map(storage.list(now).map(a=>[a.rev,a.credit]));
    data.publishing.media={enabled,state};
    for(const r of data.reports){
      if(!r.topic||r.published<now-90*60000||storage.sent(r))continue;
      r.revision=revision(r);
      r.approved=approved.get(r.revision);
    }
    return data;
  }
  async function post(req,res){
    if(req.headers.origin!=="http://"+req.headers.host||req.headers["x-fault-line"]!=="review"){
      res.writeHead(403);return res.end();
    }
    if(req.url==="/media/connect"&&!connecting&&!enabled&&x.mode()){
      connecting=true;state="Waiting for X authorization";
      try{
        await x.enableMedia(url=>{res.setHeader("Content-Type","application/json");res.end(JSON.stringify({url}))});
        enabled=true;state="Connected";
      }catch(error){
        state=error.safe?error.message:"Connection failed or cancelled. Try again.";
        if(!res.writableEnded){res.writeHead(400);res.end(state)}
      }finally{connecting=false}
      return;
    }
    const match=/^\/media\/([a-f0-9]{64})\/(approve|remove)$/.exec(req.url);
    if(!match||busy||!enabled){res.writeHead(409);return res.end("Media unavailable. Refresh and retry.")}
    busy=true;
    try{
      const [,rev,action]=match;
      if(action==="remove"){storage.remove(rev);return res.end("Removed")}
      const credit=decodeURIComponent(req.headers["x-credit"]||"").trim();
      const size=Number(req.headers["content-length"]);
      if(!Number.isInteger(size)||size<1||size>videoLimit)throw Error();
      const parts=[];let n=0;
      for await(const part of req){if((n+=part.length)>size)throw Error();parts.push(part)}
      const asset=await normalize(Buffer.concat(parts),req.headers["content-type"]);
      const r=dashboard().reports.find(r=>revision(r)===rev);
      if(!r||!x.mode()?.sources.includes(r.source))throw Error();
      storage.put(r,credit,asset,Date.now());
      res.end("Approved for this story if selected before it expires.");
    }catch{
      res.writeHead(400);res.end("Could not approve. Check file, credit, duplicates and whether the story has already posted.");
    }finally{busy=false}
  }
  return {snapshot,post};
}
module.exports={desk,routes};
