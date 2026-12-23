# VARIS 전환 성공 증거 구조 v1

## 목적

VARIS의 전환 성공 사례를 클릭·노출·SMTP 접수와 분리하고, 공식 원장에 연결된 기록만 성공 사례로 승격한다.

## 판정 원칙

1. **신호와 전환을 분리한다.** 공개 글, 조회, 클릭, 뉴스레터 오픈, SMTP 접수는 전환 성공이 아니다.
2. **하나의 여정을 연결한다.** 모든 단계는 `journey_id`를 공유한다.
3. **이벤트마다 고유 ID를 둔다.** 중복 집계 방지를 위해 `event_id`를 사용한다.
4. **권위 있는 증거가 없으면 승격하지 않는다.** CRM·결제·관리자 원장의 `record_id`, `authoritative=true`, `verified_at`가 모두 필요하다.
5. **실패는 0으로 바꾸지 않는다.** 원장 미연결은 `not_recorded`, 접근 불가·미설정은 `unavailable`로 표시한다.

## 이벤트 구조

```json
{
  "schema_version": "2026-12-conversion-evidence-v1",
  "event_id": "uuid-or-stable-event-id",
  "journey_id": "uuid-or-stable-journey-id",
  "event_name": "consultation_consent",
  "occurred_at": "2026-12-23T12:00:00+09:00",
  "source": "varis_chat",
  "evidence": {
    "source": "crm",
    "record_id": "official-crm-record-id",
    "authoritative": true,
    "verified_at": "2026-12-23T12:00:02+09:00"
  },
  "metadata": {
    "chat_version": "2026-12-chat-v2"
  }
}
```

PII는 이벤트 payload에 넣지 않는다. 이름·이메일·전화번호·문의 내용·주소·IP·결제정보 키가 포함되면 검증에서 거부한다.

## 단계와 승격 기준

| 이벤트 | 단계 | 성공 사례 집계 조건 |
|---|---|---|
| `course_fit_complete` | course_fit | 공식 course-fit 제출 원장 ID |
| `g1_interest_submit_success` | g1_interest | G1 관심등록 원장 ID |
| `g1_checkin_success` | g1_checkin | 체크인 원장 ID |
| `g1_completion_success` | g1_completion | 완료 원장 ID |
| `consultation_consent` | consultation_consent | CRM 리드 ID와 동의 시각 |
| `support_submit` | support_submit | 공식 지원 원장 ID |
| `qualified` | qualified | 담당자 적격 판정 ID |
| `enrollment` | enrollment | CRM 등록 상태 ID |
| `payment_success` | payment | 결제 공급자 성공 ID와 서버 검증 |

## 처리 프로세스

```text
CTA/폼 행동
  → 이벤트 생성(event_id, journey_id)
  → 서버 스키마 검증
  → 공식 원장 record_id 조회
  → authoritative 증거 확인
  → conversion-event sink 저장
  → 검증 대시보드 집계
```

`/api/conversion-event`는 sink가 설정되지 않았거나 권위 있는 저장 응답이 없을 때 성공을 반환하지 않는다. 현재 환경에서 sink가 없으면 `503 event_sink_not_configured`가 정상적인 fail-closed 응답이다.

`/api/conversion-report`는 `REPORT_KEY` 인증 후 공식 리포트 원장을 읽고, 권위 있는 응답의 검증 이벤트만 반환한다. 인증·원장·권위 플래그가 하나라도 없으면 성공 사례를 반환하지 않는다.

## 운영 체크포인트

- `CONVERSION_EVENT_SINK_URL`과 `CONVERSION_EVENT_SINK_KEY`는 서버 환경변수로만 설정한다.
- 공식 CRM 로그인 전에는 등록·결제 성공 사례를 추정하지 않는다.
- GA4·메일·로컬 CRM은 참고 신호로만 보고, 전환 성공 대시보드의 분모·분자에 직접 사용하지 않는다.
- 대시보드는 마지막 원장 시각, 공식 원장 접근 상태, `recorded`·`not_recorded`·`unavailable`을 함께 표시한다.
