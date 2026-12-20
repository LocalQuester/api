import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import { authRoutes } from './auth/routes.js';
import { nicknameRoutes } from './nickname/routes.js';
import { memberRoutes } from './members/routes.js';
import { receiptRoutes } from './receipts/routes.js';
import { passportRoutes } from './passport/routes.js';
import { residentCardRoutes } from './resident-cards/routes.js';
import { guestbookRoutes } from './guestbook/routes.js';

import { courseRoutes } from './courses/routes.js';

export function buildApp() {
  const app = Fastify({
    logger: {
      serializers: {
        req: (request) => ({ method: request.method }),
      },
    },
  });

  app.register(cookie);
  app.register(authRoutes);
  app.register(nicknameRoutes);
  app.register(memberRoutes);
  app.register(courseRoutes);
  app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
  app.register(receiptRoutes);
  app.register(residentCardRoutes);
  app.register(passportRoutes);
  app.register(guestbookRoutes);

  app.get('/health', async () => ({ status: 'ok' }));

  return app;
}
