import { randomUUID } from 'crypto';
import { DEFAULT_COST_SETTINGS } from '../../src/lib/cost-defaults';
import { normalizeSearch } from '../../src/lib/search-normalize';
import { IUserRepository } from '../../src/repositories/interfaces/user.repository';
import { ITripRepository } from '../../src/repositories/interfaces/trip.repository';
import { ICommentRepository } from '../../src/repositories/interfaces/comment.repository';
import { IKarmaRepository } from '../../src/repositories/interfaces/karma.repository';
import { IKarmaPurchaseRepository } from '../../src/repositories/interfaces/karma-purchase.repository';
import { IStepCommentRepository } from '../../src/repositories/interfaces/step-comment.repository';
import { User, Trip, TripStop, TransitLeg, CostSettings, CostEstimate, Place, Comment, Karma, SharedTripPayload, KarmaPurchase, CompleteKarmaPurchaseResult, StepComment, StepCommentsMap, FavoriteToggleResult, FavoritedTrip, NotificationRecord, NotificationType, AiPlanRequestRecord, AiPlanRequestParams, PlanChangeInfo, PlanTripResponse, KarmaEventRow, FeedPage, FeedPlan, SeoSharedRow, SeoSitemapRow, SeoCityPlanRow, EarnedTrophy, TrophyTier, TrophyType, MyRankings, WeeklyRankings, FinishRunResponse } from '../../src/types';
import { IFavoriteRepository } from '../../src/repositories/interfaces/favorite.repository.interface';
import { INotificationRepository, NOTIFICATIONS_LIST_LIMIT } from '../../src/repositories/interfaces/notification.repository';
import { ICollaboratorRepository } from '../../src/repositories/interfaces/collaborator.repository';
import { CollaboratorRecord, PendingCollaboratorInvite, ReferralChannel, ReferralOutcome } from '../../src/types';
import { IHighlightRepository } from '../../src/repositories/interfaces/highlight.repository.interface';
import { IAiPlanRequestRepository } from '../../src/repositories/interfaces/ai-plan-request.repository';
import { KarmaEventsCursor } from '../../src/lib/karma-events-cursor';
import { FeedCursor, encodeFeedCursor } from '../../src/lib/feed-cursor';
import { ITrophyRepository } from '../../src/repositories/interfaces/trophy.repository';
import { IFollowRepository } from '../../src/repositories/interfaces/follow.repository';
import { IRankingRepository } from '../../src/repositories/interfaces/ranking.repository';
import { IGameRepository } from '../../src/repositories/interfaces/game.repository';
import { IReferralRepository } from '../../src/repositories/interfaces/referral.repository';
import { IAccountRepository, AccountDeletionResult } from '../../src/repositories/interfaces/account.repository';
import { IPushDeviceRepository, PushPlatform } from '../../src/repositories/interfaces/push-device.repository';
import { generateReferralCode, REFERRAL_REWARD, REFERRAL_MONTHLY_CAP } from '../../src/lib/referrals';

export class StubUserRepository implements IUserRepository {
  private byEmail = new Map<string, User>();
  private byId    = new Map<string, User>();

  constructor(initialUsers: User[] = []) {
    for (const user of initialUsers) {
      const copy = { ...user };
      this.byEmail.set(copy.email.toLowerCase(), copy);
      this.byId.set(copy.id, copy);
    }
  }

  async create(data: { name: string; email: string; passwordHash: string; returning?: boolean }): Promise<User> {
    const { returning, ...rest } = data;
    const user: User = { id: randomUUID(), ...rest, email: data.email.toLowerCase(), countryOfResidence: null, homePlace: null, username: null, firstPlanUsedAt: returning ? new Date().toISOString() : null, createdAt: new Date().toISOString() };
    this.byEmail.set(user.email, user);
    this.byId.set(user.id, user);
    return user;
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.byEmail.get(email.toLowerCase()) ?? null;
  }

  async findById(id: string): Promise<User | null> {
    return this.byId.get(id) ?? null;
  }

  async findByUsername(username: string): Promise<User | null> {
    return [...this.byId.values()].find(u => u.username === username) ?? null;
  }

  async update(
    userId: string,
    fields: { name?: string; email?: string; passwordHash?: string; countryOfResidence?: string | null; homePlace?: Place | null; username?: string },
  ): Promise<User> {
    const user = this.byId.get(userId);
    if (!user) throw new Error('User not found');
    if (fields.name !== undefined) user.name = fields.name;
    if (fields.username !== undefined) user.username = fields.username;
    if (fields.email !== undefined) {
      this.byEmail.delete(user.email);
      user.email = fields.email.toLowerCase();
      this.byEmail.set(user.email, user);
    }
    if (fields.passwordHash !== undefined) user.passwordHash = fields.passwordHash;
    if (fields.countryOfResidence !== undefined) user.countryOfResidence = fields.countryOfResidence;
    if (fields.homePlace !== undefined) user.homePlace = fields.homePlace;
    return { ...user };
  }

