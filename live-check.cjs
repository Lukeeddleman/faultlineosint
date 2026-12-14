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
 const expected=payload.reports[0];
 assert.ok((await p.locator(".row strong").allTextContents()).includes(expected.title));
 assert.ok(!/fictional|demo data/i.test(await p.locator("body").innerText()));
 await p.locator(".open").filter({hasText:expected.title}).first().click();
 assert.equal(await p.locator("article a").getAttribute("href"),expected.url);
 await p.keyboard.press("Escape");
 await p.click("#topic");
 await p.getByLabel("Cyber",{exact:true}).check();
 await p.keyboard.press("Escape");
 console.log(width,await p.locator("#scope").textContent());
 await p.close();
 }
 } finally {await browser.close()}
})();
