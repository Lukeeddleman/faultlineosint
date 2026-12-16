const $ = (s) => document.querySelector(s);
const atlas = WORLD_DATA;
const baseline=REPORT_DATA;
const stamp = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC", day: "numeric", month: "short",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
let articles=[], reports=[];
const expandedCoverage=new Set();
const topics=topicPicker(render, $("#eventTopics"));
const region = $("#region"),
  period = $("#period"),

  query = $("#query"),
  feed = $("#feed"),
  points = $("#points"),
  modal = $("dialog");
let bookmarks = new Set(),
  onlySaved = false,
  visible = [],
  hot = 0;
try {
  bookmarks = new Set(
    JSON.parse(localStorage.getItem("faultline-saved-v1") || "[]"),
  );
} catch {}
function tick() {
  $("#clock").textContent = new Date().toISOString().slice(11, 19) + " UTC";
}
tick();
setInterval(tick, 1000);
const canvas = $("canvas"),
  ctx = canvas.getContext("2d");
const { scale, translate } = atlas.transform;
const paths = atlas.arcs.map((arc) => {
  let x = 0,
    y = 0;
  return arc.map(([dx, dy]) => [
    (x += dx) * scale[0] + translate[0],
    (y += dy) * scale[1] + translate[1],
  ]);
});
const land = new Path2D();
for (const g of atlas.objects.countries.geometries) {
  if (g.properties.name === "Antarctica") continue;
  for (const poly of g.type === "Polygon" ? [g.arcs] : g.arcs) {
    for (const ring of poly) {
      let previous,
        offset = 0;
      for (const n of ring) {
        const pts = n < 0 ? paths[~n].slice().reverse() : paths[n];
        for (const [x, y] of pts) {
          if (previous === undefined) land.moveTo(x, y);
          else {
            if (x - previous > 180) offset -= 360;
            if (x - previous < -180) offset += 360;
            land.lineTo(x + offset, y);
          }
          previous = x;
        }
      }
      land.closePath();
    }
  }
}
let zoom = 1,
  lon = 9,
  lat = 14,
  w,
  h,
  sx,
  sy;
const X = (x) => w / 2 + (x - lon) * sx,
  Y = (y) => h / 2 - (y - lat) * sy;
let detailed = null;
function draw() {
  if (detailed) return positionReports();
  w = canvas.clientWidth;
  h = canvas.clientHeight;
  if (!w || !h) return;
  const d = Math.min(devicePixelRatio, 2);
  if (
    canvas.width !== Math.round(w * d) ||
    canvas.height !== Math.round(h * d)
  ) {
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
  }
  sx = (w / 336) * zoom;
  sy = Math.min(h / 168, w / 230) * zoom;
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = "#19212a";
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  for (let i = -180; i <= 180; i += 15) {
    ctx.moveTo(X(i), 0);
    ctx.lineTo(X(i), h);
    ctx.moveTo(0, Y(i));
    ctx.lineTo(w, Y(i));
  }
  ctx.stroke();
  ctx.save();
  ctx.translate(X(0), Y(0));
  ctx.scale(sx, -sy);
  ctx.fillStyle = "#303b46";
  ctx.fill(land, "evenodd");
  ctx.strokeStyle = "#56616c";
  ctx.lineWidth = 0.65 / sx;
  ctx.stroke(land);
  ctx.restore();
  ctx.textAlign = "center";
  function label(name, x, y, ocean = false) {
    ctx.fillStyle = ocean ? "#536273" : "#9eabb8";
    ctx.font = (ocean ? "italic " : "500 ") + (w < 550 ? 8 : 11) + "px Inter";
    ctx.fillText(name, X(x), Y(y));
  }
  if (zoom < 1.8) {
    for (const [name, x, y] of [
      ["NORTH AMERICA", -106, 53],
      ["SOUTH AMERICA", -58, -13],
      ["EUROPE", 12, 50],
      ["AFRICA", 16, 11],
      ["ASIA", 88, 51],
      ["OCEANIA", 143, -25],
    ]) {
      if (w > 600) label(name.split("").join(" "), x, y);
    }
    if (w > 650) {
      label("North Atlantic", -41, 33, true);
      label("Indian Ocean", 78, -23, true);
      label("Pacific Ocean", -128, -9, true);
    }
  } else {
    for (const [n, x, y] of [
      ["Canada", -112, 56],
      ["United States", -102, 38],
      ["Brazil", -50, -11],
      ["Australia", 134, -25],
      ["China", 101, 35],
      ["India", 78, 20],
      ["Russia", 83, 58],
      ["Algeria", 3, 27],
      ["Libya", 18, 27],
      ["Türkiye", 34, 39],
      ["Iran", 53, 32],
      ["Argentina", -68, -44],
      ["France", 2, 47],
      ["Kazakhstan", 67, 48],
      ["Sudan", 30, 15],
      ["Ukraine", 31, 49],
      ["Egypt", 30, 26],
    ])
      label(n, x, y);
  }
  for (const el of points.children) {
    const r = reports[el.dataset.id];
    el.style.left = X(r.lon) + "px";
    el.style.top = Y(r.lat) + "px";
  }
}
let frame = 0,
  goal,
  lastFrame;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
