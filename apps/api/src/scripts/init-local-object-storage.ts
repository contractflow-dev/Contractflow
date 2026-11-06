import 'dotenv/config';
import {
  CreateBucketCommand,
  PutBucketCorsCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { storageErrorCode } from '../common/storage/object-storage.errors';

/**
 * Prepares a LOCAL S3-compatible store (the `object-storage` Compose service)
 * for development: creates the bucket and allows browser uploads from the web
 * origins. It refuses to run without S3_ENDPOINT, so it can never change a
 * real AWS bucket; production bucket CORS is managed in AWS.
 *
 *   docker compose: runs as the one-shot `object-storage-init` service
 *   host:           pnpm --filter @contractflow/api storage:init:local
 */
export interface ILocalObjectStorageSettings {
  region: string;
  bucket: string;
  endpoint: string;
  corsOrigins: string[];
}

export function readLocalObjectStorageSettings(
  env: NodeJS.ProcessEnv,
): ILocalObjectStorageSettings {
  const endpoint = env.S3_ENDPOINT?.trim();
  if (!endpoint) {
    throw new Error(
      'S3_ENDPOINT is not set. This script only prepares a local S3-compatible store; configure AWS buckets in AWS.',
    );
  }
  const region = env.AWS_REGION?.trim();
  const bucket = env.S3_BUCKET_NAME?.trim();
  if (!region || !bucket) {
    throw new Error('AWS_REGION and S3_BUCKET_NAME are required.');
  }
  const corsOrigins = (
    env.S3_LOCAL_CORS_ORIGINS ??
    env.WEB_URL ??
    'http://localhost:3000'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => new URL(origin).origin);
  return { region, bucket, endpoint, corsOrigins };
}

export async function initLocalObjectStorage(
  settings: ILocalObjectStorageSettings,
  client: Pick<S3Client, 'send'>,
): Promise<void> {
  try {
    await client.send(new CreateBucketCommand({ Bucket: settings.bucket }));
    console.log(`Created bucket "${settings.bucket}".`);
  } catch (error) {
    const code = storageErrorCode(error);
    if (code !== 'BucketAlreadyOwnedByYou' && code !== 'BucketAlreadyExists') {
      throw error;
    }
    console.log(`Bucket "${settings.bucket}" already exists.`);
  }

  // Matches the headers the presigned PUT signs (see S3ObjectStorage).
  await client.send(
    new PutBucketCorsCommand({
      Bucket: settings.bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: settings.corsOrigins,
            AllowedMethods: ['PUT', 'GET'],
            AllowedHeaders: ['content-type', 'x-amz-checksum-sha256'],
            ExposeHeaders: ['ETag'],
            MaxAgeSeconds: 3000,
          },
        ],
      },
    }),
  );
  console.log(
    `Allowed browser uploads from ${settings.corsOrigins.join(', ')}.`,
  );
}

async function main(): Promise<void> {
  const settings = readLocalObjectStorageSettings(process.env);
  const client = new S3Client({
    region: settings.region,
    endpoint: settings.endpoint,
    forcePathStyle: true,
    maxAttempts: 5,
  });
  try {
    await initLocalObjectStorage(settings, client);
  } finally {
    client.destroy();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(
      `Local object storage setup failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  });
}
