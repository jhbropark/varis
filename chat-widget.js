/* VARIS 상담 채팅 위젯 (varis.kr 방문자용 MVP)
 *
 * 설계 메모
 * - 위젯 전용 파일이다. 레거시 script.js 는 index.html 에서 로드하지 않으므로 여기서 건드리지 않는다.
 * - <form> 태그를 쓰지 않는다. 기존 GA4 자동 추적(form_start, lead_submit_attempt)이 submit 에 반응하지 않도록
 *   div/button/input 만 사용하고, 추적은 아래 gtag 이벤트로 명시적으로 남긴다.
 * - 자동으로 열리지 않는다. 팝업 강요 없이 우하단 버튼으로만 연다.
 * - 실시간 상담원 답변 채널은 아직 없다. 상담 신청만 /api/chat/lead 로 보낸다.
 *   서버 저장소가 미설정(503)이면 접수된 척하지 않고 이메일 대체 경로를 안내한다.
 * - 모든 사용자 입력·서버 응답은 textContent 로만 그린다.
 */
(function () {
  'use strict';
  if (window.__varisChatLoaded) return;
  window.__varisChatLoaded = true;

  var CONFIG = {
    leadEndpoint: '/api/chat/lead',
    answerEndpoint: '/api/chat/answer',
    sessionEndpoint: '/api/chat/session',
    conversionEndpoint: '/api/conversion-event',
    privacyUrl: '/privacy/',
    supportEmail: 'varis@varis.kr',
    // 상담 운영시간은 아직 확정되지 않았다. 확정되면 문자열로 적는다. null 이면 '안내 준비 중'으로 답한다.
    operatingHours: null
  };
  var SESSION_KEY = 'varis_src'; // script.js 의 first-touch 구조(source/medium/campaign/landing/referrer)와 동일 키·스키마
  // 과정 선택지는 data/courses.js 를 단일 소스로 읽는다. 카탈로그 가격·과정명이
  // 바뀌어도 채팅 선택지와 추천 카드가 같은 데이터를 사용하도록 한다.
  // 서버는 과정명으로 과정을 식별한다(functions/api/chat/lead.js). key 와 label 을 다르게 두면 접수가 거절된다.
  var UNDECIDED = '아직 모르겠어요';
  var COURSE_CHOICES_FALLBACK = [
    UNDECIDED,
    'AI 3D 제작 VOD 5개 과정 — 42차시 (₩69,000)',
    'VARIS AI — AI 영상 도구 29개',
    '전문가 과정 — 6개월 이머시브 AI Graphics · 테크',
    'Elite Small Group — 6개월 소수정예 그룹',
    'Premium 1:1 — 6개월 밀착 멘토링',
    '온라인 코칭 — 단회 · 4회 · 월간',
    '아직 고민 중 — 상담 후 결정'
  ].map(function (label) { return { key: label, label: label }; });
  function catalogChoices() {
    var select = document.getElementById('f-course');
    var choices = [{ key: UNDECIDED, label: UNDECIDED }];
    if (select) Array.prototype.forEach.call(select.options, function (option) {
      var label = (option.textContent || '').trim();
      if (label && option.value !== '' && label !== '선택해 주세요') choices.push({ key: label, label: label });
    });
    return choices.length > 1 ? choices : COURSE_CHOICES_FALLBACK.slice();
  }
  function courseUrl(label) {
    if (/VOD/.test(label)) return '#c-vod';
    if (/VARIS AI/.test(label)) return 'https://ai.varis.kr/';
    if (/전문가 과정/.test(label)) return '#c-pro';
    if (/Elite/.test(label)) return '#c-elite';
    if (/Premium/.test(label)) return '#c-prem';
    if (/온라인 코칭/.test(label)) return '#c-coach';
    return '#apply';
  }
  function labelsMatching(re) {
    return catalogChoices().slice(1).filter(function (c) { return re.test(c.label); }).map(function (c) { return c.label; });
  }
  var RECOMMEND = {
    beginner: { title: '처음 시작하고 싶어요', keys: labelsMatching(/VOD|아직 고민/) },
    practice: { title: '실무 제작 역량을 키우고 싶어요', keys: labelsMatching(/VARIS AI|전문가 과정|Elite|온라인 코칭/) },
    mentoring: { title: '1:1 멘토링을 원해요', keys: labelsMatching(/Premium|Elite|온라인 코칭/) }
  };
  var MAIN_CHIPS = [
    { id: 'course', label: '내 과정 진단' },
    { id: 'fee', label: '수강료/지원금' },
    { id: 'lead', label: '상담 신청' },
    { id: 'hours', label: '운영시간' }
  ];
  var DIAGNOSTIC_QUESTIONS = [
    { key: 'goal', prompt: '지금 가장 가까운 목표는 무엇인가요?', options: [
      { value: 'beginner', label: 'AI 3D를 처음 시작하고 싶어요' },
      { value: 'ai_video', label: 'AI 영상 한 편을 완성하고 싶어요' },
      { value: 'portfolio', label: '포트폴리오와 이직을 준비하고 싶어요' },
      { value: 'improve', label: '이미 만든 작업을 개선하고 싶어요' }
    ] },
    { key: 'experience', prompt: '현재 제작 경험은 어느 정도인가요?', options: [
      { value: 'new', label: '3D와 영상 모두 처음이에요' },
      { value: 'design', label: '디자인·편집 경험은 있어요' },
      { value: 'motion3d', label: '3D·모션 작업을 해본 적 있어요' },
      { value: 'active', label: '지금 작업 중인 프로젝트가 있어요' }
    ] },
    { key: 'time', prompt: '일주일에 어느 정도 시간을 쓸 수 있나요?', options: [
      { value: 'light', label: '2~4시간 정도' },
      { value: 'steady', label: '5~10시간 정도' },
      { value: 'focus', label: '주 5일 이상 집중할 수 있어요' }
    ] }
  ];
  var DIAGNOSTIC_LABELS = {
    goal: { beginner: 'AI 3D 입문', ai_video: 'AI 영상 완성', portfolio: '포트폴리오·이직', improve: '기존 작업 개선' },
    experience: { new: '완전 초보', design: '디자인·편집 경험', motion3d: '3D·모션 경험', active: '프로젝트 진행 중' },
    time: { light: '주 2~4시간', steady: '주 5~10시간', focus: '주 5일 이상' }
  };
  var SENSITIVE_RE = /비밀번호|패스워드|password|주민등록|주민번호|카드\s?번호|계좌\s?번호|\bcvc\b/i;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var REQUEST_TIMEOUT_MS = 12000;
  function fetchWithTimeout(url, options, timeout) {
    if (!window.AbortController) return fetch(url, options);
    var controller = new AbortController();
    var timer = window.setTimeout(function () { controller.abort(); }, timeout || REQUEST_TIMEOUT_MS);
    var request = Object.assign({}, options || {}, { signal: controller.signal });
    return fetch(url, request).then(function (res) { window.clearTimeout(timer); return res; }, function (err) { window.clearTimeout(timer); throw err; });
  }

  var $ = function (id) { return document.getElementById(id); };
  var root = $('vchat');
  if (!root) return;
  var launch = $('vchatLaunch');
  var panel = $('vchatPanel');
  var title = $('vchatTitle');
  var closeBtn = $('vchatClose');
  var log = $('vchatLog');
  var quick = $('vchatQuick');
  var input = $('vchatInput');
  var sendBtn = $('vchatSend');

  var CHAT_VERSION = '2026-12-chat-v2';
  var FLOW = {
    CLOSED: 'closed', OPEN: 'open', IDLE: 'idle', ANSWER_PENDING: 'answer_pending', ANSWER_READY: 'answer_ready', ANSWER_ERROR: 'answer_error',
    DIAGNOSTIC_START: 'diagnostic_start', DIAGNOSTIC_QUESTION: 'diagnostic_question', DIAGNOSTIC_COMPLETE: 'diagnostic_complete',
    LEAD_NAME: 'lead_name', LEAD_CONTACT: 'lead_contact', LEAD_COURSE: 'lead_course', LEAD_MESSAGE: 'lead_message', LEAD_CONSENT: 'lead_consent',
    SUBMIT_ATTEMPT: 'submit_attempt', SUBMITTED: 'submitted', SUBMIT_UNAVAILABLE: 'submit_unavailable', SUBMIT_ERROR: 'submit_error', CANCELLED: 'cancelled'
  };
  var TRACK_EVENTS = {
    chat_open: true, chat_close: true, chat_state_change: true, chat_quick_reply: true, chat_message_send: true, chat_answer_result: true,
    chat_course_recommend: true, chat_course_click: true, chat_diagnostic_start: true, chat_diagnostic_step: true, chat_diagnostic_complete: true,
    chat_recommendation_shown: true, chat_handoff_start: true, chat_lead_start: true, chat_lead_step: true, chat_lead_cancel: true,
    chat_lead_consent_view: true, chat_lead_submit_attempt: true, chat_lead_submit: true, chat_lead_result: true, chat_authoritative_event: true, generate_lead: true
  };
  var state = { step: null, flowState: FLOW.CLOSED, lead: {}, diagnostic: {}, diagnosticQuestion: 0, busy: false, greeted: false, consentChecked: false, persistReady: false, sessionId: (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : '00000000-0000-4000-8000-' + Date.now().toString(16).slice(-12).padStart(12, '0'), transcript: [], lastServerIds: {}, polling: false, pollTimer: null, pollRun: 0, pollActiveAt: 0 };
  var QA = /(?:^|[?&])qa=(?:1|true)(?:&|$)/.test(location.search);

  // ---------- gtag (동의가 있고 QA 모드가 아닐 때만, PII 없이 표준 퍼널 상태를 보낸다) ----------
  function cleanTrackParams(params) {
    var result = { chat_version: CHAT_VERSION, funnel_stage: state.flowState };
    Object.keys(params || {}).forEach(function (key) {
      if (/^(name|contact|email|phone|message|address|resident|card|account|password)(?:$|_text|_value)$/i.test(key)) return;
      var value = params[key];
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') result[key] = value;
    });
    return result;
  }
  function track(name, params) {
    if (!TRACK_EVENTS[name] || QA || !window.varisAnalyticsAllowed) return;
    try {
      if (typeof window.gtag === 'function') window.gtag('event', name, cleanTrackParams(params));
    } catch (_) { /* 추적 실패가 채팅을 막으면 안 된다 */ }
  }
  function setFlowState(next, meta) {
    var previous = state.flowState;
    state.flowState = Object.keys(FLOW).some(function (key) { return FLOW[key] === next; }) ? next : FLOW.IDLE;
    panel.setAttribute('data-chat-state', state.flowState);
    if (previous !== state.flowState) track('chat_state_change', Object.assign({ previous_state: previous, next_state: state.flowState }, meta || {}));
  }
  function recordConversionEvent(eventName, receipt) {
    var recordId = receipt && (receipt.id || receipt.lead_id);
    var authoritative = !!(receipt && receipt.crm_synced === true && recordId);
    var eventId = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : 'chat-event-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    var payload = {
      schema_version: '2026-12-conversion-evidence-v1',
      event_id: eventId,
      journey_id: state.sessionId,
      event_name: eventName,
      occurred_at: new Date().toISOString(),
      source: 'varis_chat',
      evidence: { source: 'crm', record_id: recordId || 'unavailable', authoritative: authoritative, verified_at: new Date().toISOString() },
      metadata: { chat_version: CHAT_VERSION, record_status: receipt && receipt.record_status || 'unknown' }
    };
    return fetchWithTimeout(CONFIG.conversionEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) }, 8000)
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (body) { if (!res.ok || !body.ok || body.authoritative !== true) throw new Error(body.code || 'conversion_event_not_authoritative'); return body; }); })
      .then(function (body) { track('chat_authoritative_event', { status: 'accepted', stage: body.stage || 'consultation_consent' }); return body; })
      .catch(function (err) { track('chat_authoritative_event', { status: 'not_recorded', reason: err && err.message ? err.message : 'unknown' }); return { accepted: false }; });
  }

  // ---------- attribution: 기존 varis_src first-touch 구조와 연결 ----------
  function detectSource(ref) {
    if (/instagram|l\.instagram/i.test(ref)) return 'instagram';
    if (/youtube|youtu\.be/i.test(ref)) return 'youtube';
    if (/facebook|fb\./i.test(ref)) return 'facebook';
    if (/linkareer/i.test(ref)) return 'linkareer';
    if (/all-con|allcon/i.test(ref)) return 'allcon';
    if (/naver/i.test(ref)) return 'naver';
    if (/google/i.test(ref)) return 'google';
    if (/t\.co|twitter|x\.com/i.test(ref)) return 'twitter';
    if (/kakao/i.test(ref)) return 'kakao';
    if (ref) return 'referral';
    return 'direct';
  }

  function currentTouch() {
    var p = new URLSearchParams(location.search);
    var ref = document.referrer || '';
    return {
      source: p.get('utm_source') || detectSource(ref),
      medium: p.get('utm_medium') || '',
      campaign: p.get('utm_campaign') || '',
      content: p.get('utm_content') || '',
      term: p.get('utm_term') || '',
      landing: location.pathname + location.search,
      referrer: ref
    };
  }

  // 세션의 첫 유입을 한 번만 저장한다(script.js 와 같은 규칙). 저장소를 못 쓰면 현재 값으로 대체한다.
  function captureFirstTouch() {
    try {
      var first = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      if (!first) {
        first = currentTouch();
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(first));
      }
      return first;
    } catch (_) {
      return currentTouch();
    }
  }

  function attributionPayload() {
    return {
      page_url: location.href,
      referrer: document.referrer || '',
      current: currentTouch(),
      first_touch: captureFirstTouch()
    };
  }

  // ---------- 렌더링 헬퍼 ----------
  function scrollLog() { log.scrollTop = log.scrollHeight; }
  function recordMessage(role, text) {
    if (!text) return;
    state.transcript.push({ role: role, content: String(text).slice(0, 4000), client_message_id: role + ':' + Date.now() + ':' + Math.random().toString(36).slice(2, 7) });
    if (state.transcript.length > 100) state.transcript.shift();
  }

  // parts: 문자열 또는 {href, label, external} 링크 객체
  function bot(parts) {
    var d = document.createElement('div');
    d.className = 'vchat-msg vchat-msg--bot';
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) {
      if (typeof p === 'string') {
        d.appendChild(document.createTextNode(p));
      } else {
        var a = document.createElement('a');
        a.href = p.href;
        a.textContent = p.label;
        if (p.external) { a.target = '_blank'; a.rel = 'noopener'; }
        d.appendChild(a);
      }
    });
    log.appendChild(d);
    scrollLog();
    var textParts = (Array.isArray(parts) ? parts : [parts]).filter(function (p) { return typeof p === 'string'; }).join('');
    recordMessage('assistant', textParts);
    return d;
  }

  function user(text) {
    var d = document.createElement('div');
    d.className = 'vchat-msg vchat-msg--user';
    d.textContent = text;
    log.appendChild(d);
    scrollLog();
    recordMessage('visitor', text);
  }

  function setChips(items) {
    quick.textContent = '';
    (items || []).forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'vchat-chip';
      b.textContent = it.label;
      b.addEventListener('click', function () { it.onClick ? it.onClick() : onQuick(it.id); });
      quick.appendChild(b);
    });
  }

  function mainChips() { setChips(MAIN_CHIPS); }

  function setInput(enabled, placeholder) {
    input.disabled = !enabled;
    sendBtn.disabled = !enabled;
    input.placeholder = placeholder || '질문을 입력해 주세요';
  }

  function courseLinks(labels, source) {
    var wrap = document.createElement('div');
    wrap.className = 'vchat-cards';
    labels.forEach(function (label) {
      var a = document.createElement('a');
      a.className = 'vchat-card';
      var href = courseUrl(label);
      a.href = href + (href.indexOf('http') === 0 ? (href.indexOf('?') >= 0 ? '&' : '?') + 'utm_source=varis_hub&utm_medium=chat&utm_campaign=' + source : '');
      if (href.indexOf('http') === 0) { a.target = '_blank'; a.rel = 'noopener'; }
      var strong = document.createElement('strong');
      strong.textContent = label;
      var span = document.createElement('span');
      span.textContent = '현재 VARIS 상담 폼과 같은 과정 항목입니다. 자세한 내용은 과정 안내 또는 상담에서 확인해 주세요.';
      a.appendChild(strong);
      a.appendChild(span);
      a.addEventListener('click', function () {
        track('chat_course_click', { course_label: label, recommendation_source: source, destination: href });
      });
      wrap.appendChild(a);
    });
    if (labels.length) { log.appendChild(wrap); scrollLog(); }
  }

  // ---------- 비개인정보 과정 진단 ----------
  function catalogLabel(re, fallback) {
    var match = catalogChoices().slice(1).filter(function (c) { return re.test(c.label); })[0];
    return match ? match.label : fallback;
  }

  function diagnosticRecommendations() {
    var goal = state.diagnostic.goal;
    var experience = state.diagnostic.experience;
    var time = state.diagnostic.time;
    var labels;
    if (goal === 'portfolio') {
      labels = [catalogLabel(/전문가 과정/, '전문가 과정 — 6개월 이머시브 AI Graphics · 테크'), catalogLabel(/Elite/, 'Elite Small Group — 6개월 소수정예 그룹')];
    } else if (goal === 'improve') {
      labels = [catalogLabel(/온라인 코칭/, '온라인 코칭 — 단회 · 4회 · 월간'), catalogLabel(/Premium/, 'Premium 1:1 — 6개월 밀착 멘토링')];
    } else if (goal === 'ai_video') {
      labels = [catalogLabel(/VARIS AI/, 'VARIS AI — AI 영상 도구 29개'), catalogLabel(/VOD/, 'AI 3D 제작 VOD 5개 과정 — 42차시 (₩69,000)')];
    } else {
      labels = [catalogLabel(/VOD/, 'AI 3D 제작 VOD 5개 과정 — 42차시 (₩69,000)'), catalogLabel(/VARIS AI/, 'VARIS AI — AI 영상 도구 29개')];
    }
    if (time === 'light' && (goal === 'portfolio' || experience === 'new')) {
      labels[1] = catalogLabel(/온라인 코칭|VARIS AI/, labels[1]);
    }
    return labels.filter(function (label, index, all) { return label && all.indexOf(label) === index; }).slice(0, 2);
  }

  function diagnosticReason(label) {
    if (/VOD/.test(label)) return '처음 시작하면서 제작 흐름을 익히고, 15초 완성작까지 만들어 보고 싶은 경우에 맞습니다.';
    if (/VARIS AI/.test(label)) return '기획부터 생성·편집·납품까지 AI 영상 한 편을 실제 프로젝트로 완성하고 싶은 경우에 맞습니다.';
    if (/전문가 과정/.test(label)) return '포트폴리오와 이직을 목표로 더 긴 시간과 집중 훈련을 투자할 수 있을 때 적합합니다.';
    if (/Elite/.test(label)) return '혼자 멈추지 않도록 주간 과제와 그룹 크리틱으로 작업을 끝까지 이어가는 방식입니다.';
    if (/Premium/.test(label)) return '현재 작업에 맞춘 개인별 방향과 주간 피드백이 필요할 때 적합합니다.';
    return '이미 만든 작업의 막힌 지점을 짧게 점검하고 다음 수정 순서를 정하고 싶을 때 적합합니다.';
  }

  function diagnosticOutcome(label) {
    if (/VOD/.test(label)) return '남는 결과물: 15초 루프 완성작 1편 + 제작 파일';
    if (/VARIS AI/.test(label)) return '남는 결과물: AI 영상 프로젝트 1편 + 제작·납품 과정';
    if (/전문가 과정/.test(label)) return '남는 결과물: 실무형 포트폴리오와 프로젝트 제작 경험';
    if (/Elite/.test(label)) return '남는 결과물: 개인 포트폴리오 1편 + 스타일 테스트';
    if (/Premium/.test(label)) return '남는 결과물: 개인 대표작 1편 이상 + 단계별 피드백 기록';
    return '남는 결과물: 기존 작업 수정안과 다음 제작 계획';
  }

  function diagnosticSummary() {
    var d = state.diagnostic || {};
    var labels = diagnosticRecommendations();
    return ('진단 결과 | 목표: ' + (DIAGNOSTIC_LABELS.goal[d.goal] || '미선택') +
      ' | 현재: ' + (DIAGNOSTIC_LABELS.experience[d.experience] || '미선택') +
      ' | 시간: ' + (DIAGNOSTIC_LABELS.time[d.time] || '미선택') +
      ' | 추천: ' + labels.join(' / ')).slice(0, 450);
  }

  function startDiagnostic() {
    state.step = null;
    state.diagnostic = {};
    state.diagnosticQuestion = 0;
    setFlowState(FLOW.DIAGNOSTIC_START);
    track('chat_diagnostic_start', { question_count: DIAGNOSTIC_QUESTIONS.length });
    bot('세 가지 질문으로 현재 상황에 맞는 과정을 찾아드릴게요. 이름과 연락처는 받지 않습니다.');
    askDiagnosticQuestion();
  }

  function askDiagnosticQuestion() {
    var question = DIAGNOSTIC_QUESTIONS[state.diagnosticQuestion];
    if (!question) return showDiagnosticResult();
    setFlowState(FLOW.DIAGNOSTIC_QUESTION, { question: question.key });
    track('chat_diagnostic_step', { step: state.diagnosticQuestion + 1, question: question.key });
    bot(question.prompt);
    setInput(false, '아래 선택지에서 골라 주세요');
    setChips(question.options.map(function (option) {
      return { label: option.label, onClick: function () { chooseDiagnosticOption(question, option); } };
    }).concat([{ id: 'cancel', label: '진단 중단' }]));
  }

  function chooseDiagnosticOption(question, option) {
    user(option.label);
    state.diagnostic[question.key] = option.value;
    state.diagnosticQuestion += 1;
    if (state.diagnosticQuestion >= DIAGNOSTIC_QUESTIONS.length) return showDiagnosticResult();
    askDiagnosticQuestion();
  }

  function showDiagnosticResult() {
    var labels = diagnosticRecommendations();
    setFlowState(FLOW.DIAGNOSTIC_COMPLETE, { recommendation_count: labels.length });
    track('chat_diagnostic_complete', { recommendation_count: labels.length });
    track('chat_recommendation_shown', { recommendation_count: labels.length });
    bot('진단 결과를 정리했어요. 아래 추천은 현재 목표·경험·투자 시간에 맞춘 1차 제안입니다.');
    var summary = document.createElement('p');
    summary.className = 'vchat-diagnostic-summary';
    summary.textContent = diagnosticSummary();
    log.appendChild(summary);
    var wrap = document.createElement('div');
    wrap.className = 'vchat-diagnostic-cards';
    labels.forEach(function (label) {
      var card = document.createElement('div');
      card.className = 'vchat-diagnostic-card';
      var strong = document.createElement('strong');
      strong.textContent = label;
      var reason = document.createElement('p');
      reason.textContent = '추천 이유: ' + diagnosticReason(label);
      var outcome = document.createElement('p');
      outcome.textContent = diagnosticOutcome(label);
      var actions = document.createElement('div');
      actions.className = 'vchat-diagnostic-actions';
      var detail = document.createElement('a');
      detail.className = 'vchat-card-link';
      detail.href = courseUrl(label);
      detail.textContent = '과정 자세히 보기';
      if (detail.href.indexOf('http') === 0) { detail.target = '_blank'; detail.rel = 'noopener'; }
      detail.addEventListener('click', function () { track('chat_course_click', { course_label: label, recommendation_source: 'diagnostic', destination: detail.href }); });
      var handoff = document.createElement('button');
      handoff.type = 'button';
      handoff.className = 'vchat-submit';
      handoff.textContent = '이 추천으로 상담';
      handoff.addEventListener('click', function () { handoffDiagnostic(label); });
      actions.appendChild(detail);
      actions.appendChild(handoff);
      card.appendChild(strong);
      card.appendChild(reason);
      card.appendChild(outcome);
      card.appendChild(actions);
      wrap.appendChild(card);
    });
    log.appendChild(wrap);
    scrollLog();
    setInput(true, '추천 결과에 대해 더 물어보세요');
    setChips([{ id: 'course', label: '진단 다시 하기' }, { id: 'lead', label: '과정 없이 상담 신청' }]);
  }

  function handoffDiagnostic(label) {
    track('chat_handoff_start', { handoff_source: 'diagnostic', course_selected: true });
    state.lead.course = label;
    state.lead.course_label = label;
    startLead(label);
  }

  // ---------- 주제별 즉시 답변 (FAQ) ----------
  function answerHours() {
    if (CONFIG.operatingHours) {
      bot(CONFIG.operatingHours);
    } else {
      bot('상담 운영시간은 아직 확정 중이라 이 창에서 정확히 안내드리기 어렵습니다. 상담 신청을 남겨 주시면 확인 후 연락드리겠습니다.');
    }
    mainChips();
  }

  function answerFee() {
    var choices = catalogChoices().slice(1);
    bot('과정별 수강료는 현재 상담 폼에 표시된 카탈로그 기준입니다.');
    if (choices.length) {
      var list = document.createElement('ul');
      list.className = 'vchat-list';
      choices.forEach(function (c) { var li = document.createElement('li'); li.textContent = c.label; list.appendChild(li); });
      log.appendChild(list);
      scrollLog();
    }
    bot('가격은 변동될 수 있으니 최종 금액은 과정 안내 또는 상담에서 확인해 주세요. 지원금·자부담 조건도 상담으로 안내드립니다.');
    setChips([{ id: 'lead', label: '상담 신청' }, { id: 'course', label: '과정 추천' }]);
  }

  function askCourseType() {
    bot('어떤 목표에 가까우신가요?');
    setChips(Object.keys(RECOMMEND).map(function (k) {
      return { label: RECOMMEND[k].title, onClick: function () { recommend(k); } };
    }).concat([{ id: 'lead', label: '상담으로 추천받기' }]));
  }

  function recommend(k) {
    user(RECOMMEND[k].title);
    track('chat_course_recommend', { recommendation: k, course_count: RECOMMEND[k].keys.length });
    bot('이런 과정을 추천드려요. 자세한 내용은 아래 카드에서 확인해 주세요.');
    courseLinks(RECOMMEND[k].keys, 'chat_recommend');
    mainChips();
  }

  function answerPrivacy() {
    bot(['수집하는 정보, 이용 목적, 보관 기간과 파기 절차는 ',
      { href: CONFIG.privacyUrl, label: '개인정보처리방침', external: false },
      '에서 확인하실 수 있습니다.']);
    mainChips();
  }

  function matchTopic(t) {
    if (/추천|어떤 과정|뭐부터|입문|처음/.test(t)) return 'course';
    if (/수강료|가격|비용|얼마|지원금|국비|환급|할인/.test(t)) return 'fee';
    if (/운영|시간|언제|영업|몇 ?시/.test(t)) return 'hours';
    if (/개인정보|정보 보호|삭제|탈퇴/.test(t)) return 'privacy';
    if (/상담|신청|연락|문의|전화/.test(t)) return 'lead';
    return null;
  }

  function onQuick(id) {
    track('chat_quick_reply', { reply_id: id, page_location: location.href });
    var label = (MAIN_CHIPS.filter(function (c) { return c.id === id; })[0] || {}).label;
    if (label) user(label);
    if (id === 'course') return startDiagnostic();
    if (id === 'fee') return answerFee();
    if (id === 'hours') return answerHours();
    if (id === 'lead') return startLead();
    if (id === 'privacy') return answerPrivacy();
    if (id === 'cancel') return cancelLead();
  }

  // ---------- 상담 신청 흐름: name → contact → course → message → consent → submit ----------
  function startLead(prefillCourse) {
    state.step = 'name';
    state.lead = prefillCourse ? { course: prefillCourse, course_label: prefillCourse } : {};
    state.consentChecked = false;
    setFlowState(FLOW.LEAD_NAME);
    track('chat_lead_start', { source: prefillCourse ? 'diagnostic_handoff' : 'quick_or_topic', diagnostic: !!prefillCourse });
    bot(prefillCourse ? '진단 결과를 바탕으로 상담 신청을 도와드릴게요. 이름을 알려 주세요. (2~30자)' : '상담 신청을 도와드릴게요. 이름을 알려 주세요. (2~30자)');
    setChips([{ id: 'cancel', label: '신청 취소' }]);
    setInput(true, '이름');
    input.focus();
  }

  function cancelLead() {
    var previousStep = state.step || 'unknown';
    state.step = null;
    state.lead = {};
    setFlowState(FLOW.CANCELLED, { previous_step: previousStep });
    track('chat_lead_cancel', { previous_step: previousStep });
    bot('상담 신청을 취소했어요. 다른 질문이 있으면 말씀해 주세요.');
    setInput(true);
    mainChips();
  }

  function askContact() {
    state.step = 'contact';
    setFlowState(FLOW.LEAD_CONTACT);
    track('chat_lead_step', { step: 'contact' });
    bot('연락 가능한 휴대폰 번호 또는 이메일을 알려 주세요. (예: 010-1234-5678 / name@example.com)');
    setInput(true, '연락처');
    setChips([{ id: 'cancel', label: '신청 취소' }]);
    input.focus();
  }

  function askCourse() {
    state.step = 'course';
    setFlowState(FLOW.LEAD_COURSE);
    track('chat_lead_step', { step: 'course' });
    bot('관심 있는 과정을 골라 주세요.');
    setInput(false, '아래 버튼에서 골라 주세요');
    setChips(catalogChoices().map(function (c) {
      return { label: c.label, onClick: function () { pickCourse(c); } };
    }).concat([{ id: 'cancel', label: '신청 취소' }]));
  }

  function pickCourse(c) {
    user(c.label);
    state.lead.course = c.key;
    state.lead.course_label = c.label;
    askMessage();
  }

  function askMessage() {
    state.step = 'message';
    setFlowState(FLOW.LEAD_MESSAGE);
    track('chat_lead_step', { step: 'message' });
    bot('문의 내용을 간단히 적어 주세요. (선택, 500자 이내) 건너뛰어도 됩니다.');
    setInput(true, '문의 내용 (선택)');
    setChips([{ label: '건너뛰기', onClick: function () { user('건너뛰기'); state.lead.message = ''; askConsent(); } },
      { id: 'cancel', label: '신청 취소' }]);
    input.focus();
  }

  function askConsent() {
    state.step = 'consent';
    setFlowState(FLOW.LEAD_CONSENT);
    track('chat_lead_consent_view', { consent_scope: 'consultation' });
    setInput(false, '아래 카드에서 동의 후 신청해 주세요');
    setChips([{ id: 'cancel', label: '신청 취소' }]);

    var card = document.createElement('div');
    card.className = 'vchat-consent';

    var summary = document.createElement('dl');
    summary.className = 'vchat-summary';
    [['이름', state.lead.name], ['연락처', state.lead.contact], ['관심 과정', state.lead.course_label],
      ['문의 내용', state.lead.message || '(없음)'], ['진단 결과', Object.keys(state.diagnostic || {}).length ? diagnosticSummary() : '(없음)']].forEach(function (row) {
      var dt = document.createElement('dt'); dt.textContent = row[0];
      var dd = document.createElement('dd'); dd.textContent = row[1];
      summary.appendChild(dt); summary.appendChild(dd);
    });
    card.appendChild(summary);

    var notice = document.createElement('p');
    notice.className = 'vchat-notice';
    notice.textContent = '상담 답변을 위해 이름, 연락처, 관심 과정, 문의 내용과 접수 페이지 정보(유입 경로·UTM)를 수집합니다. ' +
      '보관 기간과 파기 절차는 개인정보처리방침을 따릅니다. 비밀번호·주민등록번호 등 민감정보는 수집하지 않습니다. ' +
      '동의하지 않아도 사이트 이용에는 영향이 없으며, 다만 상담 신청은 할 수 없습니다.';
    card.appendChild(notice);

    var policy = document.createElement('a');
    policy.className = 'vchat-policy';
    policy.href = CONFIG.privacyUrl;
    policy.textContent = '개인정보처리방침 보기';
    card.appendChild(policy);

    var label = document.createElement('label');
    label.className = 'vchat-check';
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = 'vchatConsentCheck';
    var span = document.createElement('span');
    span.textContent = '개인정보 수집·이용에 동의합니다. (필수)';
    label.appendChild(cb);
    label.appendChild(span);
    card.appendChild(label);

    // 사람에게는 보이지 않는 허니팟. 값이 들어 있으면 서버가 봇으로 판단해 저장하지 않는다.
    var hp = document.createElement('input');
    hp.type = 'text';
    hp.name = 'website';
    hp.tabIndex = -1;
    hp.autocomplete = 'off';
    hp.setAttribute('aria-hidden', 'true');
    hp.className = 'vchat-hp';
    card.appendChild(hp);

    var submit = document.createElement('button');
    submit.type = 'button';
    submit.className = 'vchat-submit';
    submit.textContent = '동의하고 상담 신청';
    submit.disabled = true;
    card.appendChild(submit);

    cb.addEventListener('change', function () { submit.disabled = !cb.checked || state.busy; });
    submit.addEventListener('click', function () { submitLead(submit, cb, hp); });

    log.appendChild(card);
    scrollLog();
    cb.focus();
  }

  function validateLocal(step, text) {
    if (step === 'name') {
      if (text.length < 2 || text.length > 30) return '이름은 2~30자로 적어 주세요.';
    } else if (step === 'contact') {
      var digits = text.replace(/[\s-]/g, '');
      if (!EMAIL_RE.test(text) && !/^0\d{8,10}$/.test(digits)) return '연락처 형식을 확인해 주세요. (휴대폰 번호 또는 이메일)';
    }
    if (SENSITIVE_RE.test(text)) return '비밀번호나 주민등록번호 등 민감정보는 입력하지 말아 주세요.';
    return null;
  }

  function handleLeadText(text) {
    if (state.step === 'course') {
      bot('아래 버튼에서 관심 과정을 골라 주세요.');
      return;
    }
    if (state.step === 'consent') {
      bot('위 카드에서 동의 후 신청해 주세요.');
      return;
    }
    var err = validateLocal(state.step, text);
    if (err) {
      bot(err);
      return;
    }
    if (state.step === 'name') {
      state.lead.name = text;
      askContact();
    } else if (state.step === 'contact') {
      state.lead.contact = text;
      if (state.lead.course) askMessage(); else askCourse();
    } else if (state.step === 'message') {
      state.lead.message = text.slice(0, 500);
      askConsent();
    }
  }

  // ---------- 제출 ----------
  function submitLead(btn, cb, hp) {
    if (state.busy || !cb.checked) return;
    state.busy = true;
    setFlowState(FLOW.SUBMIT_ATTEMPT);
    track('chat_lead_submit_attempt', { consent: true, course_selected: !!state.lead.course });
    btn.disabled = true;
    btn.textContent = '보내는 중…';

    if (!state.lead.request_id) state.lead.request_id = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : 'chat_' + Date.now() + '_' + Math.random().toString(36).slice(2);
    var diagnosticText = Object.keys(state.diagnostic || {}).length ? diagnosticSummary() : '';
    var messageText = state.lead.message || '';
    if (diagnosticText) messageText = (messageText ? messageText + '\n\n' : '') + diagnosticText;
    var payload = {
      request_id: state.lead.request_id,
      chat_session_id: state.sessionId,
      chat_version: CHAT_VERSION,
      flow_state: FLOW.SUBMIT_ATTEMPT,
      funnel_stage: 'consultation_requested',
      qa: QA,
      name: state.lead.name,
      contact: state.lead.contact,
      course: state.lead.course,
      message: messageText.slice(0, 500),
      consent: 'yes',
      website: hp.value || '',
      attribution: attributionPayload()
    };

    // 결과에 따라 done(접수 완료·서버 미설정: 재제출 금지) 또는 retry(실패: 같은 카드로 다시 제출 가능)
    var outcome = 'retry';
    fetchWithTimeout(CONFIG.leadEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    }, REQUEST_TIMEOUT_MS).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        return { status: res.status, body: body || {} };
      });
    }).then(function (r) {
      var b = r.body;
      if (r.status === 200 && b.ok && (b.received === true || b.stored === true)) { outcome = 'done'; return onLeadSuccess(b); }
      if (r.status === 503) { outcome = 'done'; return onLeadUnavailable(); }
      if (r.status === 400 && b.field) return onLeadInvalid(b.field);
      if (r.status === 429) return onLeadError('짧은 시간에 여러 번 접수되었습니다. 잠시 후 다시 시도해 주세요.', 'rate_limited');
      return onLeadError('전송에 실패했습니다. 잠시 후 다시 시도하거나 ' + CONFIG.supportEmail + ' 로 문의해 주세요.', 'error');
    }).catch(function (err) {
      if (err && err.name === 'AbortError') return onLeadError('응답 시간이 초과되었습니다. 다시 시도하거나 ' + CONFIG.supportEmail + ' 로 문의해 주세요.', 'timeout');
      onLeadError('네트워크 오류로 전송되지 않았습니다. 잠시 후 다시 시도해 주세요.', 'error');
    }).then(function () {
      state.busy = false;
      if (!btn.isConnected) return;
      btn.textContent = '동의하고 상담 신청';
      btn.disabled = outcome === 'done' || !cb.checked;
    });
  }

  function onLeadSuccess(receipt) {
    setFlowState(FLOW.SUBMITTED, { record_status: receipt.record_status || 'crm_synced' });
    if (!receipt.qa) {
    track('chat_lead_submit', { status: 'success', course: state.lead.course, record_status: receipt.record_status || 'crm_synced', page_location: location.href });
    track('chat_lead_result', { status: 'success', record_status: receipt.record_status || 'crm_synced', stage: receipt.stage || 'consultation_requested' });
    // 기존 applyForm 과 같은 방식으로 리드 이벤트를 함께 남긴다.
    if (!receipt.duplicate) track('generate_lead', { form_id: 'chatLead', lead_type: 'consultation', page_location: location.href });
    }
    var leadId = receipt.id || null;
    state.step = null;
    state.persistReady = true;
    syncTranscript(leadId).then(function () { startAgentPolling(); }).catch(function () { bot('상담 신청은 접수됐지만 대화 이력 연결이 지연되고 있습니다. 상담원 답변은 접수 기록을 기준으로 이어집니다.'); });
    state.lead = {};
    recordConversionEvent('consultation_consent', receipt);
    bot('상담 신청이 접수되었습니다. 입력하신 연락처로 담당자가 확인 후 연락드리겠습니다.');
    setInput(true);
    mainChips();
  }

  function onLeadUnavailable() {
    setFlowState(FLOW.SUBMIT_UNAVAILABLE, { record_status: 'crm_unavailable' });
    track('chat_lead_submit', { status: 'unavailable', course: state.lead.course, record_status: 'crm_unavailable', page_location: location.href });
    track('chat_lead_result', { status: 'unavailable', record_status: 'crm_unavailable', stage: 'consultation_requested' });
    state.step = null;
    bot('지금은 상담 신청을 자동으로 접수하는 시스템이 연결되어 있지 않습니다. 죄송합니다. ' +
      '아래 주소로 이름, 연락처, 관심 과정을 보내 주시면 확인 후 답변드리겠습니다.');
    var mail = document.createElement('a');
    mail.className = 'vchat-mail';
    mail.href = 'mailto:' + CONFIG.supportEmail + '?subject=' + encodeURIComponent('[상담 문의] VARIS');
    mail.textContent = CONFIG.supportEmail + ' 로 메일 보내기';
    log.lastChild.appendChild(mail);
    setInput(true);
    mainChips();
  }

  function onLeadError(message, status) {
    setFlowState(FLOW.SUBMIT_ERROR, { record_status: status });
    track('chat_lead_submit', { status: status, course: state.lead.course, record_status: status, page_location: location.href });
    track('chat_lead_result', { status: status, record_status: status, stage: 'consultation_requested' });
    bot(message);
    setInput(true);
    setChips([{ id: 'lead', label: '다시 신청' }, { label: '이메일 문의', onClick: function () { window.location.href = 'mailto:' + CONFIG.supportEmail; } }]);
    state.step = null;
  }

  function onLeadInvalid(field) {
    var messages = {
      name: '이름을 2~30자로 다시 적어 주세요.',
      contact: '연락처 형식을 확인해 주세요. (휴대폰 번호 또는 이메일)',
      course: '관심 과정을 다시 골라 주세요.',
      message: '문의 내용은 500자 이내로 적어 주세요.',
      sensitive: '비밀번호나 주민등록번호 등 민감정보는 입력하지 말아 주세요.',
      consent: '개인정보 수집·이용 동의가 필요합니다.'
    };
    bot(messages[field] || '입력 내용을 확인해 주세요.');
    if (field === 'name' || field === 'sensitive') return startLead();
    if (field === 'contact') { state.lead.contact = ''; return askContact(); }
    if (field === 'course') return askCourse();
    if (field === 'message') return askMessage();
    state.step = null;
    setFlowState(FLOW.IDLE);
    setInput(true);
    mainChips();
  }

  // ---------- 저장된 대화·자동 답변·상담원 회신 ----------
  function syncTranscript(leadId) {
    var messages = state.transcript.slice();
    return fetchWithTimeout(CONFIG.sessionEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ session_id: state.sessionId, lead_id: leadId, consent: { agreed: true, scope: 'consultation', version: '2026-12-chat-v1', at: new Date().toISOString() }, messages: messages }) }, 12000).then(function (res) { if (!res.ok) throw new Error('sync_failed'); return res.json(); });
  }
  function showNewAgentReplies() {
    return fetchWithTimeout(CONFIG.sessionEndpoint + '?session_id=' + encodeURIComponent(state.sessionId), { cache: 'no-store' }, 8000).then(function (res) { return res.ok ? res.json() : null; }).then(function (data) {
      if (!data || !Array.isArray(data.messages)) return;
      data.messages.forEach(function (message) {
        if (state.lastServerIds[message.id]) return;
        state.lastServerIds[message.id] = true;
        if (message.role === 'agent') { state.pollActiveAt = Date.now(); bot('상담원: ' + message.content); }
      });
    }).catch(function () { /* 다음 폴링에서 재시도 */ });
  }
  // 상담원 회신 확인 간격. 대화가 오가는 동안은 자주, 조용해질수록 드물게 확인한다.
  // [마지막 대화 이후 경과 시간(ms), 확인 간격(ms)]
  var POLL_STEPS = [[60000, 2500], [300000, 5000], [1800000, 15000], [Infinity, 60000]];
  function pollDelay() {
    var idle = Date.now() - state.pollActiveAt;
    return POLL_STEPS.filter(function (s) { return idle < s[0]; })[0][1];
  }
  function pollNow() {
    window.clearTimeout(state.pollTimer);
    // 가려진 탭에서는 멈추고, 다시 보일 때 visibilitychange 가 이어서 확인한다.
    if (!state.polling || document.hidden) return;
    var run = ++state.pollRun; // 확인이 겹치면 마지막 것만 다음 확인을 예약한다.
    showNewAgentReplies().then(function () {
      if (state.polling && run === state.pollRun) state.pollTimer = window.setTimeout(pollNow, pollDelay());
    });
  }
  function startAgentPolling() {
    if (!state.persistReady) return;
    state.pollActiveAt = Date.now();
    state.polling = true;
    pollNow();
  }
  function stopAgentPolling() {
    state.polling = false;
    window.clearTimeout(state.pollTimer);
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) pollNow(); });
  function askRemote(text, persistOverride) {
    var messageId = 'visitor:' + Date.now() + ':' + Math.random().toString(36).slice(2, 7);
    var shouldPersist = typeof persistOverride === 'boolean' ? persistOverride : state.persistReady;
    return fetchWithTimeout(CONFIG.answerEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ session_id: state.sessionId, message: text, persist: shouldPersist, client_message_id: messageId }) }, 12000).then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) { if (!res.ok || !data.ok) throw new Error(data.code || 'answer_failed'); return data; }); });
  }

  // ---------- 입력 처리 ----------
  function handleSend() {
    if (input.disabled) return;
    var text = input.value.trim();
    if (!text) return;
    input.value = '';
    user(text);
    track('chat_message_send', { message_length: text.length, in_lead_flow: !!state.step, page_location: location.href });

    if (state.step) return handleLeadText(text);

    if (state.persistReady) {
      setFlowState(FLOW.ANSWER_PENDING);
      setInput(false, '답변을 확인하는 중…');
      return askRemote(text).then(function (result) { setFlowState(FLOW.ANSWER_READY); track('chat_answer_result', { status: 'success', persisted: true }); bot(result.answer); setInput(true); startAgentPolling(); }).catch(function () { setFlowState(FLOW.ANSWER_ERROR); track('chat_answer_result', { status: 'error', persisted: true }); bot('자동 답변 연결이 잠시 지연되고 있습니다. 상담 신청을 남겨 주시면 상담원이 대화 이력과 함께 확인합니다.'); setInput(true); setChips([{ id: 'lead', label: '상담 신청' }, { id: 'course', label: '과정 추천' }]); });
    }
    var topic = matchTopic(text);
    if (topic === 'course') return askCourseType();
    if (topic === 'fee') return answerFee();
    if (topic === 'hours') return answerHours();
    if (topic === 'privacy') return answerPrivacy();
    if (topic === 'lead') return startLead();
    setFlowState(FLOW.ANSWER_PENDING);
    setInput(false, '답변을 확인하는 중…');
    return askRemote(text, false).then(function (result) { setFlowState(FLOW.ANSWER_READY); track('chat_answer_result', { status: 'success', persisted: false }); bot(result.answer); setInput(true); setChips([{ id: 'lead', label: '상담 신청' }, { id: 'course', label: '과정 추천' }]); }).catch(function () { setFlowState(FLOW.ANSWER_ERROR); track('chat_answer_result', { status: 'error', persisted: false }); bot('정확히 답변드리기 어려운 질문이에요. 상담 신청을 남겨 주시면 담당자가 직접 답변드리겠습니다.'); setInput(true); setChips([{ id: 'lead', label: '상담 신청' }, { id: 'course', label: '과정 추천' }]); });
  }

  // ---------- 열기/닫기/포커스 ----------
  function isOpen() { return !panel.hidden; }

  function openPanel() {
    if (isOpen()) return;
    panel.hidden = false;
    setFlowState(FLOW.OPEN);
    launch.setAttribute('aria-expanded', 'true');
    launch.setAttribute('aria-label', '상담 채팅 닫기');
    track('chat_open', { page_location: location.href, page_path: location.pathname, surface: window.matchMedia('(max-width: 560px)').matches ? 'mobile_sheet' : 'desktop_panel' });
    if (!state.greeted) {
      state.greeted = true;
      bot('안녕하세요! VARIS 상담 도우미예요.');
      bot('무엇을 도와드릴까요? 아래 버튼을 누르거나 궁금한 점을 입력해 주세요.');
      bot(['상담 신청을 원하실 때만 이름과 연락처를 받습니다. 자세한 내용은 ',
        { href: CONFIG.privacyUrl, label: '개인정보처리방침', external: false },
        '에서 확인하실 수 있습니다.']);
      mainChips();
    }
    if (state.persistReady) startAgentPolling();
    // 모바일 키보드가 바로 뜨지 않도록 입력칸이 아니라 제목에 포커스를 둔다.
    title.focus();
  }

  function closePanel(restoreFocus) {
    if (!isOpen()) return;
    stopAgentPolling();
    setFlowState(FLOW.CLOSED);
    track('chat_close', { reason: restoreFocus ? 'user_action' : 'programmatic' });
    panel.hidden = true;
    launch.setAttribute('aria-expanded', 'false');
    launch.setAttribute('aria-label', '상담 채팅 열기');
    if (restoreFocus) launch.focus();
  }

  function focusables() {
    return Array.prototype.slice.call(panel.querySelectorAll(
      'button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), a[href]'
    )).filter(function (el) { return el.offsetParent !== null || el === document.activeElement; });
  }

  launch.addEventListener('click', function () { isOpen() ? closePanel(true) : openPanel(); });
  closeBtn.addEventListener('click', function () { closePanel(true); });
  sendBtn.addEventListener('click', handleSend);
  input.addEventListener('keydown', function (e) {
    // 한글 조합 중 Enter 는 전송으로 치지 않는다(중복 전송 방지).
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); handleSend(); }
  });

  document.addEventListener('keydown', function (e) {
    if (!isOpen()) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closePanel(true);
      return;
    }
    // 패널이 모바일 시트로 떠 있을 때 Tab 이 뒤쪽 페이지로 빠져나가지 않도록 가둔다.
    if (e.key === 'Tab') {
      var items = focusables();
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
        e.preventDefault(); first.focus();
      }
    }
  });

  // 첫 방문 유입 기록은 페이지 로드 시점에 한 번 남긴다.
  captureFirstTouch();
  panel.setAttribute('data-chat-version', CHAT_VERSION);
  setFlowState(FLOW.CLOSED);
  setInput(true);
  mainChips();
})();