function stopZoom() {
  cancelAnimationFrame(frame);
  frame = 0;
  goal = null;
}
function resetMap() {
  if (detailed) return detailed.easeTo(worldView());
  stopZoom();
  zoom = 1;
  lon = 9;
  lat = 14;
  draw();
}
function animateZoom(now) {
  const dt = Math.max(1, Math.min(40, now - lastFrame));
  lastFrame = now;
  const done =
    reducedMotion.matches ||
    (Math.abs(goal.z - zoom) < 0.0005 &&
      Math.abs(goal.lon - lon) * sx < 0.1 &&
      Math.abs(goal.lat - lat) * sy < 0.1);
  const t = done ? 1 : 1 - Math.exp(-dt / 68);
  const z = zoom + (goal.z - zoom) * t;
  // Interpolate in screen space to keep the cursor's location stationary.
  const weight = (goal.z * t) / z;
  lon += (goal.lon - lon) * weight;
  lat += (goal.lat - lat) * weight;
  zoom = z;
  if (done) {
    ({ z: zoom, lon, lat } = goal);
    stopZoom();
  } else frame = requestAnimationFrame(animateZoom);
  draw();
}
function resize(f, x = w / 2, y = h / 2) {
  if (!sx || !sy) return;
  // Accumulate wheel input, but discard residual momentum on reversal.
  const base = goal && (goal.z - zoom) * (f - 1) > 0 ? goal.z : zoom;
  const z = Math.max(1, Math.min(8, base * f));
  if (z === base && goal) return;
  goal =
    z === 1
      ? { z, lon: 9, lat: 14 }
      : {
          z,
          lon: lon + ((x - w / 2) / sx) * (1 - zoom / z),
          lat: lat - ((y - h / 2) / sy) * (1 - zoom / z),
        };
  if (!frame) {
    lastFrame = performance.now() - 8;
    frame = requestAnimationFrame(animateZoom);
  }
}
$("#plus").onclick = () => (detailed ? detailed.zoomIn() : resize(1.5));
$("#minus").onclick = () => (detailed ? detailed.zoomOut() : resize(1 / 1.5));
$("#home").onclick = resetMap;
const filterButton = $("#filterButton"), filterPanel = $("#filterPanel");
function setExpanded(full) {
  document.body.classList.toggle("full",full);
  if(full) $("#expand").before(filterButton);
  else $("#search").before(filterButton);
}
$("#expand").onclick = () => setExpanded(!document.body.classList.contains("full"));
function positionFilters() {
  const rect=filterButton.getBoundingClientRect();
  const top=rect.bottom+10;
  filterPanel.style.right=Math.max(10,innerWidth-filterButton.closest(".top, #map").getBoundingClientRect().right+14)+"px";
  filterPanel.style.top=Math.max(10,Math.min(top,innerHeight-filterPanel.offsetHeight-10))+"px";
}
filterPanel.addEventListener("toggle",e=>{
  if(e.newState==="open")positionFilters();
});
window.addEventListener("resize",()=>{if(filterPanel.matches(":popover-open"))positionFilters()});
$("#resetFilters").onclick=()=>{
  period.value=region.value="";
  topics.reset();
  render();
};
$("#map").addEventListener(
  "wheel",
  (e) => {
    if (detailed || !e.deltaY || !e.target.closest("canvas, .pin")) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? h : 1;
    const delta = Math.max(-240, Math.min(240, e.deltaY * unit));
    resize(
      Math.exp(-delta * 0.002),
      e.clientX - rect.left,
      e.clientY - rect.top,
    );
  },
  { passive: false },
);
canvas.onpointerdown = (e) => {
  stopZoom();
  canvas.setPointerCapture(e.pointerId);
  const x = e.clientX,
    y = e.clientY,
    a = lon,
    b = lat;
  canvas.onpointermove = (m) => {
    lon = Math.max(-180, Math.min(180, a - (m.clientX - x) / sx));
    lat = Math.max(-60, Math.min(80, b + (m.clientY - y) / sy));
    draw();
  };
};
canvas.onlostpointercapture = () => (canvas.onpointermove = null);
new ResizeObserver(draw).observe(canvas);
document.fonts.ready.then(draw);
for (const key of ["region"]) {
  for (const v of [...new Set(["Africa","Americas","Asia","Europe","Oceania"])].sort())
    $("#" + key).add(new Option(v, v));
  $("#" + key).onchange = () => {
    resetMap();
    render();
  };
}

