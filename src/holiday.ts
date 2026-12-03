// Holiday names for a calendar date. Lowercase names, safe for share cards.

const FIXED: Record<string, string> = {
  "01-01": "new year's day",
  "02-14": "valentine's day",
  "10-31": "halloween",
  "12-24": "christmas eve",
  "12-25": "christmas",
  "12-31": "new year's eve",
};

/** Easter Sunday (Gregorian), from the anonymous computus. Month is 1..12. */
export function easter(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

/** US Thanksgiving: the fourth Thursday of November. Returns the day of month. */
export function thanksgiving(year: number): number {
  const nov1 = new Date(Date.UTC(year, 10, 1)).getUTCDay(); // 0 = Sunday
  const firstThursday = 1 + ((4 - nov1 + 7) % 7);
  return firstThursday + 21;
}

/** The holiday on a YYYY-MM-DD date, or null. */
export function holidayName(date: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const fixed = FIXED[`${m[2]}-${m[3]}`];
  if (fixed) return fixed;
  if (month === 11 && day === thanksgiving(year)) return "thanksgiving";
  const e = easter(year);
  if (month === e.month && day === e.day) return "easter";
  return null;
}
