import { Pool } from 'pg';
import { AccountDeletionResult, IAccountRepository, TransferredTrip } from '../interfaces/account.repository';

export class PgAccountRepository implements IAccountRepository {
  constructor(private readonly pool: Pool) {}

  async deleteAccount(userId: string, emailHmac: string): Promise<AccountDeletionResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // FOR UPDATE can't sit on DISTINCT ON, so lock the owned trips first.
      await client.query('SELECT trip_id FROM trips WHERE owner_id = $1 FOR UPDATE', [userId]);
      // Shared trips (transferred or about to cascade): their public caches are evicted after commit.
      const { rows: shared } = await client.query(
        `SELECT t.share_id, array_remove(array_agg(DISTINCT s.city_id), NULL) AS city_ids
         FROM trips t LEFT JOIN trip_stops s ON s.trip_id = t.trip_id
         WHERE t.owner_id = $1 AND t.share_id IS NOT NULL
         GROUP BY t.trip_id, t.share_id`,
        [userId],
      );
      const { rows } = await client.query(
        `SELECT DISTINCT ON (t.trip_id) t.trip_id, t.title, c.user_id AS new_owner_id
         FROM trips t JOIN trip_collaborators c ON c.trip_id = t.trip_id AND c.accepted_at IS NOT NULL
         WHERE t.owner_id = $1
         ORDER BY t.trip_id, c.accepted_at ASC`,
        [userId],
      );
      const transferred: TransferredTrip[] = rows.map((r) => ({
        tripId: r.trip_id as string, title: r.title as string, newOwnerId: r.new_owner_id as string,
      }));
      for (const t of transferred) {
        await client.query('UPDATE trips SET owner_id = $2, updated_at = now() WHERE trip_id = $1', [t.tripId, t.newOwnerId]);
        await client.query('DELETE FROM trip_collaborators WHERE trip_id = $1 AND user_id = $2', [t.tripId, t.newOwnerId]);
      }
      // Duplicates the F90 ON DELETE SET NULL rules on purpose: also clears author_name,
      // and works even if an FK rename in the schema block missed.
      await client.query('UPDATE attraction_comments SET user_id = NULL WHERE user_id = $1', [userId]);
      await client.query('UPDATE step_comments SET user_id = NULL, author_name = NULL WHERE user_id = $1', [userId]);
      await client.query('UPDATE karma_purchases SET user_id = NULL WHERE user_id = $1', [userId]);
      await client.query('INSERT INTO deleted_account_emails (email_hmac) VALUES ($1) ON CONFLICT DO NOTHING', [emailHmac]);
      const { rows: [{ n }] } = await client.query('SELECT count(*)::int AS n FROM trips WHERE owner_id = $1', [userId]);
      await client.query('DELETE FROM users WHERE user_id = $1', [userId]);
      await client.query('COMMIT');
      return {
        transferred, tripsDeleted: n as number,
        sharedTrips: shared.map((r) => ({ shareId: r.share_id as string, cityIds: r.city_ids as string[] })),
      };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async isDeletedEmail(emailHmac: string): Promise<boolean> {
    const { rowCount } = await this.pool.query('SELECT 1 FROM deleted_account_emails WHERE email_hmac = $1', [emailHmac]);
    return (rowCount ?? 0) > 0;
  }
}
