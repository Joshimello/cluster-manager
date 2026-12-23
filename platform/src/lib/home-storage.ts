export const gibibyte = 1024 ** 3;
export const defaultHomeStorageWarningGib = 250;
export const maximumHomeStorageWarningGib = 1_000_000;

/** Accepts whole GiB; 0 turns the warning off. Returns null for anything else. */
export function parseHomeStorageWarningGib(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{1,7}$/.test(value.trim())) return null;
  const gib = Number(value);
  return gib <= maximumHomeStorageWarningGib ? gib : null;
}

export function homeStorageOverLimit(bytes: number | null, warningGib: number): boolean {
  return bytes !== null && warningGib > 0 && bytes > warningGib * gibibyte;
}
