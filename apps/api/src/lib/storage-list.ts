import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { env } from '../config/env';
import { AppError } from './errors';

/**
 * Lists stored objects, one page at a time. Used only by the storage sweep (jobs/storage-sweep.ts),
 * which is why it is its own file: the rest of the app never needs to list the bucket, and the
 * main storage helper stays as small as it is. It reads the same S3 settings.
 */
export type ListedObject = { key: string; lastModified: Date };
export type ObjectPage = { objects: ListedObject[]; next: string | undefined };
export type ObjectLister = (prefix: string, token: string | undefined) => Promise<ObjectPage>;

let client: S3Client | undefined;

export const listObjects: ObjectLister = async (prefix, token) => {
  if (!env.S3_BUCKET) {
    throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not set up yet');
  }
  client ??= new S3Client({
    region: env.S3_REGION,
    ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    ...(env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
      ? { credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY } }
      : {}),
  });
  const res = await client.send(
    new ListObjectsV2Command({ Bucket: env.S3_BUCKET, Prefix: prefix, ContinuationToken: token, MaxKeys: 1000 }),
  );
  return {
    objects: (res.Contents ?? []).flatMap((o) => (o.Key && o.LastModified ? [{ key: o.Key, lastModified: o.LastModified }] : [])),
    next: res.IsTruncated ? res.NextContinuationToken : undefined,
  };
};
