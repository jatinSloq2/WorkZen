'use client';

import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import Link from 'next/link';
import { ROLE_LABELS, type OrganizationSummaryDto } from '@work/shared';
import { workspacePath } from '@/features/navigation/nav';
import { initials } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

export function WorkspaceSwitcher({
  current,
  all,
  collapsed,
  onNavigate,
}: {
  current?: OrganizationSummaryDto;
  all: OrganizationSummaryDto[];
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={current ? `Workspace: ${current.name}. Switch workspace` : 'Choose a workspace'}
        className={cn(
          'flex w-full items-center gap-2.5 rounded-card border border-border bg-elevated p-2 text-left transition-colors hover:border-border-strong',
          collapsed && 'justify-center p-1.5',
        )}
      >
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-button border-2 border-border-strong bg-primary text-xs font-extrabold text-primary-foreground"
        >
          {current ? initials(current.name) : '?'}
        </span>
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">
                {current?.name ?? 'Choose a workspace'}
              </span>
              {current && (
                <span className="block truncate text-xs text-muted-foreground">
                  {ROLE_LABELS[current.role]}
                </span>
              )}
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-subtle" aria-hidden />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Your workspaces</DropdownMenuLabel>
        {all.map((o) => (
          <DropdownMenuItem key={o.id} asChild>
            <Link href={workspacePath(o.slug)} onClick={onNavigate}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{o.name}</span>
                <span className="block text-xs text-muted-foreground">{ROLE_LABELS[o.role]}</span>
              </span>
              {o.id === current?.id && <Check className="size-4 text-link" aria-label="Current" />}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/new-workspace" onClick={onNavigate}>
            <Plus className="size-4" aria-hidden /> Create a workspace
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
