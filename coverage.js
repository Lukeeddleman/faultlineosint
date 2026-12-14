// Group publication links, never treat a source count as verification.
function sourceName(source) {
  if (source.startsWith("BBC ")) return "BBC";
  if (source.startsWith("Guardian ")) return "The Guardian";
  return source;
}

function describeArticle(article) {
  const title = article.title.toLowerCase()
    .replace(/\bnorth[- ]?(east|west)(ern)?\b/g, "north$1")
    .replace(/\bsouth[- ]?(east|west)(ern)?\b/g, "south$1")
    .replace(/\bair strike/g, "airstrike")
    .replace(/\b(?:earthquake|quake|tremor)s?\b/g,"earthquake")
    .replace(/\b(?:mosque|islamic cent(?:re|er))\b/g,"mosque")
    .replace(/\b(?:coal )?mine(?:rs?)?\b/g,"mine");
  const words = new Set(title.match(/[\p{L}]{4,}/gu)?.filter(w=>
    !/^(?:after|with|from|this|that|more|than|have|been|amid|least|dead|death|killed|kills|toll|says|over|news|people|under|what|about|over|first|year|their|they|officials|report|reports|during|against|before|could|into|live|attack|attacks|latest|several|injured)$/.test(w)) || []);
  if(article.country) for(const word of article.country.toLowerCase().split(" ")) words.delete(word);
  const quake = words.has("earthquake");
  const direction=title.match(/\b(northwest|northeast|southwest|southeast|north|south|east|west|central)(?:ern)?\b/)?.[1];
  const magnitude=title.match(/(?:magnitude[ -]*|\bm)(\d(?:\.\d)?)/)?.[1] ||
    title.match(/\b(\d(?:\.\d)?)[ -]*magnitude/)?.[1];
  const locality=quake ? article.title.match(/\b(?:near|in|off|hits|strikes)\s+([A-Z][\p{L}-]+(?: [A-Z][\p{L}-]+)?)/u)?.[1] : null;
  return {article,words,quake,direction,magnitude,
    locality:locality && locality!==article.country && !direction ? locality : null,
    separate:/\b(?:second|another(?=\s+(?:\w+\s+){0,3}(?:earthquake|crash|attack|explosion|shooting|strike|blast|incident|quake|tremor|bombing)\b)|separate|aftershock|unrelated|new quake)\b/.test(title)};
}

function sameEvent(a,b) {
  const x=a.article, y=b.article;
  if (x.topic!==y.topic || x.country!==y.country || a.quake!==b.quake) return false;
  if(x.division && y.division && x.division!==y.division)return false;
  if(x.city && y.city && x.city!==y.city)return false;
  if(a.separate!==b.separate) return false;
  if(a.quake) {
    if(!x.country || Math.abs(x.publishedAt-y.publishedAt)>12*3600000) return false;
    if(a.direction && b.direction && a.direction!==b.direction) return false;
    if(a.locality && b.locality && a.locality!==b.locality) return false;
    if(a.magnitude && b.magnitude && Math.abs(Number(a.magnitude)-Number(b.magnitude))>0.3) return false;
    return true;
  }
  let common=0;
  for(const word of a.words) if(b.words.has(word))common++;
  const overlap=common/Math.max(1,Math.min(a.words.size,b.words.size));
  return (common>=3 && overlap>=0.55) || (common>=4 && overlap>=0.45) ||
    (x.country && common>=2 && overlap>=0.67);
}

// Newest article supplies the headline. Require agreement across the group so
// a vague update cannot join two geographically distinct incidents.
function groupCoverage(articles) {
  const groups=[], active=new Map();
  for(const article of articles) {
    const next=describeArticle(article);
    const key=JSON.stringify([article.country,article.topic]);
    const candidates=(active.get(key)||[]).filter(g=>g[0].article.publishedAt-article.publishedAt<=86400000);
    const match=candidates.find(g=>g.every(previous=>sameEvent(previous,next)));
    if(match) match.push(next);
    else {const group=[next];groups.push(group);candidates.push(group)}
    active.set(key,candidates);
  }
  return groups.map((group,id)=>{
    const coverage=group.map(x=>x.article);
    const publishers=new Set(coverage.map(x=>sourceName(x.source)));
    const best=coverage.find(a=>a.precision==="city")||coverage.find(a=>a.precision==="region");
    const {city,division,lat,lon,precision}=best||{};
    return {...coverage[0],city,division,lat,lon,precision,id,coverage,sourceCount:publishers.size};
  });
}
if(typeof module!=="undefined") module.exports={groupCoverage,sourceName};
