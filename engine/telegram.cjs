// Telegram approval desk: sends a candidate photo to the operator's phone and
// collects an approve or deny tap.
//
// Transport only. It holds no editorial policy and decides nothing: the
// publisher owns the hold, the deadline and the fallback to text. If anything
// here is unavailable — no token, no network, Telegram down — the caller must
// carry on and publish text, so every function fails quietly rather than
// throwing into the dispatch path.
//
// Long polling, never a webhook: the worker asks Telegram for updates, so
// nothing on this machine is exposed to the internet.
const fs=require("node:fs");
const path=require("node:path");
const {protect}=require("./x.cjs");

// Resolved the same way as the X credentials, relative to the checkout, so the
// two stay together whatever directory the worker is launched from.
const dir=path.resolve(__dirname,"../.faultline");
const store=path.join(dir,"telegram.dpapi");
const api="https://api.telegram.org/bot";
const imageLimit=4900000;

// Decrypted per call and never cached in module state, so a revoked token
// stops working immediately rather than at the next restart.
function creds(){
  try{
    const v=JSON.parse(protect(fs.readFileSync(store,"utf8"),true));
    if(typeof v.token==="string" && Number.isSafeInteger(v.owner))return v;
  }catch{}
  return null;
}
const available=()=>!!creds();

async function call(method,body,signal=AbortSignal.timeout(20000)){
  const c=creds();
  if(!c)return null;
  try{
    const init={method:"POST",signal,redirect:"error"};
    if(body instanceof FormData)init.body=body;
    else{init.headers={"Content-Type":"application/json"};init.body=JSON.stringify(body)}
    const r=await fetch(api+c.token+"/"+method,init);
    const j=await r.json().catch(()=>null);
    // Never surface the description verbatim: Telegram echoes request content.
    if(!j?.ok)return null;
    return j.result;
  }catch{return null}
}

// Bounded download. The bytes shown on the phone are the bytes that would be
// posted, so the operator approves what they actually saw rather than a URL
// that might serve something else later.
async function fetchImage(url,signal=AbortSignal.timeout(12000)){
  try{
    const u=new URL(url);
    if(u.protocol!=="https:"||u.username||u.password)return null;
    const r=await fetch(u,{signal,redirect:"follow",headers:{"User-Agent":"FaultLineOSINT/1.0 (+https://www.faultlineosint.org/)"}});
    if(!r.ok)return null;
    const type=(r.headers.get("content-type")||"").split(";")[0].trim();
    if(!["image/jpeg","image/png"].includes(type))return null;
    if(Number(r.headers.get("content-length"))>imageLimit)return null;
    let size=0;const parts=[];
    for await(const part of r.body){
      if((size+=part.length)>imageLimit)return null;
      parts.push(part);
    }
    if(!size)return null;
    return {bytes:Buffer.concat(parts),type};
  }catch{return null}
}

const clip=(s,n)=>{const t=String(s??"").replace(/\s+/g," ").trim();return t.length>n?t.slice(0,n-1)+"…":t};
// Telegram parses no markup here: the caption is sent as plain text so a
// headline containing underscores or asterisks cannot break the message or be
// used to inject formatting.
function caption(story,note){
  return [
    clip(story.title,220),
    "",
    "Source: "+clip(story.source,40),
    story.credit?"Credit: "+clip(story.credit,40):null,
    story.kind?"Category: "+clip(story.kind,30):null,
    note||null,
  ].filter(v=>v!==null).join("\n");
}

/**
 * Offer one candidate for decision. `id` is a short token the caller maps back
 * to the story; Telegram allows only 64 bytes of callback data, far less than a
 * revision hash.
 */
async function offer(id,story,image,minutes){
  const c=creds();
  if(!c||!/^[A-Za-z0-9_-]{1,40}$/.test(id))return null;
  const markup={inline_keyboard:[[
    {text:"Approve",callback_data:"a:"+id},
    {text:"Deny",callback_data:"d:"+id},
  ]]};
  const note="Reply within "+minutes+" min. Without approval, this photo will be skipped.";
  if(image?.bytes){
    const form=new FormData();
    form.append("chat_id",String(c.owner));
    form.append("caption",caption(story,note));
    form.append("reply_markup",JSON.stringify(markup));
    form.append("photo",new Blob([image.bytes],{type:image.type}),"candidate.jpg");
    return call("sendPhoto",form);
  }
  return call("sendMessage",{chat_id:c.owner,text:caption(story,note),reply_markup:markup,
    link_preview_options:{is_disabled:true}});
}

async function say(text){
  const c=creds();
  if(!c)return null;
  return call("sendMessage",{chat_id:c.owner,text:clip(text,3500),link_preview_options:{is_disabled:true}});
}

/**
 * Collect decisions since `offset`. Returns {offset, decisions:[{id,approve}]}.
 *
 * Only taps from the stored owner chat are honoured. The bot's username is
 * public, so without this check anyone who found it could attach media to the
 * account.
 */
async function decisions(offset=0,waitSeconds=0){
  const c=creds();
  if(!c)return {offset,decisions:[]};
  const result=await call("getUpdates",
    {offset,timeout:waitSeconds,allowed_updates:["callback_query"],limit:50},
    AbortSignal.timeout((waitSeconds+20)*1000));
  if(!Array.isArray(result))return {offset,decisions:[]};
  const out=[];
  let next=offset;
  for(const u of result){
    next=Math.max(next,u.update_id+1);
    const q=u.callback_query;
    if(!q)continue;
    const from=q.from?.id,chat=q.message?.chat?.id;
    const mine=from===c.owner&&chat===c.owner;
    // Clear the client spinner either way; say nothing useful to a stranger.
    await call("answerCallbackQuery",{callback_query_id:q.id,
      text:mine?"Response received":"Not authorised"});
    if(!mine)continue;
    const m=/^([ad]):([A-Za-z0-9_-]{1,40})$/.exec(q.data||"");
    if(!m)continue;
    out.push({id:m[2],approve:m[1]==="a",messageId:q.message?.message_id});
  }
  return {offset:next,decisions:out};
}

// Replace the buttons once a decision is in, so the card cannot be tapped
// twice and reads as settled on the phone.
async function settle(messageId,text){
  const c=creds();
  if(!c||!messageId)return null;
  await call("editMessageReplyMarkup",{chat_id:c.owner,message_id:messageId,reply_markup:{inline_keyboard:[]}});
  return call("sendMessage",{chat_id:c.owner,text:clip(text,400),
    reply_parameters:{message_id:messageId,allow_sending_without_reply:true},
    link_preview_options:{is_disabled:true}});
}

module.exports={available,creds,offer,say,decisions,settle,fetchImage,caption};
