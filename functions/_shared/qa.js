// 점검용 접수 판별. QA 로 판단되면 CRM 에는 qa=true 로 저장하고 메일·Formspree·전환 집계에서 뺀다.
//
// - 요청에 qa 표시가 있는 경우
// - 이름이 [QA] 로 시작하는 경우
// - 연락 수단이 예약 도메인 이메일뿐인 경우(RFC 2606. 실제로 받을 수 없는 주소다)
//   전화번호가 함께 있으면 실제 상담일 수 있으므로 이메일만 보고 QA 로 빼지 않는다.
const RESERVED_DOMAIN = /(^|\.)(example\.(com|net|org)|example|test|invalid|localhost)$/i;

export function isQaSubmission({ flag, name, email, phone } = {}) {
  if (flag === true || flag === 1 || flag === 'true' || flag === '1') return true;
  if (/^\s*\[QA\]/i.test(String(name || ''))) return true;
  if (phone) return false;
  const domain = String(email || '').trim().split('@').pop();
  return String(email || '').includes('@') && RESERVED_DOMAIN.test(domain);
}