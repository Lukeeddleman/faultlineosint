const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:"chrome"});
 try {
 const base=process.env.SITE||'http://localhost:3002';
 const payload=process.env.SITE?await (await fetch(base+'/api/reports')).json():await require('./engine/public.cjs').collect();
 const html=process.env.SITE?await (await fetch(base)).text():require('fs').readFileSync('public/index.html','utf8');
 console.log("sources",payload.healthy,"reports",payload.reports.length);
 assert.ok(payload.reports.length>0);
 for(const width of [1380,390]){
 const p=await browser.newPage({viewport:{width,height:840}});
 p.setDefaultTimeout(5000);
 p.on("pageerror",e=>console.log("Page error",e.message));
 await p.route("**/*",r=>{
 const url=r.request().url();
 if(url===base+"/")return r.fulfill({body:html,contentType:"text/html"});
 if(url===base+"/api/reports")return r.fulfill({json:payload});
 return r.abort();
 });
 await p.goto(base);
 await p.waitForSelector(".row");
 await p.waitForFunction(()=>["Live","Partial"].includes(document.getElementById("freshness").textContent));
 assert.ok(!/fictional|demo data/i.test(await p.locator("body").innerText()));
 const data=await p.evaluate(()=>({events:reports.length,urls:reports.flatMap(r=>r.coverage.map(a=>a.url))}));
 for(const r of payload.reports) assert.ok(data.urls.includes(r.url));
 const group=p.locator(".row:has(.coverage)").first();
 if(await group.count()){
   await group.locator(".open").click();
   const links=group.locator(".coverage a");
   assert.ok(await links.count()>=2);
   const urls=await links.evaluateAll(nodes=>nodes.map(n=>n.href));
   assert.equal(new Set(urls).size,urls.length);
   console.log(width,data.events,"events",await group.locator("strong").textContent(),await group.locator(".sourceCount").textContent(),urls.length,"links");
   await p.screenshot({path:"../expanded-"+width+".png"});
   await group.locator(".save").click();
   await p.click("#saved");
   assert.equal(await p.locator(".row").count(),1);
   assert.equal(await p.locator(".coverage a:visible").count(),urls.length);
   await p.click(".eventDetails");
   assert.equal(await p.locator("article a").count(),urls.length);
   await p.keyboard.press("Escape");
   await p.click("#monitor");
 }
 await p.click("#filterButton");
 await p.getByLabel("Cyber",{exact:true}).check();
 await p.keyboard.press("Escape");
 console.log(width,await p.locator("#scope").textContent());
 await p.close();
 }
 } finally {await browser.close()}
})();
