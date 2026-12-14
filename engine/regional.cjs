const sources=require("./regional.json");
const {createStore}=require("./store.cjs");

// Private monitoring only. Keep this data out of the trial and live outbox.
function createRegional(path){
  const storage=createStore(path,sources);
  const scan=()=>storage.scan();
  async function poll(){
    let delay=60000;
    try{
      await scan();
      const {feeds}=storage.snapshot();
      delay=Math.max(5000,Math.min(300000,...feeds.map(f=>f.next-Date.now()+100)));
    }catch(e){console.error("Regional scan failed:",e.message)}
    setTimeout(poll,delay);
  }
  function combine(core){
    const local=storage.snapshot();
    const seen=new Set(core.reports.map(r=>r.id));
    const mark=r=>({...r,regional:true,
      title:r.title.replace(/&#(821[126789]|822[01]);/g,(_,n)=>String.fromCharCode(Number(n)))});
    return {...core,feeds:[...core.feeds,...local.feeds.map(f=>({...f,regional:true}))],
      reports:[...core.reports,...local.reports.filter(r=>!seen.has(r.id)).map(mark)]
        .sort((a,b)=>b.published-a.published).slice(0,3000)};
  }
  return {poll,scan,combine,close:storage.close};
}
module.exports={createRegional};
