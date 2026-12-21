import type { ShownSuggestion } from './lib/suggest-history';
export type AttractionCategory = 'poi' | 'freetour' | 'event_party' | 'foodie';

export interface User {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  countryOfResidence: string | null;
  homePlace: Place | null;              // Feature 74 — home airport/city for trip cost estimates
  username: string | null;              // Feature 22 — opt-in public handle, lowercase
  firstPlanUsedAt: string | null;       // F79 — NULL = the free first plan is still available
  createdAt: string;
}

export interface PlannedAttraction {
  attractionId?: string;      // catalog id — absent on personal activities (Feature 71)
  activityType?: string;      // personal activity type, /^[a-z_]{1,30}$/ — list owned by the frontend
  title?: string;             // personal activities only (required there)
  mapsUrl?: string;           // personal activities only, Google Maps https link
  isPrivate?: boolean;        // personal activities only; hidden from every public read
  startTime: string | null;   // HH:mm — null when not set
  endTime:   string | null;   // HH:mm — null when not set
  date?: string;              // dd/mm/yyyy — which day within the stop
  category?: AttractionCategory; // null treated as 'poi' in app
  ticketPurchased?: boolean;  // user-toggled; only meaningful when the curated attraction has a ticketUrl
}

export interface Lodging {
  name: string;
  url: string;
  address?: string;
  notes?: string;
}

export interface TripStop {
  cityId: string;
  checkIn: string;                        // dd/mm/yyyy
  checkOut: string;                       // dd/mm/yyyy
  selectedAttractions: PlannedAttraction[];
  lodging?: Lodging;
}

export type TransitMode = 'flight' | 'train' | 'boat' | 'bus' | 'car';

export interface TransitSegment {
  mode: TransitMode;
  departureDate: string;                  // dd/mm/yyyy
  departureTime: string;                  // HH:mm
  arrivalDate: string;                    // dd/mm/yyyy
  arrivalTime: string;                    // HH:mm
  notes: string;
  durationMinutes?: number;
  carrier?: string;        // e.g. "Latam", "Iryo"
  locationUrl?: string;    // Google Maps link to the departure/arrival station or airport
}

export interface TransitLeg {
  fromCityId: string;
  toCityId: string;
  segments: TransitSegment[];
  date?: string;                          // dd/mm/yyyy
}

export interface Trip {
  id: string;
  title: string;
  stops: TripStop[];
  transits: TransitLeg[];
  ownerId: string;
  createdAt: string;
  shareId?: string;
  itineraryExportedAt?: string;
  isCollaborator?: boolean;   // true when this trip appears because the caller is an accepted collaborator, not the owner
  ownerName?: string;         // present only alongside isCollaborator
  ownerEmail?: string;        // present only alongside isCollaborator
  costSettings?: CostSettings;            // Feature 74 — defaults applied by the repository when absent
  costEstimate?: CostEstimate | null;     // Feature 74 — last snapshot; null/absent = never calculated
}

// Feature 74 — Trip Cost Estimate (contracts §18)
export type ComfortLevel = 'budget' | 'mid' | 'luxury';
export interface Place { geonameId: number; name: string; countryCode: string; iata: string }  // iata: /^[A-Z]{3}$/
export interface CostSettings { origin: Place | null; adults: number; children: number; infants: number; comfort: ComfortLevel } // adults 1–20, children 0–20, infants 0–20 (0–2 years: free, no rooms)
export interface UnestimatedLeg { from: string; to: string; mode: string }   // from/to: catalog cityId or '__home__'
export interface CostEstimate {
  totalUsd: number;                       // sum of the four lines, rounded to whole USD
  flightsUsd: number; lodgingUsd: number; ticketsUsd: number; groundUsd: number;
  nights: number; rooms: number;          // rooms = beds when comfort = 'budget'
  ticketCount: number; unpricedTicketCount: number;
  unestimated: UnestimatedLeg[];          // legs excluded from the total ("sin estimar")
  missingOrigin: boolean;                 // no origin → home flights not included
  settings: CostSettings;                 // what this snapshot was computed for
  inputsHash: string;                     // sha256 of the estimate inputs (see §18.1)
  calculatedAt: string;                   // ISO
  stale?: boolean;                        // computed on read, never stored: true when inputsHash ≠ the trip's current hash
}

