import { describe, expect, it } from 'vitest';
import { formatGifFilename } from '../../lib/filename';

describe('formatGifFilename', () => {
  it('formats local 24-hour time with zero padding', () => {
    expect(formatGifFilename(new Date(2026, 11, 31, 14, 5, 32))).toBe('prygif-2026-12-31_14-05-32.gif');
    expect(formatGifFilename(new Date(2027, 0, 2, 3, 4, 5))).toBe('prygif-2027-01-02_03-04-05.gif');
  });

  it('uses local midnight as 00 and the local calendar date', () => {
    expect(formatGifFilename(new Date(2026, 0, 1, 0, 0, 0))).toBe('prygif-2026-01-01_00-00-00.gif');
    expect(formatGifFilename(new Date(2026, 11, 31, 23, 59, 59))).toBe('prygif-2026-12-31_23-59-59.gif');
  });
});
