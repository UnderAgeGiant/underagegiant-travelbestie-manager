import { waitUntil } from '@vercel/functions';
import { logger } from './logger';

/** F90: best-effort delete of the PostHog person (past events stay, unlinked). Never throws.
 *  No-op unless POSTHOG_PERSONAL_API_KEY and POSTHOG_PROJECT_ID are both set. */
export function deletePosthogPerson(userId: string): void {
  const key = process.env.POSTHOG_PERSONAL_API_KEY;
  const project = process.env.POSTHOG_PROJECT_ID;
  if (!key || !project) return;
  // Private API lives on the app host (us.posthog.com), not the ingestion host (us.i.posthog.com).
  const host = (process.env.POSTHOG_HOST ?? 'https://us.i.posthog.com').replace('.i.posthog.com', '.posthog.com');
  const headers = { Authorization: `Bearer ${key}` };
  waitUntil((async () => {
    try {
      const find = await fetch(`${host}/api/projects/${project}/persons/?distinct_id=${encodeURIComponent(userId)}`,
        { headers, signal: AbortSignal.timeout(5000) });
      if (!find.ok) throw new Error(`lookup ${find.status}`);
      const { results } = await find.json() as { results: { id: string }[] };
      for (const p of results) {
        const res = await fetch(`${host}/api/projects/${project}/persons/${p.id}/`,
          { method: 'DELETE', headers, signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw new Error(`delete ${res.status}`);
      }
    } catch (err) {
      logger.warn({ event: 'analytics_failed', analyticsEvent: 'person_delete', error: String(err) });
    }
  })());
}