export interface SharedTripPayload {
  id:               string;   // shareId (not trip_id)
  tripName:         string;
  ownerId?:         string;   // internal user UUID — populated by findByShareId; consumed by notify middleware
  ownerEmail:       string;
  ownerName:        string;
  ownerUsername?:   string | null;
  createdAt:        string;
  stops:            TripStop[];
  transits:         TransitLeg[];
  planId:           string;   // trips.trip_id — used by the frontend to reference the source plan
  tripId:           string;   // same as planId — internal UUID used by favorites
  favoriteCount?:   number;
  isFavoritedByMe?: boolean;
  costSettings?:    CostSettings;          // Feature 74 — origin reduced to {name, countryCode} by stripOwnerPii
  costEstimate?:    CostEstimate | null;   // Feature 74 — null when stale; origin reduced like costSettings
}

export interface FeedPlanAttraction {
  attractionId?: string;        // catalog entries only
  activityType?: string;        // personal activities (Feature 71) — private ones never reach the feed
  title?:        string;
  mapsUrl?:      string;
  date?:        string;         // dd/mm/yyyy
  startTime:    string | null;  // HH:mm
  endTime:      string | null;  // HH:mm
}

export interface FeedPlanStop {
  cityId:   string;
  checkIn:  string;             // dd/mm/yyyy
  checkOut: string;             // dd/mm/yyyy
  selectedAttractions: FeedPlanAttraction[];
}

/** One item of GET /feed. Deliberately has no owner email/id, transits, lodging, or per-viewer state. */
export interface FeedPlan {
  id:            string;        // shareId
  tripName:      string;
  ownerName:     string;
  ownerUsername: string | null;
  createdAt:     string;        // ISO
  favoriteCount: number;
  stops:         FeedPlanStop[];
}

export interface FeedPage {
  items:      FeedPlan[];
  nextCursor: string | null;
}

/** GET /u/:username (Feature 22). No email, no ids, no trophy progress. */
export interface PublicProfile {
  username:        string;
  name:            string;
  followerCount:   number;
  followingCount:  number;
  isFollowedByMe?: boolean;   // only for a logged-in viewer who is not the owner
  trophies:        EarnedTrophy[];
  visitedCityIds:  string[];
  trips:           FeedPlan[];
}

/** Raw DB row for the SEO summary of a shared trip (city ids, not names — repositories stay DB-only). */
export interface SeoSharedRow {
  id:              string;    // shareId
  tripName:        string;
  cityIds:         string[];  // stop order, may contain duplicates / unknown ids
  attractionCount: number;
  updatedAt:       string;    // ISO
}

/** Public, PII-free summary consumed by the frontend's crawler head function. */
export interface SeoSharedSummary {
  id:              string;
  tripName:        string;
  cities:          string[];  // display names, deduped, stop order
  attractionCount: number;
  updatedAt:       string;
  indexable:       boolean;
}

/** Public sitemap item — exactly this shape leaves the API. */
export interface SeoSitemapEntry { id: string; updatedAt: string; }

/** Repository-level sitemap row: carries cityIds so the controller can apply the known-city rule
 *  (CITY_NAMES lives in code, not SQL). cityIds is stripped before responding. */
export interface SeoSitemapRow extends SeoSitemapEntry { cityIds: string[]; }

/** Raw DB row for a real shared itinerary through a given city (GET /seo/city/:cityId/plans). */
export interface SeoCityPlanRow extends SeoSharedRow { favoriteCount: number; }

/** Public, PII-free plan card for a city guide page. */
export interface SeoCityPlan {
  id:              string;
  tripName:        string;
  cities:          string[];
  attractionCount: number;
  favoriteCount:   number;
}

export interface CollaboratorRecord {
  userId:     string;
  name:       string;
  email:      string;
  invitedAt:  string;   // ISO-8601
  acceptedAt: string | null;
}

export interface PendingCollaboratorInvite {
  tripId:     string;
  tripTitle:  string;
  ownerName:  string;
  invitedAt:  string;   // ISO-8601
}

export interface FavoriteToggleResult {
  favorited:     boolean;
  favoriteCount: number;
}

export interface HighlightStatusResult {
  seen: boolean;
}

export interface FavoritedTrip extends SharedTripPayload {
  favoritedAt: string;   // ISO-8601
}

