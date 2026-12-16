// The 7-minute media hold.
//
// When a publishable story carries a photo candidate, the alert waits briefly
// for the operator to approve or reject that photo from their phone, so the
// image lands on the alert itself rather than a reply or a second post.
//
// This is the one place in the system that lets a person delay an alert, and it
// is deliberately bounded. It FAILS OPEN in every direction: no token, no
// network, Telegram unavailable, no candidate, a download that will not
// normalise, an approval that arrives too late, a store that rejects the file —
// every one of those falls through to publishing text on the original
// schedule. A hold can postpone an alert by minutes; it must never lose one.
//
// Pending bytes stay private until a timely approval moves them into approved_media.
const {revision,normalize,digest}=require("./media.cjs");
const {desk}=require("./desk.cjs");
const tg=require("./telegram.cjs");

const minute=60000;
const holdMinutes=7;

// A null bot means "disabled": every hold resolves immediately to text. Tests
// and any non-live driver pass null so a run can never reach the real phone or
// park a file in the approved store.
const off={available:()=>false,fetchImage:async()=>null,offer:async()=>null,
  decisions:async(offset)=>({offset,decisions:[]}),settle:async()=>null,say:async()=>null};

function approvals(db,bot=tg){
  if(!bot||typeof bot.available!=="function")bot=off;
  db.exec("CREATE TABLE IF NOT EXISTS media_holds(rev TEXT PRIMARY KEY, token TEXT UNIQUE, created INTEGER,"+
    "deadline INTEGER, decision TEXT, message INTEGER, url TEXT);"+
    "CREATE TABLE IF NOT EXISTS telegram_state(k TEXT PRIMARY KEY, v TEXT)");
  const storage=desk(db);
  // Older builds parked undecided files in approved_media. Quarantine those
  // before any dispatch can consult the desk, including after a restart.
  if(!db.prepare("SELECT 1 FROM telegram_state WHERE k='separate_pending'").get()){
    db.exec("SAVEPOINT migrate_holds");
    try{
      db.exec("INSERT OR IGNORE INTO pending_media SELECT * FROM approved_media WHERE rev IN (SELECT rev FROM media_holds WHERE decision IS NULL);"+
        "DELETE FROM approved_media WHERE rev IN (SELECT rev FROM media_holds WHERE decision IS NULL OR decision='deny');"+
        "UPDATE media_holds SET decision='expired' WHERE decision='deny';"+
        "INSERT INTO telegram_state VALUES('separate_pending','1'); RELEASE migrate_holds");
    }catch(error){
      db.exec("ROLLBACK TO migrate_holds; RELEASE migrate_holds");
      throw error;
    }
  }
  const discard=db.prepare("DELETE FROM pending_media WHERE rev=?");
  const note=require("./activity.cjs").activity(db);

  const getOffset=()=>Number(db.prepare("SELECT v FROM telegram_state WHERE k='offset'").get()?.v||0);
  const setOffset=n=>db.prepare("INSERT OR REPLACE INTO telegram_state VALUES('offset',?)").run(String(n));
  const byToken=db.prepare("SELECT * FROM media_holds WHERE token=?");
  const byRev=db.prepare("SELECT * FROM media_holds WHERE rev=?");

  // Short, URL-safe handle for a hold. Telegram allows 64 bytes of callback
  // data, so a revision hash cannot travel in the button itself.
  const mint=()=>require("node:crypto").randomBytes(9).toString("base64url");

  return {
    holdMinutes,

    /** Record taps made since the last cycle. Never throws. */
    async poll(now=Date.now()){
      if(!bot.available())return 0;
      let result;
      try{result=await bot.decisions(getOffset(),0)}catch{return 0}
      if(!result)return 0;

      let applied=0;
      for(const d of result.decisions||[]){
        const hold=byToken.get(d.id);
        if(!hold||hold.decision||now>=hold.deadline||!hold.message||d.messageId!==hold.message)continue;
        db.exec("SAVEPOINT decide_photo");
        try{
          const accepted=d.approve&&db.prepare("INSERT OR IGNORE INTO approved_media SELECT * FROM pending_media WHERE rev=? AND expires>? AND hash NOT IN (SELECT hash FROM media_log WHERE hash IS NOT NULL)").run(hold.rev,now).changes;
          discard.run(hold.rev);
          db.prepare("UPDATE media_holds SET decision=?,message=COALESCE(message,?) WHERE rev=?")
            .run(accepted?"approve":"declined",d.messageId??null,hold.rev);
          db.exec("RELEASE decide_photo");
          note.log("decision",accepted?"Photo approved for the alert":d.approve?"Photo unavailable - continuing without it":"Photo declined",now);
          applied++;
        }catch(error){
          db.exec("ROLLBACK TO decide_photo; RELEASE decide_photo");
          throw error;
        }
      }
      setOffset(result.offset);
      return applied;
    },

    /**
     * Decide what dispatch should do about this story's media.
     *
     * Returns "wait" to postpone the alert, "ready" when an approved file is
     * waiting in the store, or "go" to publish now with whatever the normal
     * media routes find. Only "wait" delays anything.
     */
    async consider(r,story,now=Date.now(),candidates=[]){
      const rev=revision(r);
      const hold=byRev.get(rev);

      if(hold){
        if(hold.decision==="approve")return storage.get(r,now)?"ready":"go";
        if(hold.decision===null&&hold.message&&now<hold.deadline&&bot.available())return "wait";
        if(hold.decision===null){
          discard.run(rev);
          db.prepare("UPDATE media_holds SET decision='expired' WHERE rev=?").run(rev);
          note.log("lapsed","Photo approval closed - continuing without it",now);
        }
        return "go";
      }

      // Never start a hold that cannot finish inside the story's own freshness
      // window, or the alert would expire while waiting.
      const deadline=now+holdMinutes*minute;
      const published=r.publishedAt??r.published;
      if(!Number.isFinite(published)||deadline+minute>=published+90*minute||storage.get(r,now))return "go";
      const usable=candidates.filter(c=>c&&c.type==="Photo"&&typeof c.url==="string");
      if(!usable.length||!bot.available())return "go";

      // Download first: the operator must judge the actual file, and an
      // approval is worthless if the bytes cannot be prepared for X.
      let prepared=null,source=null;
      for(const c of usable){
        const image=await bot.fetchImage(c.url);
        if(!image||image.bytes.length<25000)continue;
        try{
          const asset=await normalize(image.bytes,image.type,{});
          if(storage.used(digest(asset.bytes)))continue;
          prepared={asset,shown:asset};source=c.url;break;
        }catch{continue}
      }
      if(!prepared)return "go";

      const token=mint();
      db.exec("SAVEPOINT offer_photo");
      try{
        db.prepare("INSERT INTO media_holds(rev,token,created,deadline,decision,message,url) VALUES(?,?,?,?,NULL,NULL,?)")
          .run(rev,token,now,deadline,source);
        storage.put(r,String(story.credit||story.source).slice(0,34),prepared.asset,now,true);
        db.exec("RELEASE offer_photo");
      }catch{
        db.exec("ROLLBACK TO offer_photo; RELEASE offer_photo");
        note.log("fault","Photo could not be stored - skipped phone approval",now);
        return "go";
      }

      let sent;
      try{sent=await bot.offer(token,{title:story.title,source:story.source,kind:story.kind,credit:story.credit},
        prepared.shown,holdMinutes)}catch{}
      if(!sent?.message_id){
        discard.run(rev);
        // Could not reach the phone: abandon the hold rather than stall.
        db.prepare("UPDATE media_holds SET decision='declined' WHERE rev=?").run(rev);
        return "go";
      }
      db.prepare("UPDATE media_holds SET message=? WHERE rev=?").run(sent.message_id??null,rev);
      note.log("waiting","Sent a photo to your phone — waiting up to "+holdMinutes+" min: "+
        String(story.title||"").slice(0,90),now);

      return "wait";
    },

    /**
     * Withdraw parked files whose hold lapsed or was refused, so an unanswered
     * card can never attach a photo to a later alert.
     */
    sweep(now=Date.now()){
      const stale=db.prepare("UPDATE media_holds SET decision='expired' WHERE decision IS NULL AND deadline<=?").run(now);
      if(stale.changes)note.log("lapsed","Photo approval timed out for "+stale.changes+" alert(s)",now);
      db.prepare("DELETE FROM pending_media WHERE expires<=? OR rev NOT IN (SELECT rev FROM media_holds WHERE decision IS NULL)").run(now);
      db.prepare("DELETE FROM media_holds WHERE created<?").run(now-2*1440*minute);
      return stale.changes;
    },

    /** Tell the phone how it ended, so the card does not sit unresolved. */
    async report(r,outcome,now=Date.now()){
      const hold=byRev.get(revision(r));
      if(!hold?.message||!bot.available())return;
      if(hold.decision==="approve"&&outcome==="posted")await bot.settle(hold.message,"Posted with this photo.");
      else if(outcome==="text")await bot.settle(hold.message,"Posted as text.");
    },

    pending:(r)=>byRev.get(revision(r))||null,
  };
}

module.exports={approvals,holdMinutes};
