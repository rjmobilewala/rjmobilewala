'use strict';
/* RJ AI Assistant — ek hi core: phone (APK/PWA) + laptop (Chrome/Edge app window).
   Local repairing data FIRST (RJ ke apne bataye groups), phir shop knowledge,
   phir free live AI/research chain. Koi paid service nahi. */
const RJ_SITE='https://rjmobilestore.pages.dev';
const SHOP={
 name:'RJ Mobile Repairing / RJ Mobile Store', city:'Darbhanga, Bihar', since:2014,
 site:RJ_SITE, repair:RJ_SITE+'/repair/', admin:RJ_SITE+'/admin/',
 facts:[
  'RJ Mobile Repairing, Darbhanga (Bihar) — 2014 se chal rahi hai. Tagline: Since 2014, Darbhanga ka bharosa.',
  'Website: rjmobilestore.pages.dev — mobile accessories, covers, tempered glass, drone, earbuds aadi online order hote hain, poore India me delivery.',
  'Delivery: 599 rupaye se kam order par 99 rupaye delivery charge, 599 ya usse upar FREE delivery.',
  'Offer (30 January 2027 tak): Prepaid UPI payment par har product par 30% OFF. COD par ye discount nahi hai.',
  'COD: kam se kam 50% advance UPI se, baaki paisa delivery par.',
  'Repair: website ke Repair page (rjmobilestore.pages.dev/repair/) se repair request aur Job ID + mobile number se tracking hoti hai.',
  'Spin & Win game website par hai — login karke roz ek spin, coupon mil sakta hai (prepaid UPI par).',
  'Refer & Earn: dost ko refer karne par visitor ko pehle order par extra 2% off, refer karne wale ko 5% coupon (visitor ke order karne par).',
  'Prime Customer: 3 order ke baad har agle order par extra 3% OFF.',
  'Order aur support WhatsApp se hota hai — website par Customer Support button dabaiye.'
 ]};
