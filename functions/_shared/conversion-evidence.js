// VARIS conversion evidence contract.
// A click, SMTP acceptance, or analytics event is never a verified conversion by itself.

export const EVIDENCE_VERSION = '2026-12-conversion-evidence-v1';

export const EVENT_DEFINITIONS = Object.freeze({
  course_fit_complete: { stage: 'course_fit', label: 'course-fit 완료', evidenceSources: ['course_fit', 'admin'] },
  g1_interest_submit_success: { stage: 'g1_interest', label: 'G1 관심등록', evidenceSources: ['g1', 'admin'] },
  g1_checkin_success: { stage: 'g1_checkin', label: 'G1 체크인', evidenceSources: ['g1', 'admin'] },
  g1_completion_success: { stage: 'g1_completion', label: 'G1 완료', evidenceSources: ['g1', 'admin'] },
  consultation_consent: { stage: 'consultation_consent', label: '상담 동의', evidenceSources: ['crm', 'admin'] },
  support_submit: { stage: 'support_submit', label: '지원 제출', evidenceSources: ['crm', 'admin'] },
  qualified: { stage: 'qualified', label: '적합성 통과', evidenceSources: ['crm', 'admin'] },
  enrollment: { stage: 'enrollment', label: '등록', evidenceSources: ['crm', 'admin'] },
  payment_success: { stage: 'payment', label: '결제 성공', evidenceSources: ['payment', 'admin'] },
});

const PII_KEY_RE = /^(name|email|phone|contact|message|address|resident|card|account|password|ip)$/i;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const SOURCES = new Set(['varis_chat', 'course_fit', 'g1', 'crm', 'payment', 'admin']);
const AUTHORITATIVE_SOURCES = new Set(['crm', 'payment', 'admin']);
const REQUIRED_EVIDENCE_KEYS = ['source', 'record_id', 'authoritative', 'verified_at'];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasPiiKey(value) {
  if (Array.isArray(value)) return value.some(hasPiiKey);
  if (!isPlainObject(value)) return false;
  return Object.entries(value).some(([key, child]) => PII_KEY_RE.test(key) || hasPiiKey(child));
}

function validIsoDate(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

export function validateConversionEvent(input) {
  const errors = [];
  if (!isPlainObject(input)) return { ok: false, promotable: false, errors: ['payload_object_required'] };
  if (hasPiiKey(input)) errors.push('pii_fields_forbidden');

  const eventName = typeof input.event_name === 'string' ? input.event_name.trim() : '';
  const definition = EVENT_DEFINITIONS[eventName];
  if (!definition) errors.push('unknown_event_name');

  const eventId = typeof input.event_id === 'string' ? input.event_id.trim() : '';
  const journeyId = typeof input.journey_id === 'string' ? input.journey_id.trim() : '';
  if (!ID_RE.test(eventId)) errors.push('event_id_invalid');
  if (!ID_RE.test(journeyId)) errors.push('journey_id_invalid');
  if (!validIsoDate(input.occurred_at)) errors.push('occurred_at_invalid');
  if (validIsoDate(input.occurred_at) && Date.parse(input.occurred_at) > Date.now() + 5 * 60 * 1000) errors.push('occurred_at_in_future');
  if (typeof input.source !== 'string' || !SOURCES.has(input.source)) errors.push('source_invalid');
  if (input.schema_version !== EVIDENCE_VERSION) errors.push('schema_version_invalid');

  const evidence = input.evidence;
  if (!isPlainObject(evidence)) {
    errors.push('evidence_object_required');
  } else {
    for (const key of REQUIRED_EVIDENCE_KEYS) if (!(key in evidence)) errors.push('evidence_' + key + '_required');
    if (typeof evidence.source !== 'string' || !AUTHORITATIVE_SOURCES.has(evidence.source)) errors.push('evidence_source_not_authoritative');
    if (definition && (!definition.evidenceSources || !definition.evidenceSources.includes(evidence.source))) errors.push('evidence_source_mismatch');
    if (!ID_RE.test(String(evidence.record_id || ''))) errors.push('evidence_record_id_invalid');
    if (evidence.authoritative !== true) errors.push('evidence_authoritative_required');
    if (!validIsoDate(evidence.verified_at)) errors.push('evidence_verified_at_invalid');
    if (validIsoDate(input.occurred_at) && validIsoDate(evidence.verified_at) && Date.parse(evidence.verified_at) < Date.parse(input.occurred_at)) errors.push('evidence_before_event');
  }

  const normalized = definition ? {
    schema_version: EVIDENCE_VERSION,
    event_id: eventId,
    journey_id: journeyId,
    event_name: eventName,
    stage: definition.stage,
    label: definition.label,
    occurred_at: input.occurred_at,
    source: input.source,
    evidence: evidence || null,
    metadata: isPlainObject(input.metadata) ? input.metadata : {},
  } : null;

  return { ok: errors.length === 0, promotable: errors.length === 0, errors, event: normalized };
}

export function isVerifiedConversionRecord(record) {
  const result = validateConversionEvent(record);
  return result.ok && result.promotable;
}
