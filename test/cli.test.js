import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../bin/cli.js', import.meta.url));

/** @param {string[]} args @param {string} [tz] */
const run = (args, tz = 'UTC') =>
  spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    timeout: 10_000,
    env: { ...process.env, TZ: tz },
  });

test('gives the same answers whatever the local time zone is', () => {
  const zones = ['UTC', 'America/New_York', 'Australia/Lord_Howe', 'Asia/Kathmandu'];
  zones.push('Pacific/Apia', 'America/Sao_Paulo');
  for (const tz of zones) {
    const unix = run(['convert', '1700000000', '--to', 'Asia/Kathmandu'], tz);
    assert.equal(
      unix.stdout,
      'UTC             2023-11-14T22:13:20Z\n' +
        'Asia/Kathmandu  2023-11-15T03:58:20+05:45\n' +
        'Unix s          1700000000\n' +
        'Unix ms         1700000000000\n',
    );
    // This wall time falls in New York's gap, which must not matter to London.
    const wall = run(['convert', '2024-03-10T02:30', '--from', 'Europe/London'], tz);
    assert.match(wall.stdout, /^UTC {12}2024-03-10T02:30:00Z\n/);
    assert.equal(run(['convert', '2024-03-10T02:30', '--from', 'America/New_York'], tz).status, 1);
  }
});

test('reports a skipped time with both readings and exits with 1', () => {
  const result = run(['convert', '2024-03-10T02:30', '--from', 'America/New_York']);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /does not exist in America\/New_York: clocks skipped 1 h/);
  assert.match(result.stderr, /earlier: 2024-03-10T06:30:00Z\n {2}later: {3}2024-03-10T07:30:00Z/);
});

test('uses the chosen reading of a repeated time and still says so', () => {
  const args = ['convert', '2024-04-07T01:45', '--from', 'Australia/Lord_Howe'];
  const result = run([...args, '--disambiguation', 'later']);
  assert.equal(result.status, 0);
  assert.match(
    result.stderr,
    /happens twice .* clocks went back 30 min .* using the later reading/,
  );
  assert.match(result.stdout, /2024-04-07T01:45:00\+10:30/);
});

test('accepts negative timestamps and an explicit unit', () => {
  assert.match(run(['convert', '-1']).stdout, /1969-12-31T23:59:59Z/);
  assert.match(run(['convert', '-1']).stderr, /read as Unix s/);
  const explicit = run(['convert', '-1', '--unit', 'ms']);
  assert.match(explicit.stdout, /1969-12-31T23:59:59\.999Z/);
  assert.equal(explicit.stderr, '');
});

test('now prints the current time', () => {
  const before = Date.now();
  const { stdout, status } = run(['now', '--to', 'Asia/Tokyo']);
  const shown = Number(/^Unix ms +(\d+)$/m.exec(stdout)?.[1]);
  assert.equal(status, 0);
  assert.ok(shown >= before && shown <= Date.now());
  assert.match(stdout, /^Asia\/Tokyo .*\+09:00$/m);
});

test('zones filters names and exits with 1 when none match', () => {
  assert.equal(run(['zones', 'lord_howe']).stdout, 'Australia/Lord_Howe\n');
  assert.equal(run(['zones', 'nowhere']).status, 1);
});

test('usage errors exit with 2', () => {
  const mistakes = [
    [],
    ['explode'],
    ['convert'],
    ['convert', '1', '2'],
    ['convert', 'yesterday'],
    ['convert', '2024-01-01T00:00'],
    ['convert', '2023-02-29T00:00Z'],
    ['convert', '2024-01-01T00:00Z', '--from', 'UTC'],
    ['convert', '2024-01-01T00:00Z', '--unit', 's'],
    ['convert', '1', '--unit', 'h'],
    ['convert', '1', '--from', 'UTC'],
    ['convert', '1', '--disambiguation', 'later'],
    ['convert', '1', '--to', 'Mars/Phobos'],
    ['convert', '2024-01-01', '--from', 'UTC', '--disambiguation', 'guess'],
    ['now', 'then'],
    ['now', '--unit', 's'],
    ['zones', '--to', 'UTC'],
  ];
  for (const args of mistakes) {
    const result = run(args);
    assert.equal(result.status, 2, args.join(' '));
    assert.equal(result.stdout, '');
  }
  assert.equal(run(['--help']).status, 0);
});