  async claimFirstPlan(userId: string): Promise<boolean> {
    const user = this.byId.get(userId);
    if (!user || user.firstPlanUsedAt) return false;
    user.firstPlanUsedAt = new Date().toISOString();
    return true;
  }

  async releaseFirstPlan(userId: string): Promise<void> {
    const user = this.byId.get(userId);
    if (user) user.firstPlanUsedAt = null;
  }
}

export class StubTripRepository implements ITripRepository {
  private trips = new Map<string, Trip>();

  async create(data: {
    title: string; stops: TripStop[]; transits: TransitLeg[]; ownerId: string;
    sourceAiPlanRequestId?: string; sourcePlanSessionId?: string;
    costSettings?: CostSettings; costEstimate?: CostEstimate | null;
  }): Promise<Trip> {
    const { sourceAiPlanRequestId: _unused1, sourcePlanSessionId: _unused2, ...tripData } = data;
    // Mirrors the DB defaults: costSettings always present, costEstimate null until calculated.
    const trip: Trip = {
      id: randomUUID(), ...tripData,
      costSettings: data.costSettings ?? { ...DEFAULT_COST_SETTINGS },
      costEstimate: data.costEstimate ?? null,
      createdAt: new Date().toISOString(),
    };
    this.trips.set(trip.id, trip);
    return trip;
  }

  async findByOwner(ownerId: string): Promise<Trip[]> {
    return [...this.trips.values()].filter(t => t.ownerId === ownerId);
  }

  async findById(id: string): Promise<Trip | null> {
    return this.trips.get(id) ?? null;
  }

  async update(id: string, data: Partial<Pick<Trip, 'title' | 'stops' | 'transits' | 'costSettings'>>): Promise<Trip | null> {
    const trip = this.trips.get(id);
    if (!trip) return null;
    // Absent keys keep their stored value (the PG repo writes only the fields that are present).
    const defined = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    const updated = { ...trip, ...defined };
    this.trips.set(id, updated);
    return updated;
  }

  async saveEstimate(id: string, estimate: CostEstimate): Promise<void> {
    const trip = this.trips.get(id);
    if (trip) this.trips.set(id, { ...trip, costEstimate: estimate });
  }

  async setExportedAt(id: string): Promise<void> {
    const trip = this.trips.get(id);
    if (trip) this.trips.set(id, { ...trip, itineraryExportedAt: new Date().toISOString() });
  }

  async clearShare(id: string): Promise<void> {
    const trip = this.trips.get(id);
    if (trip) this.trips.set(id, { ...trip, shareId: undefined });
  }

  async setShareId(id: string, shareId: string): Promise<Trip | null> {
    const trip = this.trips.get(id);
    if (!trip) return null;
    const updated = { ...trip, shareId };
    this.trips.set(id, updated);
    return updated;
  }

  async findByShareId(shareId: string): Promise<SharedTripPayload | null> {
    const trip = [...this.trips.values()].find(t => t.shareId === shareId);
    if (!trip) return null;
    return { id: shareId, tripName: trip.title, ownerEmail: '', ownerName: '', ownerUsername: null, createdAt: trip.createdAt, stops: trip.stops, transits: trip.transits, planId: trip.id, tripId: trip.id, ownerId: trip.ownerId,
      costSettings: trip.costSettings, costEstimate: trip.costEstimate ?? null };
  }

  async findManyByShareIds(shareIds: string[]): Promise<SharedTripPayload[]> {
    const results: SharedTripPayload[] = [];
    for (const id of shareIds) {
      const found = await this.findByShareId(id);
      if (found) results.push(found);
    }
    return results;
  }

  async searchShared(query: string): Promise<SharedTripPayload[]> {
    const q = normalizeSearch(query);
    if (!q) return [];
    return [...this.trips.values()]
      .filter(t => t.shareId && normalizeSearch(t.title).includes(q))
      .slice(0, 5)
      .map(t => ({ id: t.shareId!, tripName: t.title, ownerEmail: '', ownerName: '', ownerUsername: null, createdAt: t.createdAt, stops: t.stops, transits: t.transits, planId: t.id, tripId: t.id }));
  }

  private favoriteCounts = new Map<string, number>(); // shareId -> favorite count

  setFavoriteCount(shareId: string, n: number): void { this.favoriteCounts.set(shareId, n); }

  setCreatedAt(id: string, iso: string): void {
    const t = this.trips.get(id);
    if (t) this.trips.set(id, { ...t, createdAt: iso });
  }

  private attractionCount(t: Trip): number {
    return t.stops.reduce((n, s) => n + s.selectedAttractions.length, 0);
  }