// ── In-app notifications (Feature 25) ──────────────────────────────────────

/**
 * Discriminator for every notification. Future triggers (e.g. Feature 16's
 * collaborator invite) extend this union — the bell renders any type, so no
 * frontend change is needed. Also the hook for a future per-type mute.
 */
export type NotificationType = 'comment' | 'favorite' | 'clone' | 'purchase' | 'collaborator_invite' | 'collaborator_accepted' | 'ai_plan_ready' | 'ai_plan_failed' | 'trophy' | 'new_follower'
  | 'referral_reward' | 'referral_cap' | 'referral_same_browser' | 'ownership_transferred';

/** F81: where the referred visitor came from, and how a referral settled (contracts §19). */
export type ReferralChannel = 'link' | 'shared_plan' | 'card';
export type ReferralOutcome = 'paid' | 'cap' | 'same_browser';

export interface NotificationRecord {
  notificationId: string;
  userId:         string;
  type:           NotificationType;
  title:          string;
  body:           string;
  url:            string;   // in-app route the bell navigates to; may carry ?focus=<itemId> (contracts §9)
  read:           boolean;
  createdAt:      string;   // ISO-8601
}

// ─── Trophies (Feature 69) ───────────────────────────────────────────────────
export type TrophyType =
  | 'ai_plans' | 'comments' | 'favorites' | 'clones'
  | 'excel_export' | 'publish_plan' | 'share_plan' | 'plan_visited' | 'followers'
  | 'runner' | 'runner_persistent';
export type TrophyTier = 'bronze' | 'silver' | 'gold' | 'single';

export interface EarnedTrophy {
  type:     TrophyType;
  tier:     TrophyTier;
  earnedAt: string;   // ISO-8601
}

export interface TrophiesResponse {
  earned:   EarnedTrophy[];
  progress: Partial<Record<TrophyType, number>>;   // favorites = max over the user's plans
}

export interface AppStats {
  cities: number;
  users:  number;
  plans:  number;
}

// ─── Miel Runner (Feature 73) ───────────────────────────────────────────────
export interface FinishRunResponse { score: number; weeklyBest: number; newRecord: boolean; weekStart: string }

// ─── Rankings (Feature 70) ──────────────────────────────────────────────────
export interface RankedUser { name: string; username: string | null; value: number }
export interface RankedCity { cityId: string; value: number }
export interface RankedPlan { title: string; shareId: string; ownerName: string; value: number }
export interface WeeklyRankings {
  weekStart: string;     // YYYY-MM-DD, Monday, America/Santiago
  generatedAt: string;   // ISO instant the cached value was computed
  topPlanners: RankedUser[];
  topDestinations: RankedCity[];
  topTrophies: RankedUser[];
  topFavorited: RankedPlan[];
  topRunners: RankedUser[];   // best Miel Runner score this week (F73)
}
export interface MyRank { rank: number; value: number }
export interface MyRankings {
  weekStart: string;
  planners: MyRank | null;
  trophies: MyRank | null;
  favorited: MyRank | null;
  runners: MyRank | null;
}

export interface Comment {
  id: string;
  attractionId: string;
  name: string | null;                    // taken from JWT — never from request body; null = deleted author (F90)
  username?: string | null;
  text: string;
  rating: number;                         // 1–5
  color: string;
  date: string;
  createdAt: string;
}

export interface Karma {
  email: string;
  score: number;
}

export interface KarmaEventTarget {
  type: 'trip' | 'ai_plan_request';
  id: string;
  /** The trip's title — only ever populated when type === 'trip'. */
  name?: string;
}

export interface KarmaPurchaseMeta {
  provider: string;
  transactionId: string;
}

/** One row as read back from the karma_events table — pre-target-resolution. */
export interface KarmaEventRow {
  eventId: string;
  delta: number;
  reason: string;
  refId: string;
  createdAt: string;
}

/** Public API shape — target is null unless the referenced trip/ai_plan_requests
 *  row still exists (see list-karma-events.middleware.ts). */
export interface KarmaEvent {
  eventId: string;
  delta: number;
  reason: string;
  createdAt: string;
  target: KarmaEventTarget | null;
  /** Only populated for reason === 'karma_purchased'. Display-only — no CTA. */
  purchase?: KarmaPurchaseMeta;
}

