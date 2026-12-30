import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { clientIp } from '../src/middleware/client-ip';

const app = express();
app.use(clientIp('a-long-shared-secret'));
app.get('/', (req, res) => void res.json({ ip: req.ip }));

const ask = (secret: string) =>
  request(app).get('/').set('x-proxy-secret', secret).set('x-client-ip', '203.0.113.9');

describe('client address behind the proxy', () => {
  it('is taken only with the right secret', async () => {
    expect((await ask('a-long-shared-secret')).body.ip).toBe('203.0.113.9');
    expect((await ask('guess')).body.ip).not.toBe('203.0.113.9');
  });
});
