export interface TransferredTrip { tripId: string; title: string; newOwnerId: string; }
/** A shared trip the user owned (transferred or deleted): its public caches must be evicted. */
export interface SharedTripRef { shareId: string; cityIds: string[]; }
export interface AccountDeletionResult { transferred: TransferredTrip[]; tripsDeleted: number; sharedTrips: SharedTripRef[]; }

/** F90 self-service account deletion. */
export interface IAccountRepository {
  /** One transaction: transfer co-edited trips → unlink comments/purchases → insert email hmac → delete user. */
  deleteAccount(userId: string, emailHmac: string): Promise<AccountDeletionResult>;
  isDeletedEmail(emailHmac: string): Promise<boolean>;
}
