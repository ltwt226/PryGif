import type { BadgeApi } from './chrome';

const NOOP_BADGE_API: BadgeApi = {
  setBadgeText() {},
  setBadgeBackgroundColor() {},
};

export function resolveActionApi(
  action: BadgeApi | undefined,
  browserAction: BadgeApi | undefined,
): BadgeApi {
  return action ?? browserAction ?? NOOP_BADGE_API;
}
