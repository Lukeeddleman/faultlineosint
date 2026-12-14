// Route only test pages to deterministic fixture data. Production builds never read reports.json.
module.exports = async function fixture(page) {
 const html=require("fs").readFileSync(__dirname+"/public/index.html","utf8");
 const reports=require("./reports.json").map(([slug,age,city,country,lon,lat,region,topic,status,title],id)=>({
   slug:String(id).padStart(64,"0"), publishedAt:Date.now()-age*60000, country,lon,lat,region,topic,title,city,precision:"city",
   source:city,url:"https://example.org/"+slug
 }));
 const body=html.replace(/const baseline\s*=\s*\{.*?\};/,"const baseline="+JSON.stringify({checked:Date.now(),reports})+";");
 await page.route("**/public/index.html",r=>r.fulfill({contentType:"text/html",body}));
};
