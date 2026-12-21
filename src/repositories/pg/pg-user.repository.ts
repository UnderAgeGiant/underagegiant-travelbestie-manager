import { Pool } from 'pg';
import { IUserRepository } from '../interfaces/user.repository';
import { User, Place } from '../../types';

const INITIAL_KARMA = 10;

export class PgUserRepository implements IUserRepository {
  constructor(private readonly pool: Pool) {}

  async create(data: { name: string; email: string; passwordHash: string; returning?: boolean }): Promise<User> {
    const { rows: [row] } = await this.pool.query(
      `INSERT INTO users (name, email, password_hash, karma, first_plan_used_at)
       VALUES ($1, LOWER($2), $3, $4, CASE WHEN $5::boolean THEN now() END)
       RETURNING user_id, name, email, password_hash, country_of_residence, home_place, username, first_plan_used_at, created_at`,
      [data.name, data.email, data.passwordHash, data.returning ? 0 : INITIAL_KARMA, !!data.returning],
    );
    return mapUser(row);
  }

  async findByEmail(email: string): Promise<User | null> {
    const { rows: [row] } = await this.pool.query(
      `SELECT user_id, name, email, password_hash, country_of_residence, home_place, username, first_plan_used_at, created_at
       FROM users WHERE email = LOWER($1)`,
      [email],
    );
    return row ? mapUser(row) : null;
  }

  async findById(id: string): Promise<User | null> {
    const { rows: [row] } = await this.pool.query(
      `SELECT user_id, name, email, password_hash, country_of_residence, home_place, username, first_plan_used_at, created_at
       FROM users WHERE user_id = $1`,
      [id],
    );
    return row ? mapUser(row) : null;
  }

  async findByUsername(username: string): Promise<User | null> {
    const { rows: [row] } = await this.pool.query(
      `SELECT user_id, name, email, password_hash, country_of_residence, home_place, username, first_plan_used_at, created_at
       FROM users WHERE username = $1`,
      [username],
    );
    return row ? mapUser(row) : null;
  }

  async update(
    userId: string,
    fields: { name?: string; email?: string; passwordHash?: string; countryOfResidence?: string | null; homePlace?: Place | null; username?: string },
  ): Promise<User> {
    // A plain COALESCE($5, country_of_residence) can never express "set to NULL" — an
    // absent field (don't touch) and an explicit null (clear it) both collapse to the same
    // SQL parameter. clearCountry distinguishes them: true only when the caller explicitly
    // sent countryOfResidence: null (2026-09-08 feedback #5 — there was previously no way
    // to remove a previously-set país de residencia).
    const clearCountry = 'countryOfResidence' in fields && fields.countryOfResidence === null;
    // Same null-clears pattern for the home place (Feature 74): absent = keep, explicit null = clear.
    const clearHome = 'homePlace' in fields && fields.homePlace === null;
    const { rows: [row] } = await this.pool.query(
      `UPDATE users
       SET name                  = COALESCE($2, name),
           email                 = COALESCE($3, email),
           password_hash         = COALESCE($4, password_hash),
           country_of_residence  = CASE WHEN $6 THEN NULL ELSE COALESCE($5, country_of_residence) END,
           username              = COALESCE($7, username),
           home_place            = CASE WHEN $8 THEN NULL ELSE COALESCE($9::jsonb, home_place) END
       WHERE user_id = $1
       RETURNING user_id, name, email, password_hash, country_of_residence, home_place, username, first_plan_used_at, created_at`,
      [userId, fields.name ?? null, fields.email ?? null, fields.passwordHash ?? null, fields.countryOfResidence ?? null, clearCountry,
       fields.username ?? null, clearHome, fields.homePlace ? JSON.stringify(fields.homePlace) : null],
    );
    if (!row) throw new Error('User not found');
    return mapUser(row);
  }

  async claimFirstPlan(userId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE users SET first_plan_used_at = now()
       WHERE user_id = $1 AND first_plan_used_at IS NULL
       RETURNING user_id`,
      [userId],
    );
    return rowCount === 1;
  }

  async releaseFirstPlan(userId: string): Promise<void> {
    await this.pool.query(`UPDATE users SET first_plan_used_at = NULL WHERE user_id = $1`, [userId]);
  }
}

function mapUser(row: Record<string, unknown>): User {
  return {
    id:                  row.user_id as string,
    name:                row.name as string,
    email:               row.email as string,
    passwordHash:        row.password_hash as string,
    countryOfResidence:  (row.country_of_residence as string | null) ?? null,
    homePlace:           (row.home_place as Place | null) ?? null,
    username:            (row.username as string | null) ?? null,
    firstPlanUsedAt:     row.first_plan_used_at ? (row.first_plan_used_at as Date).toISOString() : null,
    createdAt:           (row.created_at as Date).toISOString(),
  };
}
