// kit-evidence-v2. A link reference grants no data access.
import {readKitEvents} from './kit-events.js';
export const brands=['sia','varis','bbbb','park','namecode'];
export const hex32=/^[a-f0-9]{32}$/;
export const dayOf=t=>new Date(Date.parse(t)+32400000).toISOString().slice(0,10);
export const entryKey=(row,kind)=>'kit:'+kind+':'+dayOf(row.created_at)+':'+row.kit+':'+row.id;
export async function digest(value){
  const data=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(data),v=>v.toString(16).padStart(2,'0')).join('').slice(0,32);
}
export function lifetime(row){
  const expiration=Math.floor(Date.parse(row.created_at)/1000)+30*86400;
  if(!Number.isSafeInteger(expiration)||expiration*1000<Date.now()+61000)throw Error('expired');
  return {expiration};
}
export async function putAudit(kv,row,log){
  // Never resend a letter to repair its audit trail.
  for(const kind of ['mail','mail','rescue']){
    try{await kv.put(entryKey(row,kind),JSON.stringify(log),lifetime(row));return kind}
    catch{if(kind==='mail')await new Promise(r=>setTimeout(r,80))}
  }
  return null;
}
export async function resolveKitRef(env,kit,ref,email){
  if(!brands.includes(kit)||typeof ref!=='string'||!hex32.test(ref)||!email)return null;
  try{
    const id=await digest(ref),kv=env.ONEDAY_KV;
    const pointer=await kv.get('kit:lookup:'+id,'json');
    if(!pointer||pointer.kit!==kit||!/^20\d{2}-\d{2}-\d{2}$/.test(pointer.day))return null;
    const row=await kv.get('kit:v1:'+pointer.day+':'+kit+':'+id,'json');
    if(!row||row.id!==id||row.kit!==kit||row.qa!==false||row.purpose!=='resource_only'||row.consent?.delivery!==true||row.email!==String(email).trim().toLowerCase())return null;
    lifetime(row);return {id,kit,created_at:row.created_at};
  }catch{return null}
}
export async function markKitConsult(env,source,leadId){
  if(!source||!hex32.test(source.id)||!brands.includes(source.kit)||!leadId)return false;
  try{
    const receipt={crm:await digest('lead:'+String(leadId)),at:new Date().toISOString(),confirmed:true};
    await env.ONEDAY_KV.put(entryKey(source,'consult'),JSON.stringify(receipt),lifetime(source));return true;
  }catch{console.warn('kit_crm_reconciliation_pending');return false}
}
export async function refreshEvents(env,row,log,old){
  const kv=env.ONEDAY_KV;
  if(!row.tag&&!log?.message_id)return {reason:'legacy_unlinked',complete:false};
  const result=await readKitEvents(env,{messageId:log?.message_id||null,tag:row.tag,day:dayOf(row.created_at)});
  if(!result.complete)return {reason:result.reason,complete:false};
  const now=new Date().toISOString();
  if(!log?.message_id&&result.messageId){
    const recovered=await putAudit(kv,row,{id:row.id,site:row.site,status:'provider_observed',at:now,message_id:result.messageId,recovered:true});
    if(!recovered)return {reason:'recovery_pending',complete:false};
  }
  const state={checked:now,delivered:result.delivered||old?.delivered===true,hard:result.hard||old?.hard===true,soft:result.soft||old?.soft===true};
  await kv.put(entryKey(row,'events'),JSON.stringify(state),lifetime(row));
  return {complete:true,reason:result.reason};
}
