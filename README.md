# varis.kr

VARIS 아카데미 원페이지 + 카카오페이 단독 연동 결제 API.

## 구성

```
index.html              전 과정 원페이지 (자체 완결형, 빌드 불필요)
api/kakaopay-ready.js   카카오페이 결제 준비 — 금액은 서버에서 결정
api/kakaopay-approve.js 카카오페이 결제 승인 — approval_url 복귀 처리
KAKAOPAY_REVIEW.md      카카오페이 심사 대응 현황 · 회신 메일 초안
STRUCTURE.md            기존 5개 도메인 구조 분석
```

## 배포 전 필수 환경변수

Vercel → 프로젝트 → Settings → Environment Variables 에 등록:

| 키 | 설명 |
|---|---|
| `KAKAOPAY_SECRET_KEY` | 카카오페이 가맹점 관리자에서 발급한 SECRET KEY |
| `KAKAOPAY_CID` | 가맹점 CID (테스트: `TC0ONETIME`) |
| `CRM_API_URL` | 공식 CRM 서버 URL. 기본값 `https://sign.varis.kr` |
| `CRM_INTAKE_KEY` | 공식 CRM `/api/crm/intake` 서버 간 Bearer 키. 브라우저에 노출하지 않음 |
| `FORMSPREE_ID` | Formspree 보관용 폼 ID. 기본값 `mvznljpl` |
| `RATE_DB` | Cloudflare D1 바인딩(Pages → Settings → Bindings). 접수 횟수 제한을 지역·isolate 와 무관하게 센다. 테이블은 첫 접수 때 만들어진다. 없거나 장애가 나면 isolate 메모리로만 세고 접수는 계속 받는다 |

둘 중 하나라도 없으면 `/api/kakaopay-ready` 가 `503 {"reason":"not_configured"}` 를
반환하고 결제 버튼이 "카드결제는 준비 중입니다" 를 노출합니다. 조용히 실패하지 않습니다.

### 설정 확인

```bash
vercel env ls                      # 등록된 키 목록 (값은 표시되지 않음)
curl -s -X POST https://varis.kr/api/kakaopay-ready \
  -H 'Content-Type: application/json' -d '{"productId":"vod"}' | head -c 200
```

`{"ok":true,...}` 면 정상, `{"ok":false,"reason":"not_configured"}` 면 키 미등록입니다.

## 테스트

```bash
node --test tests/     # Node 22.13 이상. 접수 API, 요청 제한, QA 분리
```

## 배포

```bash
vercel --prod
```

### 원데이 신청 메일

`functions/api/oneday-apply.js`는 신청을 먼저 `ONEDAY_KV`에 `pending_manual_confirmation` 상태로 저장한 뒤, 이메일이 입력된 경우에만 Brevo transactional API(`/v3/smtp/email`)로 접수 확인 메일을 보냅니다. 이 메일은 본인인증 메일이 아니며, 수동 확인 게이트는 그대로 유지됩니다.

필요한 환경변수:

| 키 | 용도 |
|---|---|
| `BREVO_API_KEY` | Brevo transactional API 인증 키 |
| `EMAIL_FROM` | 발신자 주소. 미설정 시 `varis@varis.kr` |
| `EMAIL_FROM_NAME` | 발신자 표시명. 미설정 시 `VARIS` |
| `REPORT_KEY` 또는 `ADMIN_SECRET` | `/api/oneday-report` 조회 인증용. 메일 발송에는 사용하지 않음 |

메일 설정이 없거나 Brevo가 실패해도 신청 데이터는 보존되고 신청 API는 성공을 반환합니다. 응답의 `confirmation_email`과 KV의 `email_delivery`로 발송 상태를 구분합니다. 관리자 리포트는 `Authorization: Bearer <REPORT_KEY>` 또는 `X-Report-Key` 헤더로 조회하며 이메일과 전화번호는 마스킹됩니다.

<!-- deploy trigger 2026-10-30 18:40 -->

## Chat 퍼널 보완 업데이트

Chat 위젯은 `2026-12-chat-v2` 상태값과 이벤트 스키마를 사용한다. 분석 이벤트는 `window.varisAnalyticsAllowed`가 true이고 `?qa=1`이 아닐 때만 전송되며, 이름·연락처·이메일·전화번호·문의 내용 등 직접 식별 정보는 이벤트 payload에서 제거한다.

### 표준 상태

`closed`, `open`, `idle`, `answer_pending`, `answer_ready`, `answer_error`, `lead_name`, `lead_contact`, `lead_course`, `lead_message`, `lead_consent`, `submit_attempt`, `submitted`, `submit_unavailable`, `submit_error`, `cancelled`

### 전환 경계

`chat_open` → `chat_lead_start` → `chat_lead_consent_view` → `chat_lead_submit_attempt` → `chat_lead_result` → `generate_lead`

`generate_lead`는 CRM 응답이 `crm_synced`이고 중복이 아닐 때만 발생한다. 503 응답은 `submit_unavailable` 및 `record_status=crm_unavailable`로 남기며 접수 성공으로 세지 않는다.

### QA

```bash
node --test tests/api-limits.test.mjs tests/chat-widget-static.test.mjs
```

브라우저 수동 검수는 `https://varis.kr/?qa=1`에서 진행한다. QA 모드에서는 GA4 이벤트를 보내지 않으므로, 실제 사용자 전환과 섞이지 않는다.

## 전환 성공 증거 원장

`CONVERSION_EVIDENCE.md`와 `functions/_shared/conversion-evidence.js`가 전환 단계·권위 증거·성공 승격 조건의 단일 계약이다.

- 이벤트 수집 게이트: `/api/conversion-event`
- 공식 원장 읽기 게이트: `/api/conversion-report` (REPORT_KEY 인증 필요)
- 공식 원장 sink가 없으면 `503 event_sink_not_configured`를 반환한다.
- GA4·SMTP·로컬 CRM은 참고 신호이며 성공 원장으로 승격하지 않는다.
- 테스트: `node --test tests/api-limits.test.mjs tests/chat-widget-static.test.mjs tests/conversion-evidence.test.mjs`
