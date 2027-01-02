// Aggregate-only admin view; POST repairs audit evidence, never sends mail.
import {brands,entryKey,dayOf,putAudit,refreshEvents} from '../_shared/kit-ledger.js';
import {limitSubmissions} from '../_shared/rate-limit.js';
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff'}});
async function authorized(request,env){
  const expected=env.KIT_REPORT_KEY||env.CONVERSION_REPORT_KEY||env.REPORT_KEY||env.ADMIN_SECRET||env.CRM_INTAKE_KEY||env.CRM_HOMEPAGE_KEY||env.CRM_WORKER_KEY;
  const supplied=request.headers.get('authorization')||'';
  if(!expected||!supplied.startsWith('Bearer ')||supplied.length>1024)return false;
  const bytes=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
  const a=await bytes(supplied.slice(7)),b=await bytes(expected);let d=0;
  for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0;
}
async function bulk(kv,keys){
  const out=new Map();
  for(let i=0;i<keys.length;i+=80){
    const records=await kv.get(keys.slice(i,i+80),'json');
    for(const [key,value] of records)if(value)out.set(key,value);
  }
  return out;
}
export async function onRequest({request,env}){
  if(!['GET','POST'].includes(request.method))return reply(405,{ok:false});
  if(!await authorized(request,env))return reply(401,{ok:false,code:'report_auth_required',version:2});
  const url=new URL(request.url),day=url.searchParams.get('day');
  const time=Date.parse(day+'T00:00:00+09:00');
  if(!/^20\d{2}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(time)||dayOf(new Date(time).toISOString())!==day||time>Date.now()||Date.now()-time>=30*86400000)return reply(400,{ok:false,code:'invalid_day'});
  const kv=env.ONEDAY_KV,repair=request.method==='POST';
  if(!kv)return reply(503,{ok:false,code:'ledger_unavailable'});
  try{
    const list=await kv.list({prefix:'kit:v1:'+day+':',limit:500});
    if(!list.list_complete)return reply(503,{ok:false,code:'partial_ledger',state:'수집 검증 대기'});
    const keys=list.keys.map(x=>x.name),entries=await bulk(kv,keys);
    const rows=keys.map(key=>entries.get(key));
    for(const [index,r] of rows.entries())if(!r||!brands.includes(r.kit)||entryKey(r,'v1')!==keys[index]||!r.email||r.purpose!=='resource_only'||r.consent?.delivery!==true||r.qa!==false)throw Error('invalid record');
    const aux=await bulk(kv,rows.flatMap(r=>['mail','rescue','events','consult'].map(k=>entryKey(r,k))));
    const data=Object.fromEntries(brands.map(brand=>[brand,{requests:0,providerAccepted:0,observedByProvider:0,delivered:0,hard:0,soft:0,pending:0,failed:0,missingAudit:0,rescue:0,conflicts:0,observedConsents:0,verifiedConsults:['sia','bbbb'].includes(brand)?null:0,verifiedChain:['sia','bbbb'].includes(brand)?null:0}]));
    const unique=new Map(brands.map(b=>[b,{consent:new Set(),delivered:new Set(),crm:new Set(),chain:new Set()}]));
    const jobs=[];
    for(const row of rows){
      const get=kind=>aux.get(entryKey(row,kind));const primary=get('mail'),backup=get('rescue'),mail=primary||backup,ev=get('events'),consult=get('consult');
      if((mail&&mail.id!==row.id)||(primary&&backup&&primary.message_id!==backup.message_id))throw Error('mismatched log');
      const d=data[row.kit],u=unique.get(row.kit);d.requests++;
      if(row.consent.marketing===true)u.consent.add(row.email);
      if(!mail)d.missingAudit++;
      if(!primary&&backup)d.rescue++;
      if(mail?.status==='provider_accepted'&&mail.message_id)d.providerAccepted++;
      if(mail?.status==='provider_observed')d.observedByProvider++;
      if(mail?.status==='failed')d.failed++;
      const delivered=ev?.delivered===true&&!!mail?.message_id,hard=ev?.hard===true&&!!mail?.message_id,soft=ev?.soft===true&&!!mail?.message_id;
      if(delivered)d.delivered++;if(hard)d.hard++;if(soft)d.soft++;
      if(delivered&&hard)d.conflicts++;
      if(!delivered&&!hard&&!soft&&mail?.status!=='failed')d.pending++;
      if(delivered&&!hard)u.delivered.add(row.email);
      if(consult?.confirmed===true&&consult.crm&&d.verifiedConsults!==null){
        u.crm.add(consult.crm);if(delivered&&!hard)u.chain.add(consult.crm);
      }
      if(!primary&&backup)jobs.push({row,mail,ev,mode:'restore',rank:-1});
      else if(mail?.status!=='failed'&&!hard)jobs.push({row,mail,ev,mode:'check',rank:Date.parse(ev?.checked)||0});
    }
    for(const brand of brands){const d=data[brand],u=unique.get(brand);
      d.observedConsents=u.consent.size;d.distinctDelivered=u.delivered.size;
      if(d.verifiedConsults!==null){d.verifiedConsults=u.crm.size;d.verifiedChain=u.chain.size}
      d.ledgerState=d.requests?'정상':'관측 기록 없음';
      d.evidenceState=!d.requests||d.pending||d.conflicts||d.rescue||d.missingAudit||d.verifiedChain===null?'수집 검증 대기':'정상';
    }
    const repairResult=[];
    if(repair){
      for(const job of jobs.sort((a,b)=>a.rank-b.rank).slice(0,2)){
        const {row,mail,ev,mode}=job;
        if(mode==='restore'){repairResult.push(await putAudit(kv,row,mail)==='mail'?'restored':'deferred');continue}
        const gate=await limitSubmissions(env,'kit-event-refresh','brevo-account',2);
        if(!gate.allowed||gate.scope!=='shared'){repairResult.push('deferred');break}
        if(repairResult.length)await new Promise(r=>setTimeout(r,1000));
        const check=await refreshEvents(env,row,mail,ev);repairResult.push(check.reason);if(!check.complete)break;
      }
    }
    return reply(200,{ok:true,day,timezone:'Asia/Seoul',basis:'application cohort; observed evidence only; not inbox placement or qualified people',snapshot:repair?'before_repair':'current',asOf:new Date().toISOString(),data,repairResult});
  }catch{return reply(503,{ok:false,code:'incomplete_read_or_repair',state:'수집 검증 대기'})}
}
