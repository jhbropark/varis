import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../'+name,import.meta.url),'utf8');
const origin = 'https://varis.kr';
const slugs = ["portfolio-check","portfolio-first-shot","lighting-render-check"];
test('Home to tool to guidance',()=>{
 assert.ok(read('index.html').includes('href="/'+slugs[0]+'"'));
 for (const s of slugs.slice(1)) assert.ok(read(slugs[0]+'.html').includes('href="/'+s+'"'));
});
for(const slug of slugs)test(slug+': canonical, structured data and links',()=>{
 const html=read(slug+'.html'); const url=origin+'/'+slug;
 assert.equal(html.match(/<h1>/g)?.length,1);
 assert.ok(html.includes('rel="canonical" href="'+url+'"'));
 for (const index of ['sitemap.xml','llms.txt','llms-full.txt']) assert.ok(read(index).includes(url));
 const graph=JSON.parse(html.match(/ld\+json">(.*?)<\/script>/s)[1])['@graph'];
 assert.equal(graph[0].url,url);
 if(slug!==slugs[0]){assert.ok(html.includes('href="/'+slugs[0]+'"'));for(const q of graph[1].mainEntity){assert.ok(html.includes('<h3>'+q.name+'</h3>'));assert.ok(html.includes('<p>'+q.acceptedAnswer.text+'</p>'));}}
 assert.ok(html.includes('href="'+origin+'/#apply"'));
});
test('No contact fields, no automatic submission, measurement only with consent',()=>{
 const tool=read(slugs[0]+'.html'), js=read('field-resource.js');
 assert.doesNotMatch(tool,/type="(email|tel|password)"/);
 assert.doesNotMatch(js,/fetch\(|sendBeacon|XMLHttpRequest|generate_lead/);
 assert.ok(js.includes('if(!allowed()||!window.gtag)return'));
 assert.ok(js.includes(".has('qa')"));
});

import {runInNewContext} from 'node:vm';
test('direct visits can refuse, opt in, revoke and re-enable without duplicate page views',()=>{
 for(const slug of slugs){const html=read(slug+'.html');for(const key of ['id="measurement"','id="stats-settings"','data-choice="granted"','data-choice="denied"','field-resource.js?v=consent-'])assert.ok(html.includes(key));}
 for(const search of ['','?qa=1','?utm_source=qa_test']){
  let saved, scripts=0;
  const button=choice=>({dataset:{choice},addEventListener(k,fn){this[k]=fn},focus(){}});
  const grant=button('granted'),deny=button('denied'),settings=button();
  const panel={hidden:true,querySelector:()=>grant,querySelectorAll:()=>[grant,deny]};
  const window={addEventListener(){}};
  const document={body:{dataset:{brand:'VARIS',slug:'portfolio-check'}},head:{append(){scripts++}},querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({}),getElementById:id=>id==='measurement'?panel:settings};
  runInNewContext(read('field-resource.js'),{window,document,URLSearchParams,URL,location:new URL(origin+'/portfolio-check'+search),localStorage:{getItem:()=>saved,setItem:(_,v)=>saved=v}});
  assert.equal(scripts,0);assert.equal(panel.hidden,!!search);if(search)continue;
  deny.click();assert.equal(saved,'denied');assert.equal(scripts,0);
  settings.click();grant.click();assert.equal(saved,'granted');assert.equal(scripts,1);
  settings.click();deny.click();assert.equal(window['ga-disable-G-FFGE099JDE'],true);
  settings.click();grant.click();assert.equal(scripts,1);
  assert.equal(window.dataLayer.filter(a=>a[1]==='page_view').length,1);
 }
});
