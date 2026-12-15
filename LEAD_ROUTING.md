# 상담 리드 라우팅 기준

## 라이브 확인 결과

- 홈페이지 `index.html`의 상담 폼 action은 `https://formspree.io/f/mvznljpl`입니다.
- 홈페이지 소스에는 `sign.varis.kr` 또는 공식 CRM API 호출이 없습니다.
- Formspree 엔드포인트의 GET 응답은 405이며, 공개 읽기 API로 접수 원장을 확인할 수 없습니다.
- `https://sign.varis.kr/crm`은 별도 서버 상담 CRM 화면이며, 화면에 `서버 기록 · 직원 전용`, `로컬 CRM과 별도`, `SMTP 접수는 수신함 도착을 뜻하지 않습니다`라고 표시됩니다.

## 운영 결론

현재 홈페이지의 Formspree HTTP 2xx 성공은 Formspree 접수 증거입니다. 공식 CRM 원장에 자동 반영되었다고 간주하지 않습니다.

- `generate_lead` GA4 이벤트는 폼이 Formspree에서 성공 응답을 받은 뒤 동의 상태가 허용일 때만 전송됩니다.
- 분석 이벤트, Formspree 접수, 공식 CRM 원장 기록은 서로 다른 증거입니다.
- CRM API 인증 경로와 Formspree→CRM 서버 릴레이는 확인 전까지 미확인으로 유지합니다.

## 변경하지 않은 것

공식 CRM API나 개인 세션 쿠키를 추측해 연결하지 않았습니다. 서버 릴레이를 추가하려면 CRM API 계약, 인증 방식, 중복 키와 실패 재처리 정책을 먼저 확인해야 합니다.
