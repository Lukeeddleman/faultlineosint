// GeoNames populated places and first-order divisions. Only city/region scale
// is supported. Never infer a street address or use publisher coordinates.
const countries = require("world-countries");
const divisions = require("./divisions.json");
const byCode = new Map(countries.map(c=>[c.cca2,c]));
const cities=new Map(),areas=new Map(),centres=new Map();
const key=s=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
function add(index,name,value){
 const k=key(name);
 if(!index.has(k))index.set(k,[]);
 index.get(k).push(value);
}
for(const [id,name] of Object.entries(divisions))add(areas,name,id);
for(const city of require("all-the-cities")){
 const id=city.country+"."+city.adminCode;
 const [lon,lat]=city.loc.coordinates;
 if(!centres.has(id))centres.set(id,{x:0,y:0,n:0});
 const centre=centres.get(id);
 centre.x+=lon;centre.y+=lat;centre.n++;
 add(cities,city.name==="Washington, D.C."?"Washington DC":city.name,city);
}
const ambiguous=new Set(["united","reading","nice","mobile","orange","victoria","king","chase","union","freedom","spring","college","police","justice","federal","national","central","south","east","west","north","city","white","washington","georgia","jordan","israel","iran","india","china","turkey","gaza","military","senate","parliament","congress","minister","new","president","border","australia","belgium","canada","serbia","palestine","france","japan","america","russia","pakistan"]);
const nationNames=new Set(countries.map(c=>key(c.name.common)));
function mentions(text,index){
 const hits=[];
 const words=[...text.matchAll(/\p{L}+(?:[-'’]\p{L}+)*/gu)];
 for(let i=0;i<words.length;i++){
   const start=words[i].index;
   if(!/^\p{Lu}/u.test(words[i][0]))continue;
   for(let j=Math.min(words.length,i+5)-1;j>=i;j--){
     const end=words[j].index+words[j][0].length;
     const name=text.slice(start,end).replace(/['’]s$/,"");
     const k=key(name);
     if(k.length<3 || ambiguous.has(k) || nationNames.has(k) || !index.has(k))continue;
     const before=text.slice(0,start);
     if(/^\s+(?:high school|university|college|school district|airport|street|avenue|road)\b/i.test(text.slice(end)))continue;
     if(/\b(?:from|based in|born in|heading to|en route to)\s+$/i.test(before))continue;
     const local=/\b(?:in|near|outside|across|around|off|at|hits?|strikes?|rocks?|struck|hit|state of|province of)\s+(?:the (?:city|town) of )?$/i.test(before);
     hits.push({name,local,values:index.get(k)});
     i=j;break;
   }
 }
 return hits;
}
function nearbyPair(text,places){
 return places.length===2 && text.includes(places[0].city+" near "+places[1].city) &&
   places[0].country===places[1].country;
}
function resolvePlace(title,summary="",country){
 const headline=title.replace(/\bNYC\b/g,"New York City").replace(/\bWashington,? D\.?C\.?/g,"Washington DC");
 const text=summary.split(/(?<=[.!?])\s+/).slice(0,2).join(" ");
 const countryOnly=country?{country:country.name.common,region:country.region}:{};
 if(!/\bin [A-Z][a-zA-Z]+ (?:subway|mall|school|market)\b/.test(title) && /\b(?:nationwide|across (?:the )?(?:US|United States|country|nation)|countrywide)\b/i.test(title))return countryOnly;
 const regionIds=new Set();
 for(const part of [headline,text]){
   for(const hit of mentions(part,areas)){
     const ids=hit.values.filter(id=>country?id.startsWith(country.cca2+"."):id.startsWith("US.") || hit.local);
     if(ids.length===1)regionIds.add(ids[0]);
   }
   if(regionIds.size)break;
 }
 const region=regionIds.size===1?[...regionIds][0]:null;
 const state=region?.slice(0,2)==="US" ? divisions[region] : null;
 for(const part of [headline,text]){
   const candidates=new Map();
   for(const hit of mentions(part,cities)){
     if(part===text && !hit.local)continue;
     if(hit.name===state && !hit.local)continue;
     if(state && hit.name===state && state!=="New York")continue;
     const pool=hit.values.filter(c=>
       (!country||country.cca2===c.country) &&
       (!region||region===c.country+"."+c.adminCode) &&
       (region || (country && hit.local && c.population>=4000) || c.population>=50000 || c.featureCode==="PPLC")
     ).sort((a,b)=>b.population-a.population);
     const city=pool[0];
     if(!city || (pool[1] && city.population<5*pool[1].population))continue;
     if(!hit.local&&!region&&city.population<200000)continue;
     const c=byCode.get(city.country);
     if(!c)continue;
     const [lon,lat]=city.loc.coordinates;
     candidates.set(city.cityId,{country:c.name.common,region:c.region,city:city.name,
       division:divisions[city.country+"."+city.adminCode],lat,lon,precision:"city"});
   }
   if(candidates.size===1)return [...candidates.values()][0];
   if(candidates.size>1){
     const nearest=[...candidates.values()];
     if(nearbyPair(part,nearest))return nearest[0];
     break;
   }
 }
 // A rough regional centre based on populated places, not an epicentre.
 if(region){
   const c=byCode.get(region.slice(0,2)), p=centres.get(region);
   if(c && p)return {country:c.name.common,region:c.region,division:divisions[region],precision:"region",lat:p.y/p.n,lon:p.x/p.n};
 }
 return countryOnly;
}
module.exports={resolvePlace};
