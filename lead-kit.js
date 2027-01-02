(() => {
  if(window.__kitLoaded)return;
  window.__kitLoaded=true;
  const names={sia:'빈 결재용 예산표',varis:'내 7일 작업표',park:'내 AI 업무 진단표',namecode:'선택한 작품 제안서',bbbb:'MoA storyboard template'};
  const latest=new WeakMap();
  function mount({detail:d}){
    if(!d||!Object.hasOwn(names,d.kit)||!(d.target instanceof HTMLElement))return;
    const box=d.target, en=d.lang==='en', tr=(ko,eng)=>en?eng:ko;
    const key=d.kit+':'+d.variant;
    if(latest.get(box)===key && box.childElementCount)return;
    latest.set(box,key);
    const wrap=document.createElement('div');box.replaceChildren(wrap);
    const root=wrap.attachShadow({mode:'open'});
    const style=document.createElement('style');style.textContent=':host{display:block;clear:both;width:100%;margin:22px 0 14px;font:400 15px/1.6 system-ui,sans-serif;text-align:left;color:inherit;word-break:keep-all;overflow-wrap:anywhere}*{box-sizing:border-box}section{border:1px solid color-mix(in srgb,currentColor 25%,transparent);padding:clamp(14px,3vw,24px);border-radius:12px}h3{font:650 19px/1.35 system-ui;margin:0 0 8px;letter-spacing:-.035em}p{font-size:13px;margin:7px 0 14px}a{color:inherit;text-decoration:underline}label{display:flex;align-items:flex-start;gap:9px;font-size:13px;margin:12px 0;cursor:pointer}input{font:inherit}input[type=email]{width:100%;font-size:16px;border:1px solid #8b9199;background:white;color:#171b21;padding:11px;border-radius:6px}input[type=checkbox]{width:18px;height:18px;flex-shrink:0;margin:2px 0}button{font:600 15px system-ui;padding:13px 18px;border-radius:6px;background:#164ec4;color:white;border:0;cursor:pointer;max-width:100%}button:disabled{opacity:.7}output{display:block;font-size:14px;font-weight:600;margin-top:10px}output:empty{display:none}@media print{:host{display:none}}';root.append(style);
    const elem=(tag,parent,text)=>{const a=document.createElement(tag);if(text)a.textContent=text;parent.append(a);return a};
    const el=elem('section',root);
    elem('h3',el,en?'Email me the editable storyboard':names[d.kit]+' 이메일로 받기');
    elem('p',el,tr('요청한 자료를 다시 열 수 있는 링크를 한 번 보내드립니다. 이메일을 입력하지 않아도 화면의 결과를 이용할 수 있습니다.','Receive a personal link to the reusable template. You can use the preview without entering an email.'));
    const form=elem('form',el);form.method='post';form.action='https://varis.kr/api/lead-kit';
    const input=elem('input',form);input.type='email';input.required=true;input.maxLength=254;input.autocomplete='email';input.placeholder=tr('이메일 주소','Email address');input.setAttribute('aria-label',input.placeholder);
    const trap=elem('input',form);trap.hidden=true;trap.tabIndex=-1;trap.name='website';trap.autocomplete='off';
    function tick(text,required){const label=elem('label',form),cb=elem('input',label);cb.type='checkbox';cb.required=required;elem('span',label,text);return cb}
    const consent=tick(tr('[필수] 배리즈(VARIS)가 이메일·선택 결과·동의 이력을 자료 전달·반송 확인, 중복 방지 및 자료 경유 상담 출처 확인에 최대 30일간 이용하는 데 동의합니다. 거부하면 이메일 발송만 제한됩니다.','[Required] I agree to VARIS using my email, selected result and consent record for delivery and bounce checks, duplicate prevention and attributing related inquiries for up to 30 days. Declining only prevents email delivery.'),true);
    const opt=tick(tr('[선택] 이 브랜드의 새 자료와 서비스 소식을 이메일로 받겠습니다. 이메일 이용 기간은 철회 시까지, 최대 30일입니다.','[Optional] I agree to receive news and offers from this brand by email for up to 30 days or until I withdraw.'),false);
    const p=elem('p',form);const privacy=elem('a',p,tr('개인정보 처리방침','Privacy policy'));privacy.href='https://varis.kr/privacy#resource-kits';privacy.target='_blank';privacy.rel='noopener noreferrer';p.append(tr(' · 철회 및 삭제 문의: ',' · Withdraw or request deletion: '));const contact=elem('a',p,'varis@varis.kr');contact.href='mailto:varis@varis.kr';
    const send=elem('button',form,tr('자료 링크 받기','Send the link'));send.type='submit';const status=elem('output',el);status.setAttribute('role','status');
    let busy=false;
    form.addEventListener('submit',async e=>{
      e.preventDefault();if(busy||!form.reportValidity()||trap.value||latest.get(box)!==key)return;
      busy=true;send.disabled=true;status.textContent=tr('요청을 확인하고 있습니다.','Checking your request…');
      const params=new URLSearchParams(location.search);const qa=['qa','debug','test'].some(x=>['true','1'].includes(params.get(x)))||/^qa(?:_|$)/.test(params.get('utm_source')||'');
      try{
        const res=await fetch('https://varis.kr/api/lead-kit',{method:'POST',credentials:'omit',referrerPolicy:'origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({kit:d.kit,variant:d.variant,email:input.value.trim(),consent:consent.checked,optin:opt.checked,website:trap.value,qa}),signal:AbortSignal.timeout(18000)});
        const data=await res.json();
        if(res.status===200&&data.ok===true&&data.code==='provider_accepted'){
          form.reset();form.hidden=true;status.textContent=tr('메일 발송 요청이 접수됐습니다. 받은편지함과 스팸함을 확인해 주세요.','Your email has been queued. Please check your inbox and spam folder.');return;
        }
        if(res.status===202&&data.code==='test_only')status.textContent=tr('테스트 모드입니다. 저장하거나 발송하지 않았습니다.','Test only. Nothing was saved or sent.');
        else if(res.status===429)status.textContent=tr('반복 신청을 제한하고 있습니다. 받은편지함을 확인하고 10분 뒤 다시 시도해 주세요.','Please check your inbox or try again in 10 minutes.');
        else if(res.status===400)status.textContent=tr('이메일과 선택 내용을 확인해 주세요.','Check your email and selection.');
        else throw Error('unconfirmed');
      }catch{status.textContent=tr('메일 발송을 확인하지 못했습니다. 화면에서 바로 인쇄하거나 PDF로 저장할 수 있습니다.','Email delivery is unconfirmed. You can still print or save the worksheet as a PDF.');}
      finally{busy=false;send.disabled=false}
    });
  }
  window.addEventListener('kit:ready',mount);
})();
