import {test} from 'node:test';
import assert from 'node:assert/strict';
import {onRequest} from '../functions/api/lead-kit.js';
const sites=[['sia','www.sia.haus','standard','/project-budget#kit-template'],['varis','varis.kr','v022','/portfolio-check#kit-v022'],['bbbb','bbbb.beauty','standard','/en/#kit-template'],['park','parkjunhyuk.xyz','p1023','/#kit-p1023'],['namecode','namecode.kr','n1-3-4','/projects/#kit-n1-3-4']];
let seq=1;
function mock(options={}){
 const rows=[],letters=[]; const ip='192.0.2.'+seq++;
 const env={ONEDAY_KV:{put:async(k,v,t)=>{if(options.fail)throw Error('unavailable');if(!k.startsWith('kit:lookup:')) rows.push([k,JSON.parse(v),t.expirationTtl])}},RATE_DB:{prepare:()=>({bind:()=>({first:async()=>({hits:1}),run:async()=>({})})})},BREVO_API_KEY:'mock'};
 const post=async ([kit,host,variant],more={})=>{const body=JSON.stringify({kit,variant,consent:true,optin:false,email:'unit'+ip+'@mail.local',...more});return onRequest({env,request:new Request('https://varis.kr/api/lead-kit',{method:'POST',headers:{origin:'https://'+host,'cf-connecting-ip':ip,'content-length':String(Buffer.byteLength(body)),'content-type':'application/json'},body})})};
 globalThis.fetch=async(url,opts)=>{assert.equal(url,'https://api.brevo.com/v3/smtp/email');letters.push(JSON.parse(opts.body));return Response.json(options.reject?{}:{messageId:'mocked'},{status:options.reject?400:201})};
 return {rows,letters,post,env};
}
for(const site of sites)test(site[0]+' scoped consent, ledger and link',async()=>{const {rows,letters,post}=mock();const res=await post(site);assert.equal(res.status,200);assert.equal(rows[0][1].consent.marketing,false);assert.equal(rows[0][2],2592000);assert.equal(rows[1][1].status,'provider_accepted');const link=letters[0].textContent.match(/https:\/\/\S+/)[0];const u=new URL(link);assert.equal(u.hostname,site[1]);assert.equal(u.pathname,'/kit-open/');assert.equal(u.search,'');assert.match(u.hash,/^#[a-f0-9]{32}\./);assert.equal(u.hash.slice(34),site[3].split('#kit-')[1]);assert.ok(letters[0].htmlContent.includes(link));assert.equal(letters[0].textContent.includes('@mail.local'),false);assert.equal((await post(site)).status,429);assert.equal(letters.length,1)});
test('QA, cross-brand, honeypot, consent and invalid variants fail closed',async()=>{const {post,letters,rows}=mock();for(const more of [{email:'x@example.org'},{qa:true},{consent:false},{website:'spam'},{kit:'park'},{variant:'v322'},{variant:'v000?x=1'},{email:'malformed'}])assert.notEqual((await post(sites[1],more)).status,200);assert.equal(rows.length+letters.length,0)});
test('KV failure cannot send',async()=>{const {post,letters}=mock({fail:true});assert.equal((await post(sites[0])).status,503);assert.equal(letters.length,0)});
test('SMTP error not counted as delivery, marketing consent independent',async()=>{const {post,rows}=mock({reject:true});assert.equal((await post(sites[2],{optin:true})).status,502);assert.equal(rows[0][1].consent.marketing,true);assert.equal(rows[1][1].status,'failed')});
