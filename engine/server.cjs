const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http");
const { createStore } = require("./store.cjs");
const dir = path.join(__dirname, "../.faultline");
fs.mkdirSync(dir, { recursive: true });
const store = createStore(path.join(dir, "reports.db"));
const port = 4317;
const host = "127.0.0.1";
async function poll() {
  await store.scan();
  const { reports, feeds } = store.snapshot();
  const failures = feeds.filter((f) => f.error);
  console.log(new Date().toISOString(), {
    healthy: feeds.length - failures.length,
    errors: failures.map((f) => [f.name, f.error]),
    unique: reports.length,
    flagged: reports.filter((r) => r.topic).length,
  });
  if (process.argv.includes("--once")) {
    store.close();
    if (failures.length === feeds.length) process.exitCode = 1;
    return;
  }
  const next = Math.min(...feeds.map((f) => f.next));
  setTimeout(poll, Math.max(5000, next - Date.now() + 100));
}
if (process.argv.includes("--once")) poll();
else
  http
    .createServer((req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");
      if (req.headers.host !== host + ":" + port || req.method !== "GET") {
        res.writeHead(403);
        return res.end();
      }
      if (req.url === "/data") {
        res.setHeader("Content-Type", "application/json");
        return res.end(JSON.stringify(store.snapshot()));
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
      res.end(fs.readFileSync(path.join(__dirname, file)));
    })
    .listen(port, host, () => {
      console.log("Private review at http://" + host + ":" + port);
      poll();
    });
