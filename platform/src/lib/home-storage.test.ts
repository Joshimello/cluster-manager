import { describe, expect, it } from 'vitest';
import { gibibyte, homeStorageOverLimit, parseHomeStorageWarningGib } from './home-storage';

describe('home storage warning', () => {
  it('accepts whole GiB only', () => {
    expect(parseHomeStorageWarningGib('250')).toBe(250);
    expect(parseHomeStorageWarningGib(' 0 ')).toBe(0);
    for (const value of ['', '-1', '2.5', '1e3', '1000001', 'abc', null])
      expect(parseHomeStorageWarningGib(value)).toBeNull();
  });

  it('warns only above the threshold, and never when off or unmeasured', () => {
    expect(homeStorageOverLimit(250 * gibibyte, 250)).toBe(false);
    expect(homeStorageOverLimit(250 * gibibyte + 1, 250)).toBe(true);
    expect(homeStorageOverLimit(900 * gibibyte, 0)).toBe(false);
    expect(homeStorageOverLimit(null, 250)).toBe(false);
  });
});
