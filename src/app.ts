import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './swagger';
import {
  userController, tripController, commentController, commentRepo,
  karmaController, karmaPurchaseController, karmaPurchaseRepo,
  mercadopagoController,
  aiController, stepCommentController, stepCommentRepo, karmaRepo, pool,
  statsController, favoriteRepository, notificationRepo, pushDeviceRepo,
  companionController,
  collaboratorController, collaboratorRepo, userRepo, tripRepo,
  highlightRepo, aiPlanRequestRepo, weatherController, fxController, trophyRecorder, trophyRepo, rankingController, gameController,
  followRepo, priceEstimateRepo, referralRepo, referralController, accountRepo,
} from './container';
import { createAuthRouter }            from './routes/auth.routes';
import { createReferralsRouter }       from './routes/referrals.routes';
import { createTripsRouter }           from './routes/trips.routes';
import { createSharedRouter }          from './routes/shared.routes';
import { createSharedCommentsRouter }  from './routes/shared-comments.routes';
import { createCommentsRouter }        from './routes/comments.routes';
import { createKarmaRouter }           from './routes/karma.routes';
import { createAiRouter }              from './routes/ai.routes';
import { createFeaturedRouter, createStatsRouter, createFeedRouter } from './routes/landing.routes';
import { createFavoritesRouter }       from './routes/favorites.routes';
import { createNotificationsRouter }   from './routes/notifications.routes';
import { createCompanionRouter }       from './routes/companion.routes';
import { createHighlightsRouter }      from './routes/highlights.routes';
import { createWeatherRouter }         from './routes/weather.routes';
import { createFxRouter }               from './routes/fx.routes';
import { createSeoRouter }             from './routes/seo.routes';
import { createDataDeletionRouter }    from './routes/data-deletion.routes';
import { createAppRouter }             from './routes/app.routes';
import { createPushRouter }            from './routes/push.routes';
import { createTrophiesRouter }        from './routes/trophies.routes';
import { createRankingsRouter }       from './routes/rankings.routes';
import { createGameRouter }           from './routes/game.routes';
import { createUsersRouter }           from './routes/users.routes';
import { createPublicProfileRouter }   from './routes/public-profile.routes';
import { errorHandler, notFound } from './middleware/error.middleware';
import { noIndexApi, robotsTxt } from './middleware/no-index.middleware';
import { requestLoggerMiddleware } from './middleware/request-logger.middleware';
import { validateProductionSecrets } from './lib/validate-env';
import { stripPollutionKeys } from './lib/sanitize-body';

export const app = express();
// Vercel is the single proxy hop and overwrites X-Forwarded-For, so req.ip is the real client.
app.set('trust proxy', 1);

// Fail fast if production is misconfigured (B-5) — never sign tokens with the dev key.
validateProductionSecrets();

app.use(requestLoggerMiddleware);
// API-appropriate security headers. contentSecurityPolicy is disabled here — this is a
// JSON API (no HTML it serves), and the browser CSP is enforced at the frontend/Vercel edge.
app.use(helmet({ contentSecurityPolicy: false }));
app.use(noIndexApi);
const rawOrigin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:4200';
const corsOrigin = rawOrigin.includes(',') ? rawOrigin.split(',').map(o => o.trim()) : rawOrigin;
// maxAge caches the browser's CORS preflight (OPTIONS) result for 24h — without it Chrome
// falls back to a 5s cache, and since every request now carries X-Anonymous-Id (see
// AuthInterceptor in the frontend repo, 2026-09-09), even anonymous GETs on public paths
// like /featured, /stats, /shared/:id, /comments/:id trigger a preflight on nearly every call.
// exposedHeaders: ETag (WeatherService revalidation), X-New-Trophies (instant trophy celebration)
// and Retry-After (429 backoff; not CORS-safelisted, the frontend reads it) are readable
// cross-origin only when listed here.
app.use(cors({ origin: corsOrigin, credentials: true, maxAge: 86400, exposedHeaders: ['ETag', 'X-New-Trophies', 'Retry-After'] }));
app.use(cookieParser());
app.use(express.json());

// Recursively strip prototype-pollution keys from the parsed JSON body (B-6).
app.use((req, _res, next) => {
  stripPollutionKeys(req.body);
  next();
});

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/robots.txt', robotsTxt);
if (process.env.NODE_ENV !== 'production') {
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
  app.get('/api-docs.json', (_req, res) => res.json(swaggerSpec));
}

app.use('/auth',       createAuthRouter(userController, highlightRepo, referralRepo, accountRepo, notificationRepo));
app.use('/shared',     createSharedRouter(tripController, karmaController, favoriteRepository, notificationRepo, trophyRecorder, userRepo, referralRepo));
app.use('/favorites',  createFavoritesRouter(favoriteRepository));
app.use('/shared/:shareId/comments',
  createSharedCommentsRouter(pool, stepCommentController, stepCommentRepo, karmaRepo, notificationRepo, trophyRecorder),
);
app.use('/trips',    createTripsRouter(tripController, karmaController, collaboratorController, collaboratorRepo, userRepo, tripRepo, notificationRepo, trophyRecorder, priceEstimateRepo, aiPlanRequestRepo, referralRepo));
app.use('/comments', createCommentsRouter(commentController, commentRepo, karmaRepo));
app.use('/karma',    createKarmaRouter(karmaController, karmaPurchaseController, mercadopagoController, karmaPurchaseRepo, userRepo, notificationRepo, karmaRepo, pool));
app.use('/ai',       createAiRouter(aiController, karmaController, karmaRepo, aiPlanRequestRepo, notificationRepo, trophyRecorder, trophyRepo, userRepo, tripRepo, referralRepo));
app.use('/companion', createCompanionRouter(companionController, karmaController));
app.use('/featured', createFeaturedRouter(tripController));
app.use('/stats',    createStatsRouter(statsController));
app.use('/rankings', createRankingsRouter(rankingController));
app.use('/game',     createGameRouter(gameController, trophyRecorder));
app.use('/feed',     createFeedRouter(tripController));
app.use('/notifications', createNotificationsRouter(notificationRepo));
app.use('/trophies', createTrophiesRouter(trophyRepo, tripController, trophyRecorder));
app.use('/users',    createUsersRouter(userController, followRepo, notificationRepo, trophyRecorder));
app.use('/u',        createPublicProfileRouter(userController, tripRepo, followRepo, trophyRepo));
app.use('/highlights', createHighlightsRouter(highlightRepo));
app.use('/weather', createWeatherRouter(weatherController));
app.use('/referrals', createReferralsRouter(referralController, userRepo));
app.use('/fx',      createFxRouter(fxController));
app.use('/seo',     createSeoRouter(tripController));
app.use('/data-deletion-requests', createDataDeletionRouter());
app.use('/app',     createAppRouter());
app.use('/push',    createPushRouter(pushDeviceRepo));

app.use(notFound);
app.use(errorHandler);
