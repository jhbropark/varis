import { openSessions, endTime } from './oneday-schedule.js';

export function showSchedule(sharedDate, refreshFormToken) {
  const select = document.getElementById('f_date');
  const form = document.getElementById('applyForm');
  const badge = document.getElementById('scheduleBadge');
  const status = document.getElementById('scheduleStatus');
  const linkBox = document.getElementById('linkBox');
  const closedBadge = badge.textContent;
  const closedStatus = status.textContent;
  const weekday = new Intl.DateTimeFormat('ko-KR', {weekday:'short', timeZone:'Asia/Seoul'});
  const label = s => `${s.date}(${weekday.format(endTime(s))}) ${s.start}–${s.end} · ${s.venue}`;

  function render() {
    const available = openSessions();
    const next = available[0];
    const selected = select.value || sharedDate;
    select.replaceChildren(new Option('선택하세요', ''));
    for (const s of available) select.add(new Option(label(s), s.date, false, s.date === selected));
    form.hidden = linkBox.hidden = !next;
    if (!document.getElementById('staffBox')) form.parentElement.hidden = !next;
    badge.textContent = next ? label(next) : closedBadge;
    status.textContent = next ? '신청 가능 일정: ' + label(next) : closedStatus;
    if (!next) {
      document.getElementById('submitBtn').disabled = true;
      return;
    }
    // Refresh stale tabs at the next KST closing time, within the browser timer limit.
    setTimeout(render, Math.min(2147483647, Math.max(1, endTime(next) - Date.now())));
  }
  render();
  if (!form.hidden) {
    document.getElementById('submitBtn').disabled = false;
    refreshFormToken();
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
    document.head.append(script);
  }
}