/* RJ ke apne bataye + pehle app ke local groups (koi third-party database nahi) */
const DEFAULT_DATA=[
 {brand:'Samsung',group:'Samsung A12 Universal Folder',models:['Galaxy A12','Galaxy M23 5G','Galaxy M32 5G','Galaxy M33','Galaxy M33 5G','Galaxy A022','Galaxy A326','Galaxy M022','Galaxy M127','Galaxy M326','Galaxy M12'],type:'Universal Folder',note:'RJ ke bataye anusar Samsung A12 Universal Folder in models me support karta hai.'},
 {brand:'Samsung',group:'Samsung A15 Folder',models:['Galaxy A15','Galaxy A15 5G','Galaxy A15 4G','Galaxy F15','Galaxy F15 5G','Galaxy M15','Galaxy M15 5G'],type:'Folder',note:'RJ ke bataye anusar Samsung A15 Folder in models me support karta hai.'},
 {brand:'Vivo',group:'Vivo Y16 Universal Folder',models:['Vivo Y16','Vivo Y20g','Vivo Y01','Vivo Y02s','Vivo Y12 new','Vivo Y12g','Vivo Y15a','Vivo Y15c','Vivo Y17s','Vivo Y20','Vivo Y21','Vivo Y21a','Vivo Y21e','Vivo Y21g','Vivo Y21s','Vivo Y21t','Vivo Y22','Vivo Y22 new','Vivo Y22s','Vivo Y28 5G','Vivo Y30 5G','Vivo Y32','Vivo Y33 5G','Vivo Y33t','Vivo Y36','Vivo Y36i'],type:'Universal Folder',note:'RJ ke bataye anusar Vivo Y16 Universal Folder in models me support karta hai.'},
 {brand:'Redmi / Poco',group:'Redmi Note 11 AMOLED Group',models:['Redmi Note 11','Redmi Note 11S','Poco M4 Pro 4G'],type:'AMOLED Display',note:'Ek hi family ka combo aata hai. Connector aur frame match karke lagayein.'},
 {brand:'Redmi / Poco',group:'Redmi Note 10 AMOLED Group',models:['Redmi Note 10','Redmi Note 10S','Poco M5s'],type:'AMOLED Display',note:'Note 10 Pro/Pro Max isse alag hai.'},
 {brand:'Redmi / Poco',group:'Redmi 9A LCD Group',models:['Redmi 9A','Redmi 9C','Redmi 10A','Poco C3','Poco C31'],type:'IPS LCD',note:'Waterdrop notch family. Sensor/flex position match kijiye.'},
 {brand:'Samsung',group:'Samsung A52 AMOLED Group',models:['Galaxy A52','Galaxy A52s 5G'],type:'AMOLED Display',note:'In-display fingerprint combo. A53 se mix na karein.'},
 {brand:'Samsung',group:'Samsung A32 / M32 AMOLED Group',models:['Galaxy A32 4G','Galaxy M32','Galaxy A22 4G'],type:'AMOLED Display',note:'A32 5G ka display alag hai, 4G confirm karein.'},
 {brand:'Samsung',group:'Samsung M31 AMOLED Group',models:['Galaxy M31','Galaxy M31s','Galaxy F41'],type:'AMOLED Display',note:'Flex/connector aur frame pehle match kijiye.'},
 {brand:'Samsung',group:'Samsung A12 LCD Group',models:['Galaxy A12','Galaxy M12','Galaxy F12'],type:'IPS LCD',note:'A02/A02s/A03s se bina match kiye mix na karein.'},
 {brand:'Vivo',group:'Vivo Y20 LCD Group',models:['Vivo Y20','Vivo Y20i','Vivo Y20s','Vivo Y12s','Vivo Y11s'],type:'IPS LCD',note:'Flex ki position match karke lagayein.'},
 {brand:'Vivo',group:'Vivo Y21 LCD Group',models:['Vivo Y21','Vivo Y21s','Vivo Y33s','Vivo Y33T'],type:'IPS LCD',note:'Model suffix dhyan se dekhein.'},
 {brand:'Oppo / Realme',group:'Realme C11 / C15 LCD Group',models:['Realme C11','Realme C12','Realme C15','Narzo 20','Narzo 30A'],type:'IPS LCD',note:'C11 2021 version alag ho sakta hai.'},
 {brand:'Oppo / Realme',group:'Oppo A15 LCD Group',models:['Oppo A15','Oppo A15s','Oppo A16K'],type:'IPS LCD',note:'A16/A16s se mix na karein.'},
 {brand:'Oppo / Realme',group:'Realme 8 / Narzo 30 AMOLED Group',models:['Realme 8 4G','Realme 8 Pro','Narzo 30 4G'],type:'AMOLED Display',note:'Realme 8 5G ka LCD alag hai.'},
 {brand:'Infinix / Tecno',group:'Infinix Hot 10 / 11 Group',models:['Infinix Hot 10','Infinix Hot 11','Infinix Hot 10S'],type:'IPS LCD',note:'Hot 10 Play/Hot 11 Play se bina match kiye na lagayein.'}
];
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g,' ').trim();
const esc=x=>String(x||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function customData(){try{const x=JSON.parse(localStorage.getItem('rjCustomDataV1')||'[]');return Array.isArray(x)?x:[]}catch(e){return[]}}
function allData(){const c=(typeof localStorage!=='undefined')?customData():[];const names=new Set(c.map(d=>norm(d.group)));return c.concat(DEFAULT_DATA.filter(d=>!names.has(norm(d.group))))}
const STOP=new Set(('ka ki ke ko me mein hai hain lagega lagegi lagta kis kisme kismein wala wali konsa konsi kaun sa si aur ya bhi to kya batao bataiye please bhai display folder combo temper glass frame charging pin board cc screen touch panel part mobile phone model compatible compatibility replacement universal support').split(' '));
const HSTOP=['का','की','के','को','में','है','हैं','लगेगा','लगेगी','किस','किसमें','वाला','वाली','कौन','सा','सी','और','या','भी','तो','क्या','बताओ','बताइए','भाई','टेम्पर','डिस्प्ले','फ्रेम','चार्जिंग','पिन','फोल्डर','मोबाइल','फोन'];
function detectPart(q){const t=String(q).toLowerCase();
 if(/temper|टेम्पर|screen ?guard/.test(t))return{key:'temper',hi:'Temper Glass'};
 if(/charging|चार्जिंग|cc board|sub board/.test(t))return{key:'charging',hi:'Charging Pin / Board'};
 if(/frame|फ्रेम|housing|body|बॉडी/.test(t))return{key:'frame',hi:'Frame / Body'};
 if(/display|डिस्प्ले|folder|फोल्डर|combo|screen|touch/.test(t))return{key:'display',hi:'Display / Folder'};
 return{key:'general',hi:'Jaankari'}}
function modelTokens(q){return norm(q).split(' ').filter(w=>w&&!STOP.has(w)&&!HSTOP.includes(w))}
function localHits(tokens,q){if(!tokens.length)return[];const key=tokens.join(' '),qn=norm(q);
 const scored=allData().map(d=>{const models=d.models.map(norm),hay=norm([d.brand,d.group,...d.models].join(' '));
  if(!(hay.includes(key)||tokens.every(t=>hay.includes(t))))return null;
  let score=0;
  if(norm(d.group).includes(key))score+=100;
  if(models.includes(key))score+=60;
  if(models.some(m=>m.startsWith(key+' ')))score+=30;
  if(/universal/.test(qn)&&/universal/.test(norm(d.group)))score+=50;
  return{d,score}}).filter(Boolean).sort((a,b)=>b.score-a.score);
 if(!scored.length)return[];
 if(scored.length===1||scored[0].score>=scored[1].score+40)return[scored[0].d];
 return scored.slice(0,3).map(x=>x.d)}
function localCompatAnswer(q){const part=detectPart(q),tokens=modelTokens(q);
 if(part.key==='general'||!tokens.length)return null;
 const hits=localHits(tokens,q);if(!hits.length)return null;
 const lines=hits.map(d=>d.group+' ('+d.type+') — kul '+d.models.length+' models: '+d.models.join(', ')+'. '+d.note);
 return{part,tokens,hits,text:lines.join('\n')+'\nLagane se pehle connector, size, frame aur 4G/5G version check karke lagayein.'}}
function shopAnswer(q){const t=norm(q);
 if(!/(rj mobile|shop|dukaan|website|offer|discount|delivery|cod|order|spin|refer|prime|repair page|tracking|darbhanga.*shop|shop.*kahan|kab se)/.test(t))return null;
 if(/offer|discount/.test(t))return SHOP.facts[3]+' '+SHOP.facts[2];
 if(/delivery/.test(t))return SHOP.facts[2]+' '+SHOP.facts[1];
 if(/cod|cash/.test(t))return SHOP.facts[4];
 if(/spin/.test(t))return SHOP.facts[6];
 if(/refer/.test(t))return SHOP.facts[7];
 if(/prime/.test(t))return SHOP.facts[8];
 if(/repair|tracking|job/.test(t))return SHOP.facts[5];
 if(/website|site/.test(t))return SHOP.facts[1];
 return SHOP.facts[0]+' '+SHOP.facts[1]+' '+SHOP.facts[3]}
function calcAnswer(q){const t=String(q).toLowerCase()
  .replace(/kitna hota hai|kitna hoga|calculate karo|calculate|hisaab karo|hisab karo|बराबर|=/g,'')
  .replace(/guna|गुणा/g,'*').replace(/jod|जोड़|plus/g,'+').replace(/ghata|घटाव|minus/g,'-')
  .replace(/bhaag|भाग|divide/g,'/').replace(/x/g,'*').replace(/,/g,'').trim();
 if(!/^[\d\s\.\+\-\*\/\(\)%]+$/.test(t)||!/\d/.test(t)||!/[+\-*/]/.test(t))return null;
 try{const v=Function('"use strict";return('+t.replace(/%/g,'/100')+')')();
  if(typeof v!=='number'||!isFinite(v))return null;
  return t+' = '+(Math.round(v*10000)/10000)}catch(e){return null}}
const WAKE_RE=/(hey|hello|hii?|are|arre|oye|sun|suno)?\s*(r\s?j|आर\s?जे|आरजे)(\s*bhai|भाई)?/i;
function wakeSplit(text){const t=String(text||'').trim();const m=t.match(WAKE_RE);
 if(!m)return{woke:false,command:''};
 const after=t.slice(m.index+m[0].length).replace(/^[\s,।.!-]+/,'').trim();
 const before=t.slice(0,m.index).trim();
 /* "Hey RJ" akela ya shuru me ho tabhi wake — beech me "rj mobile" wale sawal ko wake mat samjho */
 if(before.length>12)return{woke:false,command:''};
 if(/^mobile\b/i.test(after))return{woke:true,command:t};
 return{woke:true,command:after}}
function parseCommand(raw){const q=String(raw||'').trim(),t=norm(q);
 if(!q)return{type:'empty'};
 /* Message bhejna / paisa — kabhi auto nahi, pehle confirm */
 if(/(message|msg|whatsapp).*(bhej|bhejo|karo|kar do)|bhej do|send kar/.test(t)&&!/caption/.test(t))
  return{type:'confirm-send',text:'Bhai, message bhejne se pehle aapka confirm chahiye. Main WhatsApp khol deta hoon, message aap khud check karke bhejiyega — main auto-send nahi karunga. Kholun?',url:'https://web.whatsapp.com/'};
 if(/(website|site).*(kholo|khol|open)|kholo.*(website|site)|website kholo/.test(t))return{type:'open',url:RJ_SITE,text:'RJ Mobile Store website khol raha hoon.'};
 if(/repair.*(page|kholo|open)|kholo.*repair/.test(t))return{type:'open',url:SHOP.repair,text:'Repair page khol raha hoon.'};
 if(/admin.*(kholo|open)|kholo.*admin/.test(t))return{type:'open',url:SHOP.admin,text:'Admin panel khol raha hoon. Login aap khud kijiyega.'};
 let m=q.match(/(?:youtube|यूट्यूब)(?:\s*(?:par|pe|में|me))?\s*(?:search karo|search|chalao|kholo|dikhao)?\s*(.*)/i);
 if(/youtube|यूट्यूब/.test(t)){const query=(m&&m[1]||'').replace(/kholo|open karo|chalao|search karo|search/gi,'').trim();
  return{type:'open',url:query?'https://www.youtube.com/results?search_query='+encodeURIComponent(query):'https://www.youtube.com/',text:query?('YouTube par "'+query+'" search kar raha hoon.'):'YouTube khol raha hoon.'}}
 if(/instagram|इंस्टाग्राम/.test(t)){const mm=q.match(/instagram\s*(?:par|pe)?\s*(?:search karo|search|kholo)?\s*@?([\w.]*)/i);const u=mm&&mm[1];
  return{type:'open',url:u?'https://www.instagram.com/'+u+'/':'https://www.instagram.com/',text:u?('Instagram par @'+u+' khol raha hoon.'):'Instagram khol raha hoon.'}}
 if(/whatsapp|व्हाट्सएप/.test(t))return{type:'open',url:'https://web.whatsapp.com/',text:'WhatsApp khol raha hoon.'};
 m=q.match(/(?:google|गूगल)(?:\s*(?:par|pe|में|me))?\s*(?:search karo|search|dekho|dhundo)?\s*(.+)/i);
 if(m&&m[1]&&!/kholo/.test(norm(m[1])))return{type:'open',url:'https://www.google.com/search?q='+encodeURIComponent(m[1].replace(/search karo|search/gi,'').trim()),text:'Google par "'+m[1].replace(/search karo|search/gi,'').trim()+'" search kar raha hoon.'};
 if(/time kya|samay kya|kitne baje|समय|टाइम/.test(t)){const d=new Date();
  return{type:'answer',text:'Abhi time hai '+d.toLocaleTimeString('hi-IN',{hour:'numeric',minute:'2-digit'})+', '+d.toLocaleDateString('hi-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'})+'.'}}
 if(/aaj ki date|aaj kya date|tarikh|तारीख|date kya/.test(t)){const d=new Date();
  return{type:'answer',text:'Aaj '+d.toLocaleDateString('hi-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'})+' hai.'}}
 m=q.match(/^(?:note|नोट)\s+(?:karo|likho|save karo|banao)\s*[:\-]?\s*(.+)/i)||q.match(/^(?:note|नोट)\s*[:\-]\s*(.+)/i);
 if(m&&!/note dikhao|notes|note list/.test(t))return{type:'note-save',note:m[1].trim(),text:'Note save kar diya: '+m[1].trim()};
 if(/note dikhao|notes dikhao|mere notes|note list/.test(t))return{type:'note-list'};
 if(/caption|कैप्शन|poster.*text|post.*likho/.test(t))return{type:'caption',topic:q.replace(/caption|कैप्शन|banao|likho|ke liye/gi,'').trim()||'RJ Mobile Store offer'};
 const calc=calcAnswer(q);if(calc)return{type:'answer',text:calc};
 const local=localCompatAnswer(q);if(local)return{type:'local',local,text:local.text};
 const shop=shopAnswer(q);if(shop)return{type:'answer',text:shop};
 return{type:'ai',query:q}}
