const colors = {
 Conflict:"#ff5854", "Civil unrest":"#f8ad50", Politics:"#8bb6ff", Cyber:"#c39aff",
 Infrastructure:"#59c9bf", Disasters:"#e6d06e", Violence:"#ef91ae", Intelligence:"#9cd987",
 "Public Health":"#64d4ef", "Industrial Accidents":"#e69255"
};
function topicPicker(onChange,inline) {
 const trigger=document.getElementById("topic");
 const selected=new Set();
 const menu=inline||document.createElement("div");
 const clear=document.createElement("button");
 if(!inline){
 const style=document.createElement("style");
 style.textContent=`
 #topic {white-space:nowrap;display:flex;align-items:center;justify-content:space-between;gap:6px}
 #topic::after{content:"";width:5px;height:5px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin:0 3px 3px}
 #topicMenu{position:fixed;inset:auto;margin:0;background:#171c22;color:#e7edf2;border:1px solid #414953;border-radius:9px;box-shadow:0 10px 26px #0006;width:215px;padding:6px;font:13px system-ui;overflow:auto;color-scheme:dark}
 #topicMenu label,#topicMenu button{padding:8px 9px;display:flex;align-items:center;gap:10px;cursor:pointer;border:0;border-radius:5px;background:transparent;font:inherit;color:inherit;width:100%}
 #topicMenu label:hover,#topicMenu button:hover{background:#28313b}
 #topicMenu input{margin:0 0 0 auto;min-width:0;width:16px;height:16px;flex:none;accent-color:#c5d9ee}
 #topicMenu .dot{height:9px;width:9px;border-radius:50%}
 #topicMenu button{color:#c1d1df;border-bottom:1px solid #35404a;justify-content:space-between}
 `;
 document.head.append(style);

 menu.id="topicMenu";menu.popover="auto";menu.setAttribute("role","group");menu.setAttribute("aria-label","Event types");
 trigger.popoverTargetElement=menu;
 trigger.setAttribute("aria-controls",menu.id);
 document.body.append(menu);
 menu.append(clear);
 }
 for(const [name,color] of Object.entries(colors)){
   const label=document.createElement("label");
   const dot=document.createElement("span");
   dot.className="dot";dot.style.background=color;
   const input=document.createElement("input");
   input.type="checkbox";input.value=name;
   label.append(dot,name,input);menu.append(label);
   input.onchange=()=>toggle(name);
 }
 function sync(){
   if(!inline){
   trigger.textContent=!selected.size?"All topics":selected.size===1?[...selected][0]:selected.size+" topics";
   trigger.title=selected.size?[...selected].join(", "):"All topics";
   clear.textContent=selected.size?"Clear selection":"All topics ✓";
   }
   for(const box of menu.querySelectorAll("input"))box.checked=selected.has(box.value);
 }
 function toggle(name){
   if(selected.has(name))selected.delete(name);else selected.add(name);
   sync();onChange();
 }
 function reset(){selected.clear();sync()}
 clear.onclick=()=>{reset();onChange()};
 function position(){
   const rect=trigger.getBoundingClientRect();
   menu.style.left=Math.max(6,Math.min(innerWidth-222,rect.left))+"px";
   const above=innerHeight-rect.bottom<340 && rect.top>innerHeight-rect.bottom;
   menu.style.maxHeight=Math.max(90,(above?rect.top:innerHeight-rect.bottom)-16)+"px";
   menu.style.bottom=above?innerHeight-rect.top+5+"px":"auto";
   menu.style.top=above?"auto":rect.bottom+5+"px";
 }
 if(!inline){
 menu.onbeforetoggle=e=>{if(e.newState==="open")position()};
 window.addEventListener("resize",position);
 window.addEventListener("scroll",position);
 }
 sync();
 return {toggle,reset,matches:name=>!selected.size||selected.has(name),selected};
}

// Shared by the feed parser, local reclassification and cached browser reports.
// Prefer an explicit cause to a consequence such as a collapse or deaths.
function contextualTopic(title,source=""){
 const cyberDesk=["The Hacker News","BleepingComputer","SecurityWeek"].includes(source);
 if(/\b(?:cyber[ -]?(?:attack|incident|espionage|intrusion|crime)s?|ransomware|malware|phishing|DDoS|hackers?|hacked|data breach(?:es)?|zero[ -]days?|CVE-\d{4}-\d+|remote code execution|supply[ -]chain attacks?|software vulnerabilities|(?:vulnerabilit(?:y|ies)|flaws?) .{0,40}exploit\w*|exploit\w* .{0,55}(?:vulnerabilit(?:y|ies)|flaws?))\b/i.test(title)||
   (cyberDesk&&/\b(?:attacks?|intrusions?|exploits?|breaches|backdoors?|botnets?)\b/i.test(title)))return "Cyber";
 if(/\b(?:air[ -]?strikes?|drone(?:s)? (?:attack|strike|hit|target|bomb)s?|missile (?:attack|strike)s?|artillery fire|shelling|bombardment|(?:russian|ukrainian|israeli|iranian|military) (?:drone |air )?(?:attack|strike|raid)s?|(?:israel|russia|ukraine|iran) (?:strikes|bombs|shells|attacks)|(?:strike|strikes) .{0,55}\b(?:Gaza|Kharkiv|Kyiv|Zaporizhzhia)|security forces .{0,40}(?:militants|terrorists|insurgents)|peacekeepers? .{0,55}buffer zone)\b/i.test(title))return "Conflict";
 if(/\b(?:anthrax|cholera|ebola|measles|dengue|mpox|bird flu|avian flu|food poisoning|disease outbreak|public health emergency|pandemic|infectious disease|contaminated (?:food|meat|water))\b/i.test(title)&&
   !/\b(?:attack|deliberate|bioterrorism|hoax|threats?)\b/i.test(title))return "Public Health";
 if(/\b(?:mine|factory|refinery|industrial|plant|miners?|gas leak|chemical leak|pipeline)\b/i.test(title)&&
   /\b(?:blasts?|explosions?|collaps\w*|accident|leaks?|trapped|fires?|rupture|spills?)\b/i.test(title)&&
   !/\b(?:land ?mine|bombing|attack|sabotage|arson|earthquake|missile|grenade|naval mine)\b/i.test(title)&&
   !/\b(?:anti.personnel|anti.tank|roadside|floating|unexploded) mine\b/i.test(title))return "Industrial Accidents";
 if(/\b(?:evictions?|demonstrators?|protesters?|rioters?)\b/i.test(title)&&/\b(?:clashes|riots?|unrest|protests?|protesters?)\b/i.test(title))return "Civil unrest";
 if(/\b(?:hostage (?:situation|standoff|crisis)|police shooting)\b/i.test(title)&&!/\b(?:war|ceasefire|troops|militants?)\b/i.test(title))return "Violence";
 return null;
}
if(typeof module!=="undefined")module.exports={colors,contextualTopic};
