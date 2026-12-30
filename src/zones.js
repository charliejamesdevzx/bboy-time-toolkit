import { civilToSeconds } from './civil.js';

/**
 * @typedef {'earlier' | 'later' | 'reject'} Disambiguation
 * @typedef {object} WallMatch what a wall-clock time means in one zone
 * @property {'unique' | 'gap' | 'overlap'} kind `gap` when clocks skipped the time, `overlap` when
 *   they showed it twice
 * @property {bigint[]} instants nanoseconds, earliest first: one when unique, otherwise two. In a
 *   gap they are the time read with the offset after the change and with the offset before it.
 * @property {number[]} offsets UTC offsets in seconds: before and after the change, or just the one
 */

const DAY = 86_400;
const NANO = 1_000_000_000n;
const ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,3}$/;
const MAX_ZONE_LENGTH = 64;

/**
 * Current names that Intl accepts but may list only under an older one, such as Asia/Katmandu.
 * They are added to the zone list when the running Node.js knows them.
 */
const RENAMED = [
  'Africa/Asmara',
  'America/Argentina/Buenos_Aires',
  'America/Indiana/Indianapolis',
  'America/Kentucky/Louisville',
  'America/Nuuk',
  'Asia/Ho_Chi_Minh',
  'Asia/Kathmandu',
  'Asia/Kolkata',
  'Asia/Yangon',
  'Atlantic/Faroe',
  'Europe/Kyiv',
  'Pacific/Chuuk',
  'Pacific/Kanton',
  'Pacific/Pohnpei',
  'UTC',
];

/** @type {Map<string, Intl.DateTimeFormat>} */
const formatters = new Map();

/** @param {string} zone */
function formatterFor(zone) {
  const cached = formatters.get(zone);
  if (cached) return cached;
  const shown = JSON.stringify(String(zone).slice(0, MAX_ZONE_LENGTH));
  // Some versions of Intl also take offsets such as "+05:30"; refusing them keeps results the same.
  if (typeof zone !== 'string' || zone.length > MAX_ZONE_LENGTH || !ZONE_NAME.test(zone)) {
    throw new RangeError(`${shown} is not an IANA time zone name`);
  }
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h23',
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
  } catch {
    throw new RangeError(`Unknown time zone ${shown}`);
  }
  // Zone names ignore case, so callers could otherwise grow this without limit.
  if (formatters.size >= 1000) formatters.clear();
  formatters.set(zone, formatter);
  return formatter;
}

/**
 * The zone's UTC offset at an instant, in seconds. Whole seconds matter: before standard time,
 * offsets were local mean time, such as -4:56:02 in New York.
 * @param {string} zone
 * @param {number} epochSeconds a whole number
 */
export function offsetAt(zone, epochSeconds) {
  /** @type {Record<string, string>} */
  const parts = {};
  for (const { type, value } of formatterFor(zone).formatToParts(epochSeconds * 1000)) {
    parts[type] = value;
  }
  const year = Number(parts.year);
  const wall = civilToSeconds({
    year: parts.era === 'BC' ? 1 - year : year,
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  });
  return wall - epochSeconds;
}

/**
 * Finds every instant at which clocks in the zone showed a wall time.
 * @param {bigint} wall the wall time as nanoseconds, computed as if it were UTC
 * @param {string} zone
 * @returns {WallMatch}
 */
export function matchWall(wall, zone) {
  // Offsets change on whole seconds, so the fraction plays no part in the search.
  const fraction = ((wall % NANO) + NANO) % NANO;
  const seconds = Number((wall - fraction) / NANO);
  // No offset exceeds 16 hours, so the true instant lies within a day of the wall time read as
  // UTC. Offsets sampled across that window include those on both sides of any change in it.
  const samples = [-DAY, -DAY / 2, 0, DAY / 2, DAY].map((shift) => offsetAt(zone, seconds + shift));
  const candidates = [...new Set(samples)];
  const instant = (/** @type {number} */ offset) => BigInt(seconds - offset) * NANO + fraction;

  // A larger offset means an earlier instant.
  const valid = candidates
    .filter((offset) => offsetAt(zone, seconds - offset) === offset)
    .sort((a, b) => b - a);
  if (valid.length > 0) {
    const kind = valid.length === 1 ? 'unique' : 'overlap';
    return { kind, instants: valid.map(instant), offsets: valid };
  }

  // In a gap, reading the time with the offset from before lands after the change, and vice versa.
  for (const before of candidates) {
    const after = offsetAt(zone, seconds - before);
    if (after > before && offsetAt(zone, seconds - after) === before) {
      return { kind: 'gap', instants: [instant(after), instant(before)], offsets: [before, after] };
    }
  }
  throw new RangeError(`Cannot place this wall time in ${zone}`);
}

/**
 * Lists IANA zone names, optionally those containing some text. Case and spaces are forgiving.
 * @param {string} [filter]
 * @returns {string[]}
 */
export function listZones(filter = '') {
  const known = RENAMED.filter((zone) => {
    try {
      formatterFor(zone);
      return true;
    } catch {
      return false;
    }
  });
  const wanted = filter.trim().toLowerCase().replaceAll(' ', '_');
  return [...new Set([...Intl.supportedValuesOf('timeZone'), ...known])]
    .filter((zone) => zone.toLowerCase().includes(wanted))
    .sort();
}
