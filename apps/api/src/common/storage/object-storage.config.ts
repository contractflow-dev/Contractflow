import type { ConfigService } from '@nestjs/config';

export interface IObjectStorageConfig {
  region: string;
  bucket: string;
  /** S3-compatible endpoint for local development; unset for AWS. */
  endpoint?: string;
  /**
   * Endpoint written into presigned URLs when browsers reach storage at a
   * different address than the API does (for example `object-storage:7070`
   * inside Docker versus `localhost:9000` on the host). Unset for AWS.
   */
  publicEndpoint?: string;
  forcePathStyle: boolean;
}

export function readObjectStorageConfig(
  config: ConfigService,
): IObjectStorageConfig {
  const endpoint = config.get<string>('S3_ENDPOINT')?.trim() || undefined;
  const publicEndpoint =
    config.get<string>('S3_PUBLIC_ENDPOINT')?.trim() || undefined;
  return {
    region: config.getOrThrow<string>('AWS_REGION'),
    bucket: config.getOrThrow<string>('S3_BUCKET_NAME'),
    endpoint,
    publicEndpoint,
    // Custom endpoints (local S3-compatible stores) need path-style addressing.
    forcePathStyle: readBoolean(
      config.get<boolean | string>('S3_FORCE_PATH_STYLE'),
      endpoint !== undefined,
    ),
  };
}

/**
 * The SDK honours only a real boolean; a string such as "true" would silently
 * fall back to virtual-hosted URLs (`bucket.host`) that local stores reject.
 */
function readBoolean(
  value: boolean | string | undefined,
  fallback: boolean,
): boolean {
  if (typeof value === 'boolean') return value;
  const normalized = value?.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return fallback;
}
