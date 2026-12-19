import { inflateRawSync } from 'node:zlib';
import { EXPORT_FILES } from '@work/shared';
import { prisma } from '../src/lib/prisma';
import { objects } from './fake-storage';
import { type World } from './accountability-helpers';

/**
 * Reads a ZIP in memory (tests only). Goes through the central directory at the end of the file,
 * which always holds the real sizes, so it works for ZIPs written as a stream.
 */
export function readZip(buffer: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a ZIP: no end-of-directory record');
  const entries = buffer.readUInt16LE(eocd + 10);
  let p = buffer.readUInt32LE(eocd + 16);
  for (let n = 0; n < entries; n++) {
    if (buffer.readUInt32LE(p) !== 0x02014b50) throw new Error('Broken central directory');
    const method = buffer.readUInt16LE(p + 10);
    const compressed = buffer.readUInt32LE(p + 20);
    const nameLength = buffer.readUInt16LE(p + 28);
    const extraLength = buffer.readUInt16LE(p + 30);
    const commentLength = buffer.readUInt16LE(p + 32);
    const localAt = buffer.readUInt32LE(p + 42);
    const name = buffer.toString('utf8', p + 46, p + 46 + nameLength);
    // The local header has its own name and extra lengths.
    const dataAt = localAt + 30 + buffer.readUInt16LE(localAt + 26) + buffer.readUInt16LE(localAt + 28);
    const raw = buffer.subarray(dataAt, dataAt + compressed);
    files.set(name, method === 0 ? Buffer.from(raw) : inflateRawSync(raw));
    p += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

/** Parses CSV text (BOM, quotes and CRLF handled) into rows of cells. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** A CSV file of the ZIP as objects keyed by its header. */
export function table(zip: Map<string, Buffer>, name: string): Record<string, string>[] {
  const file = zip.get(name);
  if (!file) throw new Error(`${name} is not in the ZIP`);
  const [header, ...rows] = parseCsv(file.toString('utf8'));
  return rows.map((r) => Object.fromEntries(header!.map((h, i) => [h, r[i] ?? ''])));
}

/** The ZIP an export wrote to storage. */
export async function zipOf(exportId: string) {
  const row = await prisma.dataExport.findUniqueOrThrow({ where: { id: exportId } });
  const object = row.storageKey ? objects.get(row.storageKey) : undefined;
  if (!object) throw new Error('The export has no file in storage');
  return readZip(object.body);
}

export const exportsUrl = (w: { base: string }, rest = '') => `${w.base}/data-exports${rest}`;

/**
 * Fills the workspace with one of everything the export lists, straight in the database (the
 * endpoints that make these are other phases' business). Returns what the tests look for.
 */
export async function seedEverything(w: World, privateProjectId: string, privateIssueId: string) {
  const organizationId = w.org.id;
  const webIssue = await prisma.issue.findFirstOrThrow({ where: { organizationId, projectId: w.web.id } });

  const label = await prisma.label.create({ data: { organizationId, name: 'urgent-label', color: '#ff0000' } });
  await prisma.issueLabel.create({ data: { organizationId, issueId: webIssue.id, labelId: label.id } });
  await prisma.issueLabel.create({ data: { organizationId, issueId: privateIssueId, labelId: label.id } });

  await prisma.milestone.create({
    data: { organizationId, projectId: w.web.id, name: 'Launch milestone', dueDate: new Date('2027-03-01') },
  });

  await prisma.comment.createMany({
    data: [
      {
        organizationId,
        issueId: webIssue.id,
        authorId: w.ann.membershipId,
        body: { type: 'doc', content: [] },
        bodyText: '=HYPERLINK("http://evil.example","click")',
      },
      {
        organizationId,
        issueId: privateIssueId,
        authorId: w.ann.membershipId,
        body: { type: 'doc', content: [] },
        bodyText: 'Private comment text',
      },
      {
        organizationId,
        issueId: webIssue.id,
        authorId: w.bob.membershipId,
        body: { type: 'doc', content: [] },
        bodyText: 'Deleted comment text',
        deletedAt: new Date(),
      },
    ],
  });

  await prisma.timeOffEntry.create({
    data: {
      organizationId,
      memberId: w.ann.membershipId,
      startDate: new Date('2027-05-03'),
      endDate: new Date('2027-05-05'),
      status: 'approved',
      reason: 'Family trip',
      approverId: w.manager.membershipId,
      decidedAt: new Date(),
    },
  });

  const calendar = await prisma.holidayCalendar.create({
    data: { organizationId, scopeKey: 'org', name: 'Workspace holidays' },
  });
  await prisma.holiday.create({
    data: { organizationId, calendarId: calendar.id, date: new Date('2027-01-26'), name: 'Republic Day' },
  });

  const field = await prisma.customFieldDefinition.create({
    data: { organizationId, name: 'Customer', type: 'text', scope: 'organization' },
  });
  await prisma.customFieldValue.create({
    data: { organizationId, issueId: webIssue.id, fieldId: field.id, textValue: 'Globex Corp' },
  });

  await prisma.workLog.createMany({
    data: [
      {
        organizationId,
        issueId: webIssue.id,
        memberId: w.ann.membershipId,
        workDate: new Date('2027-01-05'),
        minutes: 95,
        note: 'Pairing session',
        source: 'manual',
      },
      {
        organizationId,
        issueId: webIssue.id,
        memberId: w.ann.membershipId,
        workDate: new Date('2027-01-06'),
        minutes: 11,
        note: 'Deleted log',
        source: 'manual',
        deletedAt: new Date(),
      },
    ],
  });

  const annUser = await prisma.organizationMember.findUniqueOrThrow({ where: { id: w.ann.membershipId } });
  await prisma.review.create({
    data: {
      organizationId,
      issueId: webIssue.id,
      decision: 'approved',
      decidedById: annUser.userId,
      comment: 'Looks right to me',
    },
  });
  await prisma.blocker.create({
    data: {
      organizationId,
      issueId: webIssue.id,
      reason: 'Waiting for the API keys',
      raisedById: w.ann.membershipId,
    },
  });
  return { webIssue, label, field };
}

/** Every file name the export must hold. */
export const EXPECTED_FILES = EXPORT_FILES.map((f) => f.name).sort();
