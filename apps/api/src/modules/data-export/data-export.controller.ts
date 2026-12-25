import type { Request, Response } from 'express';
import * as service from './data-export.service';

/**
 * Answers with the JSON itself as a download (generated on request, nothing stored), not the
 * usual { success, data } envelope, so the saved file is the export and nothing else.
 */
export async function create(req: Request, res: Response) {
  const data = await service.generate(req.auth!.user, req.auth!.session.id);
  res
    .status(200)
    .set({
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="workhuddle-my-data-${data.exportedAt.slice(0, 10)}.json"`,
      'Cache-Control': 'no-store',
    })
    .send(JSON.stringify(data, null, 2));
}
