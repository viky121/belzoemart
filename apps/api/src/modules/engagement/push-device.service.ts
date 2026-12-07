import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';

/** At most this many phones per customer; the oldest drop off. */
export const MAX_PUSH_DEVICES_PER_CUSTOMER = 10;
/** Expo push token, as the app gets it from expo-notifications. */
export const EXPO_PUSH_TOKEN_RE = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,120}\]$/;

/** Which phones get a customer's order updates (see ExpoPushProvider). */
@Injectable()
export class PushDeviceService {
  constructor(private readonly prisma: PrismaService) {}

  /** This phone now belongs to this customer (a token moves when someone else logs in on the phone). */
  async register(customerId: string, token: string, platform: 'android' | 'ios'): Promise<{ registered: true }> {
    await this.prisma.pushDevice.upsert({
      where: { token },
      create: { customerId, token, platform },
      update: { customerId, platform },
    });
    const extra = await this.prisma.pushDevice.findMany({
      where: { customerId },
      orderBy: { updatedAt: 'desc' },
      skip: MAX_PUSH_DEVICES_PER_CUSTOMER,
      select: { id: true },
    });
    if (extra.length > 0) await this.prisma.pushDevice.deleteMany({ where: { id: { in: extra.map((d) => d.id) } } });
    return { registered: true };
  }

  /** Logout on this phone: only the caller's own token can be removed. */
  async unregister(customerId: string, token: string): Promise<{ removed: number }> {
    const res = await this.prisma.pushDevice.deleteMany({ where: { customerId, token } });
    return { removed: res.count };
  }
}
