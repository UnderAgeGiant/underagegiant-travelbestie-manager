import { waitUntil } from '@vercel/functions';
import { INotificationRepository } from './interfaces/notification.repository';
import { IPushDeviceRepository } from './interfaces/push-device.repository';
import { NotificationRecord, NotificationType } from '../types';
import { sendPush } from '../lib/fcm';
import { logger } from '../lib/logger';

/** F28: every stored notification is also pushed (FCM) to the user's devices. Wraps the real
 *  repository in container.ts, so every NotificationType, present and future, is pushed. The push
 *  runs after the response (waitUntil) and never fails the request that created the notification. */
export class PushingNotificationRepository implements INotificationRepository {
  constructor(private readonly inner: INotificationRepository, private readonly devices: IPushDeviceRepository) {}

  async add(data: { userId: string; type: NotificationType; title: string; body: string; url: string }): Promise<void> {
    await this.inner.add(data);
    waitUntil(this.push(data).catch(err => {
      logger.warn({ msg: 'push failed', type: data.type, err: String(err) });
    }));
  }

  private async push(data: { userId: string; title: string; body: string; url: string }): Promise<void> {
    const tokens = await this.devices.listTokens(data.userId); // first: most users have no device, one query
    if (tokens.length === 0 || await this.inner.isMuted(data.userId)) return;
    const dead = await sendPush(tokens, { title: data.title, body: data.body, url: data.url });
    if (dead.length) await this.devices.removeTokens(dead);
  }

  listByUser(userId: string): Promise<NotificationRecord[]> { return this.inner.listByUser(userId); }
  countUnread(userId: string): Promise<number> { return this.inner.countUnread(userId); }
  getStatus(userId: string): Promise<{ count: number; muted: boolean }> { return this.inner.getStatus(userId); }
  markAllRead(userId: string): Promise<void> { return this.inner.markAllRead(userId); }
  isMuted(userId: string): Promise<boolean> { return this.inner.isMuted(userId); }
  setMuted(userId: string, muted: boolean): Promise<void> { return this.inner.setMuted(userId, muted); }
}
