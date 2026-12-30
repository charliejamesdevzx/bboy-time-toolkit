import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AmbiguousTimeError,
  detectUnixUnit,
  formatIso,
  formatOffset,
  formatUnix,
  listZones,
  parseIso,
  parseUnix,
  TimeError,
  wallToInstant,
} from '../src/index.js';

/** @param {string} text */
const instant = (text) => {
  const parsed = parseIso(text);
  assert.ok(parsed.kind === 'instant');
  return parsed.ns;
};

/**
 * Both readings of a wall time, in UTC.
 * @param {string} text @param {string} zone
 */
const readings = (text, zone) => {
  const { match } = wallToInstant(text, zone, { disambiguation: 'earlier' });
  return [match.kind, ...match.instants.map((ns) => formatIso(ns))];
};

test('reads Unix timestamps in every unit, exactly', () => {
  const same = /** @type {const} */ ([
    ['1700000000.123456789', 's'],
    ['1700000000123.456789', 'ms'],
    ['1700000000123456.789', 'us'],
    ['1700000000123456789', 'ns'],
  ]);
  for (const [text, unit] of same) {
    const ns = parseUnix(text, unit);
    assert.equal(ns, 1_700_000_000_123_456_789n);
    assert.equal(formatUnix(ns, unit), text);
    assert.equal(detectUnixUnit(text), unit);
    assert.equal(parseUnix(text), ns);
  }
  assert.equal(formatIso(parseUnix('1000000000')), '2001-09-09T01:46:40Z');
  assert.equal(formatIso(parseUnix('2147483648')), '2038-01-19T03:14:08Z');
});

test('detects the unit at the documented limits', () => {
  assert.equal(detectUnixUnit('0'), 's');
  assert.equal(detectUnixUnit('99999999999'), 's');
  assert.equal(detectUnixUnit('100000000000'), 'ms');
  assert.equal(detectUnixUnit('-100000000000'), 'ms');
  assert.equal(detectUnixUnit('99999999999999'), 'ms');
  assert.equal(detectUnixUnit('100000000000000'), 'us');
  assert.equal(detectUnixUnit('100000000000000000'), 'ns');
  assert.equal(detectUnixUnit('000000000000000000001'), 's');
});

test('handles negative timestamps, including fractions', () => {
  assert.equal(formatIso(parseUnix('-1')), '1969-12-31T23:59:59Z');
  assert.equal(formatIso(parseUnix('-0.5')), '1969-12-31T23:59:59.500Z');
  assert.equal(formatIso(parseUnix('-1', 'ns')), '1969-12-31T23:59:59.999999999Z');
  assert.equal(formatUnix(instant('1969-12-31T23:59:58.5Z'), 's'), '-1.5');
  assert.equal(formatIso(parseUnix('-14182940')), '1969-07-20T20:17:40Z');
  assert.equal(formatIso(parseUnix('-0.5'), 'America/New_York'), '1969-12-31T18:59:59.500-05:00');
  assert.equal(formatUnix(parseUnix('-0'), 's'), '0');
});

test('rejects malformed, over-precise and out-of-range timestamps', () => {
  for (const text of ['', '-', '+1', '1.', '.5', '1e3', '0x10', '1_000', ' 1', '1.5.5', 'NaN']) {
    assert.throws(() => parseUnix(text), TimeError, text);
  }
  assert.throws(() => parseUnix('1.5', 'ns'), TimeError);
  assert.throws(() => parseUnix('1.1234567', 'ms'), TimeError);
  assert.throws(() => parseUnix('9'.repeat(1_000_000)), TimeError);
  assert.throws(() => parseUnix('253402300800', 's'), RangeError);
  assert.throws(() => parseUnix('-62167219201', 's'), RangeError);
  assert.equal(formatIso(parseUnix('253402300799', 's')), '9999-12-31T23:59:59Z');
  assert.equal(formatIso(parseUnix('-62167219200', 's')), '0000-01-01T00:00:00Z');
  // @ts-expect-error deliberately an unknown unit
  assert.throws(() => parseUnix('1', 'constructor'), RangeError);
});

test('reads ISO 8601 the way Date does for valid text', () => {
  const samples = [
    '1970-01-01T00:00Z',
    '2024-02-29T23:59:59.999Z',
    '2000-02-29T00:00:00Z',
    '0000-02-29T00:00:00Z',
    '0099-12-31T23:59:59Z',
    '1900-02-28T12:00:00+05:45',
    '2024-12-31T23:30:00-09:30',
  ];
  for (const text of samples) {
    assert.equal(instant(text), BigInt(new Date(text).getTime()) * 1_000_000n, text);
  }
  assert.equal(instant('2024-01-01 00:00Z'), instant('2024-01-01T00:00:00.000Z'));
  assert.equal(formatIso(instant('2024-01-01T00:00:00.1234Z')), '2024-01-01T00:00:00.123400Z');
  assert.deepEqual(parseIso('1970-01-02'), { kind: 'wall', wall: 86_400_000_000_000n });
});

