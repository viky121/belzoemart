import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { apiRequest } from '@/api/client';
import { logger } from '@/lib/logger';

/**
 * Phone notifications for order updates.
 *
 * The API sends them through Expo's push service (which hands them to Firebase Cloud Messaging), so the app
 * only has to: ask for permission, get its Expo push token, and tell the API which customer this phone
 * belongs to (POST /me/push-devices). On logout the phone is removed again so the next person using it does
 * not get someone else's order updates.
 *
 * Everything here swallows errors: a missing permission or a network failure must never block the app.
 * The native module exists only in 0.1.22+ builds, so it is loaded lazily.
 */
type NotificationsModule = typeof import('expo-notifications');

/** Android channel the API sends order updates to (also the default channel in app.config.ts). */
export const ORDERS_CHANNEL_ID = 'orders';

let mod: NotificationsModule | null | undefined;
function notifications(): NotificationsModule | null {
  if (mod === undefined) {
    try {
      mod = require('expo-notifications') as NotificationsModule;
    } catch {
      mod = null;
    }
  }
  return mod;
}

let handlerSet = false;
/** Show order updates even while the app is open, and create the Android channel. Safe to call often. */
export async function setupNotifications(): Promise<void> {
  const N = notifications();
  if (!N) return;
  try {
    if (!handlerSet) {
      handlerSet = true;
      N.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
    }
    if (Platform.OS === 'android') {
      await N.setNotificationChannelAsync(ORDERS_CHANNEL_ID, {
        name: 'Order updates',
        description: 'Order confirmed, shipped, ready for pickup and delivered',
        importance: N.AndroidImportance.HIGH,
      });
    }
  } catch (err) {
    logger.warn('notification setup failed', err);
  }
}

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? undefined;
}

/** The token this phone last registered (kept so logout can remove it). */
let registeredToken: string | null = null;

export type PushRegistration = { status: 'registered'; token: string } | { status: 'denied' | 'unsupported' | 'failed' };

/**
 * Ask for permission (Android 13+ shows the system prompt once) and register this phone for the signed-in
 * customer. Call it after login and on app start for a signed-in customer.
 */
export async function registerForPushNotifications(): Promise<PushRegistration> {
  const N = notifications();
  const id = projectId();
  if (!N || !id) return { status: 'unsupported' };
  try {
    await setupNotifications();
    let perm = await N.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await N.requestPermissionsAsync();
    if (!perm.granted) return { status: 'denied' };
    const { data: token } = await N.getExpoPushTokenAsync({ projectId: id });
    await apiRequest('/me/push-devices', {
      method: 'POST',
      auth: 'required',
      body: { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' },
      timeoutMs: 10_000,
    });
    registeredToken = token;
    return { status: 'registered', token };
  } catch (err) {
    logger.warn('push registration failed', err);
    return { status: 'failed' };
  }
}

/** Before logout: stop sending this customer's order updates to this phone. Never throws. */
export async function unregisterPushNotifications(): Promise<void> {
  const token = registeredToken;
  if (!token) return;
  registeredToken = null;
  try {
    await apiRequest(`/me/push-devices/${encodeURIComponent(token)}`, {
      method: 'DELETE',
      auth: 'required',
      timeoutMs: 5_000,
    });
  } catch {
    // Best effort: the API also drops tokens Expo reports as no longer valid.
  }
}

/** The order a tapped notification is about, if any. */
export function orderIdFromNotificationData(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const id = (data as { orderId?: unknown }).orderId;
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

/**
 * Open the order when the customer taps a notification, including the one that started the app.
 * Returns an unsubscribe function.
 */
export function onNotificationTap(openOrder: (orderId: string) => void): () => void {
  const N = notifications();
  if (!N) return () => undefined;
  const handle = (data: unknown) => {
    const orderId = orderIdFromNotificationData(data);
    if (orderId) openOrder(orderId);
  };
  try {
    void N.getLastNotificationResponseAsync()
      .then((r) => {
        if (r) {
          handle(r.notification.request.content.data);
          void N.clearLastNotificationResponseAsync().catch(() => undefined);
        }
      })
      .catch(() => undefined);
    const sub = N.addNotificationResponseReceivedListener((r) => handle(r.notification.request.content.data));
    return () => sub.remove();
  } catch {
    return () => undefined;
  }
}

/** Test-only. */
export function __resetPushForTests(): void {
  mod = undefined;
  handlerSet = false;
  registeredToken = null;
}
