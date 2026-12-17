import { ATTACHMENT_TYPES, type AttachmentType } from '@work/shared';

// Control characters and the bidirectional overrides that disguise a file name.
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;

/** A name that is safe to store and show: no path, no control characters, at most 200 characters. */
export function cleanFilename(raw: string): string {
  const last = raw.split(/[\\/]/).pop() ?? '';
  const name = last.replace(UNSAFE, '').replace(/\s+/g, ' ').trim();
  if (name === '' || name === '.' || name === '..') return 'file';
  if (name.length <= 200) return name;
  // Keep the extension when shortening.
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : '';
  return name.slice(0, 200 - ext.length) + ext;
}

export const extensionOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

/** "image/png; charset=x" becomes "image/png". Returns null when it is not an allowed type. */
export function allowedType(contentType: string | undefined): AttachmentType | null {
  const bare = (contentType ?? '').split(';')[0]!.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ATTACHMENT_TYPES, bare) ? (bare as AttachmentType) : null;
}

const startsWith = (buf: Buffer, bytes: number[], offset = 0) =>
  buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);

/**
 * Whether the first bytes of a file fit the type it claims. The name and the declared type are
 * only claims; this is the check that stops a script renamed to .png.
 */
export function contentMatches(type: AttachmentType, buf: Buffer): boolean {
  switch (type) {
    case 'image/png':
      return startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return startsWith(buf, [0xff, 0xd8, 0xff]);
    case 'image/gif':
      return startsWith(buf, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || startsWith(buf, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    case 'image/webp':
      return startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8);
    case 'application/pdf':
      return startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d]);
    case 'application/zip':
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation':
      return startsWith(buf, [0x50, 0x4b, 0x03, 0x04]);
    case 'text/plain':
    case 'text/csv':
      // Text has no signature. Refuse anything with a NUL byte near the start (a binary file),
      // and anything that opens like markup, so it can never pass as a page.
      return (
        !buf.subarray(0, 8192).includes(0) &&
        !/^\s*<(!doctype|html|script|svg|\?xml)/i.test(buf.subarray(0, 256).toString('utf8'))
      );
  }
}
