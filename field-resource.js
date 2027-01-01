(()=>{
'use strict';
const root=document.body,site=root.dataset.brand,tool=root.dataset.slug,isV=site==='VARIS',form=document.querySelector('#tool'),out=document.querySelector('#output');
const prod=location.hostname===(isV?'varis.kr':'www.sia.haus')&&location.protocol==='https:'&&!new URLSearchParams(location.search).has('qa')&&!/^(qa|test)(_|$)/i.test(new URLSearchParams(location.search).get('utm_source')||'');
function allowed(){try{if(!prod)return false;if(isV)return localStorage.getItem('varis_analytics_consent_v1')==='granted';const x=JSON.parse(localStorage.getItem('siahaus_privacy_consent_v1')||'{}');return x.value==='accepted'&&x.version==='2026-12-23'}catch{return false}}
const mid='G-FFGE099JDE',loc=location.origin+location.pathname;
function send(name){if(!allowed()||!window.gtag)return;window.gtag('event',name,{send_to:mid,site_id:isV?'varis':'siahaus',resource:tool,page_location:loc,page_referrer:document.referrer?new URL(document.referrer).origin:''})}
let loaded=false;
function startMeasurement(){
 if(loaded||!allowed())return;
 loaded=true;
 window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){window.dataLayer.push(arguments)};
 const src=document.createElement('script');src.async=true;src.src='https://www.googletagmanager.com/gtag/js?id='+mid;document.head.append(src);
 window.gtag('js',new Date());const opts={send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:loc};const qp=new URLSearchParams(location.search);for(const k of ['source','medium','campaign','content']){const v=qp.get('utm_'+k);if(v&&/^[a-zA-Z0-9_.-]{1,64}$/.test(v))opts['campaign_'+(k==='campaign'?'name':k)]=v}
 window.gtag('config',mid,opts);send('page_view');
}
const consentKey='varis_analytics_consent_v1', panel=document.getElementById('measurement'), settings=document.getElementById('stats-settings');
if(prod&&isV&&panel&&settings){
 try{
  const saved=localStorage.getItem(consentKey);
  panel.hidden=saved==='granted'||saved==='denied';
  settings.hidden=false;
  settings.addEventListener('click',()=>{panel.hidden=false;panel.querySelector('button').focus()});
  panel.querySelectorAll('[data-choice]').forEach(btn=>btn.addEventListener('click',()=>{
   const choice=btn.dataset.choice==='granted'?'granted':'denied';
   window['ga-disable-'+mid]=choice!=='granted';
   try{localStorage.setItem(consentKey,choice)}catch{panel.hidden=true;return}
   panel.hidden=true;
   if(choice==='granted')startMeasurement();
  }));
  window.addEventListener('storage',e=>{if(e.key===consentKey||e.key===null)window['ga-disable-'+mid]=!allowed()});
 }catch{panel.hidden=true}
}
startMeasurement();
document.querySelectorAll('[data-go]').forEach(a=>a.addEventListener('click',()=>send(a.dataset.go)));
if(!form)return;
const $=id=>document.getElementById(id);let plain='',started=false;
function clear(){out.hidden=true;plain='';$('error').textContent='';$('copied').textContent=''}
form.addEventListener('input',()=>{clear();if(!started){started=true;send('resource_start')}});form.addEventListener('reset',()=>{clear();started=false});
const fmt=n=>new Intl.NumberFormat('ko-KR').format(n)+'원';
form.addEventListener('submit',e=>{
 e.preventDefault();clear();const f=new FormData(form);let title,body;
 if(isV){const [a,b,c]=[0,1,2].map(i=>Number(f.get('q'+i)));
 const target=['낡은 공구 한 점을 작업대 위에 놓고, 표면이 닳은 이유를 가까이서 보여주세요.','제품의 소재가 드러나는 순간과 로고가 읽히는 순간을 나눠 6초 영상을 만드세요.','관객이 서 있는 한 지점을 정해 건물의 창과 모서리에 맞춰 빛이 이동하는 8초 루프를 만드세요.'][a];
 const stage=['첫날에는 Blender에서 기본 도형과 카메라만 배치하고 화면을 한 장 저장하세요.','기존 모델을 재사용하고 카메라 동선 하나만 추가해 저해상도로 먼저 출력하세요.','첫 3초만 소리 없이 재생해 보세요. 목표한 부분이 보이는지 확인하고 중복 컷 하나를 덜어내세요.'][b];
 const fix=['서로 다른 구도 세 장을 같은 크기로 뽑고, 주제가 가장 빨리 읽히는 한 장을 고르세요.','카메라와 노출을 고정하고 주광 방향만 바꿔 전후 두 장을 비교하세요.','After Effects에서 원본과 완성본을 이어 붙이고 직접 바꾼 부분을 한 문장으로 적으세요.'][c];
 const deliver=['대표 이미지와 와이어프레임, 재질 확대 컷을 한 페이지로 묶기','6초 영상과 초반·중반·마지막 스타일 프레임 3장 정리','관객 시점의 모의 영상과 실제 출력용 평면 영상을 나란히 배치'][a];
 title=['한 장면으로 모델링 보여주기','제품 한 가지로 짧은 광고 만들기','공간에 맞춘 루프 완성하기'][a];
 const choice=b===0?['AI 3D 제작 VOD','c-vod','기획부터 첫 장면 출력까지 순서대로 연습하기 좋습니다.']:b===2||c===1?['온라인 코칭','c-coach','지금 만든 장면을 가져가 수정 전후를 비교해 보세요.']:a===2?['전문가 과정','c-pro','공간을 기준으로 화면을 설계하는 과정입니다. 모집 일정은 상세 안내에서 확인하세요.']:['과정 찾기','finder','작업 목표와 학습 방식에 따라 맞는 과정을 좁혀 보세요.'];
 $('route').href=root.dataset.home+'/#'+choice[1];$('route').textContent=choice[0]+' 보기 ↗';
 body=['이번 주 과제  ·  '+target,'오늘 할 일  ·  '+stage,'수정할 부분  ·  '+fix,'완성 기준  ·  '+deliver,'추천 경로  ·  '+choice[0]+'\n'+choice[2]];
 }else{
 const [count,fee,days,ops,setup,etc]=Array.from({length:6},(_,j)=>Number(f.get('n'+j)));
 if((days===0)!==(ops===0)){$('error').textContent='현장 운영 일수와 일 단가를 함께 입력하거나 둘 다 0으로 두세요.';form.elements[days===0?'n2':'n3'].focus();return}
 const video=count*fee*10000,onsite=(days*ops+setup)*10000,sub=video+onsite+etc*10000,tax=f.has('vat')?Math.round(sub/10):0;
 title='입력 기준 합계 '+fmt(sub+tax);body=['영상 제작  ·  '+count+'편 × '+fmt(fee*10000)+' = '+fmt(video),'현장 운영  ·  '+days+'일 × '+fmt(ops*10000)+' = '+fmt(days*ops*10000),'설치·철수  ·  '+fmt(setup*10000),'기타  ·  '+fmt(etc*10000),'소계  ·  '+fmt(sub),f.has('vat')?'부가세 10%  ·  '+fmt(tax):'부가세 별도 가산 없음','추가 확인  ·  '+(days?'현장 테스트와 행사 운영 일수가 겹치는지 확인하세요.':'장비 대여·상영 운영은 계산에서 빠져 있습니다.')+' 수정 횟수와 음원 사용 기간도 별도로 확인하세요.','브리프에 덧붙일 내용  ·  장소 / 화면 규격 / 첫 상영일 / 납품 형식'];
 }
 $('total').textContent=title;$('lines').replaceChildren(...body.map(t=>{const p=document.createElement('p');p.textContent=t;return p}));plain=[site,title,...body].join('\n\n');out.hidden=false;out.focus();out.scrollIntoView({block:'nearest'});send('resource_complete');
});
$('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(plain);$('copied').textContent='복사했습니다. 문의할 때 필요한 부분만 붙여 넣으세요.';send('resource_copy')}catch{const r=document.createRange();r.selectNodeContents($('summary'));const s=window.getSelection();s.removeAllRanges();s.addRange(r);$('copied').textContent='선택한 결과를 복사해 주세요.'}});
})();