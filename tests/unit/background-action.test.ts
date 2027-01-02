import { describe, expect, it, vi } from 'vitest';
import { resolveActionApi } from '../../lib/background/action';
import type { BadgeApi } from '../../lib/background/chrome';

function api(): BadgeApi {
  return {
    setBadgeText: vi.fn(async () => {}),
    setBadgeBackgroundColor: vi.fn(async () => {}),
  };
}

describe('resolveActionApi', () => {
  it('prefers action when both APIs exist', () => {
    const action = api();
    const browserAction = api();
    expect(resolveActionApi(action, browserAction)).toBe(action);
  });

  it('falls back to browserAction for Firefox MV2', () => {
    const browserAction = api();
    expect(resolveActionApi(undefined, browserAction)).toBe(browserAction);
  });

  it('returns a no-op API when neither exists', () => {
    const resolved = resolveActionApi(undefined, undefined);
    expect(typeof resolved.setBadgeText).toBe('function');
    expect(typeof resolved.setBadgeBackgroundColor).toBe('function');
    const setBadgeBackgroundColor = resolved.setBadgeBackgroundColor;
    if (typeof setBadgeBackgroundColor !== 'function') {
      throw new Error('no-op API must define setBadgeBackgroundColor');
    }
    expect(() => {
      void resolved.setBadgeText({ text: 'x' });
      void setBadgeBackgroundColor({ color: '#000000' });
    }).not.toThrow();
  });
});
