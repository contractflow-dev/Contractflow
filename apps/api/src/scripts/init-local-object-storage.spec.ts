import { CreateBucketCommand, PutBucketCorsCommand } from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import {
  initLocalObjectStorage,
  readLocalObjectStorageSettings,
} from './init-local-object-storage';

describe('local object storage setup', () => {
  const env = {
    AWS_REGION: 'eu-north-1',
    S3_BUCKET_NAME: 'contractflow-local',
    S3_ENDPOINT: 'http://object-storage:7070',
    S3_LOCAL_CORS_ORIGINS: 'http://localhost:3100/, http://localhost:3000',
  };

  it('never runs against AWS: an explicit local endpoint is required', () => {
    expect(() =>
      readLocalObjectStorageSettings({ ...env, S3_ENDPOINT: '' }),
    ).toThrow('S3_ENDPOINT is not set');
  });

  it('normalizes the allowed browser origins', () => {
    expect(readLocalObjectStorageSettings(env).corsOrigins).toEqual([
      'http://localhost:3100',
      'http://localhost:3000',
    ]);
  });

  it('creates the bucket and allows the signed upload headers', async () => {
    const send = vi.fn().mockResolvedValue({});

    await initLocalObjectStorage(readLocalObjectStorageSettings(env), { send });

    expect(send.mock.calls[0][0]).toBeInstanceOf(CreateBucketCommand);
    const cors = send.mock.calls[1][0] as PutBucketCorsCommand;
    expect(cors).toBeInstanceOf(PutBucketCorsCommand);
    expect(cors.input.CORSConfiguration?.CORSRules?.[0]).toMatchObject({
      AllowedMethods: ['PUT', 'GET'],
      AllowedHeaders: ['content-type', 'x-amz-checksum-sha256'],
    });
  });

  it('is idempotent when the bucket already exists', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('exists'), { name: 'BucketAlreadyOwnedByYou' }),
      )
      .mockResolvedValue({});

    await initLocalObjectStorage(readLocalObjectStorageSettings(env), { send });

    expect(send).toHaveBeenCalledTimes(2);
  });

  it('fails on other storage errors', async () => {
    const send = vi
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('denied'), { name: 'AccessDenied' }),
      );

    await expect(
      initLocalObjectStorage(readLocalObjectStorageSettings(env), { send }),
    ).rejects.toThrow('denied');
  });
});
