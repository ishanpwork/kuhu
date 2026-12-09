/**
 * Pure local YYYY-MM-DD date utilities (no UTC midnight drift).
 */

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function addDays(key: string, days: number): string {
  const dt = parseDateKey(key);
  dt.setDate(dt.getDate() + days);
  return toDateKey(dt);
}

export function diffDays(fromKey: string, toKey: string): number {
  const a = parseDateKey(fromKey);
  const b = parseDateKey(toKey);
  const msPerDay = 86_400_000;
  return Math.round((b.getTime() - a.getTime()) / msPerDay);
}

export function todayKey(): string {
  return toDateKey(new Date());
}

export function formatShortDate(key: string): string {
  const dt = parseDateKey(key);
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDateRangeNoYear(minKey: string, maxKey: string): string {
  if (minKey === maxKey) return formatShortDate(minKey);
  const a = parseDateKey(minKey);
  const b = parseDateKey(maxKey);
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
    const month = a.toLocaleDateString(undefined, { month: 'short' });
    return `${a.getDate()}–${b.getDate()} ${month}`;
  }
  return `${formatShortDate(minKey)} – ${formatShortDate(maxKey)}`;
}

export function formatMonthYear(year: number, monthIndex: number): string {
  const dt = new Date(year, monthIndex, 1, 12, 0, 0, 0);
  return dt.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function getMonthMatrix(year: number, monthIndex: number): Array<string | null> {
  const firstDay = new Date(year, monthIndex, 1, 12, 0, 0, 0);
  const startWeekday = firstDay.getDay(); // 0 = Sun
  const daysInMonth = new Date(year, monthIndex + 1, 0, 12, 0, 0, 0).getDate();

  const cells: Array<string | null> = [];
  for (let i = 0; i < startWeekday; i += 1) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(toDateKey(new Date(year, monthIndex, day, 12, 0, 0, 0)));
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

export function getWeekStrip(centerKey: string): string[] {
  const dates: string[] = [];
  for (let offset = -3; offset <= 3; offset += 1) {
    dates.push(addDays(centerKey, offset));
  }
  return dates;
}

export function getScrollableCalendarStrip(
  centerKey: string,
  daysBefore = 45,
  daysAfter = 45
): string[] {
  const dates: string[] = [];
  for (let offset = -daysBefore; offset <= daysAfter; offset += 1) {
    dates.push(addDays(centerKey, offset));
  }
  return dates;
}
