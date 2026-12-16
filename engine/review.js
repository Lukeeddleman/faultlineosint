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
async function mediaPost(path,body,headers={}){
  const res=await fetch("/media/"+path,{method:"POST",body,headers:{"X-Fault-Line":"review",...headers}});
  const text=await res.text();
  if(!res.ok)throw Error(text||"Refresh and retry.");
  return text;
}
function mediaPanel(media){
  const box=$("media");
  if(!box||offline||!media)return;
  box.replaceChildren();
  add(box,"strong",media.enabled?"X media connected":"X media · text only");
  if(media.enabled)add(box,"p","Automatic media on · Qwen checks eligible CC0 photos and silent video clips. Manual review is optional.");
  if(media.state)add(box,"p",media.state);
  if(!media.enabled&&data.publishing.handle&&!media.state.startsWith("Waiting")){
    const button=add(box,"button","Connect X media");
    button.onclick=async()=>{
      button.disabled=true;
      const tab=window.open("about:blank","_blank");
      try{
        if(!tab)throw Error("Allow pop-ups and retry.");
        tab.opener=null;
        const {url}=JSON.parse(await mediaPost("connect"));
        tab.location.replace(url);
        await refresh();
      }catch(e){tab?.close();button.disabled=false;add(box,"p",e.message)}
    };
  }
}
function reviewMedia(r){
  const dialog=add(document.body,"dialog","");
  let preview;
  dialog.onclose=()=>{if(preview)URL.revokeObjectURL(preview);dialog.remove()};
  add(dialog,"h2",r.title);
  add(dialog,"p",r.source+" · "+utc(r.published));
  link(dialog,r,"Open report · ");
  if(r.candidates?.length)add(dialog,"p","Publisher links for review only. Images may be archival or illustrative.");
  for(const c of reviewLinks(r)){
    const a=add(dialog,"a",c.type+" · "+new URL(c.url).hostname+" ↗");
    a.href=c.url;a.target="_blank";a.rel="noopener noreferrer";
  }
  const close=()=>add(dialog,"button","Close").onclick=()=>dialog.close();
  const note=add(dialog,"p","");
  if(r.approved){
    note.textContent="Approved · "+r.approved;
    add(dialog,"button","Remove approval").onclick=async()=>{
      try{await mediaPost(r.revision+"/remove");dialog.close();await refresh()}catch(e){note.textContent=e.message}
    };
  }else if(!data.publishing.media?.enabled){
    note.textContent="Use Connect X media in the publishing panel to enable attachments.";
  }else{
    note.textContent="Choose a JPEG, PNG or MP4 up to 32 MiB. Use a short clip under 140 seconds. Approval applies only if this exact report is selected before it posts. Alerts won't wait.";
    const file=add(dialog,"input","");file.type="file";file.accept="image/jpeg,image/png,video/mp4";
    const area=add(dialog,"div","");
    const credit=add(add(dialog,"label","Media credit"),"input","");
    credit.placeholder="Creator or agency";credit.maxLength=34;
    const label=add(dialog,"label"," I verified the event, date, location and permission to publish this file on X.");
    const confirm=document.createElement("input");confirm.type="checkbox";label.prepend(confirm);
    const message=add(dialog,"p","");
    const approve=add(dialog,"button","Approve for X");
    let ready=false;
    const check=()=>approve.disabled=!(ready&&confirm.checked&&/^[\p{L}\p{N}][\p{L}\p{N} &'-]{0,33}$/u.test(credit.value.trim()));
    check();confirm.onchange=check;credit.oninput=check;
    file.onchange=()=>{
      ready=false;confirm.checked=false;check();area.replaceChildren();message.textContent="";
      if(preview)URL.revokeObjectURL(preview);
      const f=file.files[0];if(!f)return;
      if(f.size>33554432||!["image/jpeg","image/png","video/mp4"].includes(f.type)){
        message.textContent="Choose a supported file up to 32 MiB.";return;
      }
      const video=f.type==="video/mp4";
      const el=add(area,video?"video":"img","");el.controls=true;
      el.onerror=()=>message.textContent="Cannot preview this file.";
      el[video?"onloadedmetadata":"onload"]=()=>{
        if(!el.isConnected)return;
        ready=!video||el.duration>=.5&&el.duration<140;
        if(!ready)message.textContent="Use a clip between 0.5 and 140 seconds.";
        check();
      };
      preview=URL.createObjectURL(f);el.src=preview;
    };
    approve.onclick=async()=>{
      approve.disabled=file.disabled=confirm.disabled=credit.disabled=true;
      message.textContent="Preparing media locally…";
      try{
        message.textContent=await mediaPost(r.revision+"/approve",file.files[0],{"X-Credit":encodeURIComponent(credit.value.trim())});
        await refresh();
      }catch(e){message.textContent=e.message;file.disabled=confirm.disabled=credit.disabled=false;check()}
    };
  }
  close();dialog.showModal();
}
function reviewLinks(r){
  const unique=new Map();
  for(const c of r.candidates||[]){
    const url=new URL(c.url);
    const key=url.host==="i.guim.co.uk"?url.origin+url.pathname:c.url;
    const prev=unique.get(key);
    if(!prev||Number(url.searchParams.get("width"))>Number(new URL(prev.url).searchParams.get("width")))unique.set(key,c);
  }
  return [...unique.values()];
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
    if(!offline&&data.publishing?.handle){
      for(const row of [r,...others]){
        if(!row.revision||!data.publishing.sources.includes(row.source))continue;
        const text=row.approved?"Media approved":row.candidates?.length?"Review media ("+reviewLinks(row).length+")":/\/videos?\//i.test(row.url)?"Review video report":"Add media";
        add(article,"button",text+(others.length?" · "+row.source:""),"asset").onclick=()=>reviewMedia(row);
      }
    }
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
    mediaPanel(data.publishing?.media);
    $("publish-state").textContent=offline?"Offline snapshot":handle?"X enabled · @"+handle:"Publishing off";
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
      if(entry.media)add(item,"p",entry.media);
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