export interface KarmaEventsPage {
  events: KarmaEvent[];
  nextCursor: string | null;
}

export interface TripSuggestion {
  id: number;
  title: string;
  summary: string;
  highlights: string[];
  cityIds?: string[];
}

export interface SuggestTripsResponse {
  options: TripSuggestion[];
}

export interface CatalogEntry { id: string; name: string; }
export type CityCatalog = Record<string, CatalogEntry[]>;

export interface PlanTripResponse {
  title: string;
  stops: TripStop[];
  transits: TransitLeg[];
}

export interface CityAttractionSuggestion {
  attractionId: string;   // must be one of the single-city cityCatalog IDs sent in the request
  date:         string;   // dd/mm/yyyy — within [checkIn, checkOut]
  startTime:    string;   // HH:mm
  endTime:      string;   // HH:mm
  reason:       string;   // one-sentence Spanish blurb
}

export interface SuggestCityAttractionsResponse {
  suggestions: CityAttractionSuggestion[];
}

export interface CompanionSuggestion {
  attractionId: string;   // must be one of the single-city cityCatalog IDs sent in the request
  date:         string;   // dd/mm/yyyy — within [checkIn, checkOut]
  startTime:    string;   // HH:mm — computed to land in a free slot
  endTime:      string;   // HH:mm
  reason:       string;   // one-sentence Spanish blurb, e.g. "Muchos viajeros visitan esto justo después"
}

export interface AuthPayload {
  userId: string;
  email: string;
  name: string;
}

export interface KarmaPackage {
  id: string;
  karma: number;
  price: string;    // string to preserve exact decimal, e.g. "3.99" — always equals prices.USD
  currency: string;    // ISO 4217, always "USD" for this field — see prices for other currencies
  label: string;
  prices: Record<string, string>; // e.g. { USD: "3.99", CLP: "3600" } — one entry per supported provider currency
}

export interface KarmaPurchase {
  purchaseId: string;
  userId: string;
  provider: string;             // 'paypal', 'mercadopago', etc.
  providerOrderId: string;      // provider's order ID
  providerCaptureId: string | null; // provider's capture ID; null until captured
  packageId: string;
  karmaAmount: number;
  amount: string;               // price as string to preserve decimal
  currency: string;             // ISO 4217 code
  status: 'pending' | 'completed' | 'failed' | 'refunded';
  failureReason: string | null; // set only when status transitions to 'failed'; e.g. 'rejected' | 'cancelled' | 'amount_mismatch'
  createdAt: string;
  completedAt: string | null;
}

export interface CompleteKarmaPurchaseResult {
  purchase: KarmaPurchase;
  newKarmaTotal: number;
}

// ── AI Plan Change Management ──────────────────────────────────────────────

export interface PlanSessionOptions {
  selectedOptionTitle:      string;
  selectedOptionSummary:    string;
  selectedOptionHighlights: string[];
  preferences:              string;
  duration:                 number;  // 0 when not specified
  budget:                   string;  // '' when not specified
  startDate:                string;  // '' when not specified
  cityIds:                  string[]; // F79 cities mode; [] in free-text mode (and in sessions stored before F79)
}

export interface PlanChangeInfo {
  type:                 'new_session' | 'free_change' | 'charged_change';
  freeChangesUsed:      number;   // count AFTER this call
  freeChangesRemaining: number;   // 0 when charged or limit reached
  reason?:              'major_change' | 'limit_reached'; // only on charged_change
}

export type PlanChangeResult =
  | { type: 'new_session' }
  | {
      type:                 'free_change';
      freeChangesUsed:      number;   // count BEFORE this change
      freeChangesRemaining: number;   // remaining AFTER this change = 2 - freeChangesUsed
      originalOptions:      PlanSessionOptions;
    }
  | {
      type:            'charged_change';
      reason:          'major_change' | 'limit_reached';
      freeChangesUsed: number;
      originalOptions: PlanSessionOptions;
    };

// ── AI Plan Timeout Resilience & History ───────────────────────────────────

export type AiPlanRequestStatus = 'pending' | 'completed' | 'failed';

