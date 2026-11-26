export function parseCustomDate(dateStr) {
  const [day, monthStr, year] = dateStr.split(' ');
  const month = [
    'Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'
  ].indexOf(monthStr);
  return new Date(Number(year), month, Number(day));
}

export function formatReadableDateTime(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';

  const pad = (val) => String(val).padStart(2, '0');
  const day = pad(d.getDate());
  const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const month = monthNames[d.getMonth()];
  const year = d.getFullYear();

  return `${day}-${month}-${year}`;
}

const IST_OFFSET = '+05:30';
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/**
 * Parses a report boundary in IST.
 * Accepts `YYYY-MM-DD` (whole day) or `YYYY-MM-DDTHH:mm[:ss]` (exact time).
 * `isEnd` makes the boundary inclusive: end of day / end of minute / end of second.
 */
const parseIstBoundary = (value, isEnd) => {
  const str = String(value || '').trim();

  if (DATE_ONLY_REGEX.test(str)) {
    return new Date(`${str}T${isEnd ? '23:59:59.999' : '00:00:00.000'}${IST_OFFSET}`);
  }

  if (DATE_TIME_REGEX.test(str)) {
    const hasSeconds = str.length > 16;
    const suffix = hasSeconds
      ? (isEnd ? '.999' : '.000')
      : (isEnd ? ':59.999' : ':00.000');
    return new Date(`${str}${suffix}${IST_OFFSET}`);
  }

  return null;
};

/**
 * Builds an inclusive { start, end } range for reports from query params.
 * Returns { error } when the input is missing or invalid.
 */
export function parseReportDateRange(startValue, endValue) {
  if (!startValue || !endValue) {
    return { error: 'startDate and endDate are required' };
  }

  const start = parseIstBoundary(startValue, false);
  const end = parseIstBoundary(endValue, true);

  if (!start || Number.isNaN(start.getTime()) || !end || Number.isNaN(end.getTime())) {
    return { error: 'startDate and endDate must be YYYY-MM-DD or YYYY-MM-DDTHH:mm' };
  }

  if (start > end) {
    return { error: 'startDate must be before endDate' };
  }

  return { start, end };
}

/** Formats a date as `DD-Mon-YYYY hh:mm AM/PM` in IST, independent of server timezone. */
export function formatIstDateTime(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';

  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
      .formatToParts(d)
      .map(({ type, value }) => [type, value])
  );

  return `${parts.day}-${parts.month}-${parts.year} ${parts.hour}:${parts.minute} ${String(parts.dayPeriod).toUpperCase()}`;
}

/** Human label for a report boundary query value (`YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`). */
export function formatReportBoundaryLabel(value) {
  return String(value || '').trim().replace('T', ' ');
}
