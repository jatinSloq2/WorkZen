'use client';

import { Building2, CircleHelp, PanelLeftClose, PanelLeftOpen, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { can, type OrganizationSummaryDto } from '@work/shared';
import { Logo } from '@/components/logo';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip } from '@/components/ui/tooltip';
import {
  NAV_SECTIONS,
  SHOW_UPCOMING_NAV,
  workspacePath,
  type NavItem,
} from '@/features/navigation/nav';
import { cn } from '@/lib/utils';
import { WorkspaceSwitcher } from './workspace-switcher';

const rowClasses =
  'relative flex h-9 items-center gap-2.5 rounded-button px-2.5 text-[13px] font-medium transition-colors max-md:h-11';

function NavRow({
  item,
  slug,
  collapsed,
  active,
  onNavigate,
}: {
  item: NavItem;
  slug: string;
  collapsed?: boolean;
  active: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const inner = (
    <>
      <Icon className={cn('size-4 shrink-0', active && 'text-link')} aria-hidden />
      <span className={cn('truncate', collapsed && 'sr-only')}>{item.label}</span>
    </>
  );

  if (!item.enabled) {
    return (
      <Tooltip content={`${item.label} is coming soon`} side="right">
        <span
          aria-disabled="true"
          className={cn(
            rowClasses,
            'cursor-not-allowed text-subtle',
            collapsed && 'justify-center',
          )}
        >
          {inner}
        </span>
      </Tooltip>
    );
  }

  return (
    <Tooltip content={item.label} side="right" disabled={!collapsed}>
      <Link
        href={workspacePath(slug, item.path)}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        className={cn(
          rowClasses,
          'text-muted-foreground hover:bg-hover hover:text-foreground',
          collapsed && 'justify-center',
          active &&
            'bg-hover text-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-primary',
        )}
      >
        {inner}
      </Link>
    </Tooltip>
  );
}

/** The sidebar body, shared by the desktop rail and the mobile drawer. */
export function SidebarContent({
  organizations,
  current,
  collapsed,
  onToggle,
  onNavigate,
}: {
  organizations: OrganizationSummaryDto[];
  current?: OrganizationSummaryDto;
  collapsed?: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 p-3">
      <div
        className={cn('flex items-center', collapsed ? 'justify-center' : 'justify-between px-1')}
      >
        <Logo collapsed={collapsed} href={current ? workspacePath(current.slug) : '/'} />
      </div>

      <WorkspaceSwitcher
        current={current}
        all={organizations}
        collapsed={collapsed}
        onNavigate={onNavigate}
      />

      <ScrollArea className="min-h-0 flex-1" viewportClassName="pr-1">
        <nav aria-label="Main" className="space-y-5">
          {current ? (
            NAV_SECTIONS.map((section) => {
              const items = section.items.filter(
                (i) =>
                  (i.enabled || SHOW_UPCOMING_NAV) &&
                  (!i.permission || can(current.role, i.permission)),
              );
              if (items.length === 0) return null;
              return (
                <div key={section.id} className="space-y-1">
                  <p
                    className={cn(
                      'px-2.5 pb-1 text-[11px] font-semibold text-subtle',
                      collapsed && 'sr-only',
                    )}
                  >
                    {section.label}
                  </p>
                  {items.map((item) => {
                    const href = workspacePath(current.slug, item.path);
                    // "/settings" must not light up on "/settings/custom-fields", which has its own row.
                    const active =
                      item.path === ''
                        ? pathname === href
                        : pathname.startsWith(href) &&
                          !items.some(
                            (o) =>
                              o.path.length > item.path.length &&
                              pathname.startsWith(workspacePath(current.slug, o.path)),
                          );
                    return (
                      <NavRow
                        key={item.id}
                        item={item}
                        slug={current.slug}
                        collapsed={collapsed}
                        active={active}
                        onNavigate={onNavigate}
                      />
                    );
                  })}
                </div>
              );
            })
          ) : (
            <div className="space-y-1">
              <p
                className={cn(
                  'px-2.5 pb-1 text-[11px] font-semibold text-subtle',
                  collapsed && 'sr-only',
                )}
              >
                Workspaces
              </p>
              {organizations.map((o) => (
                <Tooltip key={o.id} content={o.name} side="right" disabled={!collapsed}>
                  <Link
                    href={workspacePath(o.slug)}
                    onClick={onNavigate}
                    className={cn(
                      rowClasses,
                      'text-muted-foreground hover:bg-hover hover:text-foreground',
                      collapsed && 'justify-center',
                    )}
                  >
                    <Building2 className="size-4 shrink-0" aria-hidden />
                    <span className={cn('truncate', collapsed && 'sr-only')}>{o.name}</span>
                  </Link>
                </Tooltip>
              ))}
            </div>
          )}
        </nav>
      </ScrollArea>

      <div className="space-y-1 border-t border-divider pt-3">
        {current && (
          <Tooltip content="Help" side="right" disabled={!collapsed}>
            <Link
              href={workspacePath(current.slug, '/help')}
              onClick={onNavigate}
              aria-current={pathname.startsWith(`/w/${current.slug}/help`) ? 'page' : undefined}
              className={cn(
                rowClasses,
                'text-muted-foreground hover:bg-hover hover:text-foreground',
                collapsed && 'justify-center',
                pathname.startsWith(`/w/${current.slug}/help`) && 'bg-hover text-foreground',
              )}
            >
              <CircleHelp className="size-4 shrink-0" aria-hidden />
              <span className={cn(collapsed && 'sr-only')}>Help</span>
            </Link>
          </Tooltip>
        )}
        <Tooltip content="Profile" side="right" disabled={!collapsed}>
          <Link
            href="/profile"
            onClick={onNavigate}
            aria-current={pathname === '/profile' ? 'page' : undefined}
            className={cn(
              rowClasses,
              'text-muted-foreground hover:bg-hover hover:text-foreground',
              collapsed && 'justify-center',
              pathname === '/profile' && 'bg-hover text-foreground',
            )}
          >
            <UserRound className="size-4 shrink-0" aria-hidden />
            <span className={cn(collapsed && 'sr-only')}>Profile</span>
          </Link>
        </Tooltip>
        {onToggle && (
          <Tooltip
            content={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            side="right"
            disabled={!collapsed}
          >
            <button
              type="button"
              onClick={onToggle}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={cn(
                rowClasses,
                'w-full text-muted-foreground hover:bg-hover hover:text-foreground',
                collapsed && 'justify-center',
              )}
            >
              {collapsed ? (
                <PanelLeftOpen className="size-4" aria-hidden />
              ) : (
                <>
                  <PanelLeftClose className="size-4" aria-hidden /> Collapse
                </>
              )}
            </button>
          </Tooltip>
        )}
      </div>
    </div>
  );
}