  async findSeoRow(shareId: string): Promise<SeoSharedRow | null> {
    const t = [...this.trips.values()].find(x => x.shareId === shareId);
    if (!t) return null;
    return {
      id: shareId, tripName: t.title, cityIds: t.stops.map(s => s.cityId),
      attractionCount: this.attractionCount(t), updatedAt: t.createdAt,
    };
  }

  async listSeoIndex(minAttractions: number, limit: number): Promise<SeoSitemapRow[]> {
    return [...this.trips.values()]
      .filter(t => t.shareId && this.attractionCount(t) >= minAttractions)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map(t => ({ id: t.shareId!, updatedAt: t.createdAt, cityIds: t.stops.map(s => s.cityId) }));
  }

  async listSeoCityPlans(cityId: string, minAttractions: number, limit: number): Promise<SeoCityPlanRow[]> {
    return [...this.trips.values()]
      .filter(t => t.shareId && t.stops.some(s => s.cityId === cityId) && this.attractionCount(t) >= minAttractions)
      .map(t => ({
        id: t.shareId!, tripName: t.title, cityIds: t.stops.map(s => s.cityId),
        attractionCount: this.attractionCount(t), updatedAt: t.createdAt,
        favoriteCount: this.favoriteCounts.get(t.shareId!) ?? 0,
      }))
      .sort((a, b) => b.favoriteCount - a.favoriteCount || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
  }

  async listSharedByOwner(ownerId: string, limit: number): Promise<FeedPlan[]> {
    return [...this.trips.values()].filter(t => t.ownerId === ownerId && t.shareId && t.stops.length > 0).slice(0, limit)
      .map(t => ({ id: t.shareId!, tripName: t.title, ownerName: '', ownerUsername: null, createdAt: t.createdAt, favoriteCount: 0,
        stops: t.stops.map(s => ({ cityId: s.cityId, checkIn: s.checkIn, checkOut: s.checkOut, selectedAttractions: [] })) }));
  }
  followees = new Map<string, Set<string>>();   // followerId → followee ids; tests seed it
  async listFollowingFeed(followerId: string, _cursor: FeedCursor | null, limit: number): Promise<FeedPage> {
    const ids = this.followees.get(followerId) ?? new Set<string>();
    const items = (await Promise.all([...ids].map(id => this.listSharedByOwner(id, limit)))).flat().slice(0, limit);
    return { items, nextCursor: null };
  }

  async listFeed(cursor: FeedCursor | null, limit: number): Promise<FeedPage> {
    const eligible = [...this.trips.values()]
      .filter(t => t.shareId && t.stops.length > 0)
      .map(t => ({ t, fav: this.favoriteCounts.get(t.shareId!) ?? 0 }))
      .sort((a, b) => b.fav - a.fav
        || b.t.createdAt.localeCompare(a.t.createdAt)
        || b.t.id.localeCompare(a.t.id));

    const startIdx = cursor
      ? eligible.findIndex(e =>
          e.fav < cursor.favoriteCount ||
          (e.fav === cursor.favoriteCount && (e.t.createdAt < cursor.createdAt ||
            (e.t.createdAt === cursor.createdAt && e.t.id < cursor.tripId))))
      : 0;
    if (startIdx === -1) return { items: [], nextCursor: null };

    const slice   = eligible.slice(startIdx, startIdx + limit + 1);
    const hasMore = slice.length > limit;
    const page    = hasMore ? slice.slice(0, limit) : slice;
    const items = page.map(({ t, fav }) => ({
      id: t.shareId!, tripName: t.title, ownerName: '', ownerUsername: null, createdAt: t.createdAt, favoriteCount: fav,
      stops: t.stops.map(s => ({
        cityId: s.cityId, checkIn: s.checkIn, checkOut: s.checkOut,
        selectedAttractions: s.selectedAttractions.map(a => ({
          attractionId: a.attractionId, ...(a.date ? { date: a.date } : {}),
          startTime: a.startTime, endTime: a.endTime,
        })),
      })),
    }));
    const last = page[page.length - 1];
    const nextCursor = hasMore && last
      ? encodeFeedCursor({ favoriteCount: last.fav, createdAt: last.t.createdAt, tripId: last.t.id })
      : null;
    return { items, nextCursor };
  }

  async delete(id: string): Promise<boolean> {
    return this.trips.delete(id);
  }
}

export class StubCommentRepository implements ICommentRepository {
  private comments = new Map<string, Comment[]>();
  private karmaSlots = new Set<string>(); // `${userId}:${attractionId}`

  async add(data: Omit<Comment, 'id' | 'createdAt'> & { userId: string }): Promise<Comment> {
    const { userId: _userId, ...rest } = data;
    const comment: Comment = { id: randomUUID(), ...rest, createdAt: new Date().toISOString() };
    const list = this.comments.get(data.attractionId) ?? [];
    this.comments.set(data.attractionId, [...list, comment]);
    return comment;
  }

