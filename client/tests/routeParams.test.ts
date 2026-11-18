import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { firstParam, numberParam, singleParams } from '../src/lib/params';

describe('route params from links', () => {
  test('firstParam: a missing param is empty, and a repeated one gives its first value', () => {
    assert.equal(firstParam(undefined), '');
    assert.equal(firstParam('a@b.co'), 'a@b.co');
    assert.equal(firstParam(['a@b.co', 'c@d.co']), 'a@b.co');
    assert.equal(firstParam([]), '');
  });

  test('numberParam: the recording countdown stays 5-10 seconds, and a bad link counts down from 5 (spec 2.8)', () => {
    const countdown = (value: string | string[] | undefined) => numberParam(value, { min: 5, max: 10, fallback: 5 });
    assert.equal(countdown('5'), 5);
    assert.equal(countdown('10'), 10);
    assert.equal(countdown(undefined), 5);
    assert.equal(countdown('x'), 5, 'not a number: never NaN, which froze the countdown');
    assert.equal(countdown(''), 5);
    assert.equal(countdown('0'), 5);
    assert.equal(countdown('-3'), 5);
    assert.equal(countdown('99'), 10);
    assert.equal(countdown('7.6'), 8);
    assert.equal(countdown(['10', '5']), 10);
  });

  test('singleParams: every param is one string, and a missing one stays missing', () => {
    assert.deepEqual(singleParams({ id: 'a', metric: ['volume', 'e1rm'], gone: undefined, empty: [] }), { id: 'a', metric: 'volume' });
    assert.equal(singleParams({}).id, undefined);
  });

  test('screens read params through useRouteParams, never useLocalSearchParams directly', () => {
    const src = new URL('../src/', import.meta.url);
    const offenders = (readdirSync(src, { recursive: true }) as string[])
      .map((file) => file.split('\\').join('/'))
      .filter((file) => /\.tsx?$/.test(file) && file !== 'hooks/useRouteParams.ts')
      // Route folders like (tabs) need escaping in a URL, so the path is joined by hand.
      .filter((file) => /use(Local|Global)SearchParams/.test(readFileSync(new URL(file.split('/').map(encodeURIComponent).join('/'), src), 'utf8')));
    assert.deepEqual(offenders, []);
  });
});
