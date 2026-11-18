// Date labels after the phone changes time zone with the app still open. format.ts builds its
// formatters once, when it loads, so it loads in Los Angeles here and the zone changes afterwards.
// Node's test runner gives each test file its own process, so this doesn't reach the other files.
/* eslint-disable import/first -- the time zone must be set before the imports below run */
process.env.TZ = 'America/Los_Angeles';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  formatLongDate,
  formatLongDateYear,
  formatMonthDay,
  formatMonthDayYear,
  formatMonthYear,
  formatShortDate,
  formatShortDateYear,
  formatWeekday,
  formatWeekdayShort,
} from '../src/lib/format';

const LOADED_IN = 'America/Los_Angeles';
const TODAY = '2026-11-19';

/** Runs `fn` with the phone moved to another time zone, then puts Los Angeles back. */
function inZone<T>(zone: string, fn: () => T): T {
  process.env.TZ = zone;
  try {
    return fn();
  } finally {
    process.env.TZ = LOADED_IN;
  }
}

/** Every label for a date, as [weekday, short weekday, month day, short date, month year, long date]. */
const labels = (date: string) => [formatWeekday(date), formatWeekdayShort(date), formatMonthDay(date), formatShortDate(date), formatMonthYear(date), formatLongDate(date)];

describe('date labels after a time zone change', () => {
  test('the zone change takes effect on this platform', () => {
    assert.equal(new Date(2026, 10, 19).getTimezoneOffset(), 480); // PST, UTC-8
    assert.equal(inZone('America/New_York', () => new Date(2026, 10, 19).getTimezoneOffset()), 300); // EST, UTC-5
    assert.equal(inZone('Asia/Tokyo', () => new Date(2026, 10, 19).getTimezoneOffset()), -540);
  });

  // East of where the app loaded is the case that used to read a day early; west and far east are here too.
  for (const zone of [LOADED_IN, 'America/New_York', 'Europe/London', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
    test(`labels name the stored date in ${zone}`, () => {
      inZone(zone, () => {
        assert.deepEqual(labels('2026-11-19'), ['Thursday', 'Thu', 'Nov 19', 'Thu, Nov 19', 'November 2026', 'Thursday, November 19']);
        // The 1st stays in its own month and year.
        assert.deepEqual(labels('2026-12-01'), ['Tuesday', 'Tue', 'Dec 1', 'Tue, Dec 1', 'December 2026', 'Tuesday, December 1']);
        assert.deepEqual(labels('2027-01-01'), ['Friday', 'Fri', 'Jan 1', 'Fri, Jan 1', 'January 2027', 'Friday, January 1']);
        assert.deepEqual(labels('2026-12-31'), ['Thursday', 'Thu', 'Dec 31', 'Thu, Dec 31', 'December 2026', 'Thursday, December 31']);
        // Leap day, and the days the clocks change in the United States.
        assert.deepEqual(labels('2028-02-29'), ['Tuesday', 'Tue', 'Feb 29', 'Tue, Feb 29', 'February 2028', 'Tuesday, February 29']);
        assert.deepEqual(labels('2026-03-08'), ['Sunday', 'Sun', 'Mar 8', 'Sun, Mar 8', 'March 2026', 'Sunday, March 8']);
        assert.deepEqual(labels('2026-11-01'), ['Sunday', 'Sun', 'Nov 1', 'Sun, Nov 1', 'November 2026', 'Sunday, November 1']);
      });
    });

    test(`labels with a year name the stored date in ${zone}`, () => {
      inZone(zone, () => {
        assert.equal(formatMonthDayYear('2026-01-01', TODAY), 'Jan 1');
        assert.equal(formatMonthDayYear('2025-01-01', TODAY), 'Jan 1, 2025');
        assert.equal(formatShortDateYear('2025-01-01', TODAY), 'Wed, Jan 1, 2025');
        assert.equal(formatLongDateYear('2025-01-01', TODAY), 'Wednesday, January 1, 2025');
        assert.equal(formatLongDateYear('2026-01-01', TODAY), 'Thursday, January 1');
      });
    });
  }
});