  async findByAttractions(ids: string[]): Promise<Record<string, Comment[]>> {
    const result: Record<string, Comment[]> = {};
    for (const id of ids) {
      result[id] = this.comments.get(id) ?? [];
    }
    return result;
  }

  async markFirstAttractionComment(userId: string, attractionId: string): Promise<boolean> {
    const key = `${userId}:${attractionId}`;
    if (this.karmaSlots.has(key)) return false;
    this.karmaSlots.add(key);
    return true;
  }
}

export class StubKarmaRepository implements IKarmaRepository {
  awarded: { userId: string; amount: number; reason: string; refId: string }[] = [];
  events: (KarmaEventRow & { userId: string })[] = [];
  private score: number;
  private clockMs = Date.now();

  constructor(initialScore = 100) { this.score = initialScore; }

  setScore(score: number): void { this.score = score; }

  async get(email: string): Promise<Karma> {
    return { email, score: this.score };
  }

  async spend(userId: string, refId: string): Promise<void> {
    this.recordEvent(userId, -1, 'itinerary_exported', refId);
  }

  async spendAmount(userId: string, amount: number, reason: string, refId: string): Promise<void> {
    this.recordEvent(userId, -amount, reason, refId);
  }

  async award(userId: string, amount: number, reason: string, refId: string): Promise<void> {
    this.awarded.push({ userId, amount, reason, refId });
    this.recordEvent(userId, amount, reason, refId);
  }

  async listEvents(
    userId: string,
    cursor: KarmaEventsCursor | null,
    limit: number,
  ): Promise<{ rows: KarmaEventRow[]; hasMore: boolean }> {
    const sorted = this.events
      .filter(e => e.userId === userId)
      .sort((a, b) => {
        if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
        return a.eventId < b.eventId ? 1 : -1;
      });
    const startIndex = cursor
      ? sorted.findIndex(e => e.createdAt === cursor.createdAt && e.eventId === cursor.eventId) + 1
      : 0;
    const page = sorted.slice(startIndex, startIndex + limit + 1);
    const hasMore = page.length > limit;
    const trimmed = hasMore ? page.slice(0, limit) : page;
    return { rows: trimmed.map(({ userId: _u, ...rest }) => rest), hasMore };
  }

  private recordEvent(userId: string, delta: number, reason: string, refId: string): void {
    this.clockMs += 1; // strictly increasing even across same-millisecond calls in one test
    this.events.push({
      eventId: randomUUID(),
      userId, delta, reason, refId,
      createdAt: new Date(this.clockMs).toISOString(),
    });
  }
}

export class StubStepCommentRepository implements IStepCommentRepository {
  private comments: StepComment[] = [];
  private karmaSlots = new Set<string>();

  async getAllForTrip(tripId: string): Promise<StepCommentsMap> {
    const map: StepCommentsMap = {};
    for (const c of this.comments.filter(c => c.stepKey.startsWith(''))) {
      if (!map[c.stepKey]) map[c.stepKey] = [];
      map[c.stepKey].push(c);
    }
    return map;
  }

  async add(data: { tripId: string; stepKey: string; userId: string; authorName: string; text: string }): Promise<StepComment> {
    const comment: StepComment = {
      id: randomUUID(), stepKey: data.stepKey,
      authorName: data.authorName, text: data.text,
      createdAt: new Date().toISOString(),
    };
    this.comments.push(comment);
    return comment;
  }

  async isFirstCommentOnStep(userId: string, tripId: string, stepKey: string): Promise<boolean> {
    const key = `${userId}:${tripId}:${stepKey}`;
    if (this.karmaSlots.has(key)) return false;
    this.karmaSlots.add(key);
    return true;
  }
}

export class StubKarmaPurchaseRepository implements IKarmaPurchaseRepository {
  private store = new Map<string, KarmaPurchase>();

  async createPurchaseIntent(
    userId: string, provider: string, providerOrderId: string, packageId: string,
    karmaAmount: number, amount: string, currency: string,
  ): Promise<KarmaPurchase> {
    const p: KarmaPurchase = {
      purchaseId: randomUUID(), userId, provider, providerOrderId, providerCaptureId: null,
      packageId, karmaAmount, amount, currency, status: 'pending', failureReason: null,
      createdAt: new Date().toISOString(), completedAt: null,
    };
    this.store.set(providerOrderId, p);
    return p;
  }

  async findByOrderId(providerOrderId: string): Promise<KarmaPurchase | null> {
    return this.store.get(providerOrderId) ?? null;
  }

