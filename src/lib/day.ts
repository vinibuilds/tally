const pad = (n: number) => String(n).padStart(2, "0");

export function parseClock(hhmm: string): number {
  const [h = "0", m = "0"] = hhmm.split(":");
  return Number(h) * 60 + Number(m);
}

export function minutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

function keyOf(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Day key (YYYY-MM-DD) a moment belongs to; before `dayStart` it is still the previous day. */
export function dayKey(d: Date, dayStart: string): string {
  const base = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (minutesOfDay(d) < parseClock(dayStart)) base.setDate(base.getDate() - 1);
  return keyOf(base.getFullYear(), base.getMonth() + 1, base.getDate());
}

function utc(key: string): Date {
  const [y = 0, m = 1, d = 1] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(key: string, n: number): string {
  const d = utc(key);
  d.setUTCDate(d.getUTCDate() + n);
  return keyOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(key: string): number {
  return utc(key).getUTCDay();
}

export function dayLabel(key: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(utc(key));
}
