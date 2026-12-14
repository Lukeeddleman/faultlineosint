const sources=require("./regional.json");
const {createStore}=require("./store.cjs");

// Separate storage and polling. The publisher applies its own source allowlist.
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
  function combine(core,limit=3000){
    const local=storage.snapshot();
    const seen=new Set(core.reports.map(r=>r.id));
    const mark=r=>({...r,regional:true,
      title:r.title.replace(/&#(821[126789]|822[01]);/g,(_,n)=>String.fromCharCode(Number(n)))});
    return {...core,feeds:[...core.feeds,...local.feeds.map(f=>({...f,regional:true}))],
      reports:[...core.reports,...local.reports.filter(r=>!seen.has(r.id)).map(mark)]
        .sort((a,b)=>b.published-a.published).slice(0,limit)};
  }
  return {poll,scan,combine,close:storage.close};
}
module.exports={createRegional};
