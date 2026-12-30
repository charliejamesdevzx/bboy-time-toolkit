#!/usr/bin/env node
import { parseArgs } from 'node:util';
import {
  AmbiguousTimeError,
  DISAMBIGUATIONS,
  describeMatch,
  detectUnixUnit,
  formatIso,
  formatUnix,
  listZones,
  parseIso,
  parseUnix,
  wallToInstant,
} from '../src/index.js';

const HELP = `Usage:
  bboy-time-toolkit convert <time> [--from <zone>] [--to <zone>]... [options]
  bboy-time-toolkit now [--to <zone>]...
  bboy-time-toolkit zones [filter]

<time> is a Unix timestamp or ISO 8601, such as 2024-03-10T02:30 or 2024-03-10T07:30Z.

  --from <zone>             Zone of a time written without a UTC offset (required for one)
  --to <zone>               Also show the time in this IANA zone; may be repeated
  --unit <s|ms|us|ns>       Unit of a Unix timestamp (default: judged from its size)
  --disambiguation <how>    For a time that clocks skipped or repeated:
                            earlier, later or reject (default)
  -h, --help                Show this help

Exit codes: 0 success, 1 skipped or repeated time or no matching zone, 2 usage error or invalid time`;

/** @typedef {import('../src/index.js').UnixUnit} UnixUnit */

/** @type {readonly UnixUnit[]} */
const UNITS = ['s', 'ms', 'us', 'ns'];

/** @param {string} message @param {number} code */
function stop(message, code) {
  console.error(message);
  process.exitCode = code;
}

/**
 * @template {string} T
 * @param {string} option
 * @param {string | undefined} value
 * @param {readonly T[]} allowed
 * @returns {T | undefined}
 */
function choose(option, value, allowed) {
  if (value === undefined) return undefined;
  const found = allowed.find((item) => item === value);
  if (!found) throw new Error(`--${option} must be one of: ${allowed.join(', ')}`);
  return found;
}

/** @param {bigint} ns @param {string[]} zones */
function print(ns, zones) {
  // Format everything first, so that an unknown zone prints nothing.
  const rows = [['UTC', formatIso(ns)]];
  for (const zone of zones) rows.push([zone, formatIso(ns, zone)]);
  rows.push(['Unix s', formatUnix(ns, 's')], ['Unix ms', formatUnix(ns, 'ms')]);
  const width = Math.max(...rows.map(([label = '']) => label.length));
  for (const [label = '', value] of rows) console.log(`${label.padEnd(width)}  ${value}`);
}

/**
 * @param {string} time
 * @param {{ from?: string, to?: string[], unit?: string, disambiguation?: string }} options
 */
function convert(time, { from, to = [], unit, disambiguation }) {
  const chosenUnit = choose('unit', unit, UNITS);
  const choice = choose('disambiguation', disambiguation, DISAMBIGUATIONS);
  const isUnix = /^-?[\d.]+$/.test(time);
  if (chosenUnit && !isUnix) throw new Error('--unit applies only to a Unix timestamp');

  if (isUnix || parseIso(time).kind === 'instant') {
    if (from) throw new Error('--from applies only to a time without a UTC offset');
    if (choice) throw new Error('--disambiguation needs a time without a UTC offset');
  }
  if (isUnix) {
    const ns = parseUnix(time, chosenUnit);
    if (!chosenUnit)
      console.error(`Note: read as Unix ${detectUnixUnit(time)}; use --unit to change`);
    return print(ns, to);
  }
  const parsed = parseIso(time);
  if (parsed.kind === 'instant') return print(parsed.ns, to);
  if (!from) throw new Error('This time has no UTC offset; add one, or name its zone with --from');

  const { ns, match } = wallToInstant(time, from, { disambiguation: choice });
  if (match.kind !== 'unique') {
    console.error(`Note: ${describeMatch(match, from)}; using the ${choice} reading`);
  }
  print(ns, [...new Set([from, ...to])]);
}

function main() {
  // A leading space stops parseArgs from reading a negative timestamp such as -1 as an option.
  const args = process.argv.slice(2).map((arg) => (/^-\d/.test(arg) ? ` ${arg}` : arg));
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      from: { type: 'string' },
      to: { type: 'string', multiple: true },
      unit: { type: 'string' },
      disambiguation: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return console.log(HELP);
  const [command, operand, ...extra] = positionals;
  const { to = [], ...others } = values;
  if (extra.length > 0) return stop(HELP, 2);

  if (command === 'convert' && operand) return convert(operand.trim(), values);
  if (Object.keys(others).length > 0) return stop(HELP, 2);
  if (command === 'now' && operand === undefined) return print(BigInt(Date.now()) * 1_000_000n, to);
  if (command === 'zones' && to.length === 0) {
    const zones = listZones(operand);
    if (zones.length === 0) return stop('No matching time zone', 1);
    return console.log(zones.join('\n'));
  }
  return stop(HELP, 2);
}

try {
  main();
} catch (error) {
  if (error instanceof AmbiguousTimeError) {
    const [earlier = 0n, later = 0n] = error.match.instants;
    stop(
      `${error.message}\n  earlier: ${formatIso(earlier)}\n  later:   ${formatIso(later)}\n` +
        'Choose one with --disambiguation',
      1,
    );
  } else {
    stop(`Error: ${error instanceof Error ? error.message : String(error)}`, 2);
  }
}
