import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Readable } from 'node:stream';
import { env } from '../config/env';
import { AppError } from './errors';

/**
 * Private object storage. Files are never public: the bucket stays private and a file is reached
 * only through a short-lived signed link that the API hands out after its own permission check.
 */
export interface ObjectStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Uploads a large file without reading it into memory. */
  putStream(key: string, body: Readable, contentType: string, contentLength: number): Promise<void>;
  signedGetUrl(
    key: string,
    options: { filename: string; contentType: string; inline: boolean; expiresInSeconds: number },
  ): Promise<{ url: string; expiresAt: Date }>;
  remove(key: string): Promise<void>;
  /**
   * Phase 12B-2a. Reads a stored object into memory. `maxBytes` is a hard ceiling: an object
   * larger than that is refused before or while it is read, so a wrong key can never fill memory.
   */
  get(key: string, maxBytes: number): Promise<Buffer>;
}

/** A name that is safe in a Content-Disposition header, with the real name encoded alongside. */
export function contentDisposition(filename: string, inline: boolean) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\;]/g, '_');
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function createS3(): ObjectStorage {
  if (!env.S3_BUCKET) {
    throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not set up yet');
  }
  const bucket = env.S3_BUCKET;
  const client = new S3Client({
    region: env.S3_REGION,
    ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    ...(env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
      ? { credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY } }
      : {}),
  });
  return {
    async put(key, body, contentType) {
      await client.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },
    async putStream(key, body, contentType, contentLength) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          ContentLength: contentLength,
        }),
      );
    },
    async signedGetUrl(key, { filename, contentType, inline, expiresInSeconds }) {
      const url = await getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          // Forces the stored type back, so the browser never guesses a more dangerous one.
          ResponseContentType: contentType,
          ResponseContentDisposition: contentDisposition(filename, inline),
        }),
        { expiresIn: expiresInSeconds },
      );
      return { url, expiresAt: new Date(Date.now() + expiresInSeconds * 1000) };
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async get(key, maxBytes) {
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if ((res.ContentLength ?? 0) > maxBytes) {
        throw new AppError(413, 'FILE_TOO_LARGE', 'The stored file is larger than expected');
      }
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of res.Body as AsyncIterable<Uint8Array>) {
        total += chunk.length;
        if (total > maxBytes) {
          throw new AppError(413, 'FILE_TOO_LARGE', 'The stored file is larger than expected');
        }
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks, total);
    },
  };
}

let storage: ObjectStorage | undefined;
/** The configured storage, or a 503 AppError when no bucket is set. Created on first use. */
export function getStorage(): ObjectStorage {
  storage ??= createS3();
  return storage;
}
