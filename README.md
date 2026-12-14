# Fault Line · Monitor preview

The public map is an interactive static prototype. All fifteen reports, timestamps and source descriptions are fictional. The separate local review engine below never writes to the public map. The header clock uses the device's UTC time. Bookmarks are stored per browser.

## Run locally

Use Node 22 or newer. Run `npm ci` and `npm run build`, then open `public/index.html`. The generated page includes a low-detail offline map, fonts and license notices. Detailed geography requires WebGL and internet access. With Chrome installed, run `npm install --no-save playwright` then `node check.cjs` for desktop and mobile smoke tests with tiles blocked. Run `node detail-check.cjs` for integration tests with live map tiles.

## Local feed monitor

On Windows, double-click `Start-Fault-Line.cmd` in the repository and keep its terminal open. The server supervises a separate collector. The last local review is also saved in `.faultline/Fault-Line-Review.html` for offline viewing. It contains private headlines and must stay out of public hosting.

Use Node 24 and run `npm ci` once. Run `npm run monitor` and open http://127.0.0.1:4317 on the same machine. Leave the process running for automatic checks. Stop with Ctrl+C, then restart with the same command. It is not a Windows service. Run `npm run scan` for one check of due feeds or `npm test` for offline tests.

The monitor reads eleven English-language RSS feeds from nine publishers, including BleepingComputer, The Hacker News and SecurityWeek. It checks every five minutes or the feed TTL, whichever is longer, with conditional requests and backoff after failures. It ingests the most recent 48 hours of available headlines, stores link metadata for 30 days in local SQLite under .faultline, and shows up to 3,000 links in the most recent 48 hours. Detected times include the first import and do not measure event time. Publisher dates may change on revisions. Save and dismiss decisions live in browser storage.

The Candidates view uses headline keywords. Choose multiple topics to include matches for any selected category. Clear selection restores all topics. Each headline gets a single primary category. All articles includes missed matches. Groups are suggestions based on overlapping words in the same topic within 24 hours. These are not independent verification or a reliable count of events. No AI calls, third-party posting, or public APIs are enabled. Keep the review server bound to loopback. Only the static public directory belongs on Vercel.

## Vercel

Import the repository at its root as a static project (Other). vercel.json sets the build command and public output directory. Use a protected preview while reviewing the fictional content. The noindex directive does not restrict access.

## Editing

- template.html and style.css define layout and theme.
- monitor.js draws Natural Earth geography from world-atlas and controls navigation.
- reports.json contains trusted build-time fixtures in the order stable slug, age in minutes at page load, city, country, longitude, latitude, region, topic, status, headline, summary, and simulated sources separated by pipes. Never insert untrusted feed data into these templates. Before accepting outside content, implement schema validation, text-safe rendering, persistent report IDs and source URL checks.
- build.cjs bundles the preview. No API keys are required.
- detail.js uses MapLibre GL JS and OpenFreeMap’s public Dark style. Browsers request geographic data directly from tiles.openfreemap.org. Keep provider attribution visible. The map falls back to the bundled canvas when initialization fails. Demo pins use approximate city centers and do not indicate street addresses.

The globe mark is a provisional SVG. Inter and Barlow Condensed are distributed under the SIL Open Font License. World Atlas is provided under the ISC license.
