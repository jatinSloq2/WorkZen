import type { Response } from 'express';
import type { MyReportQuery, OrganizationReportQuery, ReportName, ScopedReportQuery } from '@work/shared';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { myRows, organizationRows, projectRows, teamRows, toCsv } from './reports.csv';
import * as service from './reports.service';

type Subject = { projectId?: string; teamId?: string };

/**
 * Builds a report exactly as the screen would, writes it as CSV and records report.exported.
 * The audit entry holds the report name and the filters asked for, never a figure or a row.
 */
export async function exportReport(
  ctx: OrgContext,
  name: ReportName,
  subject: Subject,
  query: OrganizationReportQuery | ScopedReportQuery | MyReportQuery,
  res: Response,
) {
  const { organization, user } = ctx;
  let rows;
  let range: { from: string; to: string };
  if (name === 'organization') {
    const r = await service.organizationReport(ctx, query as OrganizationReportQuery);
    rows = organizationRows(r);
    range = r.range;
  } else if (name === 'project') {
    const r = await service.projectReport(ctx, subject.projectId!, query as ScopedReportQuery);
    rows = projectRows(r);
    range = r.range;
  } else if (name === 'team') {
    const r = await service.teamReport(ctx, subject.teamId!, query as ScopedReportQuery);
    rows = teamRows(r);
    range = r.range;
  } else {
    const r = await service.myReport(ctx, query as MyReportQuery);
    rows = myRows(r);
    range = r.range;
  }
  const body = toCsv(rows);

  await prisma.$transaction((tx) =>
    audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'report.exported',
      resourceType: 'organization',
      resourceId: organization.id,
      metadata: {
        report: name,
        ...subject,
        from: range.from,
        to: range.to,
        groupBy: query.groupBy,
        filter: typeof query.filter === 'string' && query.filter ? query.filter : null,
        rows: rows.length,
      },
    }),
  );

  const stamp = new Date().toISOString().slice(0, 10);
  res
    .set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="report-${name}-${organization.slug}-${stamp}.csv"`,
      'Cache-Control': 'no-store',
    })
    .send(body);
}
