const {colors}=require("../topics.js");
const category={type:"string",enum:Object.keys(colors)};
const guide=[
  "Choose one topic for the main event, by its cause rather than its effects. Deaths, damage and the word attack alone do not mean Violence.",
  "Conflict: military action, armed groups, interstate strikes, war-related evacuations and ceasefires. A strike collapsing a building is Conflict.",
  "Violence: civilian crime, shootings, arson, police hostage standoffs. Civil unrest: protests, riots and street clashes over evictions.",
  "Cyber: digital attacks, exploited software flaws, breaches and ransomware including software supply chains. Intelligence: spying or disclosures.",
  "Public Health: disease, outbreaks, contaminated food. Industrial Accidents: accidental blasts, leaks and mine or factory incidents.",
  "Disasters: natural hazards and transport crashes. Infrastructure: service outages. Politics: governance, elections and sanctions.",
  "Use publisher and location only as clues. Do not infer an incident from the outlet alone."
].join(" ");
module.exports={category,guide};
