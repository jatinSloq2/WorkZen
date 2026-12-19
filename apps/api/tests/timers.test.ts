import { beforeEach, describe, expect, it } from 'vitest';
import { AUTOSTOP_AFTER_MINUTES, workDateOf } from '@work/shared';
import { autoStopTimers } from '../src/jobs/timers';
import { prisma } from '../src/lib/prisma';
import { annsIssue, backdateTimer, eventsOf, logsUrl, makeIssue, timerUrl, world, type Client } from './accountability-helpers';
import { activityActions, resetDatabase } from './helpers';

beforeEach(resetDatabase);

type W = Awaited<ReturnType<typeof world>>;
const start = (w: W, who: Client, issueId: string) => who.post(timerUrl(w), { issueId });

describe('starting and stopping', () => {
  it('starts a timer, shows it in the state, and stops it into a work log', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    const started = await start(w, w.ann.client, issue.id).then((r) => r);
    expect(started.status).toBe(201);
    expect(started.body.data.timer.issue.id).toBe(issue.id);
    expect(started.body.data.autoStopHours).toBe(12);
    expect((await w.ann.client.get(timerUrl(w)).expect(200)).body.data.timer).not.toBeNull();
    // Someone else's state is their own.
    expect((await w.bob.client.get(timerUrl(w)).expect(200)).body.data.timer).toBeNull();

    await backdateTimer(w.ann.membershipId, 90);
    const stopped = await w.ann.client.post(`${timerUrl(w)}/stop`, { note: 'Pairing' }).expect(200);
    const log = stopped.body.data.workLog;
    expect(log.minutes).toBeGreaterThanOrEqual(90);
    expect(log.minutes).toBeLessThanOrEqual(91);
    expect(log.source).toBe('timer');
    expect(log.needsReview).toBe(false);
    expect(log.note).toBe('Pairing');
    expect(stopped.body.data.state.timer).toBeNull();
    expect(await prisma.timer.count()).toBe(0);
    const total = (await w.ann.client.get(logsUrl(w, issue.id)).expect(200)).body.data.totalMinutes;
    expect(total).toBe(log.minutes);
  });

  it('books the time on the day the timer started, in the organization time zone', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    await start(w, w.ann.client, issue.id).then((r) => expect(r.status).toBe(201));
    await backdateTimer(w.ann.membershipId, 60 * 30);
    // 30 hours is over the limit: the stop records the limit and flags it.
    const stopped = await w.ann.client.post(`${timerUrl(w)}/stop`, {}).expect(200);
    const startedAt = new Date(Date.now() - 60 * 30 * 60_000);
    expect(stopped.body.data.workLog.workDate).toBe(workDateOf(startedAt, w.org.timezone));
    expect(stopped.body.data.workLog.minutes).toBe(AUTOSTOP_AFTER_MINUTES);
    expect(stopped.body.data.workLog.needsReview).toBe(true);
  });

  it('answers 404 when there is nothing to stop or discard, and discard logs nothing', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    const none = await w.ann.client.post(`${timerUrl(w)}/stop`, {});
    expect(none.status).toBe(404);
    expect(none.body.code).toBe('NO_TIMER');
    await w.ann.client.delete(timerUrl(w)).expect(404);
    await start(w, w.ann.client, issue.id);
    await w.ann.client.delete(timerUrl(w)).expect(200);
    expect(await prisma.timer.count()).toBe(0);
    expect(await prisma.workLog.count()).toBe(0);
  });

  it('refuses viewers, archived projects and merged issues', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    await start(w, w.viewer.client, issue.id).then((r) => expect(r.status).toBe(403));
    const merged = await annsIssue(w);
    await prisma.issue.update({ where: { id: merged.id }, data: { mergedIntoId: issue.id } });
    await start(w, w.ann.client, merged.id).then((r) => expect(r.status).toBe(409));
    await w.owner.post(`${w.base}/projects/${w.web.id}/archive`).expect(200);
    await start(w, w.ann.client, issue.id).then((r) => expect(r.status).toBe(409));
    expect(await prisma.timer.count()).toBe(0);
  });
});

