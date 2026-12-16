# Fault Line · Global monitor

The public site displays attributed RSS headlines. /api/reports fetches the same 32 feeds as the combined monitor and uses the same keyword rules as the private monitor. It never reads SQLite or private review actions. The two views can differ with feed timing, edits, expired entries and local dismissals. Feed selection is automatic and does not establish accuracy. The public API cannot publish to X. Only the local worker can do that when explicitly enabled.

The site checks every five minutes while visible. Vercel caches responses for five minutes with a five-minute stale revalidation window. Feed TTLs are also respected within a warm instance. headlines.json is a dated public-only startup snapshot. Browsers retain up to 3,000 headlines for 45 days. There is no shared historical archive. Approximate markers use city and subdivision names in headlines and RSS summaries. Unresolved reports stay in the feed. Diamond markers estimate a regional center by averaging populated places. City data via all-the-cities, and engine/divisions.json adapted from https://download.geonames.org/export/dump/admin1CodesASCII.txt (GeoNames, CC BY 4.0). Country data via World Countries (ODbL).

## Run locally

Use Node 22 or newer. Run `npm ci` and `npm run build`, then open `public/index.html`. The generated page includes a low-detail offline map, fonts and license notices. Detailed geography requires WebGL and internet access. With Chrome installed, run `npm install --no-save playwright` then `node check.cjs` for desktop and mobile smoke tests with tiles blocked. Run `node detail-check.cjs` for integration tests with live map tiles.

## Windows control panel

On Windows with the per-user Python 3.14 x64 installation, run `./Install-Control.ps1 -Local` to build the launcher and local shortcut. Right-click `Fault Line.exe` and select **Pin to taskbar**. The launcher hosts Tk directly and has the globe embedded in the executable. Older pins targeting Python must be replaced manually.

Open `Fault Line.pyw` with Python 3 and Tk. Pillow draws the optional icon. Use Add desktop shortcut for a windowed launcher. The panel polls local services and can be closed independently. Power off stops the private monitor and automated posting, skips the quiet sign-in launcher, and unloads only `qwen3-vl:8b-instruct` from Ollama. Other applications using this same model may have to reload it. An in-flight post may still finish. The public site remains available.

Power on checks Ollama and the installed model, starts the monitor and keeps the existing X authorization or pause. Only new stories after resuming are eligible. The model loads on demand. If Ollama alone exits, use Start Ollama. The existing Start-Fault-Line.cmd also clears the power-off state when launched manually.

## Local feed monitor

On Windows with Node 24, double-click `Start-Fault-Line.cmd` in the repository. The launcher opens the dashboard and exits. The monitor continues in the background after closing the browser and ChatGPT. Run the same file to reopen it or `Stop-Fault-Line.cmd` to stop the background monitor. Logs go to `.faultline/background.log`. The last local review is saved in `.faultline/Fault-Line-Review.html` for offline viewing. Keep both files private.

Optional Windows startup is off by default. Run `Configure-Fault-Line-Startup.cmd` to enable or disable a shortcut in your Windows account's Startup folder. Keep the repository in place. The shortcut runs the launcher with `--quiet` at sign-in without opening a browser. Sleep pauses collection and signing out or shutting down ends it. The public site works independently and fetches on demand even when this PC is off.

Use Node 24 and run `npm ci` once. Run `npm run monitor` and open http://127.0.0.1:4317 on the same machine. Leave the process running for automatic checks. Stop with Ctrl+C, then restart with the same command. It is not a Windows service. Run `npm run scan` for one check of due feeds or `npm test` for offline tests.

The private monitor reads the original eleven feeds plus USGS earthquake records, GDACS disaster alerts, CISA advisories, UK Foreign Office announcements and CNA regional news, including BleepingComputer, The Hacker News and SecurityWeek. It checks for due feeds at least once per minute between scans, using the publisher TTL (minimum one minute, default five), HTTP max-age, with conditional requests and backoff after failures. It ingests the most recent 48 hours of available headlines, stores link metadata for 30 days in local SQLite under .faultline, and shows up to 3,000 links in the most recent 48 hours. Detected times include the first import and do not measure event time. Publisher dates may change on revisions. Save and dismiss decisions live in browser storage.

