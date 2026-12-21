import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ISSUE_EXPORT_MAX_ROWS } from '@work/shared';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { exportLimits } from '../src/modules/issue-export/issue-export.service';
import { makeIssue, privateProject, type Client, type World, world } from './accountability-helpers';
import { PASSWORD, activityActions, client, resetDatabase } from './helpers';

/**
 * Phase 12B-1: CSV export of issues. The world has Olive (owner), Adam (admin), Mia (manager of
 * WEB), Ann and Bob in WEB, Dan in no project and Vera (viewer). SEC is a private project that
 * only Ann, the owner and the admin can open.
 */

beforeEach(resetDatabase);
afterEach(() => {
  exportLimits.maxRows = ISSUE_EXPORT_MAX_ROWS;
  exportLimits.batchSize = 1000;
});

const url = (w: World, query = '', orgId = w.org.id) =>
  `/organizations/${orgId}/exports/issues${query}`;
const get = (w: World, who: Client, query = '') => who.get(url(w, query));

/** A small RFC 4180 reader, so the tests check what a spreadsheet would see. */
function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' && body[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** The export as objects keyed by header, without the truncation notice. */
async function table(w: World, who: Client, query = '') {
  const res = await get(w, who, query).expect(200);
  const [header, ...rest] = parseCsv(res.text);
  const rows = rest
    .filter((r) => r.length === header!.length)
    .map((r) => Object.fromEntries(header!.map((h, i) => [h, r[i]!])));
  return { res, header: header!, rows, keys: rows.map((r) => r.Key!) };
}

