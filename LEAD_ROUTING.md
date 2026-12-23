# 상담 리드 라우팅 기준

## 라이브 확인 결과

- 홈페이지 `index.html`의 상담 폼 action은 `/api/consult-intake`이고, 채팅 상담은 `/api/chat/lead`로 접수됩니다. 둘 다 서버에서 공식 CRM을 호출합니다.
- Formspree 엔드포인트의 GET 응답은 405이며, 공개 읽기 API로 접수 원장을 확인할 수 없습니다.
- `https://sign.varis.kr/crm`은 별도 서버 상담 CRM 화면이며, 화면에 `서버 기록 · 직원 전용`, `로컬 CRM과 별도`, `SMTP 접수는 수신함 도착을 뜻하지 않습니다`라고 표시됩니다.

## 운영 결론

현재 홈페이지는 `/api/consult-intake` 서버 게이트를 거칩니다. 게이트는 CRM `POST /api/crm/intake`에 먼저 저장하고, 성공한 경우에만 Formspree에 보관용 사본을 전송합니다. CRM 저장이 실패하면 Formspree 사본이 남더라도 사용자에게 성공으로 표시하지 않습니다.

- `generate_lead` GA4 이벤트는 CRM 저장 성공 응답을 받은 뒤 동의 상태가 허용일 때만 전송됩니다. QA 접수는 보내지 않습니다.
- 분석 이벤트, Formspree 접수, 공식 CRM 원장 기록은 서로 다른 증거입니다.
- CRM API 인증은 서버 환경변수 `CRM_INTAKE_KEY` Bearer 방식이며 브라우저에 노출하지 않습니다.
- CRM source는 `varis-homepage`, purpose는 `consultation`입니다. 리드 원장 저장 후 CRM 서버가 개인정보 없는 TEAM HUB Relay 알림을 비동기로 `교육-운영·개발`에 보냅니다. Relay 실패는 CRM 저장 성공을 되돌리지 않습니다.
- CRM 키·TEAM HUB Relay 토큰이 배포 환경에 없으면 라이브 자동 반영으로 간주하지 않습니다.

## QA 접수 분리

점검은 `https://varis.kr/?qa=1` 로 합니다. GA4·Google Ads 이벤트를 보내지 않고, 접수는 CRM에 `qa=true`로 저장됩니다. 서버는 다음 중 하나면 QA로 봅니다.

- 요청에 `qa` 표시가 있음
- 이름이 `[QA]`로 시작함
- 연락 수단이 예약 도메인 이메일(`example.com`, `.test` 등)뿐임. 전화번호가 함께 있으면 실제 상담으로 봅니다

QA 접수는 안내 메일을 보내지 않고 Formspree 사본도 남기지 않습니다.

## 변경하지 않은 것

공식 CRM API나 개인 세션 쿠키를 추측해 연결하지 않았습니다. 서버 릴레이를 추가하려면 CRM API 계약, 인증 방식, 중복 키와 실패 재처리 정책을 먼저 확인해야 합니다.
