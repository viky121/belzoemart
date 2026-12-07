import { useEffect } from 'react';
import { tokenManager } from '@/api/token-manager';
import { navigationRef } from '@/app/providers';
import { useSessionStore } from '@/store/session';
import { onNotificationTap, registerForPushNotifications, setupNotifications, unregisterPushNotifications } from './push';

/**
 * Keeps phone notifications in step with the session: registers this phone once the customer is signed in,
 * removes it on logout, and opens the order when a notification is tapped. Renders nothing.
 */
export function PushSync() {
  const status = useSessionStore((s) => s.status);
  const customerId = useSessionStore((s) => s.customer?.id ?? null);

  useEffect(() => {
    void setupNotifications();
    const offLogout = tokenManager.onBeforeLogout(unregisterPushNotifications);
    const offTap = onNotificationTap((orderId) => {
      if (navigationRef.isReady()) navigationRef.navigate('OrderDetail', { id: orderId });
    });
    return () => {
      offLogout();
      offTap();
    };
  }, []);

  useEffect(() => {
    if (status === 'authenticated') void registerForPushNotifications();
  }, [status, customerId]);

  return null;
}
