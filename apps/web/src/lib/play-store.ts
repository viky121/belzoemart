/** The Belzo eMart Android app on Google Play. */
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=in.belzo.emart&hl=en';

/** localStorage key: set when the visitor closes the "get the app" bar, so it stays closed. */
export const APP_BANNER_DISMISSED_KEY = 'belzo.appBanner.dismissed';

/** How long a closed banner stays closed (then it may suggest the app once more). */
export const APP_BANNER_SNOOZE_DAYS = 14;

/** True for a phone or tablet running Android (the only visitors the Play Store link helps). */
export function isAndroidBrowser(userAgent: string): boolean {
  return /android/i.test(userAgent);
}

/** Pages where the bar would only be in the way: checkout / payment steps and the admin panel. */
export function appBannerHiddenOn(pathname: string): boolean {
  return /^\/(checkout|order-result|admin|login|signup|download)(\/|$)/.test(pathname);
}

/** Should the bar show again, given what was saved when it was closed (a timestamp in ms, or null)? */
export function bannerSnoozeOver(savedAt: string | null, now: number = Date.now()): boolean {
  if (!savedAt) return true;
  const t = Number(savedAt);
  if (!Number.isFinite(t)) return true;
  return now - t > APP_BANNER_SNOOZE_DAYS * 24 * 60 * 60 * 1000;
}
