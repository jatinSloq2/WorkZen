import type { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env';
import { AppError } from './errors';

/**
 * Private object storage. Files are never public: the bucket stays private and a file is reached
 * only through a short-lived signed link that the API hands out after its own permission check.
 */
export interface ObjectStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /**
   * Phase 12B-3: stores a stream without holding it in memory. The S3 API needs the length up
   * front, so the caller says how many bytes the stream will deliver (the data export writes its ZIP
   * to a temporary file first and passes the file's size).
   */
  putStream(key: string, body: Readable, contentType: string, contentLength: number): Promise<void>;
  signedGetUrl(
    key: string,
    options: { filename: string; contentType: string; inline: boolean; expiresInSeconds: number },
  ): Promise<{ url: string; expiresAt: Date }>;
  remove(key: string): Promise<void>;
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
  };
}

let storage: ObjectStorage | undefined;
/** The configured storage, or a 503 AppError when no bucket is set. Created on first use. */
export function getStorage(): ObjectStorage {
  storage ??= createS3();
  return storage;
}
