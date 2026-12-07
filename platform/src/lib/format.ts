const relativeFormatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

/** Compact "3 min ago" / "in 2 h" style text for timestamps shown in summaries. */
export function relativeTime(value: Date | string | null | undefined, now = Date.now()): string {
  if (!value) return 'never';
  const seconds = Math.round((new Date(value).getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return 'just now';
  if (abs < 3600) return relativeFormatter.format(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return relativeFormatter.format(Math.round(seconds / 3600), 'hour');
  return relativeFormatter.format(Math.round(seconds / 86_400), 'day');
}

/** Human uptime such as "12d 4h" or "35m". */
export function uptime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return 'Unknown';
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

const gigabytes = new Intl.NumberFormat(undefined, {
  style: 'unit',
  unit: 'gigabyte',
  maximumFractionDigits: 1
});

export function formatGigabytes(bytes: number): string {
  return gigabytes.format(bytes / 1_000_000_000);
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}
