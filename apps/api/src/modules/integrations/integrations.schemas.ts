import { z } from 'zod';

export const INTEGRATION_KINDS = ['slack', 'github', 'google', 'email_in'] as const;
export type IntegrationKindName = (typeof INTEGRATION_KINDS)[number];

export const kindSchema = z.enum(INTEGRATION_KINDS);
export const settingBodySchema = z.object({ enabled: z.boolean() }).strict();
