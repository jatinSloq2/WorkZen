'use client';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  STARTING_CATEGORIES,
  isEpicType,
  type IssuePriority,
  type IssueStatusDto,
} from '@work/shared';
import { ChevronDown, ChevronRight, KanbanSquare, Plus } from 'lucide-react';
import { githubApi, githubKey } from '@/features/github/api';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { toast } from 'sonner';
import { useCommandPalette } from '@/components/navigation/command-palette';
import { EmptyState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { SelectField } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  FieldFilters,
  toQuery,
  type FieldFilter,
} from '@/features/custom-fields/list-controls';
import { useCustomFields } from '@/features/custom-fields/hooks';
import { issuesApi, type IssueQuery } from '@/features/issues/api';
import { BulkBar } from '@/features/issues/bulk-bar';
import { issuesKey, useIssueCache, useIssueMeta } from '@/features/issues/hooks';
import { useReasonPrompt } from '@/features/issues/reason-dialog';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { MemberPicker } from '@/features/teams/member-picker';
import { useWorkspaceActions } from '@/features/workspace/actions';
import { hasModifier, isTypingTarget } from '@/features/workspace/shortcuts';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { cn } from '@/lib/utils';
import { BoardCard } from './board-card';
import {
  boardCards,
  columnsOf,
  focusTarget,
  lanesOf,
  neighbourStatus,
  performMove,
  type Card,
  type FocusKey,
  type LaneMode,
} from './board-model';
import { QuickCreate } from './quick-create';
import { useProjectWorkflow } from './workflow';

const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const COLUMN_WIDTH = '17rem';

type BoardData = { items: Card[]; total: number; truncated: boolean };

/** Loads the project's issues page by page, up to MAX_PAGES, so a column never looks empty by accident. */
async function fetchBoard(orgId: string, query: IssueQuery): Promise<BoardData> {
  const items: Card[] = [];
  let total = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await issuesApi.list(orgId, {
      ...query,
      page,
      pageSize: PAGE_SIZE,
      sort: 'updated',
      order: 'desc',
    });
    items.push(...res.items);
    total = res.total;
    if (items.length >= total) break;
  }
  return { items, total, truncated: items.length < total };
}

const FOCUS_KEYS: FocusKey[] = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

/**
 * The Kanban board of one project. The server is the authority: any card can be dropped in any
 * column, the card shows up there at once, and if the server refuses the move the card goes back
 * and the reason is shown. A move that goes back asks for a reason in the shared dialog.
 */
