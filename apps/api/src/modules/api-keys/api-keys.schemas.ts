import { z } from 'zod';

export const API_SCOPES = ['issues:read', 'issues:write', 'projects:read', 'members:read', 'comments:write'] as const;
export type ApiScope = (typeof API_SCOPES)[number];
/** All a personal key (one made by someone who is not an owner or admin) may hold. */
export const READ_SCOPES: ApiScope[] = ['issues:read', 'projects:read', 'members:read'];

export const createApiKeySchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    scopes: z.array(z.enum(API_SCOPES)).min(1).transform((s) => [...new Set(s)]),
    projectId: z.string().uuid().nullish(),
    expiresAt: z
      .string()
      .datetime()
      .refine((v) => new Date(v).getTime() > Date.now(), 'Choose a time in the future')
      .nullish(),
  })
  .strict();
export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;

export const apiSettingsSchema = z.object({ enabled: z.boolean(), personalKeys: z.boolean() }).strict();
export type ApiSettingsInput = z.infer<typeof apiSettingsSchema>;
