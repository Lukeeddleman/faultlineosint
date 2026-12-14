# Fault Line · Monitor preview

An interactive static prototype. All fifteen reports, timestamps and source descriptions are fictional. No live ingestion, automated verification, publishing or credentials are included. The header clock uses the device's UTC time. Bookmarks are stored per browser.

## Run locally

Use Node 22 or newer. Run `npm ci` and `npm run build`, then open `public/index.html`. The generated page includes a low-detail offline map, fonts and license notices. Detailed geography requires WebGL and internet access. With Chrome installed, run `npm install --no-save playwright` then `node check.cjs` for desktop and mobile smoke tests with tiles blocked. Run `node detail-check.cjs` for integration tests with live map tiles.

## Vercel

Import the repository at its root as a static project (Other). vercel.json sets the build command and public output directory. Use a protected preview while reviewing the fictional content. The noindex directive does not restrict access.

## Editing

- template.html and style.css define layout and theme.
- monitor.js draws Natural Earth geography from world-atlas and controls navigation.
- reports.json contains trusted build-time fixtures in the order stable slug, age in minutes at page load, city, country, longitude, latitude, region, topic, status, headline, summary, and simulated sources separated by pipes. Never insert untrusted feed data into these templates. Before accepting outside content, implement schema validation, text-safe rendering, persistent report IDs and source URL checks.
- build.cjs bundles the preview. No API keys are required.
- detail.js uses MapLibre GL JS and OpenFreeMap’s public Dark style. Browsers request geographic data directly from tiles.openfreemap.org. Keep provider attribution visible. The map falls back to the bundled canvas when initialization fails. Demo pins use approximate city centers and do not indicate street addresses.

The globe mark is a provisional SVG. Inter and Barlow Condensed are distributed under the SIL Open Font License. World Atlas is provided under the ISC license.
