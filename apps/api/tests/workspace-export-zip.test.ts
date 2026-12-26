import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DATA_EXPORT_BATCH_SIZE, EXPORT_CSV_FILES, EXPORT_FILES } from '@work/shared';
import { runDataExport } from '../src/jobs/data-exports';
import { prisma } from '../src/lib/prisma';
import { annsIssue, makeIssue, privateProject, world } from './accountability-helpers';
import { EXPECTED_FILES, exportsUrl, parseCsv, seedEverything, table, zipOf } from './export-helpers';
import { dataExportJobs } from './fake-queues';
import { objects, removed } from './fake-storage';
import { resetDatabase, resetKeepingUsers } from './helpers';

/**
 * Phase 12B-3: what is IN the ZIP, and what must never be. Who is who (see `world`): Olive owns
 * the workspace, Ann and Bob are employees, Mia manages WEB; Otto owns another workspace.
 */

beforeAll(resetDatabase);
beforeEach(async () => {
  await resetKeepingUsers();
  dataExportJobs.length = 0;
  objects.clear();
  removed.length = 0;
});

/** A workspace with one of everything, a private project, and a second workspace next to it. */
async function fullWorkspace() {
  const w = await world();
  const priv = await privateProject(w);
  const webIssue = await annsIssue(w, [], { title: 'Public issue' });
  const privateIssue = await makeIssue(w, priv.id, {
    title: 'Private issue',
    assigneeId: w.ann.membershipId,
  });
  const seeded = await seedEverything(w, priv.id, privateIssue.id);

  // Another workspace with data that must stay out. Its markers are searched for in every file.
  const theirProject = (
    await w.other
      .post(`/organizations/${w.otherOrg.id}/projects`, { key: 'HID', name: 'Hidden Rocket' })
      .expect(201)
  ).body.data.project as { id: string };
  await w.other
    .post(`/organizations/${w.otherOrg.id}/issues`, {
      projectId: theirProject.id,
      title: 'Other workspace secret issue',
    })
    .expect(201);

  const id = (await w.owner.post(exportsUrl(w)).expect(202)).body.data.export.id as string;
  expect(await runDataExport(id)).toBe('done');
  return { ...seeded, w, id, priv, webIssue, privateIssue, zip: await zipOf(id) };
}

const textOf = (zip: Map<string, Buffer>) =>
  [...zip.entries()].map(([name, body]) => `### ${name}\n${body.toString('utf8')}`).join('\n');

