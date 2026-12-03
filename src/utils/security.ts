export function sanitizeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function clampString(value: string | undefined | null, maxLen: number): string {
  if (!value) return '';
  return value.trim().slice(0, maxLen);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase().slice(0, 160);
}

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function buildDeterministicTrackingId(
  targetKind: 'material' | 'folder' | 'link',
  targetId: string,
  studentEmail: string
): string {
  const norm = normalizeEmail(studentEmail);
  let hash = 2166136261;
  for (let i = 0; i < norm.length; i++) {
    hash ^= norm.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const emailHash = (hash >>> 0).toString(36);
  const cleanTarget = targetId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return `trk_${targetKind}_${cleanTarget}_${emailHash}`.slice(0, 120);
}

export function sanitizeHtmlForSandbox(rawHtml: string): string {
  if (!rawHtml) return '';
  let cleaned = rawHtml
    // Remove dangerous active/embedded tags completely
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '')
    .replace(/<embed\b[^>]*>/gi, '')
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '')
    // Strip inline event handlers like onclick="..."
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // Strip javascript: / vbscript: / data:text/html URIs
    .replace(/(href|src|action|xlink:href)\s*=\s*(["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html):[^"']*\2/gi, '$1="#"');

  const trimmed = cleaned.trim();
  const hasFullDoc = /^<!doctype\s+html/i.test(trimmed) || /<html[\s>]/i.test(trimmed);
  if (hasFullDoc) {
    return trimmed.slice(0, 149000);
  }

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 24px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    background: #ffffff;
    color: #0f172a;
    line-height: 1.65;
  }
  h1, h2, h3 { color: #1e1b4b; margin-top: 0; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th, td { border: 1px solid #cbd5e1; padding: 10px 12px; text-align: left; }
  th { background: #f1f5f9; }
  .card, .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 14px 0; }
  code, pre { background: #f1f5f9; border-radius: 6px; padding: 2px 6px; }
  img { max-width: 100%; height: auto; border-radius: 8px; }
</style>
</head>
<body>${trimmed}</body>
</html>`.slice(0, 149000);
}

export function buildWhatsAppUrl(phone: string | undefined, message: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  let normalized = digits;
  if (digits.length === 10 || digits.length === 11) {
    normalized = `55${digits}`;
  }
  const encoded = encodeURIComponent(message);
  return normalized.length >= 10
    ? `https://wa.me/${normalized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

const ICS_WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

function escapeIcsText(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function toIcsLocalStamp(dateStr: string, timeStr: string, addMinutes = 0): string {
  const [y, m, d] = (dateStr || '2026-01-01').split('-').map((n) => Number(n) || 1);
  const [hh, mm] = (timeStr || '18:00').split(':').map((n) => Number(n) || 0);
  const dt = new Date(y, m - 1, d, hh, mm + addMinutes, 0);
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}T${pad(dt.getHours())}${pad(dt.getMinutes())}00`;
}

export interface IcsLessonPayload {
  id?: string;
  title: string;
  date: string;
  time: string;
  durationMin?: number;
  topic?: string;
  meetingUrl?: string;
  notes?: string;
  scheduleType?: string;
  recurrenceDays?: number[];
  className?: string;
  studentNames?: string[];
}

function buildIcsEventBlock(lesson: IcsLessonPayload): string {
  const dur = Math.max(15, Number(lesson.durationMin || 60));
  const dtStart = toIcsLocalStamp(lesson.date, lesson.time, 0);
  const dtEnd = toIcsLocalStamp(lesson.date, lesson.time, dur);
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const uid = `${(lesson.id || generateSafeId('ics')).replace(/[^a-zA-Z0-9_-]/g, '')}@teacherhubpro.app`;

  const descParts = [
    lesson.className ? `Turma: ${lesson.className}` : '',
    lesson.studentNames?.length ? `Alunos: ${lesson.studentNames.join(', ')}` : '',
    lesson.topic ? `Tema: ${lesson.topic}` : '',
    lesson.meetingUrl ? `Sala online: ${lesson.meetingUrl}` : '',
    lesson.notes ? `Observacoes: ${lesson.notes}` : '',
  ].filter(Boolean);

  const lines = [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${nowStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(lesson.title)}`,
  ];

  if (descParts.length > 0) {
    lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`);
  }
  if (lesson.meetingUrl && sanitizeUrl(lesson.meetingUrl)) {
    lines.push(`LOCATION:${escapeIcsText(lesson.meetingUrl)}`);
  }
  if (lesson.scheduleType === 'weekly_fixed' && lesson.recurrenceDays && lesson.recurrenceDays.length > 0) {
    const byDay = lesson.recurrenceDays
      .filter((d) => d >= 0 && d <= 6)
      .map((d) => ICS_WEEKDAYS[d])
      .join(',');
    if (byDay) {
      lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${byDay};COUNT=12`);
    }
  }
  lines.push('END:VEVENT');
  return lines.join('\r\n');
}

export function downloadLessonIcs(lesson: IcsLessonPayload) {
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Teacher Hub Pro//Schedule//PT',
    'CALSCALE:GREGORIAN',
    buildIcsEventBlock(lesson),
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeFile = lesson.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'aula';
  anchor.href = url;
  anchor.download = `aula-${safeFile}-${lesson.date}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function downloadScheduleCollectionIcs(label: string, lessons: IcsLessonPayload[]) {
  if (lessons.length === 0) return;
  const events = lessons.map((l) => buildIcsEventBlock(l)).join('\r\n');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Teacher Hub Pro//Schedule//PT',
    'CALSCALE:GREGORIAN',
    events,
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeFile = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'agenda';
  anchor.href = url;
  anchor.download = `agenda-${safeFile}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function formatCurrencyBRL(amount: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatDateBR(dateStr?: string): string {
  if (!dateStr) return '—';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

export function formatIsoShortBR(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return formatDateBR(iso);
  return dt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
