# bboy-time-toolkit

Convert Unix timestamps, ISO 8601 times and time zones from the command line or JavaScript. Everything runs locally and there are no runtime dependencies.

When daylight saving skips or repeats a time, it says so and asks you to choose, rather than guessing. Your computer's own time zone never affects a result.

## Install

Requires Node.js 22 or later.

```bash
npm install --global github:charliejamesdevzx/bboy-time-toolkit#v1.0.0
```

## Command line

```console
$ bboy-time-toolkit convert 1700000000 --to America/New_York --to Asia/Kathmandu
Note: read as Unix s; use --unit to change
UTC               2023-11-14T22:13:20Z
America/New_York  2023-11-14T17:13:20-05:00
Asia/Kathmandu    2023-11-15T03:58:20+05:45
Unix s            1700000000
Unix ms           1700000000000

$ bboy-time-toolkit zones kath
Asia/Kathmandu
```

`bboy-time-toolkit now` prints the current time in the same form.

A time without a UTC offset needs its zone, given with `--from`. On 10 March 2024, clocks in New York went from 02:00 straight to 03:00:

```console
$ bboy-time-toolkit convert 2024-03-10T02:30 --from America/New_York
This time does not exist in America/New_York: clocks skipped 1 h (UTC offset -05:00 to -04:00)
  earlier: 2024-03-10T06:30:00Z
  later:   2024-03-10T07:30:00Z
Choose one with --disambiguation

$ bboy-time-toolkit convert 2024-11-03T01:30 --from America/New_York --disambiguation later
Note: this time happens twice in America/New_York: clocks went back 1 h (UTC offset -04:00 to -05:00); using the later reading
UTC               2024-11-03T06:30:00Z
America/New_York  2024-11-03T01:30:00-05:00
Unix s            1730615400
Unix ms           1730615400000
```

Exit codes are `0` for success, `1` for a skipped or repeated time with no choice made (or when `zones` finds nothing), and `2` for a usage error or invalid time. Notes go to standard error.

## Unix timestamps

State the unit with `--unit s`, `ms`, `us` or `ns` when you know it. Otherwise it is judged from the size of the number, ignoring its sign:

| Size                         | Read as      |
| ---------------------------- | ------------ |
| Below 100,000,000,000 (1e11) | seconds      |
| Below 1e14                   | milliseconds |
| Below 1e17                   | microseconds |
| Anything larger              | nanoseconds  |

This is a guess. It is wrong for milliseconds, microseconds or nanoseconds that fall between October 1966 and March 1973.

## Library

Instants are `BigInt` nanoseconds since 1970, so nothing is lost to floating point.

```js
import { formatIso, parseIso, parseUnix, wallToInstant } from 'bboy-time-toolkit';

formatIso(parseUnix('-1', 's')); // '1969-12-31T23:59:59Z'
formatIso(0n, 'Asia/Kathmandu'); // '1970-01-01T05:30:00+05:30'
parseIso('2023-02-29T00:00Z'); // throws TimeError

wallToInstant('2024-03-10T02:30', 'America/New_York'); // throws AmbiguousTimeError
const { ns, match } = wallToInstant('2024-03-10T02:30', 'America/New_York', {
  disambiguation: 'earlier',
});
match.kind; // 'gap'; otherwise 'overlap' or 'unique'
```

## Limits

- Accepted ISO 8601 is `YYYY-MM-DD`, optionally followed by `T` or a space, `HH:MM`, seconds, up to nine decimals, and `Z` or `±HH:MM`. Week dates, ordinal dates, durations and the compact form are not supported. A date alone means midnight.
- Impossible dates, `24:00` and leap seconds are errors.
- Years run from 0000 to 9999, in the Gregorian calendar throughout, even for dates before it was introduced.
- Time zone rules come from the copy built into Node.js. Governments change them, so keep Node.js up to date; future times are only as good as today's rules.
- For very old times in local mean time, offsets are shown with seconds, such as `-04:56:02`. That is not standard ISO 8601, and other tools may not read it.

See [SECURITY.md](SECURITY.md) to report a vulnerability and [CONTRIBUTING.md](CONTRIBUTING.md) to contribute.

## License

[MIT](LICENSE)
