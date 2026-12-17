import type { Request, Response } from 'express';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './attachments.service';

const ref = (req: Request) => String(req.params.issueRef);
const id = (req: Request) => String(req.params.attachmentId);

export async function list(req: Request, res: Response) {
  ok(res, { attachments: await service.list(orgContext(req), ref(req)) });
}

export async function upload(req: Request, res: Response) {
  const attachment = await service.upload(orgContext(req), ref(req), {
    filename: parsedQuery<{ filename: string }>(req).filename,
    contentType: req.get('content-type'),
    body: req.body,
  });
  ok(res, { attachment }, 201);
}

export async function link(req: Request, res: Response) {
  ok(res, { link: await service.link(orgContext(req), ref(req), id(req)) });
}

/** For <img src> and plain links: checks permission, then sends the browser to the signed link. */
export async function content(req: Request, res: Response) {
  const { url } = await service.link(orgContext(req), ref(req), id(req));
  // Shorter than the link's own life, so a cached redirect never points at an expired link.
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.redirect(302, url);
}

export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), ref(req), id(req));
  ok(res, { deleted: true });
}
