import { civilToSeconds, daysInMonth } from './civil.js';
import { matchWall, offsetAt } from './zones.js';

export { listZones } from './zones.js';

/**
 * @typedef {import('./zones.js').Disambiguation} Disambiguation
 * @typedef {import('./zones.js').WallMatch} WallMatch
 * @typedef {'s' | 'ms' | 'us' | 'ns'} UnixUnit
 * @typedef {{ kind: 'instant', ns: bigint, offset: number }} ParsedInstant offset in seconds
 * @typedef {{ kind: 'wall', wall: bigint }} ParsedWall nanoseconds, computed as if it were UTC
 */

/** Text that is not a time this library accepts. */
export class TimeError extends Error {
  /** @param {string} text @param {string} reason */
  constructor(text, reason) {
    super(`Invalid time ${JSON.stringify(text.slice(0, 60))}: ${reason}`);
    this.name = 'TimeError';
    this.reason = reason;
  }
}

/** A wall time that a zone skipped or repeated, when no choice between the two was made. */
export class AmbiguousTimeError extends Error {
  /** @param {string} message @param {WallMatch} match */
  constructor(message, match) {
    super(message);
    this.name = 'AmbiguousTimeError';
    this.match = match;
  }
}

const NANO = 1_000_000_000n;
/** 0000-01-01T00:00:00Z to 9999-12-31T23:59:59.999999999Z, the years ISO 8601 writes in 4 digits. */
const MIN_NS = -62_167_219_200n * NANO;
const MAX_NS = 253_402_300_800n * NANO - 1n;

/** Nanoseconds in each unit, with the decimals that still make whole nanoseconds. */
const UNITS = new Map([
  ['s', { size: NANO, decimals: 9 }],
  ['ms', { size: 1_000_000n, decimals: 6 }],
  ['us', { size: 1000n, decimals: 3 }],
  ['ns', { size: 1n, decimals: 0 }],
]);
/** @type {readonly Disambiguation[]} */
export const DISAMBIGUATIONS = ['earlier', 'later', 'reject'];

const UNIX = /^(-?)(\d{1,30})(?:\.(\d{1,9}))?$/;
const ISO =
  /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,9}))?)?(Z|[+-]\d\d:\d\d(?::\d\d)?)?)?$/;

/** @param {bigint} ns */
function checkRange(ns) {
  if (ns < MIN_NS || ns > MAX_NS) throw new RangeError('Time is outside the years 0000 to 9999');
  return ns;
}

/**
 * Picks the unit of a Unix timestamp from its size: below 1e11 seconds, below 1e14 milliseconds,
 * below 1e17 microseconds, otherwise nanoseconds. That is right for every date from March 1973
 * to the year 5138, and wrong for finer units closer to 1970, so state the unit when you know it.
 * @param {string} text
 * @returns {UnixUnit}
 */
export function detectUnixUnit(text) {
  const match = UNIX.exec(text);
  if (!match) throw new TimeError(text, 'not a decimal number');
  const digits = (match[2] ?? '').replace(/^0+/, '').length;
  if (digits <= 11) return 's';
  if (digits <= 14) return 'ms';
  return digits <= 17 ? 'us' : 'ns';
}

/**
 * Reads a Unix timestamp exactly, without floating point.
 * @param {string} text such as "1700000000.5" or "-1"
 * @param {UnixUnit} [unit] detected from the size when omitted
 * @returns {bigint} nanoseconds since 1970
 */
export function parseUnix(text, unit) {
  const match = UNIX.exec(text);
  if (!match) throw new TimeError(text, 'not a decimal number');
  const scale = UNITS.get(unit ?? detectUnixUnit(text));
  if (!scale) throw new RangeError(`Unit must be one of: ${[...UNITS.keys()].join(', ')}`);
  const [, sign, whole = '', fraction = ''] = match;
  if (fraction.length > scale.decimals) {
    throw new TimeError(text, 'more precise than one nanosecond');
  }
  const size = BigInt(whole) * scale.size + BigInt(fraction.padEnd(scale.decimals, '0') || '0');
  return checkRange(sign ? -size : size);
}

/**
 * Reads an ISO 8601 calendar date and time. With "Z" or an offset it is an instant; without one it
 * is a wall time, which means nothing until a zone is chosen. A date alone is midnight wall time.
 * @param {string} text
 * @returns {ParsedInstant | ParsedWall}
 */
export function parseIso(text) {
  if (typeof text !== 'string') throw new TypeError('A time must be a string');
  /** @param {string} reason @returns {never} */
  const fail = (reason) => {
    throw new TimeError(text, reason);
  };
  const match = ISO.exec(text);
  if (!match) return fail('expected YYYY-MM-DDTHH:MM[:SS[.fraction]] with an optional Z or ±HH:MM');
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = match
    .slice(1, 7)
    .map((part) => Number(part ?? 0));
  if (month < 1 || month > 12) fail(`there is no month ${month}`);
  if (day < 1 || day > daysInMonth(year, month)) fail(`that month has no day ${day}`);
  if (hour > 23) fail('hours go from 00 to 23');
  if (minute > 59) fail('minutes go from 00 to 59');
  if (second === 60) fail('leap seconds have no Unix time and are not supported');
  if (second > 59) fail('seconds go from 00 to 59');

  const seconds = civilToSeconds({ year, month, day, hour, minute, second });
  const wall = BigInt(seconds) * NANO + BigInt((match[7] ?? '').padEnd(9, '0'));
  const zone = match[8];
  if (zone === undefined) return { kind: 'wall', wall };
  let offset = 0;
  if (zone !== 'Z') {
    const [h = 0, m = 0, s = 0] = zone.slice(1).split(':').map(Number);
    if (h > 23 || m > 59 || s > 59) fail('offset is out of range');
    offset = (h * 3600 + m * 60 + s) * (zone.startsWith('-') ? -1 : 1);
  }
  return { kind: 'instant', ns: checkRange(wall - BigInt(offset) * NANO), offset };
}

