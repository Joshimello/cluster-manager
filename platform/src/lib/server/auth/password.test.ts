import { describe, expect, it } from 'vitest';

import { isLinuxPasswordHash } from './linux-password';
import {
  generateTemporaryPassword,
  hashPasswordPair,
  hashSshPassword,
  maximumPasswordLength,
  minimumPasswordLength,
  validatePassword,
  verifyPassword
} from './password';

describe('passwords', () => {
  it('hashes into the crypt format synchronized to workstations', () => {
    const { linuxPasswordHash } = hashSshPassword('correct horse battery staple');
    expect(isLinuxPasswordHash(linuxPasswordHash)).toBe(true);
    expect(() => hashSshPassword('short')).toThrow('at least');
  });

  it('hashes local account passwords for sign-in (Argon2id) and SSH', async () => {
    const password = 'correct horse battery staple';
    const { passwordHash, linuxPasswordHash } = await hashPasswordPair(password);

    expect(passwordHash).toMatch(/^\$argon2id\$/);
    expect(isLinuxPasswordHash(linuxPasswordHash)).toBe(true);
    await expect(verifyPassword(passwordHash, password)).resolves.toBe(true);
    await expect(verifyPassword(passwordHash, 'incorrect password')).resolves.toBe(false);
    await expect(verifyPassword('not a hash', password)).resolves.toBe(false);
  });

  it('enforces password length boundaries', () => {
    expect(minimumPasswordLength).toBe(8);
    expect(validatePassword('a'.repeat(minimumPasswordLength - 1))).toContain('at least');
    expect(validatePassword('a'.repeat(minimumPasswordLength))).toBeNull();
    expect(validatePassword('a'.repeat(maximumPasswordLength + 1))).toContain('no more');
  });

  it('generates temporary passwords that meet the policy', () => {
    const first = generateTemporaryPassword();
    const second = generateTemporaryPassword();

    expect(validatePassword(first)).toBeNull();
    expect(first).not.toBe(second);
  });
});
