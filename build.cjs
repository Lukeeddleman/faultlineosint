const fs = require("node:fs");
const read = (file) => fs.readFileSync(file, "utf8");
const font = (file) =>
  "data:font/woff2;base64," +
  fs.readFileSync("node_modules/" + file).toString("base64");
const page = read("template.html")
  .replace(
    "STYLE",
    () =>
      read("node_modules/maplibre-gl/dist/maplibre-gl.css") +
      "\n" +
      read("style.css"),
  )
  .replace(
    "INTERFONT",
    font("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"),
  )
  .replace(
    "TITLEFONT",
    font(
      "@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2",
    ),
  )
  .replace("SCRIPT", () => read("topics.js") + "\n" + read("coverage.js") + "\n" + read("monitor.js") + "\n" + read("detail.js"))
  .replace("WORLD_DATA", () =>
    read("node_modules/world-atlas/countries-50m.json"),
  )
  .replace("REPORT_DATA", () =>
    JSON.stringify(JSON.parse(read("headlines.json"))).replaceAll("<","\\u003c"),
  )
  .replace(
    "MAP_LIBRARY",
    () =>
      read("node_modules/maplibre-gl/dist/maplibre-gl.js").replace(
        /<\/script/gi,
        "<\\/script",
      ) + "\n",
  );
const licenses =
  ["world-atlas", "@fontsource-variable/inter", "@fontsource/barlow-condensed"]
    .map((pkg) => read("node_modules/" + pkg + "/LICENSE"))
    .join("\n") +
  "\n" +
  read("node_modules/maplibre-gl/LICENSE.txt");
fs.mkdirSync("public", { recursive: true });
fs.writeFileSync(
  "public/index.html",
  page + "\n<!--" + licenses.replaceAll("--", "—") + "-->",
);
