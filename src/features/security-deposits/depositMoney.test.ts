import assert from 'node:assert/strict';
import { test } from 'node:test';
import { depositPaise, validateDepositPayment } from './depositMoney';

test('currency validation rejects precision loss, nonfinite and excessive amounts', () => {
 assert.equal(depositPaise('3000.05'), 300005);
 for (const invalid of ['0.001', '-1', 'NaN', 'Infinity', '1e3', '', '1.234']) assert.equal(depositPaise(invalid), null);
 assert.ok(validateDepositPayment('0', 5000));
 assert.ok(validateDepositPayment('2000.01', 2000));
 assert.ok(validateDepositPayment('1', null));
 assert.equal(validateDepositPayment('2000', 2000), '');
 assert.equal(validateDepositPayment('0.01', '0.01'), '');
});
