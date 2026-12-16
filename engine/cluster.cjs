// Event clustering by weighted term similarity, plus cross-source velocity.
//
// For sensor-backed events (earthquakes, storms) an agency emits a machine
// readable alert and grouping is a lookup. For conflict, cyber, unrest and
// industrial accidents there is no sensor: the earliest machine detectable
// signal is that several INDEPENDENT publishers turn to the same event inside
// a short window. This module measures that convergence.
//
// It deliberately does not gate on country or topic equality. Those fields are
// derived per article and disagree across outlets covering one event, which
// silently splits a developing story into unrelated alerts. They are evidence
// here, never a precondition. Geography still separates events because place
// names are rare terms and dominate the weighted comparison.
//
// KNOWN LIMITATION — sustained conflicts. Where one war generates many
// distinct incidents, the actors, the vocabulary and the casualty language
// recur in every one of them, and no lexical measure separates them: measured
// on the live corpus, a Yemen cluster held a prison strike, a Hodeidah
// hospital strike and Houthi attacks in the other direction on the shared
// names alone. Barring merges on mismatched figures does NOT fix this and was
// tested and rejected — figures revise within a single event, so the rule
// splits a mine collapse reported first as 50 and later as 53 trapped.
// Separating these needs a signal this module does not have; the natural place
// is an adjudication pass by the local model over borderline members, which is
// a deliberate cost decision rather than something to assume here. Until then
// the effect is UNDER-reporting on an active conflict: several incidents
// present as one event, and only the first earns an alert. Anyone widening
// this module should measure that case specifically.
const {publishingFeeds}=require("./feeds.cjs");

const hour=3600000;
// Terms carrying no event identity. Kept deliberately short: term weighting
// below demotes common words on its own, so this only covers words that stay
// rare yet uninformative in a news corpus.
const noise=new Set(["said","says","after","amid","over","into","from","with","this","that","than","have","been","what","about","their","they","will","would","could","report","reports","reported","latest","update","updates","live","news"]);

// Publisher identity, not feed identity. "BBC World" and "BBC US & Canada" are
// two feeds from one newsroom; counting them as independent corroboration
// would manufacture confidence that does not exist.
const registry=new Map();
for(const [name,,...domains] of publishingFeeds){
  const domain=domains.find(d=>typeof d==="string"&&d.includes("."));
  if(domain)registry.set(name,domain.replace(/^www\./,"").toLowerCase());
}
function publisherOf(source){
  if(typeof source!=="string"||!source)return "";
  const known=registry.get(source);
  if(known)return known;
  // Unregistered sources fall back to a normalised name so a feed added at
  // runtime still collapses its own regional editions.
  return source.toLowerCase().replace(/\s+\b(world|international|news|us|uk|global|africa|asia|europe|americas|middle east|pacific|us & canada)\b.*$/,"").replace(/[^a-z0-9]+/g,"").trim();
}

