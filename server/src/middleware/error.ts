import type { ErrorRequestHandler, RequestHandler } from 'express';
import { Prisma } from '@prisma/client';
import multer from 'multer';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.path} not found` } });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({ error: { code: 'CONFLICT', message: 'A record with these details already exists' } });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Record not found' } });
      return;
    }
  }

  // Table or column missing: the database was never set up, or is older than this version of the app.
  if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2021' || err.code === 'P2022')) {
    logger.error({ err, path: req.path }, 'Database tables are missing or out of date');
    res.status(503).json({ error: { code: 'DATABASE_NOT_READY', message: 'The database is not set up yet. Try again in a minute.' } });
    return;
  }

  // No connection to the database: it is down, or the host's allowance of connections is used up.
  if (err instanceof Prisma.PrismaClientInitializationError || (err instanceof Prisma.PrismaClientKnownRequestError && ['P1001', 'P1002', 'P1017', 'P2024'].includes(err.code))) {
    const usedUp = /max_connections_per_hour|max_user_connections|Too many connections/i.test(err.message);
    logger.error({ err, path: req.path }, usedUp ? 'The database host allows no more connections for now' : 'Cannot reach the database');
    res.status(503).json({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: usedUp ? 'The database has reached its connection limit. It works again by itself within the hour.' : 'Cannot reach the database right now. Try again in a minute.',
      },
    });
    return;
  }

  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: { code: 'UPLOAD_ERROR', message: err.message } });
    return;
  }

  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'BAD_JSON', message: 'Malformed JSON body' } });
    return;
  }

  logger.error({ err, path: req.path, method: req.method }, 'Unhandled error');
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
};