if(typeof module!=='undefined'&&module.exports){module.exports={DEFAULT_DATA,SHOP,norm,detectPart,modelTokens,localHits,localCompatAnswer,shopAnswer,calcAnswer,wakeSplit,parseCommand}}

/* ============ Browser / APK UI (Node test me skip) ============ */
if(typeof document!=='undefined'){
const $=id=>document.getElementById(id);
const isAndroid=!!(window.AndroidBridge);
let muted=localStorage.getItem('rjMuted')==='1';
let wakeMode=false, awaitingCommand=false, speaking=false, recog=null, pendingConfirm=null;
function addMsg(who,text,html){const d=document.createElement('div');d.className='msg '+who;
 if(html)d.innerHTML=html;else d.textContent=text;$('chatBox').appendChild(d);
 d.scrollIntoView({behavior:'smooth',block:'end'});return d}
function setStatus(t){$('statusLine').textContent=t}
function speak(text){const clean=String(text||'').replace(/https?:\/\/\S+/g,'website link').slice(0,600);
 if(muted||!clean)return;stopSpeak();speaking=true;pauseListening();
 if(isAndroid&&AndroidBridge.speak){try{AndroidBridge.speak(clean);return}catch(e){}}
 if('speechSynthesis' in window){const u=new SpeechSynthesisUtterance(clean);u.lang='hi-IN';u.rate=1.02;
  const v=speechSynthesis.getVoices().find(v=>/^hi/i.test(v.lang));if(v)u.voice=v;
  u.onend=u.onerror=()=>{speaking=false;resumeListening()};speechSynthesis.speak(u)}
 else{speaking=false;resumeListening()}}
window.__rjTtsDone=()=>{speaking=false;resumeListening()};
function stopSpeak(){if(isAndroid&&AndroidBridge.stopSpeak)try{AndroidBridge.stopSpeak()}catch(e){}
 if('speechSynthesis' in window)speechSynthesis.cancel();speaking=false}
function openUrl(url){if(isAndroid&&AndroidBridge.openUrl){AndroidBridge.openUrl(url)}else window.open(url,'_blank')}
function copyText(t){if(isAndroid&&AndroidBridge.copyText)AndroidBridge.copyText(t);
 else if(navigator.clipboard)navigator.clipboard.writeText(t)}
/* ---- AI brain chain: Pollinations -> LLM7 -> Wikipedia/DDG -> imaandaar fail ---- */
function fetchTimeout(url,opts,ms){const c=new AbortController();const id=setTimeout(()=>c.abort(),ms);
 return fetch(url,Object.assign({},opts||{},{signal:c.signal})).finally(()=>clearTimeout(id))}
function systemPrompt(q,extra){return 'Tum RJ AI Assistant ho — RJ Mobile Repairing, Darbhanga (since 2014) ke malik RJ bhai ke personal assistant. '
 +'Seedha exact jawab pehle do, lecture nahi, junk shopping/price link nahi. Hindi/Hinglish me jawab do, zyada se zyada 150 shabd (list ho to poori list). '
 +'Universal Folder ka matlab compatible display group hai — ye kabhi mat bolo ki term standard nahi hai. '
 +'Pakki jaankari na ho to saaf bolo "pakki jaankari nahi hai", guess ko pakka mat batao. '
 +'Shop facts: '+SHOP.facts.join(' ')+' '
 +(extra?('Research notes: '+extra+' '):'')
 +'Sawal: "'+q+'"'}
async function researchNotes(q){
 if(isAndroid&&AndroidBridge.webSearch){return new Promise(res=>{const id='s'+Date.now();
   window.__rjSearchCallback=(i,j)=>{try{const a=JSON.parse(j||'[]');
     res(a.slice(0,5).map(r=>r.title+' — '+(r.snip||'')).join(' | '))}catch(e){res('')}};
   try{AndroidBridge.webSearch(q,id)}catch(e){res('')}
   setTimeout(()=>res(''),12000)})}
 try{const r=await fetchTimeout('https://api.duckduckgo.com/?q='+encodeURIComponent(q)+'&format=json&no_html=1&skip_disambig=1',{},8000);
  const j=await r.json();return j.AbstractText||j.Answer||''}catch(e){return''}}
async function aiAnswer(q){
 const notes=await researchNotes(q).catch(()=>'');
 const prompt=systemPrompt(q,notes).slice(0,3400);
 /* 1) Pollinations (free, no key; per-network daily limit hoti hai) */
 try{const r=await fetchTimeout('https://text.pollinations.ai/'+encodeURIComponent(prompt)+'?model=openai-fast&referrer=rj-ai-assistant',{},45000);
  if(r.ok){const t=(await r.text()).trim();
   if(t.length>20&&!/Payment Required|Free limit/i.test(t))return{text:t,src:'Pollinations AI'}} }catch(e){}
 /* Android bridge bhi wahi chain native se try karta hai (CORS-free) */
 if(isAndroid&&AndroidBridge.aiChat){const t=await new Promise(res=>{const id='a'+Date.now();
   window.__rjAiCallback=(i,j)=>{try{const o=JSON.parse(j||'{}');res(o.ok?o.text:'')}catch(e){res('')}};
   try{AndroidBridge.aiChat(prompt,id)}catch(e){res('')} setTimeout(()=>res(''),70000)});
  if(t)return{text:t,src:'Free AI (app)'}}
 /* 2) LLM7 free */
 for(const model of['gpt-oss:20b','mistral-Nemo-Instruct-2407']){
  try{const r=await fetchTimeout('https://api.llm7.io/v1/chat/completions',{method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({model,messages:[{role:'user',content:prompt}]})},40000);
   if(r.ok){const j=await r.json();const t=j.choices&&j.choices[0]&&j.choices[0].message.content;
    if(t&&t.trim().length>20)return{text:t.trim(),src:'LLM7 AI'}}}catch(e){}}
 /* 3) Wikipedia Hindi/English summary */
 for(const lang of['hi','en']){
  try{const title=q.replace(/[?।]/g,'').trim().split(/\s+/).slice(0,6).join(' ');
   const r=await fetchTimeout('https://'+lang+'.wikipedia.org/api/rest_v1/page/summary/'+encodeURIComponent(title),{},8000);
   if(r.ok){const j=await r.json();if(j.extract)return{text:j.extract,src:'Wikipedia ('+lang+')'}}}catch(e){}}
 if(notes)return{text:notes,src:'Web research'};
 return null}
async function handleText(raw,fromVoice){
 const q=String(raw||'').trim();if(!q)return;
 addMsg('user',q);
 if(pendingConfirm){const yes=/^(haan|ha|yes|ok|khol|kar do|हाँ|हा)/i.test(q);const url=pendingConfirm;pendingConfirm=null;
  if(yes){addMsg('ai','Theek hai bhai, khol raha hoon. Message aap check karke khud bhejiyega.');openUrl(url)}
  else addMsg('ai','Theek hai bhai, nahi khola.');return}
 const cmd=parseCommand(q);
 if(cmd.type==='open'){addMsg('ai',cmd.text);speak(cmd.text);setTimeout(()=>openUrl(cmd.url),600);return}
 if(cmd.type==='confirm-send'){pendingConfirm=cmd.url;addMsg('ai',cmd.text);speak(cmd.text);return}
 if(cmd.type==='answer'){addMsg('ai',cmd.text);speak(cmd.text);return}
 if(cmd.type==='note-save'){const notes=JSON.parse(localStorage.getItem('rjNotes')||'[]');
  notes.push({t:cmd.note,at:new Date().toISOString()});localStorage.setItem('rjNotes',JSON.stringify(notes));
  addMsg('ai',cmd.text);speak('Note save ho gaya bhai.');return}
 if(cmd.type==='note-list'){const notes=JSON.parse(localStorage.getItem('rjNotes')||'[]');
  const t=notes.length?('Aapke notes:\n'+notes.map((n,i)=>(i+1)+'. '+n.t).join('\n')):'Abhi koi note nahi hai bhai. Boliye: "Note karo ..."';
  addMsg('ai',t);speak(notes.length?('Kul '+notes.length+' notes hain.'):'Koi note nahi hai.');return}
 if(cmd.type==='local'){const h=cmd.local.hits.map(d=>'<b>'+esc(d.group)+'</b> ('+esc(d.type)+') — kul '+d.models.length+' models<div class="models">'
   +d.models.map(m=>'<span class="model">'+esc(m)+'</span>').join('')+'</div>'+esc(d.note)).join('\n')
   +'\n<img class="partimg" src="offline/parts/'+cmd.local.part.key+'.jpg" alt="">'
   +'\n⚠️ Lagane se pehle connector, size, frame aur 4G/5G version <b>check karke lagayein</b>.\n<span class="src">📱 App ke apne data se — exact jawab</span>';
  addMsg('ai','',h);speak(cmd.local.hits[0].group+', kul '+cmd.local.hits[0].models.length+' models me lagega. List screen par de di hai bhai.');return}
 const wait=addMsg('ai',cmd.type==='caption'?'✍️ Caption bana raha hoon…':'🔎 Jawab dhoondh raha hoon…');wait.classList.add('typing');
 const query=cmd.type==='caption'
  ?('RJ Mobile Repairing ke liye chhota sa copy-paste ready Hindi/Hinglish caption banao is par: '+cmd.topic
    +'. Aakhir me website rjmobilestore.pages.dev aur 3-4 hashtags. Sirf caption do, koi safai nahi.')
  :cmd.query;
 const ai=await aiAnswer(query);wait.remove();
 if(ai){const h=esc(ai.text).replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>')
   +'\n<span class="src">🤖 '+esc(ai.src)+' se</span>'
   +(cmd.type==='caption'?'\n<button class="copybtn" onclick="window.__rjCopy(this)">📋 Caption copy karo</button>':'');
  const d=addMsg('ai','',h);d.dataset.raw=ai.text;speak(ai.text)}
 else{const h='Maaf kijiye bhai, free AI service abhi jawab nahi de pa rahi (free limit ya net ki dikkat ho sakti hai). '
   +'Galat jawab dene se achha hai saaf bol dun.\n<button class="copybtn" onclick="window.__rjGoogle()">🔎 Google par ye sawal search karo</button>';
  window.__rjLastQuery=q;addMsg('ai','',h);speak('Maaf kijiye bhai, abhi jawab nahi aa raha. Google search ka button de diya hai.')}
}
window.__rjCopy=btn=>{const d=btn.closest('.msg');copyText(d.dataset.raw||d.textContent);btn.textContent='✅ Copy ho gaya'};
window.__rjGoogle=()=>openUrl('https://www.google.com/search?q='+encodeURIComponent(window.__rjLastQuery||''));
/* ---- Voice: "Hey RJ" wake + command ---- */
function onTranscript(text,isFinal){
 if(!isFinal){setStatus('🎧 Sun raha hoon: '+text);return}
 const t=text.trim();if(!t)return;
 if(awaitingCommand){awaitingCommand=false;setStatus('✅ Command mil gaya');handleText(t,true);return}
 if(wakeMode){const w=wakeSplit(t);
  if(w.woke){if(w.command){setStatus('✅ Hey RJ suna — kaam shuru');handleText(w.command,true)}
   else{awaitingCommand=true;setStatus('👂 Haan bhai, boliye…');speak('Haan bhai, boliye')}}
  else setStatus('🎧 "Hey RJ" ka intezaar kar raha hoon…');
  return}
 handleText(t,true)}
window.__rjVoice=(text,isFinal)=>onTranscript(text,!!isFinal);
window.__rjVoiceError=msg=>{setStatus('🎤 Mic: '+msg)};
function startWebRecog(){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!SR){setStatus('🎤 Is browser me voice nahi hai — Chrome use kijiye, ya likh kar poochiye.');return false}
 if(recog)return true;
 recog=new SR();recog.lang='hi-IN';recog.continuous=true;recog.interimResults=true;
 recog.onresult=e=>{for(let i=e.resultIndex;i<e.results.length;i++)
   onTranscript(e.results[i][0].transcript,e.results[i].isFinal)};
 recog.onerror=e=>{if(e.error==='not-allowed')setStatus('🎤 Mic permission dijiye — address bar ke mic icon se Allow kijiye.')};
 recog.onend=()=>{const r=recog;recog=null;
  if((wakeMode||awaitingCommand)&&!speaking)setTimeout(()=>{if(wakeMode||awaitingCommand)startWebRecog()},400)};
 try{recog.start()}catch(e){}
 return true}
