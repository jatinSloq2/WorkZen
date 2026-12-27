/** The same three checks issue attachments make, for one file sent in a chat. */
import { ATTACHMENT_IMAGE_TYPES, ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES } from '@work/shared';
import { AppError } from '../../lib/errors';
import { allowedType, cleanFilename, contentMatches, extensionOf } from '../attachments/file-types';

export const isImage = (type: string) =>
  (ATTACHMENT_IMAGE_TYPES as readonly string[]).includes(type);

export function checkFile(input: {
  filename: string;
  contentType: string | undefined;
  body: unknown;
}) {
  const type = allowedType(input.contentType);
  if (!type) {
    throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'That kind of file cannot be sent');
  }
  const body = input.body;
  if (!Buffer.isBuffer(body) || body.length === 0) {
    throw new AppError(422, 'EMPTY_FILE', 'The file is empty');
  }
  if (body.length > ATTACHMENT_MAX_BYTES) {
    throw new AppError(
      413,
      'FILE_TOO_LARGE',
      `Files can be up to ${ATTACHMENT_MAX_BYTES / (1024 * 1024)} MB`,
    );
  }
  const filename = cleanFilename(input.filename);
  const extensions: readonly string[] = ATTACHMENT_TYPES[type];
  if (!extensions.includes(extensionOf(filename))) {
    throw new AppError(415, 'FILE_EXTENSION_MISMATCH', `A ${type} file should end in .${extensions[0]}`);
  }
  if (!contentMatches(type, body)) {
    throw new AppError(415, 'FILE_CONTENT_MISMATCH', 'The file’s contents do not match its type');
  }
  return { type, filename, body };
}
