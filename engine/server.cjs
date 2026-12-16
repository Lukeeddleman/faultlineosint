const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http");
const { createStore } = require("./store.cjs");
const trial = require("./trial.cjs");
const dir = path.join(__dirname, "../.faultline");
fs.mkdirSync(dir, { recursive: true });
const store = createStore(path.join(dir, "reports.db"));
const {createRegional}=require("./regional.cjs");
const regional=createRegional(path.join(dir,"regional.db"));
const dashboard=()=>regional.combine(store.snapshot());
const port = 4317;
const host = "127.0.0.1";
const once = process.argv.includes("--once");
const worker = process.argv.includes("--worker");
function reviewScript(){
  return fs.readFileSync(path.join(__dirname,"../topics.js"),"utf8")+"\n"+fs.readFileSync(path.join(__dirname,"review.js"),"utf8");
}
function exportReview(snapshot) {
  // Keep the local snapshot out of public/ and Git, even on failed updates.
  const serialized = JSON.stringify({...snapshot, captured:Date.now()}).replaceAll("<","\\u003c");
  const html = fs.readFileSync(path.join(__dirname,"review.html"),"utf8")
    .replace('<script src="/review.js"></script>', () =>
      '<script type="application/json" id="snapshot">'+serialized+'</script><script>'+
      reviewScript()+'</script>');
  const file=path.join(dir,"Fault-Line-Review.html");
  fs.writeFileSync(file+".tmp",html);
  fs.renameSync(file+".tmp",file);
}
async function poll() {
  try {
    await Promise.all([store.scan(),once?regional.scan():null]);
    if(worker){
      if(fs.existsSync(trial.file) && !require("./x.cjs").mode()){
        const snapshot=store.snapshot();
        if(snapshot.publishing.trial?.checked<snapshot.publishing.trial?.end)await trial.tick(snapshot);
      }
      await store.publish(regional.combine(store.snapshot(),6000).reports);
    }
    exportReview(dashboard());
  } catch(error) {
    console.error("Scan failed:",error.message);
    if(once){store.close();regional.close();process.exitCode=1;return;}
    setTimeout(poll,60000);
    return;
  }
  const { reports, feeds } = once?dashboard():store.snapshot();
  const failures = feeds.filter((f) => f.error);
  console.log(new Date().toISOString(), {
    healthy: feeds.length - failures.length,
    errors: failures.map((f) => [f.name, f.error]),
    unique: reports.length,
    flagged: reports.filter((r) => r.topic).length,
  });
  if (once) {
    store.close();
    regional.close();
    if (failures.length === feeds.length) process.exitCode = 1;
    return;
  }
  const next = Math.min(...feeds.map((f) => f.next));
  setTimeout(poll, Math.min(60000,Math.max(5000, next - Date.now() + 100)));
}
// Refresh the public cache independently. Never send the private database.
async function refreshSite(){
  // Only state changes are logged: this runs every five minutes and an
  // identical line each time would bury the events worth reading.
  try{
    const response=await fetch("https://www.faultlineosint.org/api/reports",
      {redirect:"error",signal:AbortSignal.timeout(25000)});
    if(!response.ok || !(await response.json()).healthy) throw Error("No healthy sources");
    store.logOnce("site","Website updated — faultlineosint.org is serving current reports");
  }catch{
    store.logOnce("site","Website refresh unavailable — the public site may be showing older reports");
    console.error("Website refresh unavailable");
  }
  setTimeout(refreshSite,300000);
}
if(worker) {
  refreshSite();
  regional.poll();
}
const mediaRoutes=once||worker?null:require("./desk.cjs").routes(store.media,dashboard);
if (once || worker) poll();
else
  http
    .createServer((req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");
      if ([host+":"+port,"localhost:"+port].includes(req.headers.host)&&req.method==="POST"&&req.url.startsWith("/media/")){
        return mediaRoutes.post(req,res).catch(()=>{res.destroy()});
      }
      if (![host + ":" + port,"localhost:"+port].includes(req.headers.host) || req.method !== "GET") {
        res.writeHead(403);
        return res.end();
      }
      if (req.url === "/data") {
        res.setHeader("Content-Type", "application/json");
        return res.end(JSON.stringify(mediaRoutes.snapshot()));
      }
      // Small, pollable feed for the control panel's activity list.
      if (req.url === "/activity") {
        res.setHeader("Content-Type", "application/json");
        return res.end(JSON.stringify({events:store.activity(40)}));
      }
      const file = { "/": "review.html", "/review.js": "review.js" }[req.url];
      if (typeof file !== "string") {
        res.writeHead(404);
        return res.end();
      }
      res.setHeader(
        "Content-Type",
        req.url === "/"
          ? "text/html; charset=utf-8"
          : "text/javascript; charset=utf-8",
      );
      res.end(file==="review.js"?reviewScript():fs.readFileSync(path.join(__dirname, file)));
    })
    .listen(port, host, () => {
      console.log("Private review at http://" + host + ":" + port);
      try { exportReview(dashboard()); } catch(e) { console.warn(e.message); }
      if(process.argv.includes("--open") && process.platform==="win32") {
        require("node:child_process").execFile("explorer.exe",["http://127.0.0.1:4317/"],{windowsHide:true});
      }
      if(process.argv.includes("--dashboard")) return;
      if (process.argv.includes("--background")) {
        const stop = path.join(dir, "stop.request");
        setInterval(() => {
          if (!fs.existsSync(stop)) return;
          fs.unlinkSync(stop);
          store.close();
          regional.close();
          // The collector exits on IPC disconnect.
          process.exit(0);
        }, 1000).unref();
      }
      function startCollector() {
        const child = require("node:child_process").fork(__filename,["--worker"],{windowsHide:true});
        child.on("error",error=>console.error("Collector:",error.message));
        child.once("close",()=>setTimeout(startCollector,60000));
      }
      startCollector();
    });
if(worker && process.send) process.once("disconnect",()=>process.exit());
