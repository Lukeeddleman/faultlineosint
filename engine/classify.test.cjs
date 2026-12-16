const {test}=require("node:test");
const assert=require("node:assert/strict");
const {classify}=require("./feeds.cjs");

// Classification is the first gate in the system: a headline it returns null
// for is dropped before scoring and can never publish, however major the event.
// An explosives factory blast that killed 13 people, carried by six separate
// publishers, was discarded this way — "blast" matched no rule.

test("explosive incidents are recognised however they are worded",()=>{
  for(const title of [
    "Explosive device found outside embassy in Quito",
    "Explosives found in abandoned backpack outside courthouse",
    "IED defused near military checkpoint",
    "Improvised explosive device destroys vehicle",
    "Car bomb detonated outside government building",
    "Suicide bombing at checkpoint",
    "Grenade thrown at police patrol",
    "Over 100 US mosques targeted by bomb threats",
    "Police seize explosives cache",
  ])assert.ok(classify(title),"dropped: "+title);
});

test("a blast is an event, not a verb of criticism",()=>{
  // "X blasts Y" is the standard headline form for condemnation and was the
  // top-scoring story of an evening when nothing else published.
  for(const title of [
    "Deadly blast at explosives factory kills 13",
    "Moment blast rips through Serbia explosives factory",
    "Serbia: Death toll from factory blast rises to 13",
    "Search underway for dozens trapped by India mine blast",
    "Blast outside police station in Sindh",
    "Twin blasts hit bridges along the coast",
    "Lebanon judge summons 30 over Beirut port blast",
  ])assert.ok(classify(title),"dropped: "+title);
  for(const title of [
    "US lawmakers blast colleagues over Islamophobic remarks",
    "Opposition blasts government over budget",
    "Union blasts ministers for pay freeze",
  ])assert.equal(classify(title),null,"criticism treated as an incident: "+title);
});

test("industrial and transport incidents are recognised",()=>{
  for(const title of [
    "Train derails carrying hazardous chemicals",
    "Freight train derailment spills chemicals",
    "Oil spill contaminates river after pipeline rupture",
    "Chemical leak forces evacuation of town",
    "Ferry capsizes with dozens aboard",
    "Building collapse traps residents",
  ])assert.ok(classify(title),"dropped: "+title);
});

test("natural disasters are recognised",()=>{
  for(const title of [
    "Landslide buries homes after heavy rain",
    "Flooding displaces thousands in province",
    "Cyclone Yani brings destructive winds to remote islands",
    "Wildfire forces mass evacuation",
    "Avalanche kills three skiers",
    "Volcanic eruption prompts evacuation order",
  ])assert.ok(classify(title),"dropped: "+title);
});

test("killings are recognised beyond the word killed",()=>{
  for(const title of [
    "Journalist murdered in Mexico City",
    "Three bodies found in mass grave",
    "Border Patrol agent charged with murder",
    "Soldier wounded in ambush",
    "Gunmen opened fire on a market",
  ])assert.ok(classify(title),"dropped: "+title);
});

test("figurative uses are not treated as events",()=>{
  // Each of these matched a disaster or violence rule before the gates were
  // added, and each would have put a political story on a wire for incidents.
  const traps={
    "Tariff row threatens to derail trade talks":"derailed negotiations",
    "Scandal could derail peace process":"derailed process",
    "Strike threatens to derail the summit":"derailed summit",
    "Company floods market with cheap imports":"flooded market",
    "Avalanche of criticism follows ruling":"avalanche of",
    "Party wins by landslide majority":"landslide victory",
    "GPS landslide win in state polls":"landslide victory",
    "Parliament heard explosive allegations":"explosive allegations",
    "Explosive growth in demand for chips":"explosive growth",
    "Minister under siege over expenses claim":"under siege",
  };
  for(const [title,why] of Object.entries(traps))
    assert.equal(classify(title),null,why+" classified as an event: "+title);
});

test("commentary and retrospectives stay excluded",()=>{
  for(const title of [
    "EDITORIAL: Time to end mass murder in Plateau State",
    "Opinion: the war nobody wants to discuss",
    "Analysis: what the blast means for Europe's TNT supply",
    "One year after the earthquake, survivors remember",
    "In pictures: the aftermath of the blast",
  ])assert.equal(classify(title),null,"commentary treated as an incident: "+title);
});

test("the original categories still classify as they did",()=>{
  assert.equal(classify("Ransomware attack halts hospital admissions"),"Cyber");
  assert.equal(classify("Thousands join protests over housing costs"),"Civil unrest");
  assert.equal(classify("Magnitude 6.1 earthquake strikes Chile"),"Disasters");
  assert.equal(classify("Nationwide blackout leaves millions without power"),"Infrastructure");
  assert.equal(classify("Air strikes reported near the border"),"Conflict");
  assert.equal(classify("Gunman kills four at a market"),"Violence");
  assert.equal(classify("Prime minister resigns amid political crisis"),"Politics");
  assert.equal(classify("Premier League results and reaction"),null);
});

test("category regression cases from published alerts",()=>{
  const examples={
    Conflict:["Russian Shahed drones attack Kharkiv: upper floors of apartment building collapse",
      "Russian Attack on Zaporizhzhia Kills 1, Injures 8",
      "Komyshuvakha, where Russian strike killed 72, among 11 settlements under new mandatory evacuation order",
      "Israel strikes Lebanon in first attack under new Eisenkot government",
      "Israeli strike kills two including child in Gaza"],
    Violence:["Two people dead after hostage standoff and police shooting in San Francisco"],
    Cyber:["Max-Severity SAP NetWeaver Vulnerability Exploited in Attacks",
      "Supply Chain Attack on Engine Manufacturer Impacts Hundreds of Organizations"],
    "Industrial Accidents":["India coal mine blast death toll rises to 18, worst possible in two decades"],
    "Public Health":["Anthrax-infected hippo meat kills 5 people, sends 23 others to hospital in Kenya"],
    "Civil unrest":["Apartment evictions spark violent clashes in Berlin"]
  };
  for(const [topic,titles] of Object.entries(examples)){
    for(const title of titles)assert.equal(classify(title),topic,title);
  }
  assert.equal(classify("Drone strike causes factory explosion"),"Conflict");
  assert.equal(classify("Cyberattack causes power outage at chemical plant"),"Cyber");
  assert.equal(classify("Earthquake causes factory collapse"),"Disasters");
  assert.equal(classify("New attacks target customers","SecurityWeek"),"Cyber");
  assert.equal(classify("New attacks target customers","BBC World"),"Violence");
});
