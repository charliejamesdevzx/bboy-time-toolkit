/**
 * Calendar arithmetic in the proleptic Gregorian calendar, as ISO 8601 uses.
 * @typedef {{ year: number, month: number, day: number, hour: number, minute: number, second: number }} Civil
 */

/** @param {number} year */
const isLeap = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** @param {number} year @param {number} month from 1 to 12 */
export function daysInMonth(year, month) {
  if (month === 2) return isLeap(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Seconds since 1970, reading the fields as UTC. @param {Civil} civil already checked fields */
export function civilToSeconds({ year, month, day, hour, minute, second }) {
  // Date.UTC would read years 0 to 99 as 1900 to 1999.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second);
  return date.getTime() / 1000;
}
