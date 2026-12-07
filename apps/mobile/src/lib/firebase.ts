/**
 * Firebase Analytics + Crashlytics, behind small wrappers that can never break the app.
 *
 * The native modules exist only in builds made with google-services.json (0.1.22 and later). Anywhere else
 * (older builds, Expo Go, Jest) the require fails once and every call below quietly does nothing.
 *
 * Crashlytics also installs its own handler for uncaught JavaScript errors as soon as the module is loaded,
 * so `initFirebase()` is called once at start-up.
 */
type AnalyticsModule = typeof import('@react-native-firebase/analytics');
type CrashlyticsModule = typeof import('@react-native-firebase/crashlytics');

let analyticsMod: AnalyticsModule | null | undefined;
let crashlyticsMod: CrashlyticsModule | null | undefined;

function analytics(): AnalyticsModule | null {
  if (analyticsMod === undefined) {
    try {
      analyticsMod = require('@react-native-firebase/analytics') as AnalyticsModule;
    } catch {
      analyticsMod = null;
    }
  }
  return analyticsMod;
}

function crashlytics(): CrashlyticsModule | null {
  if (crashlyticsMod === undefined) {
    try {
      crashlyticsMod = require('@react-native-firebase/crashlytics') as CrashlyticsModule;
    } catch {
      crashlyticsMod = null;
    }
  }
  return crashlyticsMod;
}

/** Load Crashlytics early so it catches JavaScript crashes from the first screen on. */
export function initFirebase(): void {
  try {
    const c = crashlytics();
    if (c) c.getCrashlytics();
  } catch {
    /* no Firebase in this build */
  }
}

/** One analytics event. Names and params follow Google Analytics 4 (e.g. 'add_to_cart'). */
export function logAnalyticsEvent(name: string, params?: Record<string, unknown>): void {
  try {
    const a = analytics();
    if (!a) return;
    const pending: unknown = a.logEvent(a.getAnalytics(), name as never, params as never);
    if (pending instanceof Promise) pending.catch(() => undefined);
  } catch {
    /* analytics must never affect the app */
  }
}

/** A screen was opened (React Navigation route name). */
export function logScreen(screenName: string): void {
  logAnalyticsEvent('screen_view', { screen_name: screenName, screen_class: screenName });
}

/** A JavaScript error the app caught itself (e.g. by the error boundary): still worth a crash report. */
export function reportError(error: unknown, context?: string): void {
  try {
    const c = crashlytics();
    if (!c) return;
    const instance = c.getCrashlytics();
    if (context) c.log(instance, context.slice(0, 500));
    c.recordError(instance, error instanceof Error ? error : new Error(String(error)));
  } catch {
    /* crash reporting must never cause a crash */
  }
}

/** Test-only: forget the cached modules. */
export function __resetFirebaseForTests(): void {
  analyticsMod = undefined;
  crashlyticsMod = undefined;
}
