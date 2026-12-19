import { beforeEach, describe, expect, it } from 'vitest';
import { todayIn } from '@work/shared';
import { prisma } from '../src/lib/prisma';
import { annsIssue, logsUrl, makeIssue, today, world, type Client } from './accountability-helpers';
import { activityActions, resetDatabase } from './helpers';

beforeEach(resetDatabase);

type W = Awaited<ReturnType<typeof world>>;
const logUrl = (w: W, id: string, rest = '') => `${w.base}/work-logs/${id}${rest}`;
const yesterday = (w: W) => {
  const d = new Date(`${today(w)}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const log = async (w: W, who: Client, issueId: string, body: object = { minutes: 90 }) =>
  (await who.post(logsUrl(w, issueId), body).expect(201)).body.data.workLog as {
    id: string;
    minutes: number;
    workDate: string;
    canEdit: boolean;
  };

describe('logging time', () => {
  it('logs the caller own time, defaulting to today, and adds it to the issue total', async () => {
    const w = await world();
    const issue = await annsIssue(w, [], { estimateHours: 8 });
    const entry = await log(w, w.ann.client, issue.id, { minutes: 90, note: 'Header work' });
    expect(entry.workDate).toBe(todayIn(w.org.timezone));
    expect(entry.canEdit).toBe(true);
    await log(w, w.bob.client, issue.id, { minutes: 30, workDate: yesterday(w) });

    const forOwner = (await w.owner.get(logsUrl(w, issue.id)).expect(200)).body.data;
    expect(forOwner.totalMinutes).toBe(120);
    expect(forOwner.logs).toHaveLength(2);
    // Logging time never changes the estimate.
    expect(forOwner.estimateHours).toBe(8);
    const row = await prisma.issue.findUniqueOrThrow({ where: { id: issue.id } });
    expect(Number(row.estimateHours)).toBe(8);
  });

  it('refuses the future, an empty entry, more than 24 hours a day, and viewers', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    const tomorrow = new Date(`${today(w)}T00:00:00.000Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    await w.ann.client
      .post(logsUrl(w, issue.id), { minutes: 30, workDate: tomorrow.toISOString().slice(0, 10) })
      .expect(422);
    await w.ann.client.post(logsUrl(w, issue.id), { minutes: 0 }).expect(422);
    await log(w, w.ann.client, issue.id, { minutes: 1400 });
    const full = await w.ann.client.post(logsUrl(w, issue.id), { minutes: 60 });
    expect(full.status).toBe(409);
    expect(full.body.code).toBe('DAY_FULL');
    await w.viewer.client.post(logsUrl(w, issue.id), { minutes: 10 }).expect(403);
  });

  it('refuses logging on an archived project and on a merged issue', async () => {
    const w = await world();
    const merged = await annsIssue(w);
    const target = await makeIssue(w, w.web.id);
    await prisma.issue.update({ where: { id: merged.id }, data: { mergedIntoId: target.id } });
    const m = await w.ann.client.post(logsUrl(w, merged.id), { minutes: 10 });
    expect(m.status).toBe(409);
    expect(m.body.code).toBe('ISSUE_MERGED');

    const issue = await annsIssue(w);
    const entry = await log(w, w.ann.client, issue.id);
    await w.owner.post(`${w.base}/projects/${w.web.id}/archive`).expect(200);
    const a = await w.ann.client.post(logsUrl(w, issue.id), { minutes: 10 });
    expect(a.status).toBe(409);
    await w.ann.client.patch(logUrl(w, entry.id), { minutes: 20 }).expect(409);
  });

  it('shows people only their own entries, and managers and admins the entries they may read', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    await log(w, w.ann.client, issue.id, { minutes: 60 });
    await log(w, w.bob.client, issue.id, { minutes: 30 });
    const bobs = (await w.bob.client.get(logsUrl(w, issue.id)).expect(200)).body.data;
    expect(bobs.logs).toHaveLength(1);
    expect(bobs.showsOthers).toBe(false);
    expect(bobs.mineMinutes).toBe(30);
    const mias = (await w.manager.client.get(logsUrl(w, issue.id)).expect(200)).body.data;
    expect(mias.logs).toHaveLength(2);
    // Lena leads a team with Ann only.
    const lenas = (await w.lead.client.get(logsUrl(w, issue.id)).expect(200)).body.data;
    expect(lenas.logs.map((l: { member: { name: string } }) => l.member.name)).toEqual(['Ann Employee']);
    const admins = (await w.admin.client.get(logsUrl(w, issue.id)).expect(200)).body.data;
    expect(admins.logs).toHaveLength(2);
  });
});

