// Standalone resource intake. Never queue a consultation or the legacy fixed PDF.
import {digest,putAudit,refreshEvents} from '../_shared/kit-ledger.js';
import { limitRequests, limitSubmissions } from '../_shared/rate-limit.js';
import { isQaSubmission } from '../_shared/qa.js';
import { sendBrevoTransactional } from '../_brevo.js';
const kits = {
  sia: ['sia.haus','SIA.HAUS 결재용 예산표','https://www.sia.haus/project-budget#kit-template',/^standard$/],
  varis: ['varis.kr','VARIS 포트폴리오 7일 작업표','https://varis.kr/portfolio-check#kit-',/^v[0-2]{3}$/],
  bbbb: ['bbbb.beauty','bbbb Medical Visual | MoA storyboard','https://bbbb.beauty/en/#kit-template',/^standard$/],
  park: ['parkjunhyuk.xyz','박준혁 | AI 업무 진단표','https://parkjunhyuk.xyz/#kit-',/^p[0-3]{4}$/],
  namecode: ['namecode.kr','namecode 전시 후보작 제안서','https://namecode.kr/projects/#kit-',/^n[1-9][0-9]?(?:-[1-9][0-9]?){0,2}$/],
};
const lifetime=30*86400;
const allowed=new Set(Object.values(kits).flatMap(([host])=>['https://'+host,'https://www.'+host]));
async function fingerprint(str){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function onRequest(context){
  const {request,env}=context;
  const origin=request.headers.get('Origin');
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Robots-Tag':'noindex','Vary':'Origin','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'};
  const reply=(status,code)=>new Response(status===204?null:JSON.stringify({ok:status===200,code,...(code==='test_only'?{version:2,stored:false,sent:false}:{})}),{headers,status});
  if(!allowed.has(origin))return reply(403,'origin');
  headers['Access-Control-Allow-Origin']=origin;
  if(request.method==='OPTIONS')return reply(204);
  if(request.method!=='POST')return reply(405,'method');
  if(new URL(request.url).hostname!=='varis.kr')return reply(403,'host');
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return reply(415,'type');
  const size=Number(request.headers.get('Content-Length'));
  if(!Number.isSafeInteger(size)||size>2048||size<2)return reply(413,'size');
  const ip=request.headers.get('CF-Connecting-IP')||'unknown';
  if(!limitRequests('kit-v1',ip,18).allowed)return reply(429,'limited');
  let b;
  try{b=await request.json()}catch{return reply(400,'json')}
  if(!b||typeof b.kit!=='string'||!Object.hasOwn(kits,b.kit)||b.website||b.consent!==true||typeof b.optin!=='boolean'||typeof b.variant!=='string')return reply(400,'invalid');
  const [host,title,base,format]=kits[b.kit];
  if(new URL(origin).hostname.replace(/^www\./,'')!==host||!format.test(b.variant))return reply(400,'mismatch');
  if(b.kit==='namecode'){
    const ids=b.variant.slice(1).split('-');
    if(ids.some(x=>Number(x)>12)||new Set(ids).size!==ids.length)return reply(400,'mismatch');
  }
  const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
  if(email.length>254||!/^[-a-z0-9_+.]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(email)||email.includes('..'))return reply(400,'invalid_email');
  const kv=env.ONEDAY_KV;
  if(!kv||!env.BREVO_API_KEY?.trim()||!env.RATE_DB)return reply(503,'unavailable');
  // QA and reserved addresses are never persisted or sent to a provider.
  if(isQaSubmission({flag:b.qa,email}))return reply(202,'test_only');
  const ref=crypto.randomUUID().replaceAll('-',''),id=await digest(ref),time=new Date(),day=new Date(+time+32400000).toISOString().slice(0,10);
  const userKey=await fingerprint(email);
  const cap=await limitSubmissions(env,'kit-ip',ip,6);
  if(!cap.allowed)return reply(429,'limited');
  if(cap.scope!=='shared')return reply(503,'unavailable');
  const limit=await limitSubmissions(env,'kit-recipient',userKey,3);
  if(!limit.allowed)return reply(429,'limited');
  if(limit.scope!=='shared')return reply(503,'unavailable');
  const dedupe=await limitSubmissions(env,'kit-'+b.kit+'-'+b.variant,userKey,1);
  if(!dedupe.allowed)return reply(429,'repeat');
  if(dedupe.scope!=='shared')return reply(503,'unavailable');
  const key='kit:v1:'+day+':'+b.kit+':'+id;
  const row={id,tag:'kr-'+id,site:host,origin,kit:b.kit,variant:b.variant,purpose:'resource_only',email,created_at:time.toISOString(),consent:{delivery:true,marketing:b.optin,brand:host,version:'kit-2027-01-v2',at:time.toISOString()},qa:false};
  const ttl={expirationTtl:lifetime};
  try{
    await kv.put('kit:lookup:'+id,JSON.stringify({kit:b.kit,day}),ttl);
    await kv.put(key,JSON.stringify(row),ttl);
  }catch{return reply(503,'storage')}
  // A separate key avoids overwriting the original and KV's per-key write ceiling.
  const url=new URL(base).origin+'/kit-open/#'+ref+'.'+(b.variant==='standard'?'template':b.variant);
  const en=b.kit==='bbbb';
  const intro=en?'Open the editable worksheet and use Print to save a PDF. No confidential information is needed.':b.kit==='sia'?'금액이 들어 있지 않은 예산표입니다. 금액과 운영 일수를 입력한 뒤 인쇄 메뉴에서 PDF로 저장하세요.':'아래 링크에서 선택한 결과를 다시 열고 인쇄 메뉴에서 PDF로 저장할 수 있습니다.';
  const footer=en?'Sent by VARIS only for your request. If this was not you, please disregard this email.':'요청하신 자료를 배리즈에서 보내드립니다. 직접 신청하지 않으셨다면 이 메일을 무시해 주세요.';
  const action=en?'Open storyboard':'자료 열기';
  const delivery=await sendBrevoTransactional(env,{to:email,subject:title,textContent:[title,intro,url,footer].join('\n\n'),htmlContent:'<h2>'+title+'</h2><p>'+intro+'</p><p><a href="'+url+'">'+action+'</a></p><p>'+footer+'</p>',tags:['kit-'+b.kit,'resource-only',row.tag]});
  const accepted=delivery.ok&&!!delivery.message_id;
  const log={id,site:host,at:new Date().toISOString(),status:accepted?'provider_accepted':delivery.ok||delivery.reason==='network_error'?'unknown':'failed',message_id:delivery.message_id||null};
  const audit=await putAudit(kv,row,log);
  if(!audit)console.warn('kit_delivery_recovery_pending');
  if(context.waitUntil && (accepted || log.status==='unknown'))context.waitUntil((async()=>{
    try{
      const budget=await limitSubmissions(env,'kit-event-poll','brevo-account',2);
      if(!budget.allowed||budget.scope!=='shared')return;
      await new Promise(r=>setTimeout(r,14000));
      await refreshEvents(env,row,log,null);
    }catch{console.warn('kit_event_check_deferred')}
  })());
  if(!audit)return reply(502,'delivery_unconfirmed');
  return accepted?reply(200,'provider_accepted'):reply(502,'delivery_unconfirmed');
}