function mark(id) {
  hot = id;
  document
    .querySelectorAll("[data-id]")
    .forEach((el) => el.classList.toggle("hot", +el.dataset.id === id));
}
function isSaved(r) {return r.coverage.some(x=>bookmarks.has(x.slug))}
function toggle(r) {
  const saved=isSaved(r);
  for(const x of r.coverage) saved ? bookmarks.delete(x.slug) : bookmarks.add(x.slug);
  try {
    localStorage.setItem("faultline-saved-v1", JSON.stringify([...bookmarks]));
  } catch {}
  render(true);
}
period.onchange = () => render();
// Age reports out even when a monitor stays open for hours.
function cutoff() {
  return period.value ? Date.now() - Number(period.value) * 3600000 : -Infinity;
}
function refreshWindow() {
  if (period.value && visible.some(r => r.publishedAt < cutoff())) render(true);
}
setInterval(refreshWindow, 15000);
document.addEventListener("visibilitychange", refreshWindow);
function placeLabel(r){
 return r.city||r.division||r.country||"";
}
function fullPlace(r){
 return [...new Set([r.city,r.division,r.country].filter(Boolean))].join(", ");
}
function render(keep = false) {
  const prev = feed.scrollTop;
  const since = cutoff();
  visible = reports.filter(
    (r) =>
      r.publishedAt >= since &&
      (!onlySaved || isSaved(r)) &&
      (!region.value || r.region === region.value) &&
      topics.matches(r.topic) &&
      [r.city,r.division,r.country,r.topic,...r.coverage.flatMap(a=>[a.title,a.source,sourceName(a.source)])]
        .join(" ")
        .toLowerCase()
        .includes(query.value.trim().toLowerCase()),
  );
  $("#count").textContent = visible.length;
  $("h1").textContent = onlySaved ? "Saved events" : "Latest events";
  $("#monitor").classList.toggle("active", !onlySaved);
  $("#saved").classList.toggle("active", onlySaved);
  const n=Number(Boolean(region.value))+Number(Boolean(period.value))+topics.selected.size;
  $("#filterCount").hidden=!n;
  $("#filterCount").textContent=n;
  $("#matches").textContent=visible.length+(visible.length===1?" event":" events");
  $("#resetFilters").disabled=!n;
  feed.replaceChildren();
  points.replaceChildren();
  for (const r of visible) {
    const pin = document.createElement("button"),
      row = document.createElement("div"),
      saved = isSaved(r);
    pin.className = "pin";
    row.className = "row";
    for (const el of [pin, row]) {
      el.style.setProperty("--color", colors[r.topic]);
      el.dataset.id = r.id;
      el.onmouseenter = el.onfocusin = () => mark(r.id);
    }
    pin.setAttribute("aria-label", placeLabel(r) + " — " + r.title);
    pin.append(document.createElement("span"));pin.firstChild.textContent = placeLabel(r)+(r.precision==="region"?" · Region":"");
    pin.classList.toggle("regional",r.precision==="region");
    pin.onclick = () => {
      if (detailed) {
        detailed.easeTo({
          center: [r.lon, r.lat],
          zoom: Math.max(r.precision==="city"?9:6, detailed.getZoom()),
        });
        row.scrollIntoView({ block: "nearest" });
      }
      openReport(r);
    };
    row.innerHTML = '<button class="open"><span class="meta"><i></i><span class="publisher"></span><span class="stamp"></span></span><strong></strong><span class="sub"></span></button><button class="save"><svg width="17" height="18" viewBox="0 0 20 22" stroke="currentColor" stroke-width="1.6"><path d="M4 3Q4 2 5 2H15Q16 2 16 3V19L10 15L4 19Z"/></svg></button>';
    row.querySelector(".publisher").textContent=r.source;
    row.querySelector(".stamp").textContent=stamp.format(r.publishedAt)+" UTC";
    row.querySelector("strong").textContent=r.title;
    row.querySelector(".sub").textContent=[r.topic,placeLabel(r),r.precision==="region"?"Region":""].filter(Boolean).join(" · ");
    row.lastChild.setAttribute("aria-label",(saved?"Unsave ":"Save ")+r.title);
    row.querySelector("svg").setAttribute("fill",saved?"currentColor":"none");
    row.firstChild.onclick = () => openReport(r);
    row.lastChild.onclick = () => toggle(r);
    if(r.coverage.length>1) attachCoverage(row,r);
    if(r.precision) points.append(pin);
    feed.append(row);
  }
  const mapped=visible.filter(r=>r.precision).length;
  $("#scope").textContent=mapped+" of "+visible.length+" mapped · Cities and regions (approx.)";
  if (!visible.length) {
    feed.innerHTML =
      '<div class="empty">' +
      (onlySaved && !bookmarks.size
        ? "No saved reports yet. Use the bookmark beside a headline to save it here."
        : "No reports match these filters.") +
      "<br><button>Show all reports</button></div>";
    feed.querySelector("button").onclick = () => {
      period.value = "";
      switchFeed(false);
    };
  }
  feed.scrollTop = keep ? prev : 0;
  mark(keep ? hot : visible[0]?.id);
  draw();
}
function switchFeed(saved) {
  onlySaved = saved;
  topics.reset();
  region.value = query.value = "";
  query.hidden = true;
  setExpanded(false);
  resetMap();
  render();
}
$("#monitor").onclick = () => switchFeed(false);
$("#saved").onclick = () => switchFeed(true);
$("#search").onclick = () => {
  query.hidden = !query.hidden;
  if (query.hidden) {
    query.value = "";
    render();
  } else query.focus();
};
query.oninput = () => render();
function show(html) {
  $("article").innerHTML = html;
  if (!modal.open) modal.showModal();
}
function openReport(r) {
  mark(r.id);
  if (location.hash !== "#report/" + r.slug)
    history.pushState(null, "", "#report/" + r.slug);
  show('<span class="demo">Publisher report</span><h2></h2><b></b><p></p><a target="_blank" rel="noopener noreferrer">Read original ↗</a><hr><button id="locate">View on map</button><button id="remember"></button>');
  $("article h2").textContent=r.title;
  $("article b").textContent=r.source+" · "+stamp.format(r.publishedAt)+" UTC";
  $("article p").textContent=r.topic+" · "+(r.precision?fullPlace(r)+" ("+(r.precision==="city"?"approximate city":"approximate region")+"). ":(r.country?r.country+". ":"")+"No reliable local position. ")+"Fault Line has not independently verified this report.";
  $("article a").href=r.url;
  if(r.coverage.length>1){
    $("article .demo").textContent=sourceCount(r);
    $("article a").replaceWith(coverageList(r));
  }
  $("#remember").textContent=isSaved(r)?"Remove from saved":"Save report";
  $("#locate").hidden=!r.precision;
  $("#locate").onclick = () => {
    modal.close();
    r=reports.find(item=>item.coverage.some(a=>a.slug===r.slug))||r;
    if (!visible.includes(r)) {
      if (r.publishedAt < cutoff()) period.value = "";
      switchFeed(false);
    }
    stopZoom();
    zoom = r.precision==="city"?8:5;
    lon = r.lon;
    lat = r.lat;
    if (detailed)
      detailed.easeTo({
        center: [lon, lat],
        zoom: r.precision==="city"?9:6,
      });
    else draw();
    mark(r.id);
    feed
      .querySelector('[data-id="' + r.id + '"]')
      .scrollIntoView({ block: "nearest" });
  };
  $("#remember").onclick = () => {
    toggle(r);
    openReport(r);
  };
}
$("#about").onclick = $("#freshness").onclick = () => {
 show('<h2>Fault Line</h2><p id="health"></p><p>We filter news feeds and agency alerts by topic. Each headline links to its publisher. Fault Line has not independently verified these reports. Similar headlines are grouped automatically by topic, location, wording and publication time. Open an event to compare sources. Counts reflect publishers, not independent confirmation.</p><p>Markers estimate cities or regions from publisher headlines and summaries. Regional markers use the average position of populated places. They do not show exact incident sites. Unresolved locations stay in the feed. Place data adapted from <a href="https://www.geonames.org/" target="_blank" rel="noopener">GeoNames</a> (CC BY 4.0) via all-the-cities and GeoNames administrative divisions. Time filters use publication dates. History depends on available feeds and this browser’s saved data.</p><p>MapLibre and OpenFreeMap use OpenStreetMap data. The offline map uses Natural Earth. Country data from <a href="https://github.com/mledoze/countries" target="_blank" rel="noopener">World Countries (ODbL)</a>.</p>');
 $("#health").textContent=$("#freshness").title;
};
$("#close").onclick = () => modal.close();
modal.onclick = (e) => {
  if (e.target === modal) modal.close();
};
modal.onclose = () => {
  if (location.hash)
    history.replaceState(null, "", location.href.split("#")[0]);
};
function route() {
  const r = reports.find(x=>x.coverage.some(a=>"#report/"+a.slug===location.hash));
  if (r) openReport(r);
  else modal.close();
}
window.onhashchange = route;