/** @param {number} offset seconds east of UTC @returns {string} such as "+05:45" or "-04:56:02" */
export function formatOffset(offset) {
  const size = Math.abs(offset);
  const fields = [Math.floor(size / 3600), Math.floor(size / 60) % 60];
  if (size % 60 !== 0) fields.push(size % 60);
  return (offset < 0 ? '-' : '+') + fields.map((field) => String(field).padStart(2, '0')).join(':');
}

/** Splits into whole seconds, rounding down, and the rest. @param {bigint} ns */
function split(ns) {
  const fraction = ((ns % NANO) + NANO) % NANO;
  return { seconds: Number((ns - fraction) / NANO), fraction };
}

/**
 * Writes an instant as ISO 8601. The fraction has 0, 3, 6 or 9 digits, as many as are needed.
 * @param {bigint} ns nanoseconds since 1970
 * @param {string} [zone] an IANA name; without one the result is in UTC and ends in "Z"
 * @returns {string}
 */
export function formatIso(ns, zone) {
  const { seconds, fraction } = split(checkRange(ns));
  const offset = zone === undefined ? 0 : offsetAt(zone, seconds);
  checkRange(ns + BigInt(offset) * NANO);
  const clock = new Date((seconds + offset) * 1000).toISOString().slice(0, 19);
  const digits = fraction
    .toString()
    .padStart(9, '0')
    .replace(/(?:000){1,3}$/, '');
  return `${clock}${digits && `.${digits}`}${zone === undefined ? 'Z' : formatOffset(offset)}`;
}

/**
 * Writes an instant as a Unix timestamp, exactly, with a decimal part only when there is one.
 * @param {bigint} ns
 * @param {UnixUnit} unit
 */
export function formatUnix(ns, unit) {
  const scale = UNITS.get(unit);
  if (!scale) throw new RangeError(`Unit must be one of: ${[...UNITS.keys()].join(', ')}`);
  const size = ns < 0n ? -ns : ns;
  const rest = size % scale.size;
  const decimals = rest === 0n ? '' : rest.toString().padStart(scale.decimals, '0');
  const fraction = decimals && `.${decimals.replace(/0+$/, '')}`;
  return `${ns < 0n ? '-' : ''}${size / scale.size}${fraction}`;
}

/** @param {number} seconds a positive length of time */
function describeLength(seconds) {
  const units = /** @type {const} */ ([
    [Math.floor(seconds / 3600), 'h'],
    [Math.floor(seconds / 60) % 60, 'min'],
    [seconds % 60, 's'],
  ]);
  return units
    .filter(([count]) => count > 0)
    .map(([count, name]) => `${count} ${name}`)
    .join(' ');
}

/**
 * Says in one sentence why a wall time is not a single instant.
 * @param {WallMatch} match one whose kind is `gap` or `overlap`
 * @param {string} zone
 */
export function describeMatch({ kind, offsets: [first = 0, second = 0] }, zone) {
  const length = describeLength(Math.abs(first - second));
  const change = `UTC offset ${formatOffset(first)} to ${formatOffset(second)}`;
  return kind === 'gap'
    ? `this time does not exist in ${zone}: clocks skipped ${length} (${change})`
    : `this time happens twice in ${zone}: clocks went back ${length} (${change})`;
}

/**
 * Turns a wall time in a zone into an instant. When clocks skipped or repeated the time, `earlier`
 * and `later` pick one of the two readings, and `reject`, the default, throws AmbiguousTimeError.
 * @param {string} text ISO 8601 without an offset
 * @param {string} zone
 * @param {{ disambiguation?: Disambiguation }} [options]
 * @returns {{ ns: bigint, match: WallMatch }}
 */
export function wallToInstant(text, zone, { disambiguation = 'reject' } = {}) {
  if (!DISAMBIGUATIONS.includes(disambiguation)) {
    throw new RangeError(`Disambiguation must be one of: ${DISAMBIGUATIONS.join(', ')}`);
  }
  const parsed = parseIso(text);
  if (parsed.kind !== 'wall') throw new TimeError(text, 'it already has a UTC offset');
  const match = matchWall(parsed.wall, zone);
  if (match.kind !== 'unique' && disambiguation === 'reject') {
    const message = describeMatch(match, zone);
    throw new AmbiguousTimeError(`${message[0]?.toUpperCase()}${message.slice(1)}`, match);
  }
  const ns = disambiguation === 'later' ? match.instants.at(-1) : match.instants[0];
  return { ns: checkRange(ns ?? 0n), match };
}
