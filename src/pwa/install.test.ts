import { describe, expect, it } from 'vitest';
import { needsHomeScreenGuide } from './install';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15';
const IPAD_AS_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36';

describe('needsHomeScreenGuide', () => {
  const base = { userAgent: IPHONE, touchPoints: 5, standalone: false };

  it('is for iPhones and iPads in the browser', () => {
    expect(needsHomeScreenGuide(base)).toBe(true);
    expect(needsHomeScreenGuide({ ...base, userAgent: IPAD_AS_MAC })).toBe(true);
  });

  it('is not for the installed app, a Mac or Android', () => {
    expect(needsHomeScreenGuide({ ...base, standalone: true })).toBe(false);
    expect(needsHomeScreenGuide({ ...base, userAgent: IPAD_AS_MAC, touchPoints: 0 })).toBe(false);
    expect(needsHomeScreenGuide({ ...base, userAgent: ANDROID })).toBe(false);
  });
});