function sourceCount(event){
 return event.sourceCount+(event.sourceCount===1?" source":" sources");
}
function coverageList(event){
 const list=document.createElement("div");
 list.className="coverage";
 const outlets=new Map();
 for(const item of event.coverage){
   const name=sourceName(item.source);
   if(!outlets.has(name)){
     const group=document.createElement("section");
     const label=document.createElement("b");
     label.textContent=name;
     group.append(label);list.append(group);
     outlets.set(name,group);
   }
   const link=document.createElement("a");
   link.href=item.url;link.target="_blank";link.rel="noopener noreferrer";
   const date=document.createElement("span");
   date.textContent=stamp.format(item.publishedAt)+" UTC ↗";
   link.append(item.title,date);
   outlets.get(name).append(link);
 }
 return list;
}
function attachCoverage(row,event){
 const button=row.querySelector(".open");
 const list=coverageList(event);
 list.id="coverage-"+event.id;
 button.setAttribute("aria-controls",list.id);
 const chip=document.createElement("span");
 chip.className="sourceCount";
 chip.textContent=sourceCount(event);
 button.querySelector(".sub").append(chip);
 const details=document.createElement("button");
 details.className="eventDetails";
 details.textContent="Event details";
 details.onclick=()=>openReport(event);
 list.append(details);
 row.append(list);
 function expand(open){
   button.setAttribute("aria-expanded",String(open));
   list.hidden=!open;
   for(const a of event.coverage) open ? expandedCoverage.add(a.slug) : expandedCoverage.delete(a.slug);
 }
 expand(event.coverage.some(a=>expandedCoverage.has(a.slug)));
 button.onclick=()=>expand(list.hidden);
 row.addEventListener("keydown",e=>{
   if(e.key==="Escape"&&!list.hidden){expand(false);button.focus()}
 });
}
function showPlace(members){
 show("<h2></h2><p>Events in this area</p>");
 $("article h2").textContent=placeLabel(members[0]);
 for(const r of members){
  const b=document.createElement("button");
  b.textContent=r.source+" · "+r.title;
  b.style.textAlign="left";
  b.onclick=()=>openReport(r);
  $("article").append(b);
 }
}
const historyKey="faultline-public-v2";
let lastSuccess=0,fetching=false;
function mergeReports(batch){
 const byId=new Map(articles.map(r=>[r.slug,r]));
 for(const r of batch){
  if(!r || !/^[a-f0-9]{64}$/.test(r.slug) || !Object.hasOwn(colors,r.topic) ||
    typeof r.title!=="string" || typeof r.source!=="string" ||
    !Number.isFinite(r.publishedAt) || r.publishedAt>Date.now()+60000 ||
    !/^https:\/\//i.test(r.url) || !URL.canParse(r.url) ||
    (r.precision && (!Number.isFinite(r.lat)||!Number.isFinite(r.lon)))) continue;
  const corrected=["GDACS","USGS","CISA"].includes(r.source)?null:contextualTopic(r.title,r.source);
  byId.set(r.slug,corrected?{...r,topic:corrected}:r);
 }
 articles=[...byId.values()].filter(r=>r.publishedAt>=Date.now()-45*86400000)
  .sort((a,b)=>b.publishedAt-a.publishedAt).slice(0,3000)
  ;
 reports=groupCoverage(articles);
}
function indicate(label,description){
 const badge=$("#freshness");
 badge.textContent=label;
 badge.title=description+" Last successful retrieval "+stamp.format(lastSuccess)+" UTC.";
 badge.classList.toggle("current",label==="Live");
}
async function updateNews(){
 if(fetching || location.protocol==="file:")return;
 fetching=true;
 try{
   const response=await fetch("/api/reports",{signal:AbortSignal.timeout(24000)});
   if(!response.ok)throw Error();
   const d=await response.json();
   if(!Array.isArray(d.reports)||!Number.isFinite(d.checked)||!d.healthy)throw Error();
   const pending=location.hash && !modal.open;
   mergeReports(d.reports);
   lastSuccess=d.checked;
   const stale=Date.now()-lastSuccess>20*60000;
   const missing=d.unavailable?.map(f=>f.source).join(", ");
   indicate(stale?"Cached":d.healthy===d.total?"Live":"Partial",d.healthy+" of "+d.total+" feeds responding."+(missing?" Waiting for "+missing+".":""));
   try{localStorage.setItem(historyKey,JSON.stringify({checked:lastSuccess,reports:articles}))}catch{}
   render(true);
   if(pending) route();
 }catch{indicate("Cached","Feed refresh unavailable. Showing saved headlines.")}
 finally{fetching=false}
}
function startNews(){
 lastSuccess=baseline.checked;
 mergeReports(baseline.reports);
 try{
   const cache=JSON.parse(localStorage.getItem(historyKey));
   if(cache?.checked>=lastSuccess && Array.isArray(cache.reports)){
     mergeReports(cache.reports);lastSuccess=cache.checked;
   }
 }catch{}
 indicate("Cached","Showing the last available snapshot.");
 render();route();updateNews();
 setInterval(()=>{if(!document.hidden)updateNews()},300000);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden && Date.now()-lastSuccess>300000)updateNews()});
}
