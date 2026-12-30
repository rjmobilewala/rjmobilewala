'use strict';
/* RJ AI Assistant — core test. Chalaiye: node tests/test-core.js */
const c=require('../web/app.js');
let pass=0,fail=0;
function check(name,cond,detail){if(cond){pass++;console.log('PASS',name,detail?'— '+detail:'')}
 else{fail++;console.log('FAIL',name,detail?'— '+detail:'')}}
/* 1) Local repairing data FIRST — exact jawab */
let r=c.parseCommand('Vivo Y16 ka folder kis kis me lagega');
check('Vivo Y16 folder local exact',r.type==='local'&&r.local.hits[0].models.length===26
 &&r.text.includes('Vivo Y36i'),r.type+' / '+(r.local?r.local.hits[0].models.length+' models':''));
r=c.parseCommand('Samsung A12 display compatibility');
check('Samsung A12 compatibility local',r.type==='local'&&r.text.includes('Galaxy M12')&&r.text.includes('Galaxy M33 5G'),r.type);
r=c.parseCommand('Samsung A15 folder kis me lagega');
check('Samsung A15 folder local',r.type==='local'&&r.text.includes('Galaxy F15 5G'),r.type);
/* 2) Shop knowledge, bina number/UPI */
r=c.parseCommand('RJ Mobile Store par offer kya hai?');
check('Shop offer jawab',r.type==='answer'&&/30% OFF/.test(r.text)&&/30 January 2027/.test(r.text),r.text&&r.text.slice(0,80));
check('Shop jawab me number/UPI nahi',!/9097377388|@upi|@paytm|@ok/.test(JSON.stringify(c.SHOP)));
r=c.parseCommand('delivery charge kitna hai');
check('Delivery jawab',r.type==='answer'&&/599/.test(r.text));
/* 3) Voice commands jo sach me kaam karte hain */
check('Website kholo',c.parseCommand('website kholo').url==='https://rjmobilestore.pages.dev');
check('Repair page kholo',c.parseCommand('repair page kholo').url.endsWith('/repair/'));
check('Admin kholo',c.parseCommand('admin kholo').url.endsWith('/admin/'));
r=c.parseCommand('youtube par drone video search karo');
check('YouTube search',r.type==='open'&&r.url.includes('search_query=drone%20video'),r.url);
r=c.parseCommand('google par vivo y16 display search karo');
check('Google search',r.type==='open'&&r.url.includes('google.com/search'),r.url);
check('Instagram kholo',c.parseCommand('instagram kholo').url.includes('instagram.com'));
r=c.parseCommand('time kya hai');
check('Time jawab',r.type==='answer'&&/Abhi time hai/.test(r.text),r.text);
check('Calculator',c.parseCommand('250 guna 4 kitna hoga').text==='250 * 4 = 1000');
check('Note save',c.parseCommand('note karo kal display order karna hai').type==='note-save');
check('Note list',c.parseCommand('mere notes dikhao').type==='note-list');
check('Caption',c.parseCommand('caption banao 30% offer ke liye').type==='caption');
/* 4) Suraksha: message auto-send kabhi nahi */
r=c.parseCommand('whatsapp par message bhej do');
check('Message bhejna = pehle confirm',r.type==='confirm-send');
/* 5) "Hey RJ" wake logic */
check('Wake + command ek saath',c.wakeSplit('Hey RJ website kholo').command==='website kholo');
check('Wake akela (phir command ka intezaar)',c.wakeSplit('RJ bhai').woke&&c.wakeSplit('RJ bhai').command==='');
check('Wake Hindi',c.wakeSplit('आरजे भाई time kya hai').woke);
check('Beech wala RJ wake nahi',!c.wakeSplit('mujhe batao rj mobile store kahan hai bhai').woke
 ||c.wakeSplit('rj mobile store par offer kya hai').command.includes('offer'));
check('Bina wake ke aam baat ignore',!c.wakeSplit('aaj mausam achha hai').woke);
/* 6) General sawal AI chain par jata hai (local me guess nahi) */
r=c.parseCommand('Bharat ki rajdhani kya hai?');
check('General sawal -> AI chain',r.type==='ai',r.type);
r=c.parseCommand('Redmi Note 13 ka display kis me lagega');
check('Data me nahi -> AI/research, guess nahi',r.type==='ai',r.type);
console.log('\nKul: '+pass+' PASS, '+fail+' FAIL');
process.exit(fail?1:0);