  async completePurchase(providerOrderId: string, captureId: string): Promise<CompleteKarmaPurchaseResult> {
    const p = this.store.get(providerOrderId);
    if (!p) throw Object.assign(new Error('Not found'), { status: 404 });
    const completed: KarmaPurchase = {
      ...p, providerCaptureId: captureId,
      status: 'completed', completedAt: new Date().toISOString(),
    };
    this.store.set(providerOrderId, completed);
    return { purchase: completed, newKarmaTotal: p.karmaAmount };
  }

  async failPurchase(providerOrderId: string, reason: string): Promise<void> {
    const p = this.store.get(providerOrderId);
    if (p) this.store.set(providerOrderId, { ...p, status: 'failed', failureReason: reason });
  }
}

export class StubFavoriteRepository implements IFavoriteRepository {
  private rows: Array<{ userId: string; tripId: string; createdAt: Date }> = [];

  async toggle(userId: string, tripId: string): Promise<FavoriteToggleResult> {
    const idx = this.rows.findIndex(r => r.userId === userId && r.tripId === tripId);
    if (idx >= 0) {
      this.rows.splice(idx, 1);
    } else {
      this.rows.push({ userId, tripId, createdAt: new Date() });
    }
    const favoriteCount = this.rows.filter(r => r.tripId === tripId).length;
    return { favorited: idx < 0, favoriteCount };
  }

  async list(userId: string): Promise<FavoritedTrip[]> {
    return this.rows
      .filter(r => r.userId === userId)
      .map(r => ({
        id:              'stub-share-id',
        shareId:         'stub-share-id',
        tripId:          r.tripId,
        planId:          r.tripId,
        tripName:        'Stub Trip',
        ownerName:       'Stub Owner',
        ownerEmail:      '',
        createdAt:       new Date().toISOString(),
        stops:           [],
        transits:        [],
        favoritedAt:     r.createdAt.toISOString(),
        favoriteCount:   1,
        isFavoritedByMe: true,
      }));
  }

  async getCountAndStatus(tripId: string, userId: string | null) {
    const favoriteCount   = this.rows.filter(r => r.tripId === tripId).length;
    const isFavoritedByMe = !!userId && this.rows.some(r => r.tripId === tripId && r.userId === userId);
    return { favoriteCount, isFavoritedByMe };
  }
}

export class StubHighlightRepository implements IHighlightRepository {
  private seen = new Set<string>(); // `${userId}:${highlightType}`

  async hasSeen(userId: string, highlightType: string): Promise<boolean> {
    return this.seen.has(`${userId}:${highlightType}`);
  }

  async markSeen(userId: string, highlightType: string): Promise<void> {
    this.seen.add(`${userId}:${highlightType}`);
  }
}

export class StubNotificationRepository implements INotificationRepository {
  items: NotificationRecord[] = [];
  mutedUsers = new Set<string>();

  async add(data: { userId: string; type: NotificationType; title: string; body: string; url: string }): Promise<void> {
    if (this.mutedUsers.has(data.userId)) return;
    this.items.unshift({ notificationId: randomUUID(), ...data, read: false, createdAt: new Date().toISOString() });
  }

  async listByUser(userId: string): Promise<NotificationRecord[]> {
    return this.items.filter(n => n.userId === userId).slice(0, NOTIFICATIONS_LIST_LIMIT).map(n => ({ ...n }));
  }

  async countUnread(userId: string): Promise<number> {
    return this.items.filter(n => n.userId === userId && !n.read).length;
  }

  async getStatus(userId: string): Promise<{ count: number; muted: boolean }> {
    return { count: await this.countUnread(userId), muted: await this.isMuted(userId) };
  }

  async markAllRead(userId: string): Promise<void> {
    this.items = this.items.map(n => (n.userId === userId ? { ...n, read: true } : n));
  }

  async isMuted(userId: string): Promise<boolean> {
    return this.mutedUsers.has(userId);
  }

  async setMuted(userId: string, muted: boolean): Promise<void> {
    if (muted) this.mutedUsers.add(userId);
    else this.mutedUsers.delete(userId);
  }
}

export class StubPushDeviceRepository implements IPushDeviceRepository {
  devices = new Map<string, { userId: string; platform: PushPlatform }>();

  async upsert(token: string, userId: string, platform: PushPlatform): Promise<void> {
    this.devices.set(token, { userId, platform });
  }

  async remove(token: string, userId: string): Promise<void> {
    if (this.devices.get(token)?.userId === userId) this.devices.delete(token);
  }

  async listTokens(userId: string): Promise<string[]> {
    return [...this.devices].filter(([, d]) => d.userId === userId).map(([t]) => t);
  }

  async removeTokens(tokens: string[]): Promise<void> {
    for (const t of tokens) this.devices.delete(t);
  }
}

export class StubAiPlanRequestRepository implements IAiPlanRequestRepository {
  private rows = new Map<string, AiPlanRequestRecord>();

