import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';

vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
vi.mock('../lib/googleDrive', () => ({
  getPDFStream: vi.fn(),
  uploadPDF: vi.fn(),
  deleteFile: vi.fn(),
  renameFile: vi.fn(),
}));

import { createApp } from '../app';

function appWithIpRoute() {
  const app = createApp();
  app.get('/__ip', (req, res) => res.json({ ip: req.ip }));
  return app;
}

describe('trust proxy', () => {
  it('returns the real client IP after two proxy hops', async () => {
    const res = await request(appWithIpRoute())
      .get('/__ip')
      .set('X-Forwarded-For', '203.0.113.7, 172.20.0.1');
    expect(res.body.ip).toBe('203.0.113.7');
  });

  it('ignores a spoofed leftmost X-Forwarded-For value', async () => {
    const res = await request(appWithIpRoute())
      .get('/__ip')
      .set('X-Forwarded-For', '1.2.3.4, 203.0.113.7, 172.20.0.1');
    expect(res.body.ip).toBe('203.0.113.7');
  });

  it('uses the socket address when there is no X-Forwarded-For', async () => {
    const res = await request(appWithIpRoute()).get('/__ip');
    expect(res.body.ip).toMatch(/^(::1|::ffff:127\.0\.0\.1|127\.0\.0\.1)$/);
  });
});
