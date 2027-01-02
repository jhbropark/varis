import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequest as apply} from '../functions/api/lead-kit.js';
import {onRequest as intake} from '../functions/api/external-intake.js';
import {onRequest as report} from '../functions/api/kit-report.js';
import {dayOf,resolveKitRef,digest,refreshEvents,entryKey} from '../functions/_shared/kit-ledger.js';
let seq=0;
const day=dayOf(new Date().toISOString());
function mock(fail=''){
 const rows=new Map(),letters=[],crm=[],events=[];
 const env={KIT_REPORT_KEY:'local-test',CRM_INTAKE_KEY:'local-crm',BREVO_API_KEY:'fake',RATE_DB:{prepare:()=>({bind:()=>({first:async()=>({hits:1}),run:async()=>({})})})},ONEDAY_KV:{
  put:async(k,v)=>{if(fail==='mail'&&k.startsWith('kit:mail:')||fail==='both'&&/^kit:(mail|rescue):/.test(k))throw Error('mock');rows.set(k,JSON.parse(v))},
  get:async k=>Array.isArray(k)?new Map(k.map(s=>[s,rows.get(s)])):rows.get(k),
  list:async({prefix})=>({keys:Array.from(rows.keys()).filter(name=>name.startsWith(prefix)).map(name=>({name})),list_complete:fail!=='partial'})}};
 globalThis.fetch=async(u,opts)=>{
   if(u==='https://api.brevo.com/v3/smtp/email'){letters.push(JSON.parse(opts.body));return Response.json({messageId:'m'+letters.length},{status:201})}
   if(u.startsWith('https://api.brevo.com/v3/smtp/statistics/events?'))return Response.json({events});
   assert.equal(u,'https://sign.varis.kr/api/crm/intake');crm.push(JSON.parse(opts.body));return Response.json({ok:true,crm_synced:fail!=='crm',lead_id:'demo',duplicate:fail==='duplicate'});
 };
 const submit=async(fn,data)=>{const body=JSON.stringify(data);return fn({env,request:new Request('https://varis.kr/api/'+(fn===apply?'lead-kit':'external-intake'),{method:'POST',headers:{origin:'https://namecode.kr','content-type':'application/json','content-length':String(Buffer.byteLength(body)),'cf-connecting-ip':'192.0.2.'+(++seq)},body})})};
 const start=async()=>{const email='sim'+seq+'@mail.local';const res=await submit(apply,{kit:'namecode',variant:'n1-3',email,consent:true,optin:false});const url=new URL(letters.at(-1).textContent.match(/https:\/\/\S+/)[0]);return {email,ref:url.hash.slice(1,33),status:res.status}};
 const read=async(method='GET',key='local-test')=>report({env,request:new Request('https://varis.kr/api/kit-report?day='+day,{method,headers:{authorization:'Bearer '+key}})});
 const consult=({email,ref,ad})=>submit(intake,{utm_content:ad,site_id:'namecode.kr',email,name:'sim',message:'test',consent:true,kit_ref:ref});
 return {env,rows,start,read,consult,letters,crm,events};
}
test('same selection, unique links; recipient/brand mismatch blocked; exact CRM + delivery only',async()=>{
 const {env,start,read,crm,consult,events,rows}=mock();const a=await start(),b=await start();assert.equal(a.status,200);assert.notEqual(a.ref,b.ref);
 assert.equal(await resolveKitRef(env,'varis',a.ref,a.email),null);assert.equal(await resolveKitRef(env,'namecode',a.ref,b.email),null);
 assert.equal((await consult(a)).status,200);assert.equal(crm[0].attribution.utm_content,'kit:'+await digest(a.ref));assert.ok(!JSON.stringify(crm).includes(a.ref));
 const before=await(await read()).json();assert.equal(before.data.namecode.verifiedConsults,1);assert.equal(before.data.namecode.verifiedChain,0);
 events.push({messageId:'m1',date:new Date().toISOString(),email:a.email,event:'delivered'},{messageId:'m2',date:new Date().toISOString(),email:b.email,event:'hardBounces'});
 for(const [k,r] of rows)if(k.startsWith('kit:v1:'))await refreshEvents(env,r,rows.get(entryKey(r,'mail')),null);
 const out=await(await read()).json(),d=out.data.namecode;assert.equal(d.verifiedChain,1);assert.equal(d.delivered,1);assert.equal(d.hard,1);assert.equal(d.pending,0);assert.equal(d.distinctDelivered,1);
 for(const s of [a.email,a.ref,await digest(a.ref),'demo','local-test'])assert.ok(!JSON.stringify(out).includes(s));
});
test('originating mail audit outage uses independent rescue, no resend',async()=>{const {start,letters,read}=mock('mail');assert.equal((await start()).status,200);assert.equal((await(await read()).json()).data.namecode.rescue,1);assert.equal(letters.length,1)});
test('dual outage fails closed; admin repairs from exact provider tag without resend',async()=>{const {start,env,rows,letters,events,read}=mock('both');const a=await start();assert.equal(a.status,502);env.ONEDAY_KV.put=async(k,v)=>rows.set(k,JSON.parse(v));events.push({messageId:'m1',date:new Date().toISOString(),email:a.email,event:'delivered',tag:letters[0].tags.at(-1)});assert.equal((await read('POST')).status,200);const d=(await(await read()).json()).data.namecode;assert.equal(d.delivered,1);assert.equal(d.missingAudit,0);assert.equal(letters.length,1)});
for(const reason of ['crm','duplicate'])test('do not count '+reason,async()=>{const {start,read,consult}=mock(reason);await consult(await start());assert.equal((await(await read()).json()).data.namecode.verifiedConsults,0)});
test('admin denied by default; partial queries and missing receipts not converted to zero',async()=>{const {read}=mock('partial');assert.equal((await read('GET','bad')).status,401);assert.equal((await read('POST','bad')).status,401);assert.equal((await read()).status,503)});

test('keep existing creative context alongside the kit marker',async()=>{const {start,consult,crm}=mock();const a=await start();const ad='x'.repeat(80);await consult({...a,ad});assert.equal(crm[0].attribution.utm_content,ad);assert.equal(crm[0].attribution.utm_term,'kit:'+await digest(a.ref))});