function fold(s){
  return String(s||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
}

// Terms are reduced to a five character prefix once they exceed that length.
// This is what makes demonyms agree with their place names — haitian/haiti,
// ukrainian/ukraine, russian/russia, israeli/israel — which matter more here
// than anywhere else, because the place is usually the single most
// discriminative term in a breaking headline and the outlets covering one
// event rarely choose the same form. Occasional collisions ("police"/"policy")
// are tolerable: term weighting gives a term that appears in both senses a low
// weight on its own.
const stem=t=>t.length>5?t.slice(0,5):t;

// Numbers are retained. A death toll, magnitude or victim count is often the
// most distinctive term in a breaking headline, and a toll that rises within
// one event still shares every other term.
function tokenize(title){
  const text=fold(title)
    // Group separators first, so "1,000 prisoners" is one number and not the
    // two unrelated tokens 1 and 000.
    .replace(/(\d)[,  ](\d{3})\b/g,"$1$2")
    .replace(/\bnorth[- ]?(east|west)(ern)?\b/g,"north$1")
    .replace(/\bsouth[- ]?(east|west)(ern)?\b/g,"south$1")
    .replace(/\bair[- ]?strikes?\b/g,"airstrike")
    .replace(/\b(?:earthquake|quake|tremor)s?\b/g,"earthquake")
    .replace(/\bcyber[- ]?attacks?\b/g,"cyberattack")
    .replace(/\b(?:ransom|malware|wiper)\b/g,"ransomware");
  const out=[];
  for(const raw of text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)||[]){
    const t=raw.replace(/['’-]/g,"");
    if(!t||noise.has(t))continue;
    if(/^\d+$/.test(t)){out.push("#"+t);continue}
    if(t.length<3)continue;
    // Light suffix folding so "killed"/"kills" and "strike"/"strikes" agree
    // without pulling in a stemmer dependency, then prefix reduction.
    out.push(stem(t.replace(/(?:ing|ed|es|s)$/,m=>m==="s"&&t.length>4?"":m==="es"&&t.length>5?"":m==="ed"&&t.length>5?"":m==="ing"&&t.length>6?"":m)));
  }
  return out;
}

// Inverse document frequency over the live corpus. This replaces a hand
// maintained stopword list: a term appearing in most headlines earns a weight
// near zero automatically, which is the only approach that survives going from
// 32 sources to several hundred in many languages.
//
// A pseudo-count prior keeps the measure honest on small inputs. Raw inverse
// frequency inverts when there are only a few reports: a place named in both
// of two headlines is "common to the corpus" and scores below the incidental
// words around it, so the two reports covering one event score as unrelated.
// Adding the prior to both terms flattens the weighting toward plain term
// overlap when the corpus is too small to carry information, and leaves it
// essentially untouched once the corpus is large.
//
// Kept deliberately small. A larger prior compresses the advantage held by
// rare terms, and in a sustained conflict the recurring actors then dominate:
// at 10, five separate Yemen incidents — a prison strike, the Aden
// coastguards, a Hodeidah hospital, and Houthi attacks on Saudi Arabia in the
// other direction — collapsed into one cluster on the shared names alone.
// Measured over the live corpus, 1 to 3 satisfies both ends.
const prior=2;
function weigh(docs){
  const df=new Map();
  for(const tokens of docs){
    for(const t of new Set(tokens))df.set(t,(df.get(t)||0)+1);
  }
  const n=Math.max(1,docs.length),weights=new Map();
  for(const [t,count] of df)weights.set(t,Math.log(1+(n+prior)/(count+prior)));
  return weights;
}

// L2 normalised sparse vector, so cosine similarity is a dot product and a
// long headline cannot outweigh a short one.
function vector(tokens,weights){
  const v=new Map();
  for(const t of tokens){
    const w=weights.get(t);
    if(w>0)v.set(t,(v.get(t)||0)+w);
  }
  let norm=0;
  for(const w of v.values())norm+=w*w;
  norm=Math.sqrt(norm)||1;
  for(const [t,w] of v)v.set(t,w/norm);
  return v;
}

function similarity(a,b){
  const [small,large]=a.size<=b.size?[a,b]:[b,a];
  let dot=0;
  for(const [t,w] of small){
    const other=large.get(t);
    if(other)dot+=w*other;
  }
  return dot;
}

// Explicit authorial markers that two incidents are distinct. A model cannot
// be trusted to infer this and a merge here would misreport a second attack as
// an update to the first, so it stays a hard split.
const distinct=/\b(?:second|third|another|separate|unrelated|aftershock|new quake|earlier (?:attack|strike|blast))\b/;
const magnitudeOf=t=>{
  const m=fold(t).match(/(?:magnitude[\s-]*|\bm)(\d(?:\.\d)?)\b/)||fold(t).match(/\b(\d(?:\.\d)?)[\s-]*magnitude\b/);
  return m?Number(m[1]):null;
};

// Named entities, read from capitalisation in the original headline and
// reduced to the same stem space as the terms so "Haitian" meets "Haiti" and
// "Indian" meets "India". Numbers count as entities: a casualty figure or
// magnitude identifies an incident as firmly as a place name.
//
// Headlines written in title case yield every word, which makes the test
// permissive rather than wrong — similarity still has to pass first, and the
// over-merges this exists to stop were all in sentence case, where the
// distinguishing material is exactly what capitalisation reveals.
function entities(title){
  const found=new Set();
  for(const m of String(title||"").matchAll(/(\p{Lu}[\p{L}'’-]+|\d[\d.,]*)/gu)){
    const raw=m[1].replace(/['’,.-]+$/,"");
    if(/^\d/.test(raw)){
      const n=raw.replace(/[,.](?=\d{3}\b)/g,"").replace(/[.,]$/,"");
      if(n)found.add("#"+n);
      continue;
    }
    const t=fold(raw).replace(/['’-]/g,"");
    if(t.length>2)found.add(t.length>5?t.slice(0,5):t);
  }
  return found;
}

function describe(report){
  const title=report.title||"";
  const tokens=tokenize(title);
  return {
    report,tokens,entities:entities(title),
    at:report.publishedAt??report.published??0,
    publisher:publisherOf(report.source),
    distinct:distinct.test(fold(title)),
    magnitude:magnitudeOf(title),
    // Read from the title, not the token list: terms are prefix reduced, so
    // "earthquake" is stored as "earth" and a token lookup would silently
    // disable the magnitude split below.
    quake:/\b(?:earthquake|quake|tremor|seismic|aftershock)/.test(fold(title)),
  };
}

// Two descriptions may never share a cluster regardless of similarity.
function barred(a,b){
  if(a.distinct!==b.distinct)return true;
  if(a.quake!==b.quake)return true;
  // Magnitude identifies a quake rather than counting its victims, so a real
  // difference means a different event even when wording matches.
  if(a.quake&&b.quake&&a.magnitude!=null&&b.magnitude!=null&&Math.abs(a.magnitude-b.magnitude)>0.3)return true;
  return false;
}

/**
 * Group reports into events and measure how fast independent publishers
 * converged on each one.
 *
 * Nearest-centroid assignment with average linkage. The previous grouping
 * required a new article to match EVERY existing member, so a cluster became
 * harder to join as it grew and late corroboration was rejected — the main
 * cause of one story publishing repeatedly under new references.
 */
function cluster(reports,{
  now=Date.now(),
  window=48*hour,       // how far back a cluster may reach for members
  threshold=0.26,       // cosine similarity required to join (see note above)
  burstWindow=30*60000, // sliding window for the convergence measure
  minPublishers=3,      // independent publishers that constitute a burst
  keyTerms=8,           // indexed terms per report, highest weighted first
  nearest=0.30,         // similarity to a single member that also admits a join
}={}){
  const described=reports
    .map(describe)
    .filter(d=>d.tokens.length&&d.at&&d.at<=now&&d.at>=now-window)
    .sort((a,b)=>a.at-b.at||String(a.report.id).localeCompare(String(b.report.id)));

  const weights=weigh(described.map(d=>d.tokens));
  for(const d of described)d.vector=vector(d.tokens,weights);

  // Similarity alone cannot decide a merge, and no threshold on it can.
  // Measured over labelled pairs from the live corpus, the two populations
  // overlap completely: three separate sanctions notices sharing their
  // boilerplate scored 0.80, while two outlets covering one earthquake scored
  // 0.27. Unrelated stories in the same family share a large generic
  // vocabulary ("discloses", "data", "breach"), and the material that
  // identifies the event is what they do NOT share — the victim, the place.
  //
  // So a merge additionally requires a shared named entity. Both reports must
  // name the same organisation, place or figure. This is read from the
  // original capitalisation rather than term frequency, because frequency
  // cannot tell a rare generic word ("discloses", in four reports) from a
  // specific one ("Akira", in three).
  const sharesEntity=(d,c)=>{
    if(!d.entities.size)return false;
    return c.members.some(m=>{for(const e of m.entities)if(d.entities.has(e))return true;return false});
  };

  // Candidate generation over an inverted index of discriminative terms only.
  // Comparing every pair would be quadratic in the firehose this is meant to
  // survive; two headlines passing the threshold must share at least one of
  // their heaviest terms, so nothing reachable is missed.
  //
  // Selection is per document (its own top terms), never a corpus-wide weight
  // cut. Most terms in a news corpus occur exactly once, so any global cut near
  // the median selects only unique terms — which by definition no two
  // documents can share, leaving every report a singleton.
  const index=new Map();
  const clusters=[];

  for(const d of described){
    const rare=[...new Set(d.tokens)]
      .sort((a,b)=>(weights.get(b)||0)-(weights.get(a)||0)||a.localeCompare(b))
      .slice(0,keyTerms);
    const seen=new Set();
    let best=null,bestScore=threshold;
    for(const t of rare){
      for(const id of index.get(t)||[]){
        if(seen.has(id))continue;
        seen.add(id);
        const c=clusters[id];
        if(d.at-c.lastAt>window)continue;
        if(c.members.some(m=>barred(m,d)))continue;
        // A cluster's centroid drifts as it accumulates angles on one story, so
        // a late report can sit below the threshold against the average while
        // clearly matching one member — the third Akira takedown story scored
        // 0.24 against the centroid and 0.30 against the first report. Accept
        // either, with a firmer bar on the single-member route to limit
        // chaining. Precision here rests on the shared-entity requirement
        // rather than on the threshold, which is what makes this safe.
        const toCentroid=similarity(d.vector,c.centroid);
        const toNearest=Math.max(0,...c.members.map(m=>similarity(d.vector,m.vector)));
        const score=Math.max(toCentroid,toNearest>=nearest?toNearest:0);
        if(score>bestScore&&sharesEntity(d,c)){best=c;bestScore=score}
      }
    }
    if(best)join(best,d);
    else{
      const c={id:clusters.length,members:[],centroid:new Map(),lastAt:d.at};
      clusters.push(c);
      join(c,d);
    }
    const target=best??clusters[clusters.length-1];
    for(const t of rare){
      const list=index.get(t);
      if(list){if(!list.includes(target.id))list.push(target.id)}
      else index.set(t,[target.id]);
    }
  }

  return clusters.map(c=>summarise(c,{burstWindow,minPublishers})).sort((a,b)=>b.lastAt-a.lastAt);
}

// Running mean of member vectors. Average linkage keeps a growing cluster
// reachable instead of progressively sealing it shut.
function join(c,d){
  c.members.push(d);
  const n=c.members.length;
  const next=new Map();
  for(const [t,w] of c.centroid)next.set(t,w*(n-1)/n);
  for(const [t,w] of d.vector)next.set(t,(next.get(t)||0)+w/n);
  c.centroid=next;
  if(d.at>c.lastAt)c.lastAt=d.at;
}

function summarise(c,{burstWindow,minPublishers}){
  const members=c.members.slice().sort((a,b)=>a.at-b.at);
  const publishers=[...new Set(members.map(m=>m.publisher).filter(Boolean))];

  // Largest number of DISTINCT publishers inside any burstWindow. Repeated
  // filings from one newsroom cannot raise this, which is the whole point:
  // corroboration must come from independent desks.
  let burst=0,burstAt=members[0]?.at??0;
  for(let i=0;i<members.length;i++){
    const inWindow=new Set();
    for(let j=i;j<members.length&&members[j].at-members[i].at<=burstWindow;j++){
      if(members[j].publisher)inWindow.add(members[j].publisher);
    }
    if(inWindow.size>burst){burst=inWindow.size;burstAt=members[i].at}
  }

  const first=members[0];
  const spread=publishers.length>1
    ?members.find(m=>m.publisher&&m.publisher!==first.publisher).at-first.at
    :null;

  return {
    id:c.id,
    members:members.map(m=>m.report),
    size:members.length,
    publishers,
    publisherCount:publishers.length,
    firstAt:first.at,
    lastAt:c.lastAt,
    // Minutes from first report to first INDEPENDENT corroboration. The
    // operational lead time: how long the desk knew before the field agreed.
    corroborationMinutes:spread==null?null:Math.round(spread/60000),
    burst,
    burstAt,
    breaking:burst>=minPublishers,
    // Representative is the earliest report from the cluster, so attribution
    // and reference identity follow whoever filed first.
    lead:first.report,
  };
}

/**
 * Clusters presented in the shape the publisher already consumes, so grouping
 * can be replaced without touching dispatch, composition or eligibility.
 *
 * Mirrors groupCoverage: rows arrive newest first, each group carries its
 * coverage newest first, the group inherits the newest member's fields, and
 * geography comes from the best supported member rather than the newest one.
 * sourceCount is a count of publishers, not of feeds.
 */
function coverageGroups(rows,options={}){
  const groups=cluster(rows,options);
  const order=new Map(rows.map((r,i)=>[r.slug??r.id,i]));
  const position=r=>order.get(r.slug??r.id)??Number.MAX_SAFE_INTEGER;
  return groups
    .map(group=>{
      const coverage=group.members.slice().sort((a,b)=>position(a)-position(b));
      const best=coverage.find(a=>a.precision==="city")||coverage.find(a=>a.precision==="region");
      const {city,division,lat,lon,precision}=best||{};
      return {...coverage[0],city,division,lat,lon,precision,id:group.id,coverage,
        sourceCount:group.publisherCount,
        // Carried through for callers that want the convergence measure. The
        // publisher ignores these; they exist so the desk and any future
        // scoring can see how fast independent desks agreed.
        cluster:{publishers:group.publishers,burst:group.burst,breaking:group.breaking,
          corroborationMinutes:group.corroborationMinutes,firstAt:group.firstAt,lastAt:group.lastAt}};
    })
    .sort((a,b)=>position(a)-position(b));
}

module.exports={cluster,coverageGroups,tokenize,entities,weigh,vector,similarity,publisherOf,describe,barred};