export function Board({ projectId, canCreate }: { projectId: string; canCreate: boolean }) {
  const { organization, can } = useOrg();
  const orgId = organization.id;
  const router = useRouter();
  const queryClient = useQueryClient();
  const cache = useIssueCache(orgId);
  const meta = useIssueMeta(orgId);
  const workflow = useProjectWorkflow(orgId, projectId);
  const { fields: customFields } = useCustomFields(orgId, projectId);
  const { ask, dialog: reasonDialog } = useReasonPrompt();
  const { openCreate, setActiveIssue } = useWorkspaceActions();
  const palette = useCommandPalette();

  const [search, setSearch] = React.useState('');
  const [assignee, setAssignee] = React.useState('');
  const [person, setPerson] = React.useState<{ id: string; name: string } | null>(null);
  const [choosingPerson, setChoosingPerson] = React.useState(false);
  const [labelId, setLabelId] = React.useState('');
  const [priority, setPriority] = React.useState('');
  const [epicId, setEpicId] = React.useState('');
  const [fieldFilters, setFieldFilters] = React.useState<FieldFilter[]>([]);
  const [laneMode, setLaneMode] = React.useState<LaneMode>('none');
  const [collapsed, setCollapsed] = React.useState<string[]>([]);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [draggingId, setDraggingId] = React.useState<string | null>(null);
  const [overStatus, setOverStatus] = React.useState<string | null>(null);
  const [focusedId, setFocusedId] = React.useState<string | null>(null);
  const [quickFor, setQuickFor] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState('');
  const boardRef = React.useRef<HTMLDivElement>(null);
  const q = useDebouncedValue(search.trim());

  const query: IssueQuery = {
    projectId,
    q: q || undefined,
    assignee: (assignee || undefined) as IssueQuery['assignee'],
    labelId: labelId || undefined,
    priority: (priority || undefined) as IssuePriority | undefined,
    epicId: epicId || undefined,
    cf: toQuery(fieldFilters),
  };
  const filtered = Boolean(q || assignee || labelId || priority || epicId || fieldFilters.length);
  const boardKey = [...issuesKey(orgId), 'board', query] as const;
  const board = useQuery({
    queryKey: boardKey,
    queryFn: () => fetchBoard(orgId, query),
    placeholderData: keepPreviousData,
  });

  const pulls = useQuery({
    queryKey: githubKey(orgId, 'pulls', projectId),
    queryFn: () => githubApi.pulls(orgId, projectId),
  });

  const epicType = meta.data?.types.find(isEpicType);
  const epics = useQuery({
    queryKey: [...issuesKey(orgId), 'board-epics', projectId],
    queryFn: () => issuesApi.list(orgId, { projectId, typeId: epicType?.id, pageSize: 100 }),
    enabled: Boolean(epicType),
    staleTime: 30_000,
  });

  const statuses: IssueStatusDto[] = workflow.data?.statuses ?? [];
  const moves = workflow.data?.moves ?? [];
  const cards = React.useMemo(() => boardCards(board.data?.items ?? []), [board.data]);
  const lanes = React.useMemo(() => lanesOf(cards, laneMode), [cards, laneMode]);
  const canMoveCards = can('issues.create');
  const canBulk = can('issues.bulk');

  // Forget selections for cards that are gone (moved away by a filter, or deleted).
  React.useEffect(() => {
    const ids = new Set(cards.map((c) => c.id));
    setSelected((cur) => (cur.every((id) => ids.has(id)) ? cur : cur.filter((id) => ids.has(id))));
  }, [cards]);

  // The card the person is on is "the open issue" for the palette's change-status items.
  const focusedCard = cards.find((c) => c.id === focusedId) ?? null;
  React.useEffect(() => {
    if (!focusedCard) return;
    setActiveIssue({
      id: focusedCard.id,
      key: focusedCard.key,
      title: focusedCard.title,
      projectId,
      statusId: focusedCard.status.id,
      canTransition: canMoveCards,
    });
  }, [focusedCard, projectId, canMoveCards, setActiveIssue]);
  React.useEffect(() => () => setActiveIssue(null), [setActiveIssue]);

  const href = (c: Card) => workspacePath(organization.slug, `/issues/${c.key}`);

  async function move(cardId: string, to: IssueStatusDto) {
    const current = queryClient.getQueryData<BoardData>(boardKey);
    if (!current) return;
    const result = await performMove({
      cards: current.items,
      cardId,
      to,
      apply: (items) => queryClient.setQueryData<BoardData>(boardKey, { ...current, items }),
      send: (reason) =>
        issuesApi.transition(orgId, cardId, { statusId: to.id, ...(reason ? { reason } : {}) }),
      ask,
    });
    const card = current.items.find((c) => c.id === cardId);
    if (result.outcome === 'refused') {
      if (result.blocked && card) {
        // The server's own sentence, with what to do next. Stays long enough to be read.
        toast.error(`${card.key} is blocked and was not moved`, {
          description: result.message,
          duration: 12_000,
          action: { label: 'Open issue', onClick: () => router.push(href(card)) },
        });
      } else toast.error(result.message);
      setAnnouncement(`${card?.key ?? 'The issue'} was not moved. ${result.message}`);
    } else if (result.outcome === 'moved') {
      setAnnouncement(`${card?.key} moved to ${to.name}`);
    }
    if (result.outcome === 'moved' || result.outcome === 'refused') cache.refresh();
    // Keep the keyboard on the card after the board redraws.
    requestAnimationFrame(() => focusCard(cardId));
  }

  function focusCard(id: string) {
    setFocusedId(id);
    boardRef.current?.querySelector<HTMLElement>(`[data-card-id="${id}"]`)?.focus();
  }

  async function assignToMe(card: Card) {
    try {
      await issuesApi.assign(orgId, card.id, { assigneeId: organization.memberId });
      cache.refresh();
      setAnnouncement(`${card.key} assigned to you`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not assign the issue');
    }
  }

  const toggleSelect = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  function onBoardKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (isTypingTarget(e.target)) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-card-id]');
    if (e.key === 'Escape' && selected.length > 0 && !document.querySelector('[role="dialog"]')) {
      setSelected([]);
      return;
    }
    // Only when the card itself has focus, so links and buttons inside keep their own keys.
    if (!el || e.target !== el) return;
    const card = cards.find((c) => c.id === el.dataset.cardId);
    if (!card) return;

    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const to = neighbourStatus(statuses, card.status.id, e.key === 'ArrowLeft' ? -1 : 1);
      if (to && canMoveCards) void move(card.id, to);
      return;
    }
    if (hasModifier(e.nativeEvent)) return;

    if (FOCUS_KEYS.includes(e.key as FocusKey)) {
      e.preventDefault();
      const lane = lanes.find((l) => l.cards.some((c) => c.id === card.id));
      if (!lane) return;
      const columns = columnsOf(lane.cards, statuses);
      const grid = statuses.map((s) => (columns[s.id] ?? []).map((c) => c.id));
      const next = focusTarget(grid, card.id, e.key as FocusKey);
      if (next) focusCard(next);
    } else if (e.key === 'Enter' || e.key === 'o') {
      e.preventDefault();
      router.push(href(card));
    } else if (e.key === 's' && canMoveCards) {
      e.preventDefault();
      palette.setOpen(true);
    } else if (e.key === 'a' && canMoveCards) {
      e.preventDefault();
      void assignToMe(card);
    } else if (e.key === 'x' && canBulk) {
      e.preventDefault();
      toggleSelect(card.id);
    }
  }

  function onDropOn(status: IssueStatusDto, e: React.DragEvent) {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain') || draggingId;
    setOverStatus(null);
    setDraggingId(null);
    if (id) void move(id, status);
  }

  const dragged = cards.find((c) => c.id === draggingId);
  const reachable = new Set(
    dragged ? moves.filter((m) => m.fromStatusId === dragged.status.id).map((m) => m.toStatusId) : [],
  );
  const tabbableId = focusedCard?.id ?? cards[0]?.id ?? null;
  const people = Array.from(
    new Map(cards.flatMap((c) => (c.assignee ? [[c.assignee.id, c.assignee.name] as const] : []))),
  );

  // ----- states -----
  if (workflow.isError || (board.isError && !board.data)) {
    return (
      <EmptyState
        title="We couldn’t load the board"
        description="Check your connection and try again."
        action={
          <Button
            onClick={() => {
              void workflow.refetch();
              void board.refetch();
            }}
          >
            Try again
          </Button>
        }
      />
    );
  }
  if (workflow.isPending || (board.isPending && !board.data)) {
    return (
      <div className="flex gap-3 overflow-hidden" aria-busy="true" aria-label="Loading the board">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="w-[17rem] shrink-0 space-y-3">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ))}
      </div>
    );
  }

  const gridStyle = { gridTemplateColumns: `repeat(${statuses.length}, minmax(${COLUMN_WIDTH}, 1fr))` };
  const empty = cards.length === 0;

  return (
    <div className="space-y-4">
      {reasonDialog}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2" role="search" aria-label="Board filters">
        <SearchInput
          label="Search this board"
          placeholder="Search by title or key"
          value={search}
          onChange={setSearch}
          className="w-full sm:w-56"
        />
        {choosingPerson ? (
          <MemberPicker
            label="Search for a person"
            value={person?.id ?? null}
            onChange={(m) => {
              setPerson({ id: m.id, name: m.name });
              setAssignee(m.id);
              setChoosingPerson(false);
            }}
          />
        ) : (
          <SelectField
            aria-label="Assignee"
            value={assignee || 'any'}
            onValueChange={(v) => {
              if (v === '__pick') return setChoosingPerson(true);
              setAssignee(v === 'any' ? '' : v);
            }}
            className="w-full sm:w-40"
            options={[
              { value: 'any', label: 'Anyone' },
              { value: 'me', label: 'Me' },
              { value: 'none', label: 'Unassigned' },
              ...people
                .filter(([id]) => id !== person?.id)
                .slice(0, 8)
                .map(([id, name]) => ({ value: id, label: name })),
              ...(person ? [{ value: person.id, label: person.name }] : []),
              { value: '__pick', label: 'Choose person…' },
            ]}
          />
        )}
        <SelectField
          aria-label="Priority"
          value={priority || 'any'}
          onValueChange={(v) => setPriority(v === 'any' ? '' : v)}
          className="w-full sm:w-36"
          options={[
            { value: 'any', label: 'Any priority' },
            ...ISSUE_PRIORITIES.map((p) => ({ value: p, label: ISSUE_PRIORITY_LABELS[p] })),
          ]}
        />
        <SelectField
          aria-label="Label"
          value={labelId || 'any'}
          onValueChange={(v) => setLabelId(v === 'any' ? '' : v)}
          className="w-full sm:w-36"
          options={[
            { value: 'any', label: 'Any label' },
            ...(meta.data?.labels ?? []).map((l) => ({ value: l.id, label: l.name })),
          ]}
        />
        {epicType && (
          <SelectField
            aria-label="Epic"
            value={epicId || 'any'}
            onValueChange={(v) => setEpicId(v === 'any' ? '' : v)}
            className="w-full sm:w-44"
            options={[
              { value: 'any', label: 'Any epic' },
              ...(epics.data?.items ?? []).map((e) => ({
                value: e.id,
                label: `${e.key} · ${e.title}`,
              })),
            ]}
          />
        )}
        <FieldFilters fields={customFields} filters={fieldFilters} onChange={setFieldFilters} />
        <SelectField
          aria-label="Group by"
          value={laneMode}
          onValueChange={(v) => setLaneMode(v as LaneMode)}
          className="w-full sm:w-40 sm:ml-auto"
          options={[
            { value: 'none', label: 'No grouping' },
            { value: 'assignee', label: 'Group by assignee' },
            { value: 'epic', label: 'Group by epic' },
          ]}
        />
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch('');
              setAssignee('');
              setPerson(null);
              setLabelId('');
              setPriority('');
              setEpicId('');
              setFieldFilters([]);
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {board.data?.truncated && (
        <Alert variant="warning">
          Showing the first {board.data.items.length} of {board.data.total} issues. Use the filters
          to narrow the board.
        </Alert>
      )}

      {canBulk && selected.length > 0 && (
        <BulkBar ids={selected} onClear={() => setSelected([])} />
      )}

      {empty && !filtered ? (
        <EmptyState
          icon={KanbanSquare}
          title="No issues on this board yet"
          description="Create the first issue and it appears in the Backlog column."
          action={
            canCreate ? (
              <Button onClick={() => openCreate({ projectId })}>
                <Plus className="size-4" aria-hidden /> Create an issue
              </Button>
            ) : undefined
          }
        />
      ) : (
        // Keyboard handling for the cards lives on this container.
        <div
          ref={boardRef}
          role="region"
          onKeyDown={onBoardKeyDown}
          className="overflow-x-auto pb-3"
          aria-label="Kanban board"
        >
          <div style={{ minWidth: `calc(${statuses.length} * ${COLUMN_WIDTH})` }}>
            {/* Column headers, once for all lanes */}
            <div className="sticky top-0 z-10 grid gap-3 bg-background pb-2" style={gridStyle}>
              {statuses.map((status) => {
                const count = cards.filter((c) => c.status.id === status.id).length;
                const canQuick =
                  canCreate && STARTING_CATEGORIES.includes(status.category);
                return (
                  <div key={status.id} className="space-y-2">
                    <div className="flex items-center gap-2 px-1">
                      <h3 className="text-[13px] font-semibold">{status.name}</h3>
                      <span className="rounded-button bg-hover px-1.5 text-xs tabular-nums text-muted-foreground">
                        {count}
                      </span>
                      {canQuick && (
                        <button
                          type="button"
                          aria-label={`Add an issue to ${status.name}`}
                          onClick={() => setQuickFor(quickFor === status.id ? null : status.id)}
                          className="ml-auto grid size-7 place-items-center rounded-button text-subtle hover:bg-hover hover:text-foreground"
                        >
                          <Plus className="size-4" aria-hidden />
                        </button>
                      )}
                    </div>
                    {quickFor === status.id && (
                      <QuickCreate
                        orgId={orgId}
                        projectId={projectId}
                        statusId={status.id}
                        statusName={status.name}
                        onClose={() => setQuickFor(null)}
                        onOpenForm={() => {
                          setQuickFor(null);
                          openCreate({ projectId });
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {empty && filtered && (
              <p className="py-10 text-center text-[13px] text-muted-foreground">
                No issues match these filters.
              </p>
            )}

            {lanes.map((lane) => {
              const columns = columnsOf(lane.cards, statuses);
              const isCollapsed = collapsed.includes(lane.id);
              return (
                <section key={lane.id} aria-label={laneMode === 'none' ? 'Issues' : lane.label}>
                  {laneMode !== 'none' && (
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      onClick={() =>
                        setCollapsed((cur) =>
                          cur.includes(lane.id) ? cur.filter((x) => x !== lane.id) : [...cur, lane.id],
                        )
                      }
                      className="mb-2 mt-3 flex w-full items-center gap-2 rounded-button px-1 py-1 text-left text-[13px] font-semibold hover:bg-hover"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="size-4" aria-hidden />
                      ) : (
                        <ChevronDown className="size-4" aria-hidden />
                      )}
                      {lane.label}
                      <span className="text-xs font-normal text-muted-foreground">
                        {lane.cards.length}
                      </span>
                    </button>
                  )}
                  {!isCollapsed && (
                    <div className="grid gap-3" style={gridStyle}>
                      {statuses.map((status) => {
                        const list = columns[status.id] ?? [];
                        const over = overStatus === status.id;
                        return (
                          <div
                            key={status.id}
                            role="group"
                            aria-label={`${status.name}, ${list.length} ${list.length === 1 ? 'issue' : 'issues'}`}
                            onDragOver={(e) => {
                              // Any column accepts a drop. The server decides if the move is valid.
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (overStatus !== status.id) setOverStatus(status.id);
                            }}
                            onDragLeave={(e) => {
                              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                setOverStatus(null);
                              }
                            }}
                            onDrop={(e) => onDropOn(status, e)}
                            className={cn(
                              'min-h-24 space-y-2 rounded-panel border border-dashed p-2 transition-colors',
                              'border-transparent bg-hover/40',
                              draggingId && reachable.has(status.id) && 'border-primary/70',
                              draggingId && !reachable.has(status.id) && 'opacity-70',
                              over && 'bg-hover ring-2 ring-primary',
                            )}
                          >
                            {list.map((card) => (
                              <BoardCard
                                key={card.id}
                                card={card}
                                href={href(card)}
                                pull={pulls.data?.[card.id]}
                                statuses={statuses}
                                tabbable={card.id === tabbableId}
                                canMove={canMoveCards}
                                canSelect={canBulk}
                                selected={selected.includes(card.id)}
                                selectionActive={selected.length > 0}
                                dragging={draggingId === card.id}
                                onToggleSelect={() => toggleSelect(card.id)}
                                onDragStart={() => setDraggingId(card.id)}
                                onDragEnd={() => {
                                  setDraggingId(null);
                                  setOverStatus(null);
                                }}
                                onMove={(to) => void move(card.id, to)}
                                onFocus={() => setFocusedId(card.id)}
                              />
                            ))}
                            {list.length === 0 && (
                              <p className="px-2 py-6 text-center text-xs text-subtle">
                                {draggingId ? 'Drop here' : 'No issues'}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
