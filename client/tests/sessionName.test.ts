import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { nameAfterSignIn } from '../src/features/auth/sessionName';

describe('the name a sign-in leaves on the session', () => {
  test('a new account takes the name it gave', () => {
    assert.equal(nameAfterSignIn('Alex', { name: 'Sam', isNewAccount: true }), 'Sam');
  });

  test("a new account with no first name is not given the last account's", () => {
    assert.equal(nameAfterSignIn('Alex', { name: '', isNewAccount: true }), '');
    assert.equal(nameAfterSignIn('Alex', { isNewAccount: true }), '');
  });

  test('a returning sign-in keeps the stored name when it brings none', () => {
    assert.equal(nameAfterSignIn('Alex', {}), 'Alex');
    assert.equal(nameAfterSignIn('Alex', { name: '' }), 'Alex');
    assert.equal(nameAfterSignIn('Alex', { name: 'Sam' }), 'Sam');
  });
});
