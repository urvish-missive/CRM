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
import teamRoutes from './modules/team/team.routes.js';
import workspaceRoutes from './modules/workspace/workspace.routes.js';
import companyRoutes from './modules/companies/companies.routes.js';
import contactRoutes from './modules/contacts/contacts.routes.js';
import dealRoutes from './modules/deals/deals.routes.js';
import activityRoutes from './modules/activities/activities.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
import senderRoutes from './modules/email/senders.routes.js';
import templateRoutes from './modules/email/templates.routes.js';
import campaignRoutes from './modules/email/campaigns.routes.js';
import attachmentRoutes from './modules/email/attachments.routes.js';
import inboundRoutes from './modules/inbound/inbound.routes.js';
import trackingRoutes from './modules/email/tracking.routes.js';
import leadRoutes from './modules/leads/leads.routes.js';
import notificationRoutes from './modules/notifications/notifications.routes.js';
import automationRoutes from './modules/automations/automations.routes.js';
import aiRoutes from './modules/ai/ai.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  // blob: for the previews of uploaded campaign images
  app.use(helmet({ contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'blob:'] } } }));
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/health' } }));

  app.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', time: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'unreachable' });
    }
  });

  // Links inside sent emails (open pixel, click redirect, unsubscribe). Public, no login.
  app.use('/t', rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false }), trackingRoutes);

  const api = Router();
  api.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  api.use(express.json({ limit: '1mb' }));
  api.use(
    rateLimit({
      windowMs: 60 * 1000,
      limit: 600,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
    }),
  );

  api.use('/auth', authRoutes);
  // Website forms post leads here with the workspace's form key instead of a login.
  api.use('/inbound', inboundRoutes);
  api.use(requireAuth);
  api.use('/dashboard', dashboardRoutes);
  api.use('/team', teamRoutes);
  api.use('/workspace', workspaceRoutes);
  api.use('/companies', companyRoutes);
  api.use('/contacts', contactRoutes);
  api.use('/deals', dealRoutes);
  api.use('/activities', activityRoutes);
  api.use('/email/senders', senderRoutes);
  api.use('/email/templates', templateRoutes);
  api.use('/email/campaigns', campaignRoutes);
  api.use('/email/attachments', attachmentRoutes);
  api.use('/leads', leadRoutes);
  api.use('/automations', automationRoutes);
  api.use('/notifications', notificationRoutes);
  api.use('/ai', aiRoutes);
  api.use(notFoundHandler);

  app.use('/api', api);

  // In production (e.g. Hostinger single-app Node.js hosting), serve the built Vite frontend.
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(currentDir, '../..', 'client/dist');
  const clientIndex = path.join(clientDist, 'index.html');
  if (isProd && fs.existsSync(clientIndex)) {
    app.use(express.static(clientDist));
    app.use((req, res, next) => {
      if ((req.method === 'GET' || req.method === 'HEAD') && !req.path.startsWith('/api')) {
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