The Candidates view uses headline keywords. Choose multiple topics to include matches for any selected category. Clear selection restores all topics. Each headline gets a single primary category. All articles includes missed matches. Groups are suggestions based on overlapping words in the same topic within 24 hours. These are not independent verification or a reliable count of events. X publishing starts disabled. No AI calls are used. Keep the review server bound to loopback. Never expose the local review database or its offline snapshot.

## Regional monitoring

Live X publishing uses the same local Qwen 8B model as the editor. Fresh topic matches that pass source, format, grouping and exclusion checks can be scored even without a keyword from the old preview list. Impact, geographic reach and timing determine significance. Background items score at most 39. A single reported casualty without wider effects can be downgraded. The highest score of 60 or more goes first, with 90 or more marked priority. Ratings are cached in local SQLite. A missing rating blocks dispatch and can be retried while fresh. Significance does not verify a report. The private dashboard shows recent scores and reasons. Public website selection and the offline trial are independent of X ranking.

The 16 feeds in engine/regional.json run on a separate schedule and write to .faultline/regional.db. They appear in the private review dashboard and its offline snapshot. Use Regional only to inspect these sources or Core sources for the original 16. An article matching an existing core URL appears once under Core sources. The trial reads the core database. The live publisher considers selected inputs from both databases. The public API polls the combined source list independently of Windows and the X posting threshold.

If the monitor is already running on the previous version during the trial, run Start-Trial.cmd once to load the new code and resume the same trial window. No reauthorization is needed.

## Photos and video in the private monitor

Open http://127.0.0.1:4317/ and select **Connect X media** for an existing text-only account. Authorize the same @faultlineosint account. The encrypted connection is replaced after verification. The worker reloads it on its next dispatch. Keep the monitor running during sign-in.

* **Review media** opens the publisher's RSS candidate links for inspection. **Add media** works with a local file even if the feed has no links. Select a JPEG, PNG or MP4 up to 32 MiB, preview it, verify provenance and permission, enter a credit and approve. FFmpeg must be on PATH. Use MP4 clips under 140 seconds.
* Approval applies to one specific report version. It does not force publication, hold up an alert, edit a published post or carry over to another source in the group. The local monitor drops expired approvals after the 90-minute window. It stores files in the private SQLite database. Use Remove approval before dispatch to withdraw a file.
* Automatic media runs on selected X reports. The existing USGS ShakeMap route checks agency and event identity. For news photos and clips, the worker tries full publisher-hosted files with file-specific CC0 metadata, then checks up to 500 recent CC-Zero category additions on Wikimedia Commons for matching city names. Commons files must match the download hash, creator, original work declaration, license, date, city and incident type. Publisher links without clearance remain available for optional manual review.
* Qwen3-VL checks a resized photo or a six-frame contact sheet against the caption and report. Automatic clips are 1–60 seconds and posted without sound. FFmpeg and ffprobe must be on PATH. Visual screening cannot prove authenticity, verify licensing claims or inspect every frame. Media selection has a 26-second budget before the separate upload. The private outbox explains text fallbacks. The local media_evidence table keeps the selected file metadata with the outbox record. Public responses omit candidates and approval records.
* A failed upload, repeated file or insufficient credit space leaves a text alert. If X might have created a post, the publisher pauses for reconciliation. Check the private outbox and X before re-enabling. The day limit counts post attempts, not upload requests.

## X publishing on Windows

1. Run Start-Fault-Line.cmd and inspect X preview at http://127.0.0.1:4317/. No X account is needed for this step. First run samples the last day. The sidebar shows the latest eight queue entries. The worker requests the public website API every five minutes to refresh its cache even with zero visitors. Public and local collection share feed definitions, not storage. The website can lag or differ.
2. At https://console.x.com create a Native App for automated public news posts. Set the exact callback to http://127.0.0.1:4318/callback and website to https://www.faultlineosint.org/. Check API charges and available credits. Configure-X.cmd asks for the OAuth 2.0 Client ID and opens X for authorization. Sign in as @faultlineosint. The requested scopes are tweet.read, tweet.write, media.write, users.read and offline.access. Tokens are encrypted for this Windows account. Never share or commit the .faultline directory.
3. Check automation requirements and publisher rights before activation. Enable-X.cmd verifies the handle and asks for permitted feeds by number or ALL. It names the source by default. Including a URL is optional and costs more. The final LIVE confirmation authorizes automatic public posting. Save and dismiss in the browser do not approve or veto posts.
4. Pause-X.cmd prevents further dispatches without stopping collection. An in-flight request may still complete. Stop-Fault-Line.cmd stops the background monitor. Live mode persists over restarts until paused. Revoke the app in X to disconnect it.

