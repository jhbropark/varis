import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const load = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('피드백 세션은 일정·권리 확정 전 수집이나 검색 노출을 열지 않는다', () => {
  const draft = load('feedback-session-draft.html');
  assert.match(draft, /noindex,nofollow,noarchive/);
  assert.doesNotMatch(draft, /<form\b|<input[^>]*type=["']file|fetch\(|generate_lead/);
  assert.match(draft, /type="button" disabled/);
  assert.match(draft, /세션 진행과 회신에 필요한 개인정보/);
  assert.match(draft, /작업물의 외부 공개 사용 동의/);
  assert.match(draft, /확정되기 전에는 신청을 받지 않습니다/);
  assert.doesNotMatch(load('index.html'), /feedback-session-draft\.html/);
  assert.doesNotMatch(load('sitemap.xml'), /feedback-session-draft\.html/);
});
