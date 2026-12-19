import { z } from 'zod';

/** :id in the path. Anything that is not a UUID is simply "not found". */
export const notificationIdParamSchema = z.object({ id: z.string().uuid() });
