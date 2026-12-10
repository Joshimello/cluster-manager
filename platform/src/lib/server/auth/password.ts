import { hash, verify } from '@node-rs/argon2';
import { randomBytes } from 'node:crypto';

import { hashLinuxPassword } from './linux-password';

// IGVI accounts only have an SSH password. Local accounts (created in the platform or imported
// from a workstation) use one password for both platform sign-in and SSH.
export const minimumPasswordLength = 8;
export const maximumPasswordLength = 128;

const argon2Options = {
  algorithm: 2,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32
} as const;

export function validatePassword(password: string): string | null {
  if (password.length < minimumPasswordLength) {
    return `Password must be at least ${minimumPasswordLength} characters.`;
  }

  if (password.length > maximumPasswordLength) {
    return `Password must be no more than ${maximumPasswordLength} characters.`;
  }

  return null;
}

/** Hashes an SSH password into the crypt format synchronized to workstations. */
export function hashSshPassword(password: string): { linuxPasswordHash: string } {
  const validationError = validatePassword(password);
  if (validationError) throw new Error(validationError);
  return { linuxPasswordHash: hashLinuxPassword(password) };
}

/** Hashes a local account's password for both platform sign-in and SSH. */
export async function hashPasswordPair(password: string): Promise<{
  passwordHash: string;
  linuxPasswordHash: string;
}> {
  const { linuxPasswordHash } = hashSshPassword(password);
  return { passwordHash: await hash(password, argon2Options), linuxPasswordHash };
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

export function generateTemporaryPassword(): string {
  return randomBytes(18).toString('base64url');
}