test('rejects impossible dates and loose formats', () => {
  const invalid = [
    '2023-02-29T00:00Z',
    '1900-02-29T00:00Z', // a century that is not a leap year
    '2024-02-30T00:00Z',
    '2024-04-31T00:00Z',
    '2024-00-01T00:00Z',
    '2024-13-01T00:00Z',
    '2024-01-00T00:00Z',
    '2024-01-32T00:00Z',
    '2024-01-01T24:00Z',
    '2024-01-01T00:60Z',
    '2016-12-31T23:59:60Z', // a real leap second
    '2024-01-01T00:00:61Z',
    '2024-01-01T00:00+24:00',
    '2024-01-01T00:00+05:60',
    '2024-01-01T00:00+0530',
    '2024-01-01T00:00+05',
    '2024-01-01T00Z',
    '2024-01-01Z',
    '2024-01-01T00:00:00.Z',
    '2024-01-01T00:00:00.1234567890Z',
    '2024-1-1T00:00Z',
    '24-01-01',
    '20240101T000000Z',
    '2024-01-01T00:00z',
    '2024-01-01T00:00Z ',
    '2024-01-01T00:00Z\n',
    '+002024-01-01T00:00Z',
    'Jan 1 2024',
    '01/02/2024',
    'now',
    '',
    '２０２４-01-01',
  ];
  for (const text of invalid) assert.throws(() => parseIso(text), TimeError, `accepted ${text}`);
  assert.throws(() => parseIso('2024-'.repeat(1_000_000)), TimeError);
  assert.throws(() => instant('9999-12-31T23:59-01:00'), RangeError);
  // @ts-expect-error deliberately the wrong type
  assert.throws(() => parseIso(0), TypeError);
});

test('shows instants in zones with unusual offsets', () => {
  const ns = instant('2024-07-01T00:00Z');
  const expected = {
    UTC: '2024-07-01T00:00:00+00:00',
    'America/New_York': '2024-06-30T20:00:00-04:00',
    'Asia/Kathmandu': '2024-07-01T05:45:00+05:45',
    'Asia/Kolkata': '2024-07-01T05:30:00+05:30',
    'Australia/Lord_Howe': '2024-07-01T10:30:00+10:30',
    'Pacific/Kiritimati': '2024-07-01T14:00:00+14:00',
    'Pacific/Marquesas': '2024-06-30T14:30:00-09:30',
  };
  for (const [zone, text] of Object.entries(expected)) {
    assert.equal(formatIso(ns, zone), text);
    assert.equal(instant(text), ns);
    assert.equal(wallToInstant(text.slice(0, 19), zone).ns, ns);
  }
  // Kathmandu moved from +05:30 to +05:45 at the start of 1986.
  assert.equal(
    formatIso(instant('1985-12-31T00:00Z'), 'Asia/Kathmandu'),
    '1985-12-31T05:30:00+05:30',
  );
  // Before standard time, New York kept local mean time.
  const old = formatIso(instant('1883-01-01T04:56:02Z'), 'America/New_York');
  assert.equal(old, '1883-01-01T00:00:00-04:56:02');
  assert.equal(instant(old), instant('1883-01-01T04:56:02Z'));
  // Early years, including 1 BC, which ISO 8601 calls year 0000.
  assert.equal(formatIso(instant('0001-01-01T00:00Z'), 'Etc/GMT+1'), '0000-12-31T23:00:00-01:00');
  assert.throws(() => formatIso(instant('0000-01-01T00:00Z'), 'Etc/GMT+1'), RangeError);
});

test('New York: finds the skipped and the repeated hour', () => {
  const zone = 'America/New_York';
  const gap = ['gap', '2024-03-10T06:30:00Z', '2024-03-10T07:30:00Z'];
  assert.deepEqual(readings('2024-03-10T02:30', zone), gap);
  assert.deepEqual(readings('2024-03-10T01:59:59', zone), ['unique', '2024-03-10T06:59:59Z']);
  assert.equal(readings('2024-03-10T02:00', zone)[0], 'gap');
  assert.equal(readings('2024-03-10T02:59:59.999999999', zone)[0], 'gap');
  assert.deepEqual(readings('2024-03-10T03:00', zone), ['unique', '2024-03-10T07:00:00Z']);

  const overlap = ['overlap', '2024-11-03T05:30:00Z', '2024-11-03T06:30:00Z'];
  assert.deepEqual(readings('2024-11-03T01:30', zone), overlap);
  assert.deepEqual(readings('2024-11-03T00:59:59', zone), ['unique', '2024-11-03T04:59:59Z']);
  assert.equal(readings('2024-11-03T01:00', zone)[0], 'overlap');
  assert.equal(readings('2024-11-03T01:59:59.999999999', zone)[0], 'overlap');
  assert.deepEqual(readings('2024-11-03T02:00', zone), ['unique', '2024-11-03T07:00:00Z']);
});

