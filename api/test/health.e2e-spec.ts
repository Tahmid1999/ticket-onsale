import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { bootApi } from './helpers';

describe('health', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await bootApi();
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports postgres and redis as ok', async () => {
    await request(app.getHttpServer() as Server)
      .get('/health')
      .expect(200)
      .expect({ postgres: 'ok', redis: 'ok' });
  });
});
