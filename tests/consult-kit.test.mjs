// node --test tests/consult-kit.test.mjs. No network or real storage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { onRequest } from '../functions/api/consult-intake.js';
import { dayOf } from '../functions/_shared/kit-ledger.js';

const ref = '0123456789abcdef'.repeat(2);
const hash = value => createHash('sha256').update(value).digest('hex').slice(0,32);
const id = hash(ref);
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.lastIndexOf('(function(){',html.indexOf("var form=document.getElementById('applyForm')"));
const submitScript = html.slice(start,html.indexOf('})();',start)+5);
const crmOk = {ok:true,crm_synced:true,lead_id:'mock-crm-lead'};

async function client(options={}) {
  const calls=[], events=[], btn={textContent:'submit'}, msg={};
  const form={id:'applyForm',querySelector:()=>btn,insertBefore(){},reset(){},addEventListener(k,fn){this[k]=fn}};
  const elements={applyForm:form,formMsg:msg,'f-name':{value:'테스트'},'f-phone':{value:'010-0000-0000'},'f-email':{value:'Person@EXAMPLE.invalid'},'f-course':{value:'상담'}};
  const store=new Map([['kit.ref.v2',options.ref ?? ref],['kit.ref.at.v2',String(options.at ?? Date.now())]]);
  vm.runInNewContext(submitScript,{
    window:{varisQa:options.qa,varisTrack:(...args)=>events.push(args)},
    document:{getElementById:id=>elements[id],createElement:()=>({})},
    location:{pathname:'/',search:'?utm_content=poster'},URLSearchParams,
    sessionStorage:{getItem(k){if(options.denied)throw Error('storage denied');return store.get(k)}},
    async fetch(url,init){calls.push({url,init});return {ok:true,json:async()=>crmOk}}
  });
  form.submit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(msg.className,'fmsg ok');
  assert.equal(calls.length,1);
  const [{url,init}]=calls;
  assert.equal(url,'/api/consult-intake');assert.equal(init.method,'POST');
  assert.equal(init.mode,'same-origin');assert.equal(init.redirect,'error');assert.equal(init.referrerPolicy,'no-referrer');
  const {kit_ref,...rest}=JSON.parse(init.body);
  assert.ok(!JSON.stringify([events,rest,init.headers]).includes(ref));
  return {...rest,...(kit_ref ? {kit_ref} : {})};
}

test('consultation script only sends a fresh same-tab reference in the API body',async()=>{
  assert.equal((await client()).kit_ref,ref);
  for(const opts of [{denied:true},{qa:true},{ref:''},{ref:ref.toUpperCase()},{ref:ref+'a'},{at:''},{at:Date.now()-1800000},{at:Date.now()+60000}]) {
    assert.equal((await client(opts)).kit_ref,undefined);
  }
});

let serial=0;
async function submit({body={},crm=crmOk,kvFailure,kit='varis',expired=false}={}) {
  const created_at=new Date(Date.now()-(expired ? 31*86400000 : 0)).toISOString(), day=dayOf(created_at);
  const row={id,created_at,kit,email:'person@example.invalid',qa:false,purpose:'resource_only',consent:{delivery:true}};
  const calls=[],reads=[],writes=[];
  const env={CRM_INTAKE_KEY:'mock',ONEDAY_KV:{
    async get(key){
      reads.push(key);
      if(kvFailure==='read')throw Error('unavailable');
      if(kvFailure==='hang')return new Promise(()=>{});
      if(key==='kit:lookup:'+id)return {kit,day};
      if(key==='kit:v1:'+day+':'+kit+':'+id)return row;
      return null;
    },
    async put(key,value){
      if(kvFailure==='write')throw Error('unavailable');
      writes.push({key,value:JSON.parse(value),after:calls[0]?.url});
    }
  }};
  const request=new Request('https://varis.kr/api/consult-intake',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'203.0.113.'+(++serial)},body:JSON.stringify({...await client(),...body})});
  const previous=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{
    calls.push({url,body:JSON.parse(init.body)});
    return Response.json(url.endsWith('/api/crm/intake')?crm:{ok:true});
  };
  try {
    const response=await onRequest({request,env});
    const result=await response.json();
    assert.ok(!JSON.stringify([calls,reads,writes,result]).includes(ref));
    assert.ok(!JSON.stringify([calls.slice(1),result]).includes(id));
    return {calls,reads,writes,result,status:response.status,day};
  } finally {globalThis.fetch=previous}
}

test('verified source is CRM-only; ledger gets only the confirmed CRM lead hash',async()=>{
  const {calls,writes,result,day}=await submit();
  assert.equal(result.lead_id,crmOk.lead_id);
  assert.equal(calls.length,2);assert.match(calls[0].url,/\/api\/crm\/intake$/);
  assert.equal(calls[0].body.attribution.utm_term,'kit:'+id);
  assert.equal(calls[0].body.attribution.utm_content,'poster');
  assert.match(calls[1].url,/^https:\/\/formspree\.io\//);
  assert.equal(calls[1].body.utm_content,'poster');
  assert.equal(writes.length,1);assert.equal(writes[0].after,calls[0].url);
  assert.equal(writes[0].key,'kit:consult:'+day+':varis:'+id);
  assert.equal(writes[0].value.crm,hash('lead:'+crmOk.lead_id));
  assert.equal(writes[0].value.confirmed,true);
});

test('missing, mismatched, expired or inaccessible evidence cannot stop the consultation',async()=>{
  for(const opts of [{body:{kit_ref:null}},{body:{kit_ref:'invalid'}},{body:{kit_ref:'0'.repeat(32)}},{body:{email:''}},{body:{email:'other@example.invalid'}},{kit:'sia'},{expired:true},{kvFailure:'read'},{kvFailure:'hang'}]) {
    const t=await submit(opts);
    assert.equal(t.status,200);assert.equal(t.calls.length,2);
    assert.equal(t.calls[0].body.attribution.utm_content,'poster');assert.equal(t.writes.length,0);
  }
  const t=await submit({kvFailure:'write'});
  assert.equal(t.result.crm_synced,true);assert.equal(t.calls.length,2);assert.equal(t.writes.length,0);
});

test('a forged UTM cannot claim a verified source; QA bypasses the ledger and archive',async()=>{
  const forged=await submit({body:{kit_ref:'',attribution:{current:{content:'kit:forged'}}}});
  assert.equal(forged.calls[0].body.attribution.utm_content,'');
  for(const body of [{qa:true},{name:'[QA] 점검'}]) {
    const t=await submit({body});
    assert.equal(t.calls.length,1);assert.equal(t.reads.length,0);assert.equal(t.writes.length,0);
    assert.equal(t.calls[0].body.attribution.utm_content,'poster');
  }
});

test('rejected, unsynced, duplicate, QA or unidentified CRM receipts never mark a consultation',async()=>{
  for(const crm of [{...crmOk,ok:false},{...crmOk,crm_synced:false},{...crmOk,qa:true},{...crmOk,duplicate:true},{...crmOk,lead_id:''},{...crmOk,lead_id:' '}]) {
    const t=await submit({crm});assert.equal(t.writes.length,0);
    if(!crm.ok || !crm.crm_synced)assert.equal(t.status,503);
  }
});
