import type { ObjectStorage } from '../src/lib/storage';

/** Objects "stored" during a test, by key. Replaces S3 (see setup.ts). */
export const objects = new Map<string, { body: Buffer; contentType: string }>();
/** Keys removed during a test. */
export const removed: string[] = [];

const storage: ObjectStorage = {
  async put(key, body, contentType) {
    objects.set(key, { body, contentType });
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
  async get(key, maxBytes) {
    const found = objects.get(key);
    if (!found) throw new Error(`No such object: ${key}`);
    if (found.body.length > maxBytes) throw new Error('Object is larger than the limit');
    return found.body;
  },
};

export const getStorage = () => storage;