describe('what the ZIP holds', () => {
  it('holds exactly the listed files, each CSV with exactly the listed columns', async () => {
    const { zip } = await fullWorkspace();
    expect([...zip.keys()].sort()).toEqual(EXPECTED_FILES);
    for (const file of EXPORT_CSV_FILES) {
      const [header] = parseCsv(zip.get(file.name)!.toString('utf8'));
      expect(header, file.name).toEqual(file.columns.map((c) => c.name));
    }
    // Excel needs the byte order mark to read accents.
    expect(zip.get('members.csv')!.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  });

  it('has a README that lists every file and every column, and says what is left out', async () => {
    const { zip } = await fullWorkspace();
    const readme = zip.get('README.txt')!.toString('utf8');
    for (const file of EXPORT_FILES) {
      expect(readme).toContain(file.name);
      for (const column of file.columns) expect(readme).toContain(`${column.name}:`);
    }
    expect(readme).toContain('Private projects ARE included');
    expect(readme).toMatch(/attachments/i);
    expect(readme).toMatch(/Passwords, sessions/);
    expect(readme).toContain('Acme Studio');
  });

  it('writes a manifest whose row counts match the files', async () => {
    const { zip, w } = await fullWorkspace();
    const manifest = JSON.parse(zip.get('manifest.json')!.toString('utf8'));
    expect(manifest.organization_id).toBe(w.org.id);
    expect(manifest.format_version).toBe(1);
    expect(manifest.files.map((f: { name: string }) => f.name)).toEqual(EXPORT_CSV_FILES.map((f) => f.name));
    for (const f of manifest.files as { name: string; rows: number }[]) {
      expect(table(zip, f.name), f.name).toHaveLength(f.rows);
    }
    const workspace = JSON.parse(zip.get('workspace.json')!.toString('utf8'));
    expect(workspace).toMatchObject({
      id: w.org.id,
      name: 'Acme Studio',
      slug: w.org.slug,
      timezone: w.org.timezone,
      includes_private_projects: true,
      includes_attachments: false,
      exported_by: { name: 'Olive Owner' },
    });
  });

  it('lists the members with name, email, role and when they joined', async () => {
    const { zip, w } = await fullWorkspace();
    const members = table(zip, 'members.csv');
    expect(members).toHaveLength(8);
    const ann = members.find((m) => m.email === 'ann@example.com')!;
    expect(ann).toMatchObject({ member_id: w.ann.membershipId, name: 'Ann Employee', role: 'employee' });
    expect(new Date(ann.joined_at!).getTime()).not.toBeNaN();
    expect(members.find((m) => m.email === 'owner@example.com')!.role).toBe('owner');
    expect(members.find((m) => m.email === 'viewer@example.com')!.role).toBe('viewer');
  });

  it('lists projects, teams, issues, labels, milestones and the custom field values', async () => {
    const { zip, w, priv, webIssue, privateIssue } = await fullWorkspace();

    const projects = table(zip, 'projects.csv');
    expect(projects.map((p) => p.key).sort()).toEqual(['SEC', 'WEB']);
    expect(projects.find((p) => p.key === 'WEB')).toMatchObject({
      name: 'Website',
      visibility: 'public',
      manager_member_id: w.manager.membershipId,
      review_required: 'true',
      testing_required: 'true',
      allow_self_approval: 'false',
    });
    expect(table(zip, 'project-members.csv').filter((m) => m.project_id === priv.id)).toHaveLength(1);

    expect(table(zip, 'teams.csv').map((t) => t.name)).toEqual(['Alpha']);
    const teamMembers = table(zip, 'team-members.csv');
    expect(teamMembers.map((t) => t.member_id).sort()).toEqual(
      [w.lead.membershipId, w.ann.membershipId].sort(),
    );

    const issues = table(zip, 'issues.csv');
    expect(issues.map((i) => i.issue_key).sort()).toEqual([webIssue.key, privateIssue.key].sort());
    expect(issues.find((i) => i.issue_key === webIssue.key)).toMatchObject({
      title: 'Public issue',
      status_category: 'backlog',
      assignee_member_id: w.ann.membershipId,
      project_key: 'WEB',
    });

    expect(table(zip, 'labels.csv').map((l) => l.name)).toEqual(['urgent-label']);
    expect(table(zip, 'issue-labels.csv').map((l) => l.issue_key).sort()).toEqual(
      [webIssue.key, privateIssue.key].sort(),
    );
    expect(table(zip, 'milestones.csv')).toMatchObject([
      { project_key: 'WEB', name: 'Launch milestone', due_date: '2027-03-01' },
    ]);
    expect(table(zip, 'custom-fields.csv')).toMatchObject([{ name: 'Customer', type: 'text' }]);
    expect(table(zip, 'issue-custom-field-values.csv')).toEqual([
      { issue_key: webIssue.key, field_name: 'Customer', field_type: 'text', value: 'Globex Corp' },
    ]);
  });

  it('lists comments as text, time off, holidays, work logs, review decisions and blockers', async () => {
    const { zip, w, webIssue } = await fullWorkspace();

    const comments = table(zip, 'comments.csv');
    expect(comments.map((c) => c.body_text).sort()).toEqual([
      "'=HYPERLINK(\"http://evil.example\",\"click\")",
      'Private comment text',
    ]);
    // A deleted comment's words are gone from the export as they are from the screen.
    expect(textOf(zip)).not.toContain('Deleted comment text');

    expect(table(zip, 'time-off.csv')).toMatchObject([
      {
        member_id: w.ann.membershipId,
        start_date: '2027-05-03',
        end_date: '2027-05-05',
        status: 'approved',
        reason: 'Family trip',
        approver_member_id: w.manager.membershipId,
      },
    ]);
    expect(table(zip, 'holiday-calendars.csv')).toMatchObject([{ name: 'Workspace holidays', team_id: '' }]);
    expect(table(zip, 'holidays.csv')).toMatchObject([{ date: '2027-01-26', name: 'Republic Day' }]);

    const logs = table(zip, 'work-logs.csv');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      issue_key: webIssue.key,
      member_id: w.ann.membershipId,
      work_date: '2027-01-05',
      minutes: '95',
      source: 'manual',
    });
    expect(textOf(zip)).not.toContain('Deleted log');

    expect(table(zip, 'reviews.csv')).toMatchObject([
      {
        issue_key: webIssue.key,
        decision: 'approved',
        decided_by_member_id: w.ann.membershipId,
        comment: 'Looks right to me',
      },
    ]);
    expect(table(zip, 'blockers.csv')).toMatchObject([
      {
        issue_key: webIssue.key,
        reason: 'Waiting for the API keys',
        raised_by_member_id: w.ann.membershipId,
        resolved_at: '',
      },
    ]);
  });

  it('includes private projects and their issues, because the owner sees everything, and audits that', async () => {
    const { zip, id, w, priv, privateIssue } = await fullWorkspace();
    expect(table(zip, 'projects.csv').find((p) => p.project_id === priv.id)).toMatchObject({
      key: 'SEC',
      visibility: 'private',
    });
    expect(table(zip, 'issues.csv').find((i) => i.issue_key === privateIssue.key)!.title).toBe('Private issue');
    expect(textOf(zip)).toContain('Private comment text');

    for (const action of ['data_export.requested', 'data_export.completed']) {
      const entry = await prisma.activityLog.findFirstOrThrow({
        where: { organizationId: w.org.id, action },
      });
      expect(entry.metadata, action).toMatchObject({
        exportId: id,
        includesPrivateProjects: true,
        privateProjects: 1,
        includesAttachments: false,
      });
    }
  });

  it('reads tables in batches without losing or repeating a row', async () => {
    const w = await world();
    const total = DATA_EXPORT_BATCH_SIZE * 2 + 37;
    await prisma.label.createMany({
      data: Array.from({ length: total }, (_, i) => ({
        organizationId: w.org.id,
        name: `label-${String(i).padStart(4, '0')}`,
        color: '#00ff00',
      })),
    });
    const id = (await w.owner.post(exportsUrl(w)).expect(202)).body.data.export.id as string;
    expect(await runDataExport(id)).toBe('done');
    const labels = table(await zipOf(id), 'labels.csv');
    expect(labels).toHaveLength(total);
    expect(new Set(labels.map((l) => l.label_id)).size).toBe(total);
    expect(new Set(labels.map((l) => l.name)).size).toBe(total);
  });

  it('writes an empty workspace as header-only files, never a failure', async () => {
    const w = await world();
    const id = (await w.owner.post(exportsUrl(w)).expect(202)).body.data.export.id as string;
    expect(await runDataExport(id)).toBe('done');
    const zip = await zipOf(id);
    expect(table(zip, 'comments.csv')).toEqual([]);
    expect(table(zip, 'blockers.csv')).toEqual([]);
    expect(table(zip, 'projects.csv').map((p) => p.key)).toEqual(['WEB']);
  });
});

