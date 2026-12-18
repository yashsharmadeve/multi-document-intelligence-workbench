import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import type { ApiError } from '@workbench/shared';
import type { AppConfig } from './config/env.js';
import type { Db } from './db/database.js';
import type { LlmProvider } from './llm/types.js';
import { createExtractorRegistry } from './pipeline/extractors/index.js';
import { AnalysisRepository } from './services/analysisRepository.js';
import { AnalysisService } from './services/analysisService.js';
import { analysesRouter } from './routes/analyses.js';
import { AppError } from './utils/errors.js';

export interface AppDeps {
  config: AppConfig;
  db: Db;
  llm: LlmProvider;
}

/** Build the Express app. Dependencies are injected so tests can use an in-memory DB and the mock LLM. */
export function createApp({ config, db, llm }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
      methods: ['GET', 'POST', 'DELETE'],
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  // Analyses are expensive (LLM calls) — rate limit them separately.
  const analyseLimiter = rateLimit({ windowMs: 60_000, limit: config.nodeEnv === 'test' ? 1000 : 10, standardHeaders: 'draft-7', legacyHeaders: false });
  app.use('/api/analyses', (req, res, next) => (req.method === 'POST' ? analyseLimiter(req, res, next) : next()));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false }));

  const repo = new AnalysisRepository(db);
  const service = new AnalysisService(llm, repo, {
    extractors: createExtractorRegistry({ ocrEnabled: config.ocrEnabled }),
    chunkSizeChars: config.chunkSizeChars,
    maxFileSizeBytes: config.maxFileSizeBytes,
    maxCharsPerDocument: config.maxCharsPerDocument,
  });

  app.get('/api/health', (_req, res) => res.json({ status: 'ok', provider: llm.name, model: llm.model }));
  app.use('/api', analysesRouter({ config, service, repo, model: llm.model }));

  app.use('/api', (_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Endpoint not found.')));

  // Central error handler: known errors map to clean JSON; unknown errors are logged, not leaked.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    let status = 500;
    let body: ApiError = { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' } };

    if (err instanceof AppError) {
      status = err.status;
      body = { error: { code: err.code, message: err.message, ...(err.details !== undefined ? { details: err.details } : {}) } };
    } else if (err instanceof multer.MulterError) {
      status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      const messages: Partial<Record<multer.ErrorCode, string>> = {
        LIMIT_FILE_SIZE: `A file exceeds the ${config.maxFileSizeMb} MB limit.`,
        LIMIT_FILE_COUNT: `Too many files — the maximum is ${config.maxFiles}.`,
        LIMIT_UNEXPECTED_FILE: 'Unexpected upload field. Use "files".',
      };
      body = { error: { code: 'UPLOAD_ERROR', message: messages[err.code] ?? err.message } };
    } else if ((err as { type?: string })?.type === 'entity.too.large') {
      status = 413;
      body = { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large.' } };
    } else {
      console.error('[http] unhandled error', err);
    }
    res.status(status).json(body);
  });

  return app;
}
