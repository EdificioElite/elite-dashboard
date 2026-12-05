import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import jwt from 'jsonwebtoken';
import { signToken } from '../lib/jwt';
import { config } from '../config';

vi.mock('../middleware/rateLimit', () => ({
  rateLimit: () => (_req: unknown, _res: unknown, next: () => void) => next(),
  rateLimitOnlyOnFailure: () => (_req: unknown, _res: unknown, next: () => void) => next(),
  rateLimitOnError: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import docsRoutes from '../routes/docs';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', docsRoutes);
  return app;
}

function userToken(role: 'usuario' | 'directiva' | 'admin') {
  return signToken({ userId: 1, vecinoPiso: '1A', email: 'test@test.com', role });
}

function decode(token: string) {
  return jwt.verify(token, config.docsJwtSecret) as jwt.JwtPayload & {
    role: string;
    scope: string;
  };
}

describe('POST /api/docs/token', () => {
  it('rejects a request without a token', async () => {
    const response = await request(createApp()).post('/api/docs/token');
    expect(response.status).toBe(401);
  });

  it('rejects a vecino', async () => {
    const response = await request(createApp())
      .post('/api/docs/token')
      .set('Authorization', `Bearer ${userToken('usuario')}`);
    expect(response.status).toBe(403);
  });

  it('issues a docs token to directiva', async () => {
    const response = await request(createApp())
      .post('/api/docs/token')
      .set('Authorization', `Bearer ${userToken('directiva')}`);

    expect(response.status).toBe(200);
    expect(response.body.expiresIn).toBe(60);

    const payload = decode(response.body.token);
    expect(payload.aud).toBe('docs');
    expect(payload.iss).toBe('elite-dashboard');
    expect(payload.scope).toBe('docs');
    expect(payload.role).toBe('directiva');
    expect(payload.sub).toBe('1');
    expect((payload.exp as number) - (payload.iat as number)).toBe(60);
  });

  it('issues a docs token to admin', async () => {
    const response = await request(createApp())
      .post('/api/docs/token')
      .set('Authorization', `Bearer ${userToken('admin')}`);
    expect(response.status).toBe(200);
    expect(decode(response.body.token).role).toBe('admin');
  });

  it('generates a different jti for each request', async () => {
    const app = createApp();
    const first = await request(app)
      .post('/api/docs/token')
      .set('Authorization', `Bearer ${userToken('directiva')}`);
    const second = await request(app)
      .post('/api/docs/token')
      .set('Authorization', `Bearer ${userToken('directiva')}`);

    const firstJti = decode(first.body.token).jti;
    const secondJti = decode(second.body.token).jti;
    expect(firstJti).toBeTruthy();
    expect(firstJti).not.toBe(secondJti);
  });
});
