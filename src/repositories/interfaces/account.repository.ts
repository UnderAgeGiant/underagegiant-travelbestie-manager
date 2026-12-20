export interface TransferredTrip { tripId: string; title: string; newOwnerId: string; }
export interface AccountDeletionResult { transferred: TransferredTrip[]; tripsDeleted: number; }

/** F90 self-service account deletion. */
export interface IAccountRepository {
  /** One transaction: transfer co-edited trips → unlink comments/purchases → insert email hmac → delete user. */
  deleteAccount(userId: string, emailHmac: string): Promise<AccountDeletionResult>;
  isDeletedEmail(emailHmac: string): Promise<boolean>;
}
