import type { Request, Response } from 'express';
import type { MyReportQuery, OrganizationReportQuery, ScopedReportQuery } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import { exportReport } from './reports.export';
import * as service from './reports.service';

/** Reports are per person and per visibility, so nothing about them may be cached or shared. */
const noStore = (res: Response) => res.set('Cache-Control', 'no-store');
const send = <T>(res: Response, key: string, data: T) => ok(noStore(res), { [key]: data });
const id = (req: Request, name: string) => String(req.params[name]);

export const scopes = async (req: Request, res: Response) =>
  send(res, 'scopes', await service.scopes(orgContext(req)));

export const organization = async (req: Request, res: Response) =>
  send(res, 'report', await service.organizationReport(orgContext(req), parsedQuery<OrganizationReportQuery>(req)));
export const project = async (req: Request, res: Response) =>
  send(res, 'report', await service.projectReport(orgContext(req), id(req, 'projectId'), parsedQuery<ScopedReportQuery>(req)));
export const team = async (req: Request, res: Response) =>
  send(res, 'report', await service.teamReport(orgContext(req), id(req, 'teamId'), parsedQuery<ScopedReportQuery>(req)));
export const mine = async (req: Request, res: Response) =>
  send(res, 'report', await service.myReport(orgContext(req), parsedQuery<MyReportQuery>(req)));

export const exportOrganization = (req: Request, res: Response) =>
  exportReport(orgContext(req), 'organization', {}, parsedQuery<OrganizationReportQuery>(req), res);
export const exportProject = (req: Request, res: Response) =>
  exportReport(orgContext(req), 'project', { projectId: id(req, 'projectId') }, parsedQuery<ScopedReportQuery>(req), res);
export const exportTeam = (req: Request, res: Response) =>
  exportReport(orgContext(req), 'team', { teamId: id(req, 'teamId') }, parsedQuery<ScopedReportQuery>(req), res);
export const exportMine = (req: Request, res: Response) =>
  exportReport(orgContext(req), 'mine', {}, parsedQuery<MyReportQuery>(req), res);