describe('what is in the file', () => {
  it('has only the issues the person may see', async () => {
    const w = await world();
    const sec = await privateProject(w);
    const open = await makeIssue(w, w.web.id, { title: 'Public one' });
    const hidden = await makeIssue(w, sec.id, { title: 'Secret one' });

    const owner = await table(w, w.owner);
    expect(owner.keys).toEqual(expect.arrayContaining([open.key, hidden.key]));

    for (const who of [w.bob, w.dan, w.viewer, w.manager]) {
      const t = await table(w, who.client);
      expect(t.keys).toContain(open.key);
      expect(t.keys).not.toContain(hidden.key);
      expect(t.res.text).not.toContain('Secret one');
    }
    // Ann is a member of SEC, so she sees it.
    expect((await table(w, w.ann.client)).keys).toContain(hidden.key);
  });

  it('answers 404 for a project the person cannot open, as if it did not exist', async () => {
    const w = await world();
    const sec = await privateProject(w);
    await makeIssue(w, sec.id, { title: 'Secret one' });
    await get(w, w.bob.client, `?projectId=${sec.id}`).expect(404);
    await get(w, w.bob.client, `?projectId=${w.otherOrg.id}`).expect(404);
    expect((await table(w, w.ann.client, `?projectId=${sec.id}`)).keys).toHaveLength(1);
  });

  it('leaves out trashed and merged-away issues, and archived projects unless asked for by id', async () => {
    const w = await world();
    const kept = await makeIssue(w, w.web.id, { title: 'Kept' });
    const trashed = await makeIssue(w, w.web.id, { title: 'Trashed' });
    const source = await makeIssue(w, w.web.id, { title: 'Merged away' });
    await w.owner.delete(`${w.base}/issues/${trashed.id}`).expect(200);
    await w.owner.post(`${w.base}/issues/${source.id}/merge`, { into: kept.key }).expect(200);

    const old = (
      await w.owner.post(`${w.base}/projects`, { key: 'OLD', name: 'Old' }).expect(201)
    ).body.data.project as { id: string };
    const archivedIssue = await makeIssue(w, old.id, { title: 'In archive' });
    await w.owner.post(`${w.base}/projects/${old.id}/archive`).expect(200);

    const all = await table(w, w.owner);
    expect(all.keys).toEqual([kept.key]);
    // Like the list: asking for the archived project by id shows its issues.
    expect((await table(w, w.owner, `?projectId=${old.id}`)).keys).toEqual([archivedIssue.key]);
  });

  it('applies the list filters', async () => {
    const w = await world();
    const high = await makeIssue(w, w.web.id, { title: 'Urgent bug', priority: 'high' });
    await makeIssue(w, w.web.id, { title: 'Chore', priority: 'low' });
    expect((await table(w, w.owner, '?priority=high')).keys).toEqual([high.key]);
    expect((await table(w, w.owner, '?q=bug')).keys).toEqual([high.key]);
    expect((await table(w, w.owner, `?q=${high.key}`)).keys).toEqual([high.key]);
    // Paging and sorting are not export parameters, and nothing unknown is silently ignored.
    await get(w, w.owner, '?page=2').expect(422);
    await get(w, w.owner, '?nonsense=1').expect(422);
    await get(w, w.owner, '?cf=not-a-field').expect(422);
  });

  it('writes the documented columns, with people, labels, parent, dates and the description', async () => {
    const w = await world();
    const label = (
      await w.owner.post(`${w.base}/labels`, { name: 'urgent-fix', color: '#ff0000' }).expect(201)
    ).body.data.label as { id: string };
    const epic = await makeIssue(w, w.web.id, { title: 'Parent' });
    const child = await makeIssue(w, w.web.id, {
      title: 'Child, with "quotes"',
      parentId: epic.id,
      assigneeId: w.ann.membershipId,
      reviewerId: w.manager.membershipId,
      priority: 'urgent',
      startDate: '2027-03-01',
      dueDate: '2027-03-09',
      estimateHours: 6.5,
      labelIds: [label.id],
    });
    await prisma.issue.update({
      where: { id: child.id },
      data: {
        description: JSON.stringify({
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'First line' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Second line' }] },
          ],
        }),
      },
    });

    const t = await table(w, w.owner);
    expect(t.header.slice(0, 8)).toEqual([
      'Key',
      'Project',
      'Type',
      'Title',
      'Status',
      'Priority',
      'Assignee',
      'Assignee email',
    ]);
    const row = t.rows.find((r) => r.Key === child.key)!;
    expect(row).toMatchObject({
      Project: 'Website',
      Title: 'Child, with "quotes"',
      Status: 'Backlog',
      Priority: 'urgent',
      Assignee: 'Ann Employee',
      'Assignee email': 'ann@example.com',
      Reviewer: 'Mia Manager',
      Reporter: 'Olive Owner',
      Labels: 'urgent-fix',
      Parent: epic.key,
      'Start date': '2027-03-01',
      'Due date': '2027-03-09',
      'Estimate (hours)': '6.5',
    });
    expect(row['Created (UTC)']).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(row.Description).toBe('First line\nSecond line');
  });

  it('starts with a byte-order mark and says how many rows it has', async () => {
    const w = await world();
    await makeIssue(w, w.web.id);
    const res = await get(w, w.owner).expect(200);
    expect(res.text.startsWith('\uFEFF')).toBe(true);
    expect(res.headers['content-type']).toContain('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="issues-acme-studio-/);
    expect(res.headers['x-export-rows']).toBe('1');
    expect(res.headers['x-export-total']).toBe('1');
    expect(res.headers['x-export-truncated']).toBe('false');
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('formula safety', () => {
  it.each([
    ['=', '=HYPERLINK("http://evil","x")'],
    ['+', '+1+1'],
    ['-', '-2+3'],
    ['@', '@SUM(A1)'],
    ['tab', '\tcmd'],
    ['carriage return', '\rcmd'],
  ])('defuses a cell that starts with %s', async (_name, text) => {
    const w = await world();
    const issue = await makeIssue(w, w.web.id);
    // Written straight to the table: the API trims titles, but old or imported data is not trimmed.
    await prisma.issue.update({ where: { id: issue.id }, data: { title: text, description: text } });

    const t = await table(w, w.owner);
    const row = t.rows.find((r) => r.Key === issue.key)!;
    expect(row.Title).toBe(`'${text}`);
    expect(row.Description).toBe(`'${text}`);
  });

  it('defuses custom field values and names too', async () => {
    const w = await world();
    const field = (
      await w.owner
        .post(`${w.base}/custom-fields`, { name: '=Customer', type: 'text', scope: 'organization' })
        .expect(201)
    ).body.data.field as { id: string };
    await makeIssue(w, w.web.id, { customFields: { [field.id]: '@evil' } });
    const t = await table(w, w.owner);
    expect(t.header).toContain("'=Customer");
    expect(t.rows[0]!["'=Customer"]).toBe("'@evil");
  });
});

describe('batches and the cap', () => {
  it('writes every row once across batches, even when the rows share a creation time', async () => {
    const w = await world();
    const made: string[] = [];
    for (let i = 0; i < 11; i++) made.push((await makeIssue(w, w.web.id, { title: `Issue ${i}` })).key);
    // Same instant for all of them: only the id can keep the batches apart.
    await prisma.issue.updateMany({
      where: { organizationId: w.org.id },
      data: { createdAt: new Date('2025-01-01T00:00:00.000Z') },
    });
    exportLimits.batchSize = 3;

    const t = await table(w, w.owner);
    expect(t.keys).toHaveLength(11);
    expect(new Set(t.keys).size).toBe(11);
    expect([...t.keys].sort()).toEqual([...made].sort());
    expect(t.res.headers['x-export-rows']).toBe('11');
  });

  it('is not disturbed by edits made while it runs', async () => {
    const w = await world();
    for (let i = 0; i < 7; i++) await makeIssue(w, w.web.id, { title: `Issue ${i}` });
    exportLimits.batchSize = 2;
    // Updating a row changes `updated_at` but never its place in the (created, id) order.
    await prisma.issue.updateMany({ where: { organizationId: w.org.id }, data: { priority: 'high' } });
    const t = await table(w, w.owner);
    expect(new Set(t.keys).size).toBe(7);
  });

  it('cuts at the cap and says so in the header and in the last line of the file', async () => {
    const w = await world();
    for (let i = 0; i < 6; i++) await makeIssue(w, w.web.id, { title: `Issue ${i}` });
    exportLimits.maxRows = 4;
    exportLimits.batchSize = 3;

    const res = await get(w, w.owner).expect(200);
    expect(res.headers['x-export-truncated']).toBe('true');
    expect(res.headers['x-export-rows']).toBe('4');
    expect(res.headers['x-export-total']).toBe('6');
    const lines = parseCsv(res.text);
    expect(lines).toHaveLength(1 + 4 + 1); // header, four rows, the notice
    expect(lines.at(-1)![0]).toMatch(/^Export truncated: only the first 4 of 6 issues/);
    expect(lines.at(-1)).toHaveLength(1);

    const audit = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: w.org.id, action: 'issues.exported' },
    });
    expect(audit.metadata).toMatchObject({ rows: 4, total: 6, truncated: true });
  });

  it('has no truncation line when it fits exactly', async () => {
    const w = await world();
    for (let i = 0; i < 3; i++) await makeIssue(w, w.web.id);
    exportLimits.maxRows = 3;
    const res = await get(w, w.owner).expect(200);
    expect(res.headers['x-export-truncated']).toBe('false');
    expect(res.text).not.toContain('Export truncated');
  });
});

describe('custom fields', () => {
  it('has one column per field that applies, by name, and never one the person cannot see', async () => {
    const w = await world();
    const sec = await privateProject(w);
    const post = async (body: object) =>
      (await w.owner.post(`${w.base}/custom-fields`, body).expect(201)).body.data.field as {
        id: string;
        options: { id: string; label: string }[];
      };
    const customer = await post({ name: 'Customer', type: 'text', scope: 'organization' });
    const area = await post({
      name: 'Area',
      type: 'single_select',
      scope: 'organization',
      options: ['UI', 'API'],
    });
    const tags = await post({
      name: 'Tags',
      type: 'multi_select',
      scope: 'projects',
      projectIds: [w.web.id],
      options: ['a', 'b', 'c'],
    });
    const done = await post({ name: 'Ready', type: 'checkbox', scope: 'projects', projectIds: [w.web.id] });
    const secret = await post({
      name: 'Codename',
      type: 'text',
      scope: 'projects',
      projectIds: [sec.id],
    });

    const a = await makeIssue(w, w.web.id, {
      title: 'Alpha',
      customFields: {
        [customer.id]: 'Globex',
        [area.id]: area.options[1]!.id,
        [tags.id]: [tags.options[0]!.id, tags.options[2]!.id],
        [done.id]: true,
      },
    });
    const s = await makeIssue(w, sec.id, { title: 'Sigma', customFields: { [secret.id]: 'Bluebird' } });

    const t = await table(w, w.owner);
    expect(t.header.slice(-5)).toEqual(['Customer', 'Area', 'Tags', 'Ready', 'Codename']);
    const rowA = t.rows.find((r) => r.Key === a.key)!;
    expect(rowA).toMatchObject({ Customer: 'Globex', Area: 'API', Tags: 'a, c', Ready: 'Yes', Codename: '' });
    expect(t.rows.find((r) => r.Key === s.key)!.Codename).toBe('Bluebird');

    // Bob cannot open SEC: no column for its field, no value, no name anywhere in the file.
    const bob = await table(w, w.bob.client);
    expect(bob.header).not.toContain('Codename');
    expect(bob.res.text).not.toContain('Bluebird');
    expect(bob.res.text).not.toContain('Codename');
    expect(bob.header).toEqual(expect.arrayContaining(['Customer', 'Area', 'Tags', 'Ready']));

    // One project: its columns, plus the workspace-wide ones.
    const onlySec = await table(w, w.owner, `?projectId=${sec.id}`);
    expect(onlySec.header.slice(-3)).toEqual(['Customer', 'Area', 'Codename']);
    expect(onlySec.header).not.toContain('Tags');
  });

  it('keeps a column apart from a fixed one with the same name', async () => {
    const w = await world();
    await w.owner
      .post(`${w.base}/custom-fields`, { name: 'Title', type: 'text', scope: 'organization' })
      .expect(201);
    const t = await table(w, w.owner);
    expect(t.header.filter((h) => h === 'Title')).toHaveLength(1);
    expect(t.header).toContain('Title (custom field)');
  });
});

describe('who sees which columns', () => {
  it('shows assignee emails only to people who may manage members', async () => {
    const w = await world();
    await makeIssue(w, w.web.id, { assigneeId: w.ann.membershipId });

    for (const who of [w.owner, w.admin.client]) {
      const t = await table(w, who);
      expect(t.header).toContain('Assignee email');
      expect(t.res.text).toContain('ann@example.com');
    }
    for (const who of [w.manager, w.lead, w.bob, w.dan, w.viewer]) {
      const t = await table(w, who.client);
      expect(t.header).not.toContain('Assignee email');
      expect(t.res.text).not.toContain('ann@example.com');
      expect(t.rows[0]!.Assignee).toBe('Ann Employee');
    }
  });

  it('lets viewers export what they can see', async () => {
    const w = await world();
    const issue = await makeIssue(w, w.web.id);
    expect((await table(w, w.viewer.client)).keys).toEqual([issue.key]);
  });

  it('needs a signed-in member', async () => {
    const w = await world();
    await client().get(url(w)).expect(401);
  });
});

describe('the log and the limit', () => {
  it('records the export with the row count and filters, never the content', async () => {
    const w = await world();
    await makeIssue(w, w.web.id, { title: 'Very private title' });
    await get(w, w.owner, '?priority=medium').expect(200);
    expect(await activityActions(w.org.id)).toContain('issues.exported');
    const entry = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: w.org.id, action: 'issues.exported' },
    });
    expect(entry.metadata).toMatchObject({ rows: 1, total: 1, truncated: false, filters: { priority: 'medium' } });
    expect(JSON.stringify(entry.metadata)).not.toContain('Very private title');
  });

  it('records nothing for a refused request', async () => {
    const w = await world();
    await get(w, w.owner, '?projectId=00000000-0000-4000-8000-000000000000').expect(404);
    await get(w, w.owner, '?page=2').expect(422);
    expect(await activityActions(w.org.id)).not.toContain('issues.exported');
  });

  it('is limited to a few exports an hour per person', async () => {
    const w = await world();
    const limited = createApp({ rateLimit: { enabled: true, store: 'memory' } });
    const c = client(limited);
    await c.post('/auth/login', { email: 'owner@example.com', password: PASSWORD }).expect(200);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await c.get(url(w))).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    // Somebody else has their own allowance.
    const d = client(limited);
    await d.post('/auth/login', { email: 'ann@example.com', password: PASSWORD }).expect(200);
    expect((await d.get(url(w))).status).toBe(200);
  });
});

