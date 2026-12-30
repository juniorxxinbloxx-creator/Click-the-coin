const SUFFIXES = [
  '',
  'K',
  'M',
  'B',
  'T',
  'Qa',
  'Qi',
  'Sx',
  'Sp',
  'Oc',
  'No',
  'Dc',
];

export function formatMoney(value: number, compact = true): string {
  if (!Number.isFinite(value) || value <= 0) {
    return '$0.00';
  }
  if (value < 1000) {
    return `$${value.toFixed(2)}`;
  }
  if (!compact) {
    return `$${value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  let tier = 0;
  let scaled = value;
  while (scaled >= 1000 && tier < SUFFIXES.length - 1) {
    scaled /= 1000;
    tier += 1;
  }

  if (scaled >= 1000) {
    return `$${value.toExponential(2)}`;
  }

  const decimals = scaled >= 100 ? 1 : 2;
  return `$${scaled.toFixed(decimals)}${SUFFIXES[tier]}`;
}

export function formatWhole(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value < 10000) return Math.floor(value).toLocaleString('en-US');

  let tier = 0;
  let scaled = value;
  while (scaled >= 1000 && tier < SUFFIXES.length - 1) {
    scaled /= 1000;
    tier += 1;
  }
  return `${scaled.toFixed(scaled >= 100 ? 1 : 2)}${SUFFIXES[tier]}`;
}

export function formatRate(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0.00/sec';
  if (value < 1) return `$${value.toFixed(2)}/sec`;
  if (value < 1000) {
    return `$${value.toFixed(value % 1 === 0 ? 0 : 2)}/sec`;
  }
  return `${formatMoney(value)}/sec`;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function getUtcDateKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPreviousUtcDateKey(date = new Date()): string {
  const prev = new Date(date.getTime() - 24 * 60 * 60 * 1000);
  return getUtcDateKey(prev);
}
