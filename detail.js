const detail = $("#detail");
function worldView() {
  return { center: [5, 20], zoom: Math.log2(detail.clientWidth / 512) + 0.08 };
}

// Cluster the filtered DOM buttons in screen pixels so every report stays
// accessible from the feed and retains the same keyboard and hover behavior.
function positionReports() {
  if (!detailed) return;
  const groups = [];
  const clusters = new Map(
    [...points.querySelectorAll(".cluster")].map((el) => [
      el.dataset.group,
      el,
    ]),
  );
  for (const pin of points.querySelectorAll(".pin")) {
    const r = reports[pin.dataset.id];
    const { x, y } = detailed.project([r.lon, r.lat]);
    pin.style.left = x + "px";
    pin.style.top = y + "px";
    const group = groups.find((g) => Math.hypot(g.x - x, g.y - y) < 34);
    if (group) group.items.push(pin);
    else groups.push({ x, y, items: [pin] });
  }
  for (const { items } of groups) {
    for (const el of items) el.hidden = items.length > 1;
    if (items.length === 1) continue;
    const key = items.map((el) => el.dataset.id).join("-");
    const members = items.map((el) => reports[el.dataset.id]);
    let button = clusters.get(key);
    clusters.delete(key);
    if (!button) {
      button = document.createElement("button");
      button.className = "cluster";
      button.dataset.group = key;
      button.textContent = items.length;
      button.title = "Zoom to " + members.map(placeLabel).join(", ");
      button.setAttribute("aria-label", button.title);
      button.onclick = () => {
        if(members.every(r=>r.lat===members[0].lat && r.lon===members[0].lon) || detailed.getZoom()>=13) return showPlace(members);
        const bounds = new maplibregl.LngLatBounds();
        for (const r of members) bounds.extend([r.lon, r.lat]);
        detailed.fitBounds(bounds, {
          padding: Math.min(70, detail.clientHeight / 4),
          maxZoom: 14,
          linear: true,
        });
      };
      points.append(button);
    }
    for (const prop of ["left", "top"])
      button.style[prop] =
        items.reduce((sum, p) => sum + parseFloat(p.style[prop]), 0) /
          items.length +
        "px";
  }
  for (const el of clusters.values()) el.remove();
}

// Geographic labels appear in stages as the visible area narrows.
const labelZoom = {
  place_state: 4,
  place_city_large: 5,
  place_city: 6,
  place_town: 8,
  place_village: 10,
  place_suburb: 11,
  place_other: 12,
  highway_name_motorway: 9,
  highway_name_other: 11,
};
function restyle(_, style) {
  const fills = {
    water: "#0b131c",
    landcover_wood: "#293d40",
    landuse_park: "#2b4242",
    landuse_residential: "#34414f",
    building: "#465360",
    landcover_glacier: "#445461",
    landcover_ice_shelf: "#43515e",
  };
  for (const l of style.layers) {
    const p = (l.paint ||= {});
    if (l.type === "background") p["background-color"] = "#303b46";
    if (fills[l.id]) {
      delete p["fill-pattern"];
      p["fill-color"] = fills[l.id];
    }
    if (l.type === "line") {
      if (l.id.startsWith("boundary")) p["line-color"] = "#718191";
      if (l.id.includes("highway"))
        p["line-color"] = l.id.includes("casing")
          ? "#26313b"
          : l.id.includes("minor")
            ? "#465461"
            : "#637283";
      if (l.id === "waterway") p["line-color"] = "#142535";
    }
    if (l.id === "boundary_state") l.minzoom = Math.max(l.minzoom ?? 0, 4);
    if (l.type === "symbol" && l.layout?.["text-field"]) {
      p["text-color"] = l.id.includes("country")
        ? "#c6d0d8"
        : l.id.includes("water")
          ? "#85a5bf"
          : "#b8c4d0";
      p["text-halo-color"] = "#1b252f";
      p["text-halo-width"] = 1.35;
      if (l.id.startsWith("place_")) {
        delete l.layout["icon-image"];
        l.layout["text-field"] = [
          "coalesce",
          ["get", "name:en"],
          ["get", "name_en"],
          ["get", "name"],
        ];
      }
      if (l.id.startsWith("place_country")) {
        l.minzoom = l.id.endsWith("major") ? 0 : 2;
        l.layout["text-padding"] = 6;
      } else {
        l.minzoom = Math.max(l.minzoom ?? 0, labelZoom[l.id] ?? 5);
      }
    }
  }
  return style;
}
function startDetail() {
  const offline = () => {
    $("#map > small").textContent = "Basic map · Natural Earth";
  };
  if (!window.maplibregl || !navigator.onLine) return offline();
  let map,
    timer,
    failed = false;
  const fallback = () => {
    if (failed) return;
    failed = true;
    offline();
    clearTimeout(timer);
    if (detailed) {
      const center = map.getCenter();
      lon = center.lng;
      lat = center.lat;
      zoom = Math.min(8, Math.max(1, 2 ** (map.getZoom() - worldView().zoom)));
      detailed = null;
      canvas.after(points);
      points.querySelectorAll(".cluster").forEach((el) => el.remove());
      for (const el of points.children) el.hidden = false;
      $("#map").classList.remove("vector");
      draw();
    }
    map?.remove();
  };
  try {
    map = new maplibregl.Map({
      container: detail,
      style: null,
      ...worldView(),
      minZoom: -2,
      maxZoom: 18,
      renderWorldCopies: false,
      dragRotate: false,
      pitchWithRotate: false,
      maxPitch: 0,
      attributionControl: { compact: false },
    });
    map.touchZoomRotate.disableRotation();
    timer = setTimeout(fallback, 20000);
    let tileFailures = 0;
    map.on("error", (e) => {
      console.warn(e.error?.message);
      if (!map.isStyleLoaded() && !e.sourceId && !e.tile && !detailed)
        return fallback();
      if (e.sourceId === "openmaptiles" && (!e.tile || ++tileFailures >= 3))
        fallback();
    });
    map.on("sourcedata", (e) => {
      if (e.sourceId === "openmaptiles" && e.tile) tileFailures = 0;
    });
    map.on("webglcontextlost", fallback);
    map.once("load", () => {
      if (failed) return;
      clearTimeout(timer);
      stopZoom();
      detailed = map;
      $("#map").classList.add("vector");
      map.getCanvasContainer().append(points);
      const updateScale = () => {
        detail.classList.toggle("overview", map.getZoom() < 4);
      };
      updateScale();
      map.on("zoom", updateScale);
      map.on("move", positionReports);
      let width = detail.clientWidth;
      map.on("resize", () => {
        const atWorld =
          Math.abs(map.getZoom() - (Math.log2(width / 512) + 0.08)) < 0.1;
        width = detail.clientWidth;
        if (atWorld) map.jumpTo(worldView());
        positionReports();
      });
      map.jumpTo(
        zoom === 1
          ? worldView()
          : { center: [lon, lat], zoom: worldView().zoom + Math.log2(zoom) },
      );
      positionReports();
    });
    map.setStyle("https://tiles.openfreemap.org/styles/dark", {
      transformStyle: restyle,
    });
  } catch (e) {
    console.warn(e);
    fallback();
  }
}
startNews();
startDetail();