  async insert(data: {
    requestId: string;
    userId: string;
    planSessionId: string;
    karmaCharged: number;
    requestParams: AiPlanRequestParams;
  }): Promise<AiPlanRequestRecord> {
    const record: AiPlanRequestRecord = {
      requestId: data.requestId,
      userId: data.userId,
      planSessionId: data.planSessionId,
      status: 'pending',
      karmaCharged: data.karmaCharged,
      requestParams: data.requestParams,
      createdAt: new Date().toISOString(),
    };
    this.rows.set(record.requestId, record);
    return { ...record };
  }

  async markCompleted(requestId: string, result: PlanTripResponse, changeInfo: PlanChangeInfo, tripId?: string): Promise<void> {
    const row = this.rows.get(requestId);
    if (!row) return;
    this.rows.set(requestId, { ...row, status: 'completed', result, changeInfo, completedAt: new Date().toISOString(), tripId: tripId ?? null });
  }

  async markFailed(requestId: string, errorMessage: string): Promise<void> {
    const row = this.rows.get(requestId);
    if (!row) return;
    this.rows.set(requestId, { ...row, status: 'failed', errorMessage, completedAt: new Date().toISOString() });
  }

  async findById(requestId: string): Promise<AiPlanRequestRecord | null> {
    const row = this.rows.get(requestId);
    return row ? { ...row } : null;
  }

  async listByUser(userId: string): Promise<AiPlanRequestRecord[]> {
    return [...this.rows.values()]
      .filter(r => r.userId === userId && r.status !== 'pending' && !r.discardedAt && !r.tripId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(r => ({ ...r }));
  }

  async delete(requestId: string, userId: string): Promise<void> {
    const row = this.rows.get(requestId);
    if (row && row.userId === userId) this.rows.delete(requestId);
  }

  async discard(requestId: string, userId: string): Promise<void> {
    const row = this.rows.get(requestId);
    if (row && row.userId === userId) {
      this.rows.set(requestId, { ...row, discardedAt: new Date().toISOString() });
    }
  }
}

export class StubCollaboratorRepository implements ICollaboratorRepository {
  rows: Array<{ tripId: string; userId: string; invitedAt: string; acceptedAt: string | null }> = [];

  constructor(
    private readonly users: StubUserRepository,
    private readonly trips: StubTripRepository,
  ) {}

  async invite(tripId: string, userId: string): Promise<string> {
    const invitedAt = new Date().toISOString();
    this.rows.push({ tripId, userId, invitedAt, acceptedAt: null });
    return invitedAt;
  }

  async accept(tripId: string, userId: string): Promise<boolean> {
    const row = this.rows.find(r => r.tripId === tripId && r.userId === userId && r.acceptedAt === null);
    if (!row) return false;
    row.acceptedAt = new Date().toISOString();
    return true;
  }

  async remove(tripId: string, userId: string): Promise<void> {
    this.rows = this.rows.filter(r => !(r.tripId === tripId && r.userId === userId));
  }

  async listForTrip(tripId: string): Promise<CollaboratorRecord[]> {
    const result: CollaboratorRecord[] = [];
    for (const r of this.rows.filter(x => x.tripId === tripId)) {
      const user = await this.users.findById(r.userId);
      result.push({ userId: r.userId, name: user?.name ?? '', email: user?.email ?? '', invitedAt: r.invitedAt, acceptedAt: r.acceptedAt });
    }
    return result;
  }

  async isAcceptedCollaborator(tripId: string, userId: string): Promise<boolean> {
    return this.rows.some(r => r.tripId === tripId && r.userId === userId && r.acceptedAt !== null);
  }

  async isAlreadyInvited(tripId: string, userId: string): Promise<boolean> {
    return this.rows.some(r => r.tripId === tripId && r.userId === userId);
  }

  async findAcceptedTripsForUser(userId: string): Promise<Array<{ tripId: string; ownerName: string; ownerEmail: string }>> {
    const result: Array<{ tripId: string; ownerName: string; ownerEmail: string }> = [];
    for (const r of this.rows.filter(x => x.userId === userId && x.acceptedAt !== null)) {
      const trip = await this.trips.findById(r.tripId);
      const owner = trip ? await this.users.findById(trip.ownerId) : null;
      result.push({ tripId: r.tripId, ownerName: owner?.name ?? '', ownerEmail: owner?.email ?? '' });
    }
    return result;
  }

