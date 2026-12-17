import { describe, expect, it } from 'vitest';
import { attachmentContentUrl, uploadName } from './api';

const file = (name: string, type: string) => new File(['x'], name, { type });

describe('uploadName', () => {
  it('adds the extension a pasted image lacks', () => {
    expect(uploadName(file('image', 'image/png'))).toBe('image.png');
    expect(uploadName(file('', 'image/jpeg'))).toBe('file.jpg');
  });
  it('keeps a name whose extension fits the type', () => {
    expect(uploadName(file('photo.jpeg', 'image/jpeg'))).toBe('photo.jpeg');
    expect(uploadName(file('Report.PDF', 'application/pdf'))).toBe('Report.PDF');
  });
  it('fixes a name whose extension does not fit, so the server does not refuse it', () => {
    expect(uploadName(file('photo.txt', 'image/png'))).toBe('photo.txt.png');
  });
  it('leaves an unknown type alone for the server to refuse', () => {
    expect(uploadName(file('a.exe', 'application/x-msdownload'))).toBe('a.exe');
  });
});

describe('attachmentContentUrl', () => {
  it('points at the permission-checked route', () => {
    expect(attachmentContentUrl('o1', 'i1', 'a1')).toBe('/api/v1/organizations/o1/issues/i1/attachments/a1/content');
  });
});