describe('editing', () => {
  it('lets the owner of an entry edit and delete it, and keeps what it held before', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    const entry = await log(w, w.ann.client, issue.id, { minutes: 90, note: 'First' });
    const res = await w.ann.client.patch(logUrl(w, entry.id), { minutes: 45 }).expect(200);
    expect(res.body.data.workLog.minutes).toBe(45);
    expect(res.body.data.workLog.edited).toBe(true);
    const edits = await prisma.workLogEdit.findMany({ where: { workLogId: entry.id } });
    expect(edits).toHaveLength(1);
    expect(edits[0]!.previousMinutes).toBe(90);
    expect(edits[0]!.correction).toBe(false);

    const history = (await w.ann.client.get(logUrl(w, entry.id, '/history')).expect(200)).body.data.edits;
    expect(history[0].previous.minutes).toBe(90);

    await w.ann.client.delete(logUrl(w, entry.id)).expect(200);
    const totals = (await w.ann.client.get(logsUrl(w, issue.id)).expect(200)).body.data;
    expect(totals.totalMinutes).toBe(0);
    expect(totals.logs).toHaveLength(0);
    // Append-only: the history survives and the row is only marked.
    expect(await prisma.workLogEdit.count({ where: { workLogId: entry.id } })).toBe(2);
    expect((await prisma.workLog.findUniqueOrThrow({ where: { id: entry.id } })).deletedAt).not.toBeNull();
    await w.ann.client.patch(logUrl(w, entry.id), { minutes: 5 }).expect(404);
  });

  it('never lets somebody else edit it: not a colleague, not a manager, not a team lead', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    const entry = await log(w, w.ann.client, issue.id);
    for (const who of [w.bob.client, w.manager.client, w.lead.client]) {
      await who.patch(logUrl(w, entry.id), { minutes: 10, reason: 'I think so' }).expect(403);
      await who.delete(logUrl(w, entry.id)).expect(403);
    }
    expect((await prisma.workLog.findUniqueOrThrow({ where: { id: entry.id } })).minutes).toBe(90);
    expect(await prisma.workLogEdit.count()).toBe(0);
  });

  it('lets only an owner or admin correct it, with a reason, and audits the correction', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    const entry = await log(w, w.ann.client, issue.id);
    const noReason = await w.admin.client.patch(logUrl(w, entry.id), { minutes: 60 });
    expect(noReason.status).toBe(422);
    expect(noReason.body.code).toBe('REASON_REQUIRED');

    const res = await w.admin.client
      .patch(logUrl(w, entry.id), { minutes: 60, reason: 'Ann told us it was an hour' })
      .expect(200);
    expect(res.body.data.workLog.minutes).toBe(60);
    expect(res.body.data.workLog.member.name).toBe('Ann Employee');
    const edit = await prisma.workLogEdit.findFirstOrThrow({ where: { workLogId: entry.id } });
    expect(edit.correction).toBe(true);
    expect(edit.reason).toBe('Ann told us it was an hour');
    expect(edit.previousMinutes).toBe(90);
    expect(await activityActions(w.org.id)).toContain('work_log.corrected');
    const audit = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: w.org.id, action: 'work_log.corrected' },
    });
    expect(audit.actorId).toBe(w.admin.userId);
    expect(JSON.stringify(audit.metadata)).toContain('Ann told us it was an hour');

    // The owner can correct too (and delete, with a reason).
    await w.owner.delete(logUrl(w, entry.id)).then((r) => expect(r.status).toBe(422));
    await w.owner.patch(logUrl(w, entry.id), { minutes: 50, reason: 'Rounded' }).expect(200);
  });

  it('shows the history of an entry to its owner and to people who may read that time only', async () => {
    const w = await world();
    const issue = await annsIssue(w);
    const entry = await log(w, w.ann.client, issue.id);
    await w.ann.client.patch(logUrl(w, entry.id), { minutes: 80 }).expect(200);
    await w.ann.client.get(logUrl(w, entry.id, '/history')).expect(200);
    await w.manager.client.get(logUrl(w, entry.id, '/history')).expect(200);
    await w.lead.client.get(logUrl(w, entry.id, '/history')).expect(200);
    await w.admin.client.get(logUrl(w, entry.id, '/history')).expect(200);
    await w.bob.client.get(logUrl(w, entry.id, '/history')).expect(404);
    await w.dan.client.get(logUrl(w, entry.id, '/history')).expect(404);
  });

  it('rejects an unknown or malformed entry id', async () => {
    const w = await world();
    await w.ann.client.patch(logUrl(w, 'not-a-uuid'), { minutes: 5 }).expect(404);
    await w.ann.client.patch(logUrl(w, '6f1c2a3e-0000-4000-8000-000000000001'), { minutes: 5 }).expect(404);
  });
});
