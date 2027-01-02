(()=>{
'use strict';
const root=document.body,site=root.dataset.brand,tool=root.dataset.slug,isV=site==='VARIS',form=document.querySelector('#tool'),out=document.querySelector('#output');
const prod=location.hostname===(isV?'varis.kr':'www.sia.haus')&&location.protocol==='https:'&&!new URLSearchParams(location.search).has('qa')&&!/^(qa|test)(_|$)/i.test(new URLSearchParams(location.search).get('utm_source')||'');
function allowed(){try{if(!prod)return false;if(isV)return localStorage.getItem('varis_analytics_consent_v1')==='granted';const x=JSON.parse(localStorage.getItem('siahaus_privacy_consent_v1')||'{}');return x.value==='accepted'&&x.version==='2026-12-23'}catch{return false}}
const mid='G-FFGE099JDE',loc=location.origin+location.pathname;
function send(name){if(!allowed()||!window.gtag)return;window.gtag('event',name,{send_to:mid,site_id:isV?'varis':'siahaus',resource:tool,page_location:loc,page_referrer:document.referrer?new URL(document.referrer).origin:''})}
const kitVariant=()=>isV&&form&&tool==='portfolio-check'&&/^#kit-v[0-2]{3}$/.test(location.hash)?location.hash.slice(5):'';
let loaded=false;
function startMeasurement(){
 if(loaded||kitVariant()||!allowed())return;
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
function clearKitHash(){if(kitVariant())history.replaceState(history.state,'',location.pathname+location.search)}
form.addEventListener('input',()=>{clearKitHash();clear();if(!started){started=true;startMeasurement();send('resource_start')}});
form.addEventListener('reset',()=>{clearKitHash();clear();started=false});
const fmt=n=>new Intl.NumberFormat('ko-KR').format(n)+'원';
function renderPlan(role,stage,blocker){
 const project=[
  {
   setup:'작업대와 공구를 회색으로 두고 손잡이와 날이 겹치지 않는 시점을 저장하세요.',
   build:'손이 닿는 손잡이는 매끈하게, 날 끝은 거칠게 설정하고 같은 배율로 두 부분을 확대하세요.',
   finish:'대표 컷을 크게 놓고 같은 각도의 와이어프레임과 재질 확대 컷을 그 아래 나란히 배치하세요.',
   example:'오래 쓴 펜치 | 금속 날의 흠집은 모서리에, 고무 손잡이의 광택은 엄지가 닿는 곳에만 남겼습니다.',
   check:'대표 이미지와 와이어프레임의 각도가 같고, 확대 컷에서 두 재질의 차이가 보이나요?'
  },
  {
   setup:'0초에는 제품 윤곽, 3초에는 재질, 5초에는 로고가 보이도록 세 장을 시간순으로 놓으세요.',
   build:'제품 회전은 5초 전에 멈추고 마지막 1초는 로고가 정면에 보이도록 고정하세요.',
   finish:'6초 영상을 내보낸 뒤 초반·중반·마지막 프레임을 한 줄로 놓고 각각 시간을 적으세요.',
   example:'알루미늄 캔 | 0~2초에 윤곽을 드러내고 2~5초에 반사광을 옮겼습니다. 마지막 1초는 이름을 읽는 시간입니다.',
   check:'소리 없이 한 번 봐도 제품이 무엇인지 알 수 있고, 마지막 1초 동안 로고 전체가 읽히나요?'
  },
  {
   setup:'건물 정면 사진에 창과 모서리를 표시하고 관객 눈높이에 카메라를 하나 고정하세요.',
   build:'0초와 8초에 같은 빛의 위치를 지정하고 4초에는 반대쪽 모서리에 닿게 하세요.',
   finish:'중복되는 끝 프레임은 빼고 8초를 출력하세요. 평면 영상과 관객 시점 영상을 같은 시각부터 나란히 재생하세요.',
   example:'두 창 사이의 빛 | 창을 가리지 않도록 벽면에만 빛을 남기고, 모서리를 돌 때 이동 속도를 늦췄습니다.',
   check:'세 번 반복해도 경계에서 빛이 튀지 않고, 관객 시점에서 창과 모서리가 어긋나지 않나요?'
  }
 ][role];
 const phase=[
  ['빈 장면에 기본 도형 세 개 이하로 배치하고 첫 화면을 960px 너비로 저장하세요.','작은 화면에서도 주제가 보이면 보조 소품은 추가하지 말고 그 구도를 확정하세요.','첫날의 기본 도형 화면과 완성본을 함께 남겼나요?'],
  ['기존 파일을 복제하고 지금 상태를 한 장 저장하세요. 바꾸지 않을 요소 두 개에 표시하세요.','기존 이미지와 새 구도를 번갈아 보고 개선된 부분이 없으면 원래 구도로 돌아가세요.','원본과 수정본을 같은 크기로 놓고 바뀐 곳을 짚을 수 있나요?'],
  ['초안을 무음으로 보고 시선이 끊기는 첫 시각을 기록하세요. 원본은 별도로 보관하세요.','문제가 있던 구간만 다시 출력하고 앞뒤 1초를 붙여 전환이 자연스러운지 보세요.','처음 기록한 구간을 정상 속도로 다시 보고 수정 효과를 확인했나요?']
 ][stage];
 const focus=[
  ['정면·사선·근접 구도를 한 장에 놓고 2초만 보세요. 주제가 가장 먼저 보이는 컷을 표시하세요.','주제를 가리는 요소 한 개를 빼고 축소해서 보세요. 예: 배경 선이 윤곽과 겹치면 카메라를 살짝 높입니다.','작게 봐도 배경보다 주제가 먼저 눈에 들어오나요?'],
  ['노출과 카메라를 고정하세요. 주광을 왼쪽, 오른쪽으로 옮겨 한 장씩 뽑고 윤곽이 또렷한 쪽을 고르세요.','가장 밝고 어두운 부분을 100%로 확대하세요. 예: 흰 반사에 무늬가 묻히면 주광 세기만 낮춰 다시 뽑습니다.','밝은 곳의 질감과 어두운 곳의 윤곽이 모두 남아 있나요?'],
  ['원본·수정 중·완성 예정 화면을 순서대로 배치하세요. 각 화면 아래에 문제, 조치, 결과를 한 줄씩 적으세요.','같은 정보를 주는 컷은 한 장만 남기세요. 예: “조명 수정” 대신 “윤곽이 묻혀 뒤쪽에 빛을 추가했다”로 씁니다.','제작 도구 이름 없이도 무엇이 문제였고 어떻게 바꿨는지 설명되나요?']
 ][blocker];
 const days=[['출발점 기록',phase[0]],['화면 설계',project.setup],['비교본 만들기',focus[0]],['핵심 표현',project.build],['수정본 확인',focus[1]+' '+phase[1]],['제출본 구성',project.finish],['최종 검수','아래 세 항목을 확인하고 본인 작업 범위와 사용한 외부 소스의 출처를 적으세요. 제출 파일을 다른 기기에서 다시 여세요.']];
 const checks=[project.check,phase[2],focus[2]];
 const node=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el};
 const list=node('ol',''),qa=node('ul',''),example=node('p',project.example);
 example.className='example';example.prepend(node('strong','작품 설명 예시'));
 const text=['7일 작업 계획'];
 days.forEach(([label,task],i)=>{
  const name=(i+1)+'일차 · '+label,li=node('li',task);
  li.prepend(node('strong',name));list.append(li);text.push(name+' : '+task);
 });
 checks.forEach(check=>qa.append(node('li',check)));
 $('plan').replaceChildren(node('h3',text[0]),list,example,node('h3','제출 전 체크리스트'),qa);
 return [...text,'작품 설명 예시 : '+project.example,'제출 전 체크리스트',...checks.map(check=>'[ ] '+check)].join('\n');
}
function render(restored=false){
 clear();const f=new FormData(form);let title,body,variant,plan;
 if(isV){
 const answers=[0,1,2].map(i=>f.get('q'+i));
 if(!answers.every(x=>/^[0-2]$/.test(x)))return;
 const [a,b,c]=answers.map(Number);variant='v'+answers.join('');plan=renderPlan(a,b,c);
 const target=['낡은 공구 한 점을 작업대 위에 놓고, 표면이 닳은 이유를 가까이서 보여주세요.','제품의 소재가 드러나는 순간과 로고가 읽히는 순간을 나눠 6초 영상을 만드세요.','관객이 서 있는 한 지점을 정해 건물의 창과 모서리에 맞춰 빛이 이동하는 8초 루프를 만드세요.'][a];
 const stage=['첫날에는 Blender에서 기본 도형과 카메라만 배치하고 화면을 한 장 저장하세요.','기존 모델이나 정지 이미지를 복제하고 수정 전 화면을 비교용으로 남겨두세요.','첫 3초만 소리 없이 재생해 보세요. 목표한 부분이 보이는지 확인하고 중복 컷 하나를 덜어내세요.'][b];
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
 $('total').textContent=title;$('lines').replaceChildren(...body.map(t=>{const p=document.createElement('p');p.textContent=t;return p}));plain=[site,title,...body].join('\n\n');
 if(plan)plain+='\n\n'+plan;
 out.hidden=false;
 if(isV){
  const target=$('varis-kit');
  window.dispatchEvent(new CustomEvent('kit:ready',{detail:{target,kit:'varis',variant,lang:'ko'}}));
 }
 out.focus({preventScroll:true});out.scrollIntoView({block:isV?'start':'nearest'});
 if(!restored)send('resource_complete');
}
form.addEventListener('submit',e=>{e.preventDefault();clearKitHash();startMeasurement();render()});
if(isV){
 $('print-plan').addEventListener('click',()=>window.print());
 function restoreKit(){
  const variant=kitVariant();if(!variant)return;
  for(let i=0;i<3;i++)form.elements['q'+i].value=variant[i+1];
  started=false;render(true);
 }
 window.addEventListener('hashchange',restoreKit);
 restoreKit();
}
$('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(plain);$('copied').textContent='복사했습니다. 문의할 때 필요한 부분만 붙여 넣으세요.';send('resource_copy')}catch{const r=document.createRange();r.selectNodeContents($('summary'));const s=window.getSelection();s.removeAllRanges();s.addRange(r);$('copied').textContent='선택한 결과를 복사해 주세요.'}});
})();