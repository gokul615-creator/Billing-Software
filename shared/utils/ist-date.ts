const IST_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Returns the calendar date (`YYYY-MM-DD`) in Indian Standard Time (`Asia/Kolkata`).
 */
export function getIstCalendarDate(date: Date = new Date()): string {
  return IST_FORMATTER.format(date);
}

/**
 * Returns the exact UTC instant for `00:00:00.000+05:30` of the given IST calendar date.
 * Accepts either `YYYY-MM-DD` or an ISO timestamp (first converted to its IST calendar date if full timestamp).
 */
export function getIstDayStart(dateOrIso: string): Date {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(dateOrIso.trim())
    ? dateOrIso.trim()
    : getIstCalendarDate(new Date(dateOrIso));
  return new Date(`${day}T00:00:00.000+05:30`);
}

/**
 * Returns the exact UTC instant for `23:59:59.999+05:30` of the given IST calendar date.
 */
export function getIstDayEnd(dateOrIso: string): Date {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(dateOrIso.trim())
    ? dateOrIso.trim()
    : getIstCalendarDate(new Date(dateOrIso));
  return new Date(`${day}T23:59:59.999+05:30`);
}

/**
 * Groups an ISO timestamp into `'YYYY-MM-DD'`, `'YYYY-MM'`, or `'YYYY'` in Indian Standard Time (`Asia/Kolkata`).
 */
export function formatIstPeriodKey(iso: string, groupBy: 'DAY' | 'MONTH' | 'YEAR'): string {
  const parsed = new Date(iso);
  const istDay = Number.isNaN(parsed.getTime()) ? iso.slice(0, 10) : getIstCalendarDate(parsed);
  if (groupBy === 'YEAR') return istDay.slice(0, 4);
  if (groupBy === 'MONTH') return istDay.slice(0, 7);
  return istDay;
}
