import type { ChatKind } from '@work/shared';
import { FolderKanban, Hash, Lock, Users } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

const ICON = { team: Users, project: FolderKanban, public: Hash, private: Lock };

/** A person's initials for a direct chat, an icon for a group. */
export function ChatAvatar({
  kind,
  title,
  className,
}: {
  kind: ChatKind;
  title: string;
  className?: string;
}) {
  if (kind === 'direct') return <Avatar name={title} size="lg" className={className} />;
  const Icon = ICON[kind];
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-10 shrink-0 place-items-center rounded-full border border-border-strong bg-elevated text-muted-foreground',
        className,
      )}
    >
      <Icon className="size-[18px]" />
    </span>
  );
}
