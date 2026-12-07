import { expect, it } from 'vitest';
import { allowLoginAttempt } from './login-rate-limit';

it('limits password attempts and allows recovery after the window', () => {
  for (let i = 0; i < 10; i++) expect(allowLoginAttempt('fixture', 'test', 1000)).toBe(true);
  expect(allowLoginAttempt('fixture', 'test', 1001)).toBe(false);
  expect(allowLoginAttempt('fixture', 'test', 61001)).toBe(true);
  expect(allowLoginAttempt('other', 'test', 1001)).toBe(true);
});