describe('one running timer per person', () => {
  it('refuses a second start', async () => {
    const w = await world();
    const a = await annsIssue(w);
    const b = await annsIssue(w);
    await start(w, w.ann.client, a.id).then((r) => expect(r.status).toBe(201));
    const second = await start(w, w.ann.client, b.id);
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('TIMER_RUNNING');
  });

  it('leaves exactly one timer when two starts arrive at the same moment', async () => {
    const w = await world();
    const a = await annsIssue(w);
    const b = await makeIssue(w, w.web.id);
    const results = await Promise.all([
      start(w, w.ann.client, a.id),
      start(w, w.ann.client, b.id),
      start(w, w.ann.client, a.id),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409]);
    expect(await prisma.timer.count({ where: { memberId: w.ann.membershipId } })).toBe(1);
    for (const r of results.filter((x) => x.status === 409)) expect(r.body.code).toBe('TIMER_RUNNING');
  });

  it('lets two different people run a timer on the same issue', async () => {
    const w = await world();
    const a = await annsIssue(w);
    await Promise.all([start(w, w.ann.client, a.id), start(w, w.bob.client, a.id)]).then((rs) =>
      expect(rs.map((r) => r.status)).toEqual([201, 201]),
    );
    expect(await prisma.timer.count()).toBe(2);
  });

  it('the database itself refuses a second row for a person', async () => {
    const w = await world();
    const a = await annsIssue(w);
    await prisma.timer.create({
      data: { organizationId: w.org.id, memberId: w.ann.membershipId, issueId: a.id },
    });
    await expect(
      prisma.timer.create({
        data: { organizationId: w.org.id, memberId: w.ann.membershipId, issueId: a.id },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });
});

describe('auto-stop job', () => {
  it('stops a forgotten timer, flags the log, audits it and emits timer.autostopped', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    await start(w, w.ann.client, issue.id);
    await backdateTimer(w.ann.membershipId, 13 * 60);

    const result = await autoStopTimers(new Date());
    expect(result.stopped).toBe(1);
    expect(await prisma.timer.count()).toBe(0);
    const logRow = await prisma.workLog.findFirstOrThrow({ where: { memberId: w.ann.membershipId } });
    expect(logRow.minutes).toBe(AUTOSTOP_AFTER_MINUTES);
    expect(logRow.needsReview).toBe(true);
    expect(logRow.source).toBe('timer');

    const events = await eventsOf(w, 'timer.autostopped');
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toMatchObject({
      organizationId: w.org.id,
      issueId: issue.id,
      memberId: w.ann.membershipId,
      workLogId: logRow.id,
    });
    expect(await activityActions(w.org.id)).toContain('timer.autostopped');

    // Ann is told, and can fix the entry; fixing clears the flag.
    const state = (await w.ann.client.get(timerUrl(w)).expect(200)).body.data;
    expect(state.timer).toBeNull();
    expect(state.needsReviewCount).toBe(1);
    const fixed = await w.ann.client.patch(`${w.base}/work-logs/${logRow.id}`, { minutes: 480 }).expect(200);
    expect(fixed.body.data.workLog.needsReview).toBe(false);
    expect(fixed.body.data.workLog.minutes).toBe(480);
    expect((await w.ann.client.get(timerUrl(w)).expect(200)).body.data.needsReviewCount).toBe(0);
  });

  it('lets the person keep a flagged entry as it is', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    await start(w, w.ann.client, issue.id);
    await backdateTimer(w.ann.membershipId, 14 * 60);
    await autoStopTimers(new Date());
    const row = await prisma.workLog.findFirstOrThrow({ where: { memberId: w.ann.membershipId } });
    await w.ann.client.patch(`${w.base}/work-logs/${row.id}`, { confirm: true }).expect(200);
    expect((await prisma.workLog.findUniqueOrThrow({ where: { id: row.id } })).needsReview).toBe(false);
    expect(await prisma.workLogEdit.count({ where: { workLogId: row.id, action: 'confirmed' } })).toBe(1);
  });

  it('leaves a timer alone that has run for less than 12 hours', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    await start(w, w.ann.client, issue.id);
    await backdateTimer(w.ann.membershipId, 11 * 60 + 59);
    expect((await autoStopTimers(new Date())).stopped).toBe(0);
    expect(await prisma.timer.count()).toBe(1);
    expect(await prisma.workLog.count()).toBe(0);
    expect(await eventsOf(w, 'timer.autostopped')).toHaveLength(0);
  });

  it('stops several people at once, and running it twice does nothing the second time', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    await start(w, w.ann.client, issue.id);
    await start(w, w.bob.client, issue.id);
    await backdateTimer(w.ann.membershipId, 20 * 60);
    await backdateTimer(w.bob.membershipId, 25 * 60);
    expect((await autoStopTimers(new Date())).stopped).toBe(2);
    expect((await autoStopTimers(new Date())).stopped).toBe(0);
    expect(await prisma.workLog.count()).toBe(2);
    expect(await eventsOf(w, 'timer.autostopped')).toHaveLength(2);
  });

  it('does not double up when the person stops the timer at the same moment', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    await start(w, w.ann.client, issue.id);
    await backdateTimer(w.ann.membershipId, 13 * 60);
    const [job, stop] = await Promise.all([
      autoStopTimers(new Date()),
      w.ann.client.post(`${timerUrl(w)}/stop`, {}),
    ]);
    expect(await prisma.timer.count()).toBe(0);
    // Exactly one of them made the work log.
    expect(await prisma.workLog.count()).toBe(1);
    expect(job.stopped + (stop.status === 200 ? 1 : 0)).toBe(1);
  });
});
