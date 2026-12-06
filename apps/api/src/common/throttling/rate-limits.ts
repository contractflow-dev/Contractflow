import { applyDecorators, UseGuards } from '@nestjs/common';
import {
  SkipThrottle,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
} from '@nestjs/throttler';

const MINUTE = 60_000;

/**
 * Limits for the public endpoints that take a secret: sign-in, account
 * tokens and invitation links. Counts are kept in memory per API instance.
 *
 * - `ip`: requests per client address and route, against floods and
 *   guessing from one place.
 * - `login`: failed or not, sign-ins per email address, against password
 *   guessing spread over many addresses. Only the login route uses it.
 */
export const RATE_LIMITS: ThrottlerModuleOptions = {
  errorMessage: 'Too many attempts. Wait a few minutes and try again.',
  throttlers: [
    { name: 'ip', ttl: MINUTE, limit: 20 },
    {
      name: 'login',
      ttl: 15 * MINUTE,
      limit: 10,
      blockDuration: 15 * MINUTE,
      getTracker: (request: Record<string, unknown>) => {
        const body = request.body as { email?: unknown } | undefined;
        return typeof body?.email === 'string'
          ? `login:${body.email.trim().toLowerCase()}`
          : `login-ip:${String(request.ip)}`;
      },
    },
  ],
};

/**
 * Rate-limits a route, or every route of a controller, by client address.
 * Apply it once per route: a second guard would count each request twice.
 */
export const RateLimited = () =>
  applyDecorators(UseGuards(ThrottlerGuard), SkipThrottle({ login: true }));

/**
 * On a route already under `RateLimited`, also limits sign-ins per email
 * address. The route's setting overrides the controller's.
 */
export const LimitPerEmail = () => SkipThrottle({ login: false });