/** Exactly what the user submitted to generate this plan — echoed back on the history page. cityCatalog is deliberately excluded (transport-only, not a "parameter the user chose"). */
export interface AiPlanRequestParams {
  selectedOption: TripSuggestion;
  preferences:    string;
  duration?:      number;
  budget?:        string;
  startDate?:     string;
  cityIds?:       string[];  // F79 cities mode
  firstRun?:      boolean;   // F79 — set on POST /ai/first-plan rows
  flow?:          'simple' | 'advanced';           // F84 — absent on rows before F84 (= advanced)
  cities?:        { id: string; name: string }[];  // F84 simple flow
}

export interface AiPlanRequestRecord {
  requestId:      string;
  userId:         string;
  planSessionId:  string;
  status:         AiPlanRequestStatus;
  karmaCharged:   number;
  requestParams:  AiPlanRequestParams;
  result?:        PlanTripResponse;
  changeInfo?:    PlanChangeInfo;
  errorMessage?:  string;
  createdAt:      string;
  completedAt?:   string;
  discardedAt?:   string;
  tripId?:        string | null;   // F79 — the trip a first-run job saved; null for normal runs
}

export interface StepComment {
  id:         string;
  stepKey:    string;
  authorName: string | null;   // null = deleted author (F90)
  authorUsername?: string | null;
  text:       string;
  createdAt:  string;
}

export type StepCommentsMap = Record<string, StepComment[]>;

export interface StepCommentAddResult {
  comment:      StepComment;
  karmaAwarded: boolean;
}

export type WeatherDayType = 'forecast' | 'historic' | 'unavailable';

export interface WeatherResponseDay {
  date: string;  // dd/mm/yyyy
  type: WeatherDayType;
  tempMaxC?: number;
  tempMinC?: number;
  weatherCode?: number;
}

declare global {
  namespace Express {
    interface Request {
      flowId: string;
      user?: AuthPayload;
      foundUser?: User;
      newEmailUser?: User;
      usernameOwner?: User;   // set by UserController.findByRequestedUsername (PUT /auth/profile)
      targetUser?: User;      // set by UserController.findByUsernameParam (/u/:username, /users/:username/*)
      newPasswordHash?: string;
      tokenUserId?: string;          // userId extracted from a validated refresh token
      newRawRefreshToken?: string;   // new raw refresh token after rotation
      trip?: Trip;
      karmaPurchase?: KarmaPurchase;
      result?: unknown;
      planChangeResult?: PlanChangeResult;   // ← plan change management
      suggestHistory?: ShownSuggestion[];
      suggestServedFromQueue?: boolean;
      sharedTripMeta?: { tripId: string; ownerId: string; tripName?: string };
      seoRow?: SeoSharedRow | null;      // set by TripController.seoShared
      invitedUser?: User;                // set by resolve-invitee.middleware.ts
      collaboratorAccepted?: boolean;     // set by CollaboratorController.accept
      aiPlanRequest?: AiPlanRequestRecord;  // set by find-ai-plan-request.middleware.ts
      weatherQuery?: { cityId: string; checkIn: string; checkOut: string; isoDates: string[] };
      itineraryContext?: import('./lib/itinerary/types').ItineraryContext;   // set by load-itinerary-context.middleware.ts (F78)
      referralCode?: string;   // F81: set by ReferralController.code for GET /referrals/me
      referralAttribution?: { channel: ReferralChannel; sameBrowser: boolean };   // F81: set by attach-referral.middleware.ts
      aiPlanFlow?: 'simple' | 'advanced';   // F84: set by attach-ai-plan-flow.middleware.ts for cta_trip_create
      aiPlanRequestId?: string;    // set by generate-ai-plan-request-id.middleware.ts (Task 4)
      karmaCharged?: number;       // Tokens this request spent (KarmaController.spendFor); refund handlers read it
      firstPlanClaimed?: boolean;  // F79 — set by claim-first-plan-if-available / require-first-plan-claim
      karmaEventsQuery?: { cursor: import('./lib/karma-events-cursor').KarmaEventsCursor | null; limit: number };
      returningUser?: boolean;   // F90: set by detect-returning-user.middleware.ts at register
      accountDeletion?: import('./repositories/interfaces/account.repository').AccountDeletionResult;   // F90: set by delete-account.middleware.ts
      feedQuery?: { cursor: import('./lib/feed-cursor').FeedCursor | null; limit: number };
    }
  }
}
