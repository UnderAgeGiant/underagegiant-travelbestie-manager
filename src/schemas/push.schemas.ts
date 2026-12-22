import { z } from 'zod';

const token = z.string().min(1).max(4096);

export const registerDeviceSchema = z.object({ token, platform: z.enum(['android', 'ios', 'web']) });
export const removeDeviceSchema = z.object({ token });
