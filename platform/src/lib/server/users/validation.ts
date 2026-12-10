import type { UserRole } from '$lib/server/db/schema';

const usernamePattern = /^[a-z][a-z0-9_-]{2,31}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function validateUsername(username: string): string | null {
  if (!usernamePattern.test(username)) {
    return 'Linux username must be 3–32 characters, begin with a letter, and use only lowercase letters, numbers, _ or -.';
  }

  return null;
}

// Common system and distribution accounts that must never be claimed through self-service.
const reservedUsernames = new Set([
  'adm',
  'admin',
  'administrator',
  'backup',
  'bin',
  'daemon',
  'docker',
  'games',
  'gnats',
  'irc',
  'list',
  'lp',
  'lxd',
  'mail',
  'man',
  'messagebus',
  'news',
  'nobody',
  'nogroup',
  'nvidia',
  'operator',
  'polkitd',
  'postgres',
  'proxy',
  'root',
  'sshd',
  'sudo',
  'sync',
  'sys',
  'syslog',
  'systemd',
  'tcpdump',
  'tss',
  'ubuntu',
  'debian',
  'uucp',
  'uuidd',
  'www-data'
]);

/** Validates a username chosen by the user, rejecting reserved system names. */
export function validateChosenUsername(username: string): string | null {
  const error = validateUsername(username);
  if (error) return error;
  if (
    reservedUsernames.has(username) ||
    username.startsWith('systemd-') ||
    username.startsWith('_')
  )
    return 'That username is reserved. Choose another.';
  return null;
}

export function normalizeDisplayName(displayName: string): string {
  return displayName.trim().replace(/\s+/g, ' ');
}

export function validateDisplayName(displayName: string): string | null {
  if (displayName.length < 1 || displayName.length > 120) {
    return 'Display name must be between 1 and 120 characters.';
  }

  return null;
}

export function parseUserRole(value: string): UserRole | null {
  return value === 'user' || value === 'admin' ? value : null;
}

export function isUserId(value: string): boolean {
  return uuidPattern.test(value);
}
