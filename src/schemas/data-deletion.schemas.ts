import { z } from 'zod';

/** Optional trimmed string; empty after trim → undefined. */
const optionalText = (max: number) => z.string().trim().max(max).transform(v => v || undefined).optional();

/** F89 §20.1. The email regex rejects whitespace, so CR/LF header injection fails here. */
export const dataDeletionRequestSchema = z.object({
  email: z.string().trim().email().max(254),
  username: optionalText(30),
  instagramUsername: optionalText(30),
  scope: z.enum(['account', 'instagram']),
  comments: optionalText(1000),
}).strip();

export type DataDeletionRequest = z.infer<typeof dataDeletionRequestSchema>;
