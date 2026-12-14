const $ = (id) => document.getElementById(id);
const offline = $("snapshot") ? JSON.parse($("snapshot").textContent) : null;
let data, last;
const topics=topicPicker(render);
const choices = JSON.parse(localStorage.getItem("review") || "{}");
const utc = (t) =>
  new Date(t).toISOString().slice(5, 16).replace("T", " ") + " UTC";
function add(parent, tag, text, cls = "") {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  parent.append(el);
  return el;
}
function words(r) {
  return new Set(
    r.title
      .toLowerCase()
      .match(/[a-z]{4,}/g)
      ?.filter(
        (s) =>
          ![
            "after",
            "before",
            "over",
            "from",
            "with",
            "says",
            "they",
            "live",
            "more",
            "than",
            "into",
            "while",
            "under",
            "about",
            "have",
            "amid",
            "news",
            "people",
            "first",
            "least",
            "that",
            "this",
            "their",
            "death",
            "toll",
            "dead",
            "rises",
            "killed",
            "claims",
            "will",
          ].includes(s),
      ) || [],
  );
}
function group(rows) {
  const groups = [];
  for (const r of rows) {
    const terms = words(r);
    const match = groups.find(
      (g) =>
        g.main.topic === r.topic &&
        r.topic &&
        Math.abs(g.main.published - r.published) < 86400000 &&
        [...terms].filter((t) => g.terms.has(t)).length >= 2,
    );
    if (match) match.others.push(r);
    else groups.push({ main: r, others: [], terms });
  }
  return groups;
}
function link(el, r, prefix = "") {
  const a = add(el, "a", prefix + r.title + " ↗");
  a.href = r.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
}
function render() {
  if (!data) return;
  const now = offline?.captured ?? Date.now(),
    mode = $("view").value;
  const rows = data.reports.filter(
    (r) =>
      r.published >= now - 3600000 * Number($("period").value) &&
      ($("collection").value==="all" || $("collection").value===(r.regional?"regional":"core")) &&
      topics.matches(r.topic) &&
      (r.title + " " + r.source)
        .toLowerCase()
        .includes($("search").value.trim().toLowerCase()) &&
      (mode === "all" ||
        (mode === "queue"
          ? r.topic && !choices[r.id]
          : choices[r.id] === mode)),
  );
  const sort = $("order").value;
  rows.sort((a, b) => b[sort] - a[sort]);
  const groups = group(rows);
  const expanded = new Set(
    [...document.querySelectorAll("details[open]")].map((el) => el.dataset.id),
  );
  $("stats").textContent =
    rows.length +
    " matching articles · " +
    groups.length +
    " groups · " +
    data.reports.length +
    " distinct links collected from the past 48h";
  const items = $("items");
  items.replaceChildren();
  if (!rows.length)
    add(items, "p", "No matches. Try a longer time window or All articles.");
  for (const { main: r, others } of groups) {
    const article = add(items, "article", "");
    const meta = add(article, "div", "", "meta");
    add(meta, "span", r.topic || "Other", "topic");
    add(meta, "span", r.source);
    if(r.regional)add(meta,"span","Regional");
    add(meta, "span", utc(r.published));
    add(meta, "span", "Detected " + utc(r.seen));
    for (const [state, label] of [
      ["saved", "Save"],
      ["dismissed", "Dismiss"],
    ]) {
      const active = choices[r.id] === state;
      add(
        meta,
        "button",
        active ? "Undo " + label.toLowerCase() : label,
      ).onclick = () => {
        if (active) delete choices[r.id];
        else choices[r.id] = state;
        localStorage.setItem("review", JSON.stringify(choices));
        render();
      };
    }
    link(article, r);
    if (others.length) {
      const details = add(article, "details", "");
      details.dataset.id = r.id;
      details.open = expanded.has(r.id);
      add(details, "summary", others.length + " possibly related · unverified");
      for (const o of others)
        link(details, o, o.source + " · " + utc(o.published) + " · ");
    }
  }
}
async function refresh() {
  try {
    const response = offline ? null : await fetch("/data");
    if (!offline && !response.ok) throw Error();
    const raw = offline ? $("snapshot").textContent : await response.text();
    const current = JSON.parse(raw);
    const late = current.feeds.some(f=>f.next && f.next + 60000 < Date.now());
    $("notice").textContent = offline ? "Offline snapshot · "+new Date(offline.captured).toISOString().slice(0,16).replace("T"," ")+" UTC · No live updates" :
      late ? "Feed checks overdue. Showing saved headlines." : "";
    if (last === raw) {
      if (
        data.reports.some(
          (r) =>
            r.published >=
              Date.now() - Number($("period").value) * 3600000 - 16000 &&
            r.published < Date.now() - Number($("period").value) * 3600000,
        )
      )
        render();
      return;
    }
    last = raw;
    data = current;
    const {handle,recent,trial}=data.publishing||{recent:[]};
    $("publisher").textContent=offline?"X archive":handle?"X enabled @"+handle:"X preview only";
    $("policy").textContent=offline?"Saved records":handle?data.publishing.sources.length+" feeds · Qwen "+data.publishing.threshold+"+ for X · "+data.publishing.priority+"+ priority · "+data.publishing.maxAgeMinutes+" min cutoff · Pause-X.cmd stops posting.":"No posts will be sent. Preview includes the last 24 hours on first run.";
    $("outbox").replaceChildren();
    if(trial && !handle){
      $("policy").textContent=(trial.checked>=trial.end?"Trial window ended. ":"24-hour trial ends "+utc(trial.end)+". ")+
        trial.count+" simulated posts. Last check "+utc(trial.checked)+". Run Review-Trial.cmd for details.";
    }
    if(!offline && data.feeds.length===11 && !handle) $("policy").textContent="This window is using the earlier collector. Run Start-Trial.cmd to load the updated monitor. Use Review-Trial.cmd for the trial report.";
    for(const entry of recent){
      const item=add($("outbox"),"details","");
      add(item,"summary",entry.status+" · "+utc(entry.created));
      if(entry.score!=null)add(item,"p",(entry.score>=data.publishing.priority?"Priority · ":"")+entry.score+"/100 · "+entry.reason);
      add(item,"p",entry.text);
      if(entry.xid) add(item,"a","View on X").href="https://x.com/i/status/"+entry.xid;
    }
    const healthy = data.feeds.filter((f) => f.success && !f.error).length;
    $("health").textContent =
      healthy + " / " + data.feeds.length + " last checks successful";
    $("sources").replaceChildren();
    $("collection").hidden=!data.feeds.some(f=>f.regional);
    for (const [index,f] of data.feeds.entries()) {
      if(f.regional && !data.feeds[index-1]?.regional)
        add($("sources"),"h3","Regional");
      const line = add($("sources"), "div", f.name, "source");
      add(
        line,
        "span",
        f.error || (f.success ? utc(f.success).slice(6) : "Pending"),
        f.error ? "error" : "",
      );
    }
    const next = Math.min(...data.feeds.map((f) => f.next || Infinity));
    $("next").textContent = offline || late ? "Last successful check times shown above." : isFinite(next)
      ? "Next scheduled check at " + utc(next).slice(6) + "."
      : "First scan running.";
    render();
  } catch {
    $("notice").textContent =
      "Monitor unavailable. Displaying the last successful scan.";
  }
}
for (const id of ["period", "view", "search", "order","collection"])
  $(id).oninput = render;
refresh();
if (!offline) setInterval(refresh, 15000);