function startListening(){if(isAndroid&&AndroidBridge.startListening){AndroidBridge.startListening();return true}
 return startWebRecog()}
function stopListening(){if(isAndroid&&AndroidBridge.stopListening)try{AndroidBridge.stopListening()}catch(e){}
 if(recog){const r=recog;recog=null;try{r.stop()}catch(e){}}}
function pauseListening(){stopListening()}
function resumeListening(){if(wakeMode||awaitingCommand)setTimeout(startListening,350)}
function setWake(on){wakeMode=on;awaitingCommand=false;
 $('wakeBtn').classList.toggle('on',on);
 $('wakeBtn').textContent=on?'🟢 Hey RJ sun raha hoon — band karo':'🎧 "Hey RJ" mode chalu karo';
 if(on){setStatus('🎧 "Hey RJ" boliye, phir apna kaam boliye. App khula rehna chahiye.');
  if(!startListening()){wakeMode=false;$('wakeBtn').classList.remove('on')}}
 else{stopListening();setStatus('Mic band hai. Bada mic button dabakar boliye, ya likhiye.')}}
/* ---- UI wire-up ---- */
document.addEventListener('DOMContentLoaded',()=>{
 addMsg('ai','Namaste bhai 🙏 Main RJ AI Assistant hoon — laptop aur phone dono par chalta hoon.\n'
  +'Boliye "Hey RJ, website kholo", "Vivo Y16 ka folder kis kis me lagega?", "time kya hai" — ya kuch bhi poochiye.\n'
  +'🎧 "Hey RJ" mode chalu karke haath-free bol sakte hain (app khula rehna chahiye).');
 $('askBtn').onclick=()=>{handleText($('askInput').value);$('askInput').value=''};
 $('askInput').addEventListener('keydown',e=>{if(e.key==='Enter')$('askBtn').click()});
 document.querySelectorAll('.quick button').forEach(b=>b.onclick=()=>handleText(b.textContent.trim()));
 $('micBtn').onclick=()=>{awaitingCommand=true;setStatus('👂 Boliye bhai, sun raha hoon…');startListening()};
 $('wakeBtn').onclick=()=>setWake(!wakeMode);
 $('stopBtn').onclick=()=>{stopSpeak();setStatus('Awaaz band kar di.')};
 const mb=$('muteBtn');const paintMute=()=>mb.textContent=muted?'🔇 Awaaz band hai':'🔊 Awaaz chalu hai';
 paintMute();mb.onclick=()=>{muted=!muted;localStorage.setItem('rjMuted',muted?'1':'0');if(muted)stopSpeak();paintMute()};
 /* Apni compatibility list add/edit */
 const paintCustom=()=>{const c=customData();
  $('customList').innerHTML=c.length?c.map((d,i)=>'<div class="customrow"><b>'+esc(d.group)+'</b> — '+d.models.length
   +' models <button data-del="'+i+'">Hatao</button></div>').join(''):'Abhi apni koi list nahi jodi hai.';
  $('customList').querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{
   const c2=customData();c2.splice(+b.dataset.del,1);
   localStorage.setItem('rjCustomDataV1',JSON.stringify(c2));paintCustom()})};
 paintCustom();
 $('addDataBtn').onclick=()=>{const g=$('grpName').value.trim();
  const models=$('grpModels').value.split(/[,\n]/).map(s=>s.trim()).filter(Boolean);
  if(!g||!models.length){setStatus('Group ka naam aur models dono likhiye.');return}
  const c=customData().filter(d=>norm(d.group)!==norm(g));
  c.push({brand:'RJ ki list',group:g,models:[...new Set(models)],type:$('grpType').value||'Folder',note:'RJ ki apni jodi hui list.'});
  localStorage.setItem('rjCustomDataV1',JSON.stringify(c));
  $('grpName').value='';$('grpModels').value='';paintCustom();
  addMsg('ai','✅ List save ho gayi: '+g+' — '+models.length+' models. Ab ye sawal poochne par exact yahi jawab milega.')};
 /* PWA install */
 let deferred=null;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;$('installBtn').style.display='block'});
 $('installBtn').onclick=async()=>{if(deferred){deferred.prompt();await deferred.userChoice;deferred=null;$('installBtn').style.display='none'}};
 if('serviceWorker' in navigator&&/^https?:$/.test(location.protocol))
  navigator.serviceWorker.register('sw.js').catch(()=>{});
 if(new URLSearchParams(location.search).get('listen')==='1')setWake(true);
 if(isAndroid&&AndroidBridge.autoListen&&AndroidBridge.autoListen())setWake(true);
});
}
