const colors = {
 Conflict:"#ff5854", "Civil unrest":"#f8ad50", Politics:"#8bb6ff", Cyber:"#c39aff",
 Infrastructure:"#59c9bf", Disasters:"#e6d06e", Violence:"#ef91ae", Intelligence:"#9cd987"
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
