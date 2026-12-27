import type { ChatStatus } from '@work/shared';
import { isTopRole, type ConversationRow, type Viewer } from './chat.repository';

export type Access = {
  status: ChatStatus;
  /** Last readable sequence number, or null for everything. */
  cap: number | null;
  /** Takes part in it: counted for unread. An owner or admin looking in does not. */
  isMember: boolean;
};

/** How much of a conversation this person may read. Null: none of it. */
export function accessOf(viewer: Viewer, row: ConversationRow): Access | null {
  const top = isTopRole(viewer.role);
  const own = row.participants[0];
  const left = own?.leftSeq ?? null;
  const full = (isMember: boolean, closed = false): Access => ({
    status: closed ? 'closed' : 'active',
    cap: null,
    isMember,
  });

  switch (row.kind) {
    case 'direct':
      if (row.memberAId !== viewer.id && row.memberBId !== viewer.id) return null;
      return full(true, !row.memberAId || !row.memberBId);

    case 'team':
      if (!row.teamId) {
        // The team was deleted.
        if (top) return full(false, true);
        return left === null ? null : { status: 'closed', cap: left, isMember: false };
      }
      if (row.team?.members.length) return full(true);
      if (top) return full(false);
      return left === null ? null : { status: 'left', cap: left, isMember: false };

    case 'project': {
      // Follows the project exactly, with no history kept: private projects never leak.
      const p = row.project;
      if (!p) return null;
      const belongs =
        p.ownerId === viewer.id ||
        p.managerId === viewer.id ||
        p.members.length > 0 ||
        p.teams.length > 0;
      const visible = top || p.visibility === 'public' || belongs;
      return visible ? full(belongs, p.archivedAt !== null) : null;
    }

    default: {
      const closed = row.closedAt !== null;
      if (own?.joinedAt && !own.leftAt) return full(true, closed);
      if (top && row.kind === 'public') return full(false, closed);
      if (left === null) return null;
      return { status: closed ? 'closed' : 'left', cap: left, isMember: false };
    }
  }
}
