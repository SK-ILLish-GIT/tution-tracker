// Platform-wide dates use IST. Tuition screens use the IANA zone from the session.
export const PLATFORM_ZONE = 'Asia/Kolkata';

export function dateKey(timeZone: string, instant: string | number = Date.now()): string {
  return new Date(instant).toLocaleDateString('sv-SE', { timeZone });
}

export function clock(instant: string, timeZone: string): string {
  return new Date(instant).toLocaleTimeString('en-IN', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function weekdayTime(
  instant: string,
  timeZone: string,
  weekday: 'long' | 'short' = 'short',
) {
  return new Date(instant).toLocaleString('en-IN', {
    timeZone,
    weekday,
    hour: 'numeric',
    minute: '2-digit',
  });
}

// A date without a time is a calendar label, not an instant. Use UTC for arithmetic
// so device offsets and daylight saving transitions cannot move it to another day.
export function addDays(day: string, offset: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function addMonths(month: string, offset: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function weekOf(day: string): string[] {
  const sinceMonday = (new Date(day).getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => addDays(day, i - sinceMonday));
}

export function dayLabel(day: string): string {
  return new Date(day).toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}
