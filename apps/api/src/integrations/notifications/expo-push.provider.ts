import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { PushMessage, PushProvider } from './channels';

/** Expo's push API: it delivers to Android through Firebase Cloud Messaging (FCM key saved on expo.dev). */
export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Android channel the app creates for order updates (apps/mobile push.ts). */
export const ORDERS_CHANNEL_ID = 'orders';
/** Expo accepts at most 100 messages per request. */
const BATCH = 100;

interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

/**
 * Sends a customer's notification to every phone they are signed in on. Phones Expo reports as no longer
 * registered (app removed, permission turned off for good) are deleted, so they are not tried again.
 * Never throws: a push failure must not fail the order update that caused it.
 */
@Injectable()
export class ExpoPushProvider implements PushProvider {
  private readonly logger = new Logger('ExpoPushProvider');

  constructor(private readonly prisma: PrismaService) {}

  async send(msg: PushMessage): Promise<{ messageId: string }> {
    let devices: { token: string }[] = [];
    try {
      devices = await this.prisma.pushDevice.findMany({ where: { customerId: msg.customerId }, select: { token: true } });
    } catch (err) {
      this.logger.warn(`Could not load push devices: ${err instanceof Error ? err.message : String(err)}`);
      return { messageId: 'no-device' };
    }
    if (devices.length === 0) return { messageId: 'no-device' };
    let firstId = '';
    for (let i = 0; i < devices.length; i += BATCH) {
      const batch = devices.slice(i, i + BATCH);
      const tickets = await this.post(
        batch.map((d) => ({
          to: d.token,
          title: msg.title,
          body: msg.body,
          data: msg.data ?? {},
          sound: 'default',
          channelId: ORDERS_CHANNEL_ID,
          priority: 'high',
        })),
      );
      const gone: string[] = [];
      tickets.forEach((t, idx) => {
        if (t.status === 'ok' && t.id && !firstId) firstId = t.id;
        if (t.status === 'error') {
          const token = batch[idx]?.token;
          if (t.details?.error === 'DeviceNotRegistered' && token) gone.push(token);
          else this.logger.warn(`Push not accepted: ${t.details?.error ?? ''} ${t.message ?? ''}`.trim());
        }
      });
      if (gone.length > 0) {
        await this.prisma.pushDevice.deleteMany({ where: { token: { in: gone } } }).catch(() => undefined);
      }
    }
    return { messageId: firstId || 'not-sent' };
  }

  private async post(messages: unknown[]): Promise<ExpoTicket[]> {
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(process.env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}),
        },
        body: JSON.stringify(messages),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await res.json().catch(() => null)) as { data?: ExpoTicket[]; errors?: { message?: string }[] } | null;
      if (!res.ok || !Array.isArray(json?.data)) {
        this.logger.warn(`Expo push request failed (http ${res.status}): ${json?.errors?.[0]?.message ?? 'no details'}`);
        return [];
      }
      return json.data;
    } catch (err) {
      this.logger.warn(`Expo push request failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }
}
