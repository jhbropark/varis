// Only add announced sessions. Keep past records; update static FAQ, schema and llms-full together.
const sessions = [
  {date:'2026-11-29', archived:true}, // Former API entry without published hours on this page.
  {date:'2026-12-13', start:'13:00', end:'16:00', venue:'상암 DDMC'}
];

export function endTime(session) {
  return Date.parse(session.date + 'T' + session.end + ':00+09:00');
}

export function openSessions(now = Date.now()) {
  return sessions.filter(s => !s.archived && endTime(s) > now)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function isOpenDate(date, now = Date.now()) {
  return openSessions(now).some(s => s.date === date);
}
