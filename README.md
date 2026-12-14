# Fault Line · Global monitor

The public site displays attributed RSS headlines. /api/reports fetches the same eleven feeds and uses the same keyword rules as the private monitor. It never reads SQLite or private review actions. The two views can differ with feed timing, edits, expired entries and local dismissals. Feed selection is automatic and does not establish accuracy. No posts are sent to X.

The site checks every five minutes while visible. Vercel caches responses for five minutes with a five-minute stale revalidation window. Feed TTLs are also respected within a warm instance. headlines.json is a dated public-only startup snapshot. Browsers retain up to 3,000 headlines for 45 days. There is no shared historical archive. Approximate markers use city and subdivision names in headlines and RSS summaries. Unresolved reports stay in the feed. Diamond markers estimate a regional center by averaging populated places. City data via all-the-cities, and engine/divisions.json adapted from https://download.geonames.org/export/dump/admin1CodesASCII.txt (GeoNames, CC BY 4.0). Country data via World Countries (ODbL).

## Run locally

Use Node 22 or newer. Run `npm ci` and `npm run build`, then open `public/index.html`. The generated page includes a low-detail offline map, fonts and license notices. Detailed geography requires WebGL and internet access. With Chrome installed, run `npm install --no-save playwright` then `node check.cjs` for desktop and mobile smoke tests with tiles blocked. Run `node detail-check.cjs` for integration tests with live map tiles.

## Local feed monitor

On Windows, double-click `Start-Fault-Line.cmd` in the repository and keep its terminal open. The server supervises a separate collector. The last local review is also saved in `.faultline/Fault-Line-Review.html` for offline viewing. It contains private headlines and must stay out of public hosting.

Use Node 24 and run `npm ci` once. Run `npm run monitor` and open http://127.0.0.1:4317 on the same machine. Leave the process running for automatic checks. Stop with Ctrl+C, then restart with the same command. It is not a Windows service. Run `npm run scan` for one check of due feeds or `npm test` for offline tests.

The monitor reads eleven English-language RSS feeds from nine publishers, including BleepingComputer, The Hacker News and SecurityWeek. It checks every five minutes or the feed TTL, whichever is longer, with conditional requests and backoff after failures. It ingests the most recent 48 hours of available headlines, stores link metadata for 30 days in local SQLite under .faultline, and shows up to 3,000 links in the most recent 48 hours. Detected times include the first import and do not measure event time. Publisher dates may change on revisions. Save and dismiss decisions live in browser storage.

The Candidates view uses headline keywords. Choose multiple topics to include matches for any selected category. Clear selection restores all topics. Each headline gets a single primary category. All articles includes missed matches. Groups are suggestions based on overlapping words in the same topic within 24 hours. These are not independent verification or a reliable count of events. No AI calls, third-party posting, or public APIs are enabled. Keep the review server bound to loopback. Never expose the local review database or its offline snapshot.

## Vercel

Import the repository at its root as a static project (Other). vercel.json sets the build command and public output directory. Deploy the api directory as Vercel Functions alongside public. Check the production site with SITE set to its origin and node live-check.cjs. A file-only preview uses cached headlines.

## Editing

- template.html and style.css define layout and theme.
- monitor.js draws Natural Earth geography from world-atlas and controls navigation.
- reports.json supplies the browser tests only. Never use it in production.
- build.cjs bundles the preview. No API keys are required.
- detail.js uses MapLibre GL JS and OpenFreeMap’s public Dark style. Browsers request geographic data directly from tiles.openfreemap.org. Keep provider attribution visible. The map falls back to the bundled canvas when initialization fails. Demo pins use approximate city centers and do not indicate street addresses.

The globe mark is a provisional SVG. Inter and Barlow Condensed are distributed under the SIL Open Font License. World Atlas is provided under the ISC license.