  async listPendingForUser(userId: string): Promise<PendingCollaboratorInvite[]> {
    const result: PendingCollaboratorInvite[] = [];
    for (const r of this.rows.filter(x => x.userId === userId && x.acceptedAt === null)) {
      const trip = await this.trips.findById(r.tripId);
      const owner = trip ? await this.users.findById(trip.ownerId) : null;
      result.push({ tripId: r.tripId, tripTitle: trip?.title ?? '', ownerName: owner?.name ?? '', invitedAt: r.invitedAt });
    }
    return result;
  }
}

export class StubTrophyRepository implements ITrophyRepository {
  events: { userId: string; type: TrophyType; refId: string; scopeId?: string }[] = [];
  earned: { userId: string; type: TrophyType; tier: TrophyTier; earnedAt: string }[] = [];

  async addEvent(userId: string, type: TrophyType, refId: string, scopeId?: string): Promise<boolean> {
    if (this.events.some(e => e.userId === userId && e.type === type && e.refId === refId)) return false;
    this.events.push({ userId, type, refId, scopeId });
    return true;
  }
  async countEvents(userId: string, type: TrophyType, scopeId?: string): Promise<number> {
    return this.events.filter(e => e.userId === userId && e.type === type && (scopeId === undefined || e.scopeId === scopeId)).length;
  }
  async awardTiers(userId: string, type: TrophyType, tiers: TrophyTier[]): Promise<EarnedTrophy[]> {
    const fresh = tiers.filter(t => !this.earned.some(e => e.userId === userId && e.type === type && e.tier === t));
    const rows = fresh.map(tier => ({ userId, type, tier, earnedAt: new Date().toISOString() }));
    this.earned.push(...rows);
    return rows.map(({ type: ty, tier, earnedAt }) => ({ type: ty, tier, earnedAt }));
  }
  async hasTrophy(userId: string, type: TrophyType): Promise<boolean> {
    return this.earned.some(e => e.userId === userId && e.type === type);
  }
  async listEarned(userId: string): Promise<EarnedTrophy[]> {
    return this.earned.filter(e => e.userId === userId).map(({ type, tier, earnedAt }) => ({ type, tier, earnedAt }));
  }
  async progress(userId: string): Promise<Partial<Record<TrophyType, number>>> {
    const groups = new Map<string, number>();
    for (const e of this.events.filter(ev => ev.userId === userId)) {
      const k = `${e.type}|${e.scopeId ?? ''}`;
      groups.set(k, (groups.get(k) ?? 0) + 1);
    }
    const out: Partial<Record<TrophyType, number>> = {};
    for (const [k, n] of groups) {
      const type = k.split('|')[0] as TrophyType;
      out[type] = Math.max(out[type] ?? 0, n);
    }
    return out;
  }
  async listEarnedSince(userId: string, type: TrophyType, sinceIso: string): Promise<EarnedTrophy[]> {
    return (await this.listEarned(userId)).filter(e => e.type === type && e.earnedAt >= sinceIso);
  }
}

export class StubRankingRepository implements IRankingRepository {
  weeklyCalls: string[] = [];
  mineCalls: { weekStart: string; userId: string }[] = [];
  weekly: Omit<WeeklyRankings, 'weekStart'> = {
    generatedAt: '2026-10-04T10:00:00.000Z',
    topPlanners: [{ name: 'Ana', username: 'ana', value: 7 }],
    topDestinations: [{ cityId: 'paris', value: 34 }],
    topTrophies: [{ name: 'Luis', username: null, value: 3 }],
    topFavorited: [{ title: 'Europa', shareId: 's1', ownerName: 'Ana', value: 12 }],
    topRunners: [{ name: 'Sofía', username: null, value: 1890 }],
  };
  async getWeekly(weekStart: string): Promise<WeeklyRankings> {
    this.weeklyCalls.push(weekStart);
    return { weekStart, ...this.weekly };
  }
  async getMine(weekStart: string, userId: string): Promise<MyRankings> {
    this.mineCalls.push({ weekStart, userId });
    return { weekStart, planners: { rank: 2, value: 3 }, trophies: null, favorited: null, runners: null };
  }
}

export class StubFollowRepository implements IFollowRepository {
  readonly pairs = new Set<string>();
  readonly notified = new Set<string>();
  async follow(a: string, b: string): Promise<boolean> { const k = `${a}>${b}`; const isNew = !this.pairs.has(k); this.pairs.add(k); return isNew; }
  async unfollow(a: string, b: string): Promise<void> { this.pairs.delete(`${a}>${b}`); }
  async isFollowing(a: string, b: string): Promise<boolean> { return this.pairs.has(`${a}>${b}`); }
  async counts(id: string): Promise<{ followerCount: number; followingCount: number }> {
    const all = [...this.pairs].map(p => p.split('>'));
    return { followerCount: all.filter(([, b]) => b === id).length, followingCount: all.filter(([a]) => a === id).length };
  }
  async markNotified(a: string, b: string): Promise<boolean> { const k = `${a}>${b}`; const isNew = !this.notified.has(k); this.notified.add(k); return isNew; }
}

export class StubGameRepository implements IGameRepository {
  calls: { userId: string; weekStart: string; score: number }[] = [];
  best = new Map<string, number>();
  async saveBest(userId: string, weekStart: string, score: number): Promise<FinishRunResponse> {
    this.calls.push({ userId, weekStart, score });
    const key = `${userId}|${weekStart}`;
    const prev = this.best.get(key);
    const newRecord = prev === undefined || score > prev;
    if (newRecord) this.best.set(key, score);
    return { score, weeklyBest: this.best.get(key)!, newRecord, weekStart };
  }
}

/** F81: in-memory referrals with the same decisions as PgReferralRepository.settle (cap per Santiago month). */
export class StubReferralRepository implements IReferralRepository {
  codes = new Map<string, string>();                 // userId → code
  anonIds = new Map<string, Set<string>>();           // userId → X-Anonymous-Id values
  rows = new Map<string, { referrer: string | null; channel: ReferralChannel; sameBrowser: boolean; outcome: ReferralOutcome | null; month: string | null }>();
  credits: { userId: string; amount: number; refId: string }[] = [];
  capResetsOn = (() => {
    const [y, m] = santiagoMonth().split('-').map(Number);
    return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  })();

