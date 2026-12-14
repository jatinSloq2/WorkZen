import type { Organization, OrganizationMember, Session, User } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      auth?: { user: User; session: Session };
      /** Set by requireOrgMember: the organization in the URL and the caller's membership in it. */
      org?: { organization: Organization; membership: OrganizationMember };
      /** Set by validateQuery. Express 5 makes req.query read-only, so the parsed copy lives here. */
      parsedQuery?: unknown;
    }
  }
}

export {};
