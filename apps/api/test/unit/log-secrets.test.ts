// Method logs keep arguments in full, except secrets: the admin password, session and link
// tokens, and login codes must never reach the log files.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { show, showArgs } from '../../src/common/instrument';

describe('secrets in method logs', () => {
  test('the admin login password is hidden, the username kept', () => {
    const line = showArgs('AuthController.adminLogin', [{ username: 'admin', password: 'p4ss-word' }]);
    assert.ok(!line.includes('p4ss-word'), line);
    assert.ok(line.includes('admin'));
  });

  test('both sides of the password comparison are hidden', () => {
    assert.equal(showArgs('AuthService.safeEq', ['typed', 'real-password']), '[redacted], [redacted]');
    assert.ok(!showArgs('AuthService.adminLogin', ['admin', 'real-password']).includes('real-password'));
  });

  test('tokens are hidden wherever they appear', () => {
    assert.ok(!show({ token: 'eyJabc.def' }).includes('eyJabc'));
    assert.ok(!showArgs('AuthService.verify', ['eyJabc.def']).includes('eyJabc'));
  });

  test('the OTP code is hidden at login, but an error code elsewhere is kept', () => {
    assert.ok(!showArgs('DashboardController.verifyOtp', [{ phone: '919000000001', code: '482913' }]).includes('482913'));
    assert.ok(show({ errors: [{ code: 131026 }] }).includes('131026'));
  });
});
