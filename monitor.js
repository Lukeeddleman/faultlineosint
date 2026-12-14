const $ = (s) => document.querySelector(s);
const atlas = WORLD_DATA;
const demoStart = Date.now();
const stamp = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC", day: "numeric", month: "short",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const reports = REPORT_DATA.map(
  (
    [
      slug,
      ageMinutes,
      city,
      country,
      lon,
      lat,
      region,
      topic,
      status,
      title,
      summary,
      sources,
    ],
    id,
  ) => ({
    id,
    slug,
    publishedAt: demoStart - ageMinutes * 60000,
    city,
    country,
    lon,
    lat,
    region,
    topic,
    status,
    title,
    summary,
    sources: sources.split("|"),
  }),
);
const colors = {
  Conflict: "#ff5854",
  Protests: "#f8ad50",
  Politics: "#8bb6ff",
  Infrastructure: "#59c9bf",
};
const statusColors = {
  Verified: "#6ad2ad",
  Developing: "#f0bc76",
  Unconfirmed: "#bac2cd",
};
const region = $("#region"),
  period = $("#period"),
  topic = $("#topic"),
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
    JSON.parse(localStorage.getItem("faultline-demo") || "[]"),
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
$("#expand").onclick = () => document.body.classList.toggle("full");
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
for (const key of ["region", "topic"]) {
  for (const v of [...new Set(reports.map((r) => r[key]))].sort())
    $("#" + key).add(new Option(v, v));
  $("#" + key).onchange = () => {
    resetMap();
    render();
  };
}
for (const [t, c] of Object.entries(colors)) {
  const b = document.createElement("button");
  b.innerHTML = '<i style="--color:' + c + '"></i>' + t;
  b.onclick = () => {
    topic.value = topic.value === t ? "" : t;
    topic.onchange();
  };
  $("#legend").append(b);
}
function mark(id) {
  hot = id;
  document
    .querySelectorAll("[data-id]")
    .forEach((el) => el.classList.toggle("hot", +el.dataset.id === id));
}
function toggle(r) {
  if (bookmarks.has(r.slug)) bookmarks.delete(r.slug);
  else bookmarks.add(r.slug);
  try {
    localStorage.setItem("faultline-demo", JSON.stringify([...bookmarks]));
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
function render(keep = false) {
  const prev = feed.scrollTop;
  const since = cutoff();
  visible = reports.filter(
    (r) =>
      r.publishedAt >= since &&
      (!onlySaved || bookmarks.has(r.slug)) &&
      (!region.value || r.region === region.value) &&
      (!topic.value || r.topic === topic.value) &&
      [r.title, r.city, r.country, r.topic, r.status, r.summary]
        .join(" ")
        .toLowerCase()
        .includes(query.value.trim().toLowerCase()),
  );
  $("#count").textContent = visible.length;
  $("h1").textContent = onlySaved ? "Saved reports" : "Latest reports";
  $("#monitor").classList.toggle("active", !onlySaved);
  $("#saved").classList.toggle("active", onlySaved);
  for (const b of $("#legend").children)
    b.classList.toggle("off", !!topic.value && b.textContent !== topic.value);
  feed.replaceChildren();
  points.replaceChildren();
  for (const r of visible) {
    const pin = document.createElement("button"),
      row = document.createElement("div"),
      saved = bookmarks.has(r.slug);
    pin.className = "pin";
    row.className = "row";
    for (const el of [pin, row]) {
      el.style.setProperty("--color", colors[r.topic]);
      el.dataset.id = r.id;
      el.onmouseenter = el.onfocusin = () => mark(r.id);
    }
    pin.setAttribute("aria-label", r.city + " — " + r.title);
    pin.innerHTML = "<span>" + r.city + "</span>";
    pin.onclick = () => {
      if (detailed) {
        detailed.easeTo({
          center: [r.lon, r.lat],
          zoom: Math.max(4, detailed.getZoom()),
        });
        row.scrollIntoView({ block: "nearest" });
      }
      openReport(r);
    };
    row.innerHTML =
      '<button class="open"><span class="meta"><i></i>' +
      r.country +
      '<span class="stamp">' +
      stamp.format(r.publishedAt) +
      " UTC</span></span><strong>" +
      r.title +
      '</strong><span class="sub"><span class="status" style="--color:' +
      statusColors[r.status] +
      '">' +
      r.status +
      "</span>· " +
      r.topic +
      " · " +
      r.sources.length +
      " source" +
      (r.sources.length > 1 ? "s" : "") +
      '</span></button><button class="save" aria-label="' +
      (saved ? "Unsave" : "Save") +
      " " +
      r.city +
      '"><svg width="17" height="18" viewBox="0 0 20 22" fill="' +
      (saved ? "currentColor" : "none") +
      '" stroke="currentColor" stroke-width="1.6"><path d="M4 3Q4 2 5 2H15Q16 2 16 3V19L10 15L4 19Z"/></svg></button>';
    row.firstChild.onclick = () => openReport(r);
    row.lastChild.onclick = () => toggle(r);
    points.append(pin);
    feed.append(row);
  }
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
  region.value = topic.value = query.value = "";
  query.hidden = true;
  document.body.classList.remove("full");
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
  if (location.hash !== "#demo/" + r.slug)
    history.pushState(null, "", "#demo/" + r.slug);
  show(
    '<span class="demo">Fictional report · Demo</span><h2>' +
      r.title +
      "</h2><b>" +
      r.city +
      ", " +
      r.country +
      " · " +
      stamp.format(r.publishedAt) +
      " UTC</b><p>" +
      r.summary +
      '</p><b style="color:' +
      statusColors[r.status] +
      '">' +
      r.status +
      "</b> · " +
      r.topic +
      "<p>Marker shows the approximate city center.</p><hr><b>Simulated sources</b><ul>" +
      r.sources.map((s) => "<li>" + s + "</li>").join("") +
      '</ul><button id="locate">View on map</button><button id="remember">' +
      (bookmarks.has(r.slug) ? "Remove from saved" : "Save report") +
      "</button>",
  );
  $("#locate").onclick = () => {
    modal.close();
    if (!visible.includes(r)) {
      if (r.publishedAt < cutoff()) period.value = "";
      switchFeed(false);
    }
    stopZoom();
    zoom = 3;
    lon = r.lon;
    lat = r.lat;
    if (detailed)
      detailed.easeTo({
        center: [lon, lat],
        zoom: Math.max(7, detailed.getZoom()),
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
$("#about").onclick = () =>
  show(
    '<span class="demo">Preview</span><h2>Fault Line</h2><p>Independent coverage of conflict, protests, politics and disruptions around the world. All reports and sources here are fictional. The clock shows current UTC. Demo dates are simulated relative to page load. Time filters use rolling windows based on publication time.</p><b>How we label reports</b><p>Unconfirmed — one initial account without independent confirmation.</p><p>Developing — multiple accounts with key details still unresolved.</p><p>Verified — independent evidence supports the central claim.</p><p>Markers represent cities. MapLibre displays OpenFreeMap tiles with OpenStreetMap data. A basic Natural Earth map is available offline. Bookmarks stay in this browser.</p>',
  );
$("#close").onclick = () => modal.close();
modal.onclick = (e) => {
  if (e.target === modal) modal.close();
};
modal.onclose = () => {
  if (location.hash)
    history.replaceState(null, "", location.href.split("#")[0]);
};
function route() {
  const r = reports.find((x) => "#demo/" + x.slug === location.hash);
  if (r) openReport(r);
  else modal.close();
}
window.onhashchange = route;
