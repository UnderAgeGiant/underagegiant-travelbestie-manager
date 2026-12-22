import { Pool } from 'pg';
import { IPushDeviceRepository, PushPlatform } from '../interfaces/push-device.repository';

export class PgPushDeviceRepository implements IPushDeviceRepository {
  constructor(private readonly pool: Pool) {}

  async upsert(token: string, userId: string, platform: PushPlatform): Promise<void> {
    await this.pool.query(
      `INSERT INTO push_devices (token, user_id, platform) VALUES ($1, $2, $3)
       ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, last_seen_at = now()`,
      [token, userId, platform],
    );
  }

  async remove(token: string, userId: string): Promise<void> {
    await this.pool.query(`DELETE FROM push_devices WHERE token = $1 AND user_id = $2`, [token, userId]);
  }

  async listTokens(userId: string): Promise<string[]> {
    const { rows } = await this.pool.query(`SELECT token FROM push_devices WHERE user_id = $1`, [userId]);
    return rows.map(r => r.token as string);
  }

  async removeTokens(tokens: string[]): Promise<void> {
    if (tokens.length) await this.pool.query(`DELETE FROM push_devices WHERE token = ANY($1::text[])`, [tokens]);
  }
}