describe('another organization', () => {
  it('can neither read nor reach any of it', async () => {
    const w = await world();
    const mine = await makeIssue(w, w.web.id, { title: 'Ours' });
    const theirProject = (
      await w.other.post(`/organizations/${w.otherOrg.id}/projects`, { key: 'OTH', name: 'Theirs' }).expect(201)
    ).body.data.project as { id: string };
    const theirs = (
      await w.other
        .post(`/organizations/${w.otherOrg.id}/issues`, { projectId: theirProject.id, title: 'Theirs' })
        .expect(201)
    ).body.data.issue as { key: string };

    // A stranger gets 404 for our workspace, and our people get 404 for theirs.
    await w.other.get(url(w)).expect(404);
    await w.owner.get(url(w, '', w.otherOrg.id)).expect(404);
    await w.owner.get(url(w, `?projectId=${theirProject.id}`)).expect(404);

    // Each file holds only its own workspace.
    expect((await table(w, w.owner)).keys).toEqual([mine.key]);
    const t = await w.other.get(url(w, '', w.otherOrg.id)).expect(200);
    expect(t.text).toContain(theirs.key);
    expect(t.text).not.toContain('Ours');
    expect(await activityActions(w.otherOrg.id)).toContain('issues.exported');
    // Ours holds only the one export our owner made above, not the other workspace's.
    expect((await activityActions(w.org.id)).filter((a) => a === 'issues.exported')).toHaveLength(1);
  });
});