  constructor(private readonly users?: StubUserRepository) {}

  async getOrCreateCode(userId: string): Promise<string> {
    if (!this.codes.has(userId)) this.codes.set(userId, generateReferralCode());
    return this.codes.get(userId)!;
  }

  async findInviter(code: string): Promise<{ username: string | null; firstName: string } | null> {
    const owner = [...this.codes].find(([, c]) => c === code)?.[0];
    const user = owner ? await this.users?.findById(owner) : null;
    return user ? { username: user.username, firstName: user.name.trim().split(/\s+/)[0] } : null;
  }

  async recordAnonymousId(userId: string, anonymousId: string): Promise<void> {
    if (!this.anonIds.has(userId)) this.anonIds.set(userId, new Set());
    this.anonIds.get(userId)!.add(anonymousId);
  }

  async attach(referredUserId: string, code: string, channel: ReferralChannel, anonymousId: string | null): Promise<{ sameBrowser: boolean } | null> {
    const referrer = [...this.codes].find(([, c]) => c === code)?.[0];
    if (!referrer || referrer === referredUserId || this.rows.has(referredUserId)) return null;
    const sameBrowser = !!anonymousId && !!this.anonIds.get(referrer)?.has(anonymousId);
    this.rows.set(referredUserId, { referrer, channel, sameBrowser, outcome: null, month: null });
    return { sameBrowser };
  }

  async settle(referredUserId: string): Promise<{ referrerUserId: string; outcome: ReferralOutcome; capResetsOn: string } | null> {
    const row = this.rows.get(referredUserId);
    if (!row || row.outcome || !row.referrer) return null;
    const month = santiagoMonth();
    const paid = [...this.rows.values()].filter(r => r.referrer === row.referrer && r.outcome === 'paid' && r.month === month).length;
    row.outcome = row.sameBrowser ? 'same_browser' : (paid + 1) * REFERRAL_REWARD > REFERRAL_MONTHLY_CAP ? 'cap' : 'paid';
    row.month = month;
    if (row.outcome === 'paid') this.credits.push({ userId: row.referrer, amount: REFERRAL_REWARD, refId: referredUserId });
    return { referrerUserId: row.referrer, outcome: row.outcome, capResetsOn: this.capResetsOn };
  }

  async summary(userId: string): Promise<{ invitedCount: number; monthTokens: number; capResetsOn: string }> {
    const mine = [...this.rows.values()].filter(r => r.referrer === userId && r.outcome);
    const paid = mine.filter(r => r.outcome === 'paid' && r.month === santiagoMonth()).length;
    return { invitedCount: mine.length, monthTokens: paid * REFERRAL_REWARD, capResetsOn: this.capResetsOn };
  }
}

/** 'YYYY-MM' of now in America/Santiago. */
function santiagoMonth(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }).slice(0, 7);
}

/** F90: records deleteAccount calls; the hmac set backs isDeletedEmail. */
export class StubAccountRepository implements IAccountRepository {
  calls: { userId: string; emailHmac: string }[] = [];
  hmacs = new Set<string>();
  result: AccountDeletionResult = { transferred: [], tripsDeleted: 0, sharedTrips: [] };
  error: Error | null = null;

  async deleteAccount(userId: string, emailHmac: string): Promise<AccountDeletionResult> {
    this.calls.push({ userId, emailHmac });
    if (this.error) throw this.error;
    this.hmacs.add(emailHmac);
    return this.result;
  }

  async isDeletedEmail(emailHmac: string): Promise<boolean> {
    return this.hmacs.has(emailHmac);
  }
}
