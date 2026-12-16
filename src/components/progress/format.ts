export function fmt(key: string, locale: string, opts: Intl.DateTimeFormatOptions): string {
  const [y = 0, m = 1, d = 1] = key.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}
