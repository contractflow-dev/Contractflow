import { UnauthorizedException, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthController } from '../../modules/identity/controllers/auth.controller';
import { CompanyInvitationController } from '../../modules/identity/controllers/company-invitation.controller';
import { AuthService } from '../../modules/identity/services/auth/auth.service';
import { PasswordResetService } from '../../modules/identity/services/auth/password-reset.service';
import { CompanyAdminService } from '../../modules/identity/services/company/company-admin.service';
import { RATE_LIMITS } from './rate-limits';

describe('rate limits on public routes', () => {
  let app: INestApplication;
  const login = vi.fn();
  const preview = vi.fn();

  beforeEach(async () => {
    login
      .mockReset()
      .mockRejectedValue(
        new UnauthorizedException('Invalid email or password.'),
      );
    preview.mockReset().mockResolvedValue({ status: 'pending' });
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(RATE_LIMITS)],
      controllers: [AuthController, CompanyInvitationController],
      providers: [
        { provide: AuthService, useValue: { login } },
        { provide: PasswordResetService, useValue: {} },
        { provide: ConfigService, useValue: { get: () => undefined } },
        {
          provide: CompanyAdminService,
          useValue: { getInvitationByToken: preview },
        },
      ],
    }).compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>();
    nest.set('trust proxy', 1);
    app = await nest.init();
  });

  afterEach(() => app.close());

  const signIn = (email: string, ip: string) =>
    request(app.getHttpServer())
      .post('/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password: 'wrong-password' });

  it('blocks an email after 10 sign-ins, from any address', async () => {
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await signIn('Ada@Example.com', `203.0.113.${attempt}`).expect(401);
    }
    const blocked = await signIn('ada@example.com', '198.51.100.7').expect(429);
    expect(blocked.body.message).toBe(
      'Too many attempts. Wait a few minutes and try again.',
    );
    expect(login).toHaveBeenCalledTimes(10);

    await signIn('grace@example.com', '198.51.100.7').expect(401);
  });

  it('blocks an address after 20 sign-ins, whatever the emails', async () => {
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      await signIn(`user${attempt}@example.com`, '203.0.113.9').expect(401);
    }
    await signIn('user21@example.com', '203.0.113.9').expect(429);
    await signIn('user21@example.com', '203.0.113.10').expect(401);
  });

  it('limits invitation previews per address', async () => {
    const open = (ip: string) =>
      request(app.getHttpServer())
        .post('/invitations/preview')
        .set('X-Forwarded-For', ip)
        .send({ token: 'guess' });
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      await open('203.0.113.20').expect(201);
    }
    await open('203.0.113.20').expect(429);
    await open('203.0.113.21').expect(201);
    expect(preview).toHaveBeenCalledTimes(21);
  });
});
