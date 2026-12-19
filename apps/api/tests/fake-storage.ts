import type { ObjectStorage } from '../src/lib/storage';

/** Objects "stored" during a test, by key. Replaces S3 (see setup.ts). */
export const objects = new Map<string, { body: Buffer; contentType: string }>();
/** Keys removed during a test. */
export const removed: string[] = [];

const storage: ObjectStorage = {
  async put(key, body, contentType) {
    objects.set(key, { body, contentType });
  },
  async putStream(key, body, contentType, contentLength) {
    if (failures.put) throw new Error(failures.put);
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const joined = Buffer.concat(chunks);
    if (joined.length !== contentLength) {
      throw new Error(`Stream held ${joined.length} bytes, but ${contentLength} were announced`);
    }
    objects.set(key, { body: joined, contentType });
  },
  async signedGetUrl(key, { filename, inline, expiresInSeconds }) {
    if (!objects.has(key)) throw new Error(`No such object: ${key}`);
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);
    const url = `https://files.test/${key}?name=${encodeURIComponent(filename)}&inline=${inline}&expires=${expiresAt.getTime()}&sig=test`;
    return { url, expiresAt };
  },
  async remove(key) {
    removed.push(key);
    objects.delete(key);
  },
};

/** Set to a message to make every upload fail, for the failure tests. Reset it after the test. */
export const failures: { put: string | null } = { put: null };

export const getStorage = () => storage;