Live posts use original attributed briefs. Local Ollama with qwen3-vl:8b-instruct drafts and checks news sentences. Structured USGS observations use a template. Failed checks hold the item. If the model is unavailable the publisher retries while the report is fresh. Raw headlines may appear in private previews. Automated rewriting does not establish source access rights. See the review policy below. Keyword filters and event grouping can miss stories, merge unrelated reports, or permit duplicates. A single permitted source can qualify. This is not independent verification. No automated corrections or follow-up threads. Initial reports must be published after activation and at most 90 minutes old. Reports containing apparently, reportedly, alleged or suspected are eligible if the rewrite retains those qualifiers. Updates use the latest revision time. Attempts are spaced two minutes apart and capped at 30 per rolling 24 hours. Old, edited and paused items are held. Uncertain responses stop posting. Inspect the X timeline and .faultline/background.log before re-enabling. Never run two live installations. The supervisor restarts the collector after a crash. If Windows shuts down, sleeps, or loses internet, continuous local collection is unavailable.

## Private trial and review policy

With live publishing off, Start-Trial.cmd restarts the background monitor on the upgraded code and starts or resumes one 24-hour trial. Review-Trial.cmd refreshes and opens .faultline/Fault-Line-Trial.html. This is a local report. The simulator uses the publisher with a separate SQLite file and a fake transport. It never enables live mode. No posting credentials are required. The live setup command blocks activation during the window. Keep Windows awake. Check the last scan, gaps and recovered entries before drawing conclusions. Catch-up uses locally recorded arrival times and cannot recover missed revisions. A trial estimates the potential volume of all sources with no links. Earlier sample headlines are excluded. Text-only estimates exclude identity checks.

Unconfirmed means the report is attributed but unverified. Developing indicates overlapping, differently worded coverage by distinct named outlets with matching recognized fatality counts where present. It does not establish independent sourcing. Confirmed is limited to the earthquake observation from reviewed USGS network records. USGS accepts events of magnitude 6 or higher or orange/red alerts for candidate screening. GDACS retains orange/red notices. The five additional sources do not change the public feed list. Before enabling republication, check the rights for each feed. No blanket license is presumed. See https://www.usgs.gov/information-policies-and-instructions/acknowledging-or-crediting-usgs and https://help.x.com/en/rules-and-policies/x-automation.

Significant updates are standalone posts carrying the same FL reference. Only a revision to the original publisher URL with matching incident type and geography can trigger one. The reported fatality count must rise by at least five and at least 50 percent. This deliberately narrow rule misses some legitimate developments. Downward revisions and corrections need human review.

## Vercel

Import the repository at its root as a static project (Other). vercel.json sets the build command and public output directory. Deploy the api directory as Vercel Functions alongside public. Check the production site with SITE set to its origin and node live-check.cjs. A file-only preview uses cached headlines.

## Editing

- template.html and style.css define layout and theme.
- monitor.js draws Natural Earth geography from world-atlas and controls navigation.
- reports.json supplies the browser tests only. Never use it in production.
- build.cjs bundles the preview. No API keys are required.
- detail.js uses MapLibre GL JS and OpenFreeMap’s public Dark style. Browsers request geographic data directly from tiles.openfreemap.org. Keep provider attribution visible. The map falls back to the bundled canvas when initialization fails. Demo pins use approximate city centers and do not indicate street addresses.

The globe mark is a provisional SVG. Inter and Barlow Condensed are distributed under the SIL Open Font License. World Atlas is provided under the ISC license.
