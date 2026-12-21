export type PushPlatform = 'android' | 'ios' | 'web';

/** FCM registration tokens per user (table push_devices, F28). A token belongs to one user at a time. */
export interface IPushDeviceRepository {
  /** Insert or take over the token: its user becomes `userId` (a shared phone after a re-login), last_seen_at = now(). */
  upsert(token: string, userId: string, platform: PushPlatform): Promise<void>;
  /** Delete the token only if it belongs to `userId`. Idempotent. */
  remove(token: string, userId: string): Promise<void>;
  listTokens(userId: string): Promise<string[]>;
  /** Delete tokens FCM reported as unregistered/invalid, whoever owns them. */
  removeTokens(tokens: string[]): Promise<void>;
}