test('Lord Howe: finds the half-hour gap and overlap', () => {
  const zone = 'Australia/Lord_Howe';
  const gap = ['gap', '2024-10-05T15:15:00Z', '2024-10-05T15:45:00Z'];
  assert.deepEqual(readings('2024-10-06T02:15', zone), gap);
  assert.deepEqual(readings('2024-10-06T02:30', zone), ['unique', '2024-10-05T15:30:00Z']);
  const overlap = ['overlap', '2024-04-06T14:45:00Z', '2024-04-06T15:15:00Z'];
  assert.deepEqual(readings('2024-04-07T01:45', zone), overlap);
  assert.deepEqual(readings('2024-04-07T01:29:59', zone), ['unique', '2024-04-06T14:29:59Z']);
  assert.deepEqual(readings('2024-04-07T02:00', zone), ['unique', '2024-04-06T15:30:00Z']);
});

test('Samoa: finds the whole day that was skipped in 2011', () => {
  assert.deepEqual(readings('2011-12-30T12:00', 'Pacific/Apia'), [
    'gap',
    '2011-12-29T22:00:00Z',
    '2011-12-30T22:00:00Z',
  ]);
  assert.equal(readings('2011-12-29T23:59:59', 'Pacific/Apia')[0], 'unique');
  assert.equal(readings('2011-12-31T00:00', 'Pacific/Apia')[0], 'unique');
});

test('disambiguation picks a reading, and the default refuses', () => {
  const zone = 'America/New_York';
  for (const [text, earlier, later] of /** @type {const} */ ([
    ['2024-03-10T02:30:00.5', '2024-03-10T01:30:00.500-05:00', '2024-03-10T03:30:00.500-04:00'],
    ['2024-11-03T01:30:00.5', '2024-11-03T01:30:00.500-04:00', '2024-11-03T01:30:00.500-05:00'],
  ])) {
    const pick = (/** @type {'earlier' | 'later'} */ disambiguation) =>
      formatIso(wallToInstant(text, zone, { disambiguation }).ns, zone);
    assert.equal(pick('earlier'), earlier);
    assert.equal(pick('later'), later);
    assert.throws(() => wallToInstant(text, zone), AmbiguousTimeError);
    assert.throws(
      () => wallToInstant(text, zone, { disambiguation: 'reject' }),
      (error) => error instanceof AmbiguousTimeError && error.match.instants.length === 2,
    );
  }
  assert.throws(
    () => wallToInstant('2024-03-10T02:30', zone),
    /clocks skipped 1 h .*-05:00 to -04/,
  );
  // @ts-expect-error deliberately an unknown option
  assert.throws(() => wallToInstant('2024-01-01', zone, { disambiguation: 'x' }), RangeError);
  assert.throws(() => wallToInstant('2024-01-01T00:00Z', zone), TimeError);
});

test('wall times survive a round trip through every zone', () => {
  for (const zone of listZones()) {
    for (const text of ['1960-06-15T12:00:00', '2024-02-29T12:00:00']) {
      const { ns, match } = wallToInstant(text, zone);
      assert.equal(match.kind, 'unique', zone);
      assert.equal(formatIso(ns, zone).slice(0, 19), text, zone);
    }
  }
});

test('lists zones under their current names', () => {
  assert.ok(listZones().length > 400);
  assert.deepEqual(listZones('kathmandu'), ['Asia/Kathmandu']);
  assert.deepEqual(listZones('New York'), ['America/New_York']);
  assert.ok(listZones().includes('UTC'));
  assert.deepEqual(listZones('nowhere at all'), []);
});

test('rejects zone names that are not IANA names', () => {
  const invalid = ['', 'Mars/Phobos', '+05:30', 'New York', '../etc/passwd', '__proto__'];
  invalid.push('A'.repeat(1_000_000));
  for (const zone of invalid) assert.throws(() => formatIso(0n, zone), RangeError);
  assert.equal(formatIso(0n, 'asia/tokyo'), '1970-01-01T09:00:00+09:00');
});

test('formats offsets', () => {
  assert.deepEqual([0, 20_700, -34_200, -17_762].map(formatOffset), [
    '+00:00',
    '+05:45',
    '-09:30',
    '-04:56:02',
  ]);
});