describe('what is never in it', () => {
  it('has no password hash, session or token hash, two-factor secret, notification or unsubscribe link', async () => {
    const { zip, w } = await fullWorkspace();
    // Plant things that must stay out, next to the data that goes in.
    const annUser = await prisma.organizationMember.findUniqueOrThrow({ where: { id: w.ann.membershipId } });
    await prisma.twoFactorSecret.create({
      data: { userId: annUser.userId, secretEncrypted: 'PLANTED-TWO-FACTOR-SECRET-VALUE' },
    });
    await prisma.notification.create({
      data: {
        organizationId: w.org.id,
        memberId: w.ann.membershipId,
        kind: 'assigned',
        dedupeKey: 'PLANTED-NOTIFICATION-DEDUPE-KEY',
      },
    });
    await prisma.notificationUnsubscribeToken.create({
      data: {
        organizationId: w.org.id,
        memberId: w.ann.membershipId,
        target: 'email',
        tokenHash: 'a'.repeat(64),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    // Build a second export now that the planted rows exist.
    await prisma.dataExport.updateMany({ data: { createdAt: new Date(Date.now() - 3 * 86_400_000) } });
    const id = (await w.owner.post(exportsUrl(w)).expect(202)).body.data.export.id as string;
    expect(await runDataExport(id)).toBe('done');
    const text = textOf(await zipOf(id));
    expect(textOf(zip)).toBeTruthy();

    const users = await prisma.user.findMany({ select: { passwordHash: true } });
    expect(users.length).toBeGreaterThan(0);
    for (const u of users) expect(text).not.toContain(u.passwordHash);
    expect(text).not.toMatch(/argon2/i);
    const sessions = await prisma.session.findMany({ select: { tokenHash: true } });
    expect(sessions.length).toBeGreaterThan(0);
    for (const s of sessions) expect(text).not.toContain(s.tokenHash);
    expect(text).not.toContain('PLANTED-TWO-FACTOR-SECRET-VALUE');
    expect(text).not.toContain('PLANTED-NOTIFICATION-DEDUPE-KEY');
    expect(text).not.toContain('a'.repeat(64));
    // No file for them either, and no column that could hold them.
    const names = [...(await zipOf(id)).keys()].join(' ');
    expect(names).not.toMatch(/session|token|secret|recovery|notification|billing|payment|attachment|password/i);
    for (const file of EXPORT_FILES) {
      for (const column of file.columns) {
        expect(column.name).not.toMatch(/password|hash|secret|token|recovery|session|billing|payment/i);
      }
    }
  });

  it('holds nothing from another workspace, and none of its people', async () => {
    const { zip, w } = await fullWorkspace();
    const text = textOf(zip);
    for (const marker of [
      'Hidden Rocket',
      'Other workspace secret issue',
      'Otto Other',
      'other@example.com',
      'Other Co',
      w.otherOrg.id,
      w.otherOrg.slug,
    ]) {
      expect(text.toLowerCase(), marker).not.toContain(marker.toLowerCase());
    }
    const theirMember = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: w.otherOrg.id },
    });
    expect(text).not.toContain(theirMember.id);
    const theirIssue = await prisma.issue.findFirstOrThrow({ where: { organizationId: w.otherOrg.id } });
    expect(text).not.toContain(theirIssue.id);
  });

  it('is built for the workspace of the export, even when two workspaces build at once', async () => {
    const w = await world();
    const mine = (await w.owner.post(exportsUrl(w)).expect(202)).body.data.export.id as string;
    const theirsUrl = { base: `/organizations/${w.otherOrg.id}` };
    const theirs = (await w.other.post(exportsUrl(theirsUrl)).expect(202)).body.data.export.id as string;
    const results = await Promise.all([runDataExport(mine), runDataExport(theirs)]);
    expect(results).toEqual(['done', 'done']);
    const mineZip = await zipOf(mine);
    const theirZip = await zipOf(theirs);
    expect(JSON.parse(mineZip.get('workspace.json')!.toString()).id).toBe(w.org.id);
    expect(JSON.parse(theirZip.get('workspace.json')!.toString()).id).toBe(w.otherOrg.id);
    expect(table(mineZip, 'members.csv')).toHaveLength(8);
    expect(table(theirZip, 'members.csv').map((m) => m.email)).toEqual(['other@example.com']);
    expect(textOf(theirZip)).not.toContain('ann@example.com');
  });
});

describe('chat stays out of the export', () => {
  it('holds no team chat or direct message text', async () => {
    const w = await world();
    const post = async (id: string, text: string) =>
      w.ann.client
        .post(`${w.base}/chat/conversations/${id}/messages`, {
          body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
        })
        .expect(201);
    const team = await w.ann.client.get(`${w.base}/chat/teams/${w.team.id}`).expect(200);
    await post(team.body.data.conversation.id, 'TEAMCHATMARKER');
    const dm = await w.ann.client
      .post(`${w.base}/chat/direct`, { memberId: w.bob.membershipId })
      .expect(200);
    await post(dm.body.data.conversation.id, 'DIRECTCHATMARKER');

    const id = (await w.owner.post(exportsUrl(w)).expect(202)).body.data.export.id as string;
    expect(await runDataExport(id)).toBe('done');
    expect(textOf(await zipOf(id))).not.toMatch(/TEAMCHATMARKER|DIRECTCHATMARKER/);
  });
});
