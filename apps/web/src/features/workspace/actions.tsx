'use client';

import * as React from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { IssueFormDialog } from '@/features/issues/issue-form-dialog';
import { useOrg } from '@/features/organizations/org-context';
import { hasModifier, isTypingTarget, SHORTCUT_GROUPS } from './shortcuts';

/** The issue the person is looking at or has focused: the target of "change status" in the palette. */
export type ActiveIssueInfo = {
  id: string;
  key: string;
  title: string;
  projectId: string;
  statusId: string;
  canTransition: boolean;
};

type CreateOptions = { projectId?: string };

type ActionsValue = {
  createOpen: boolean;
  createOptions: CreateOptions;
  openCreate: (options?: CreateOptions) => void;
  closeCreate: () => void;
  helpOpen: boolean;
  setHelpOpen: (open: boolean) => void;
  activeIssue: ActiveIssueInfo | null;
  setActiveIssue: (issue: ActiveIssueInfo | null) => void;
};

const ActionsContext = React.createContext<ActionsValue | null>(null);

export function useWorkspaceActions() {
  const ctx = React.useContext(ActionsContext);
  if (!ctx) throw new Error('useWorkspaceActions must be used inside WorkspaceActionsProvider');
  return ctx;
}

/** Lives above both the palette and the workspace pages, so either can open the same dialogs. */
export function WorkspaceActionsProvider({ children }: { children: React.ReactNode }) {
  const [createOpen, setCreateOpen] = React.useState(false);
  const [createOptions, setCreateOptions] = React.useState<CreateOptions>({});
  const [helpOpen, setHelpOpen] = React.useState(false);
  const [activeIssue, setActiveIssue] = React.useState<ActiveIssueInfo | null>(null);

  const value = React.useMemo<ActionsValue>(
    () => ({
      createOpen,
      createOptions,
      openCreate: (options = {}) => {
        setCreateOptions(options);
        setCreateOpen(true);
      },
      closeCreate: () => setCreateOpen(false),
      helpOpen,
      setHelpOpen,
      activeIssue,
      setActiveIssue,
    }),
    [createOpen, createOptions, helpOpen, activeIssue],
  );
  return <ActionsContext.Provider value={value}>{children}</ActionsContext.Provider>;
}

/** Marks an issue as the open one while this component is on screen. Renders nothing. */
export function ActiveIssue({
  issue,
}: {
  issue: {
    id: string;
    key: string;
    title: string;
    project: { id: string };
    status: { id: string };
    access: { canTransition: boolean };
  };
}) {
  const { setActiveIssue } = useWorkspaceActions();
  const { id, key, title, project, status, access } = issue;
  React.useEffect(() => {
    setActiveIssue({
      id,
      key,
      title,
      projectId: project.id,
      statusId: status.id,
      canTransition: access.canTransition,
    });
    return () => setActiveIssue(null);
  }, [id, key, title, project.id, status.id, access.canTransition, setActiveIssue]);
  return null;
}

/**
 * Rendered inside a workspace (it needs the organization). Owns the dialogs the palette and the
 * shortcuts open, and the shortcuts that work on every page: C, / and ?.
 */
export function WorkspaceDialogs() {
  const { can } = useOrg();
  const { createOpen, createOptions, closeCreate, openCreate, helpOpen, setHelpOpen } =
    useWorkspaceActions();

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || hasModifier(e) || isTypingTarget(e.target)) return;
      // A dialog or menu is open: its own keys win.
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      if (e.key === 'c' && can('issues.create')) {
        e.preventDefault();
        openCreate();
      } else if (e.key === '/') {
        const search = document.querySelector<HTMLElement>('[data-shortcut-search]');
        if (search) {
          e.preventDefault();
          search.focus();
        }
      } else if (e.key === '?') {
        e.preventDefault();
        setHelpOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [can, openCreate, setHelpOpen]);

  return (
    <>
      <IssueFormDialog
        open={createOpen}
        onOpenChange={(open) => !open && closeCreate()}
        projectId={createOptions.projectId}
      />
      <ShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </>
  );
}

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Shortcuts with a single key work when you are not typing in a field.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} aria-label={group.title}>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-subtle">
                {group.title}
              </h3>
              <ul className="divide-y divide-divider">
                {group.shortcuts.map((s) => (
                  <li key={s.label} className="flex items-center justify-between gap-4 py-2">
                    <span className="text-[13px]">{s.label}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {s.keys.map((k) => (
                        <Kbd key={k}>{k}</Kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
