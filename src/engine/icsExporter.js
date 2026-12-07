/**
 * Export .ics hors-ligne des tâches d'entretien et des rappels Planter / Récolter vers Google Agenda.
 */

function pad2(n) {
  return String(n).padStart(2, '0');
}

function triggerIcsDownload(lines, filename) {
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTasksIcs(tasks = [], year = new Date().getFullYear()) {
  const active = tasks.filter((t) => !t.done);
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LAppliJardin//FR',
    'CALSCALE:GREGORIAN',
  ];

  active.forEach((t, idx) => {
    const month = Math.max(1, Math.min(12, Number(t.dueMonth) || new Date().getMonth() + 1));
    const dayStr = `${year}${pad2(month)}10`;
    const nextDayStr = `${year}${pad2(month)}11`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:jardin-task-${t.id || idx}-${year}@appli-jardin.local`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${dayStr}`,
      `DTEND;VALUE=DATE:${nextDayStr}`,
      `SUMMARY:🌱 ${(t.title || 'Tâche jardin').replace(/\n/g, ' ')}`,
      `DESCRIPTION:Rappel L'Appli Jardin`,
      'END:VEVENT'
    );
  });

  lines.push('END:VCALENDAR');
  triggerIcsDownload(lines, `appli-jardin-entretien-${year}.ics`);
}

export function downloadRemindersIcs(reminders = [], year = new Date().getFullYear()) {
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LAppliJardin//FR',
    'CALSCALE:GREGORIAN',
  ];

  reminders.forEach((r, idx) => {
    const month = Math.max(1, Math.min(12, Number(r.monthNum) || new Date().getMonth() + 1));
    const dayStr = `${year}${pad2(month)}05`;
    const nextDayStr = `${year}${pad2(month)}06`;
    const summary = `${r.badge} ${r.plant?.name || ''}${r.variety ? ` (${r.variety})` : ''} — ${r.verb}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:jardin-rem-${r.id || idx}-${year}@appli-jardin.local`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${dayStr}`,
      `DTEND;VALUE=DATE:${nextDayStr}`,
      `SUMMARY:${summary.replace(/\n/g, ' ')}`,
      `DESCRIPTION:Zone : ${r.sourceLabel} — L'Appli Jardin`,
      'END:VEVENT'
    );
  });

  lines.push('END:VCALENDAR');
  triggerIcsDownload(lines, `appli-jardin-rappels-planter-recolter-${year}.ics`);
}
