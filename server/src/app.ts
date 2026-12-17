import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { rateLimit } from 'express-rate-limit';
import { env, isProd } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import authRoutes from './modules/auth/auth.routes.js';
import contactRoutes from './modules/contacts/contacts.routes.js';
import tagRoutes from './modules/tags/tags.routes.js';
import listRoutes from './modules/lists/lists.routes.js';
import templateRoutes from './modules/templates/templates.routes.js';
import campaignRoutes from './modules/campaigns/campaigns.routes.js';
import automationRoutes from './modules/automations/automations.routes.js';
import messageRoutes from './modules/messages/messages.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
import senderRoutes from './modules/senders/senders.routes.js';
import aiRoutes from './modules/ai/ai.routes.js';
import { attachmentRoutes, mediaRoutes } from './modules/attachments/attachments.routes.js';
import trackingRoutes from './modules/tracking/tracking.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      // The open pixel and unsubscribe pages are loaded from mail clients on other origins.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          'img-src': ["'self'", 'data:', 'blob:', 'https:', 'http:'],
          'style-src': ["'self'", "'unsafe-inline'", 'https:'],
        },
      },
    }),
  );
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/health' || req.url?.startsWith('/t/o/') === true },
    }),
  );

  // Public tracking endpoints (opened from inside emails)
  app.use('/t', express.urlencoded({ extended: false }), trackingRoutes);
  // Public signed links to uploaded files (images in emails, download links)
  app.use('/media', mediaRoutes);

  app.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', time: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'unreachable' });
    }
  });

  const api = Router();
  api.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  api.use(express.json({ limit: '5mb' }));
  api.use(
    rateLimit({
      windowMs: 60 * 1000,
      limit: 600,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
    }),
  );

  api.use('/auth', authRoutes);
  api.use(requireAuth);
  api.use('/dashboard', dashboardRoutes);
  api.use('/contacts', contactRoutes);
  api.use('/tags', tagRoutes);
  api.use('/lists', listRoutes);
  api.use('/templates', templateRoutes);
  api.use('/campaigns', campaignRoutes);
  api.use('/automations', automationRoutes);
  api.use('/messages', messageRoutes);
  api.use('/senders', senderRoutes);
  api.use('/ai', aiRoutes);
  api.use('/attachments', attachmentRoutes);
  api.use(notFoundHandler);

  app.use('/api', api);

  // In production (e.g. Hostinger single-app Node.js hosting), serve the built Vite frontend.
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(currentDir, '../../..', 'client/dist');
  const clientIndex = path.join(clientDist, 'index.html');
  if (isProd && fs.existsSync(clientIndex)) {
    app.use(express.static(clientDist));
    app.use((req, res, next) => {
      if (
        (req.method === 'GET' || req.method === 'HEAD') &&
        !req.path.startsWith('/api') &&
        !req.path.startsWith('/t') &&
        !req.path.startsWith('/media')
      ) {
        res.sendFile(clientIndex);
        return;
      }
      next();
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
