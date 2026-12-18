import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { ServerConfigInfo } from '@workbench/shared';
import type { AppConfig } from '../config/env.js';
import type { AnalysisService } from '../services/analysisService.js';
import type { AnalysisRepository } from '../services/analysisRepository.js';
import { NotFoundError, ValidationError } from '../utils/errors.js';
import { SUPPORTED_EXTENSIONS } from '../pipeline/fileValidation.js';

const UuidSchema = z.string().uuid();
const LabelSchema = z.string().regex(/^D\d{1,3}$/);

export function analysesRouter(deps: { config: AppConfig; service: AnalysisService; repo: AnalysisRepository; model: string }): Router {
  const { config, service, repo } = deps;
  const router = Router();

  // Files are held in memory only (never written to disk) and capped in size and number.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxFileSizeBytes, files: config.maxFiles, fields: 5, fieldSize: config.maxPromptChars * 4 },
  });

  const PromptSchema = z
    .string({ required_error: 'An analysis instruction is required.' })
    .trim()
    .min(5, 'The analysis instruction is too short.')
    .max(config.maxPromptChars, `The analysis instruction must be at most ${config.maxPromptChars} characters.`);

  router.get('/config', (_req, res) => {
    const info: ServerConfigInfo = {
      provider: config.provider,
      model: deps.model,
      maxFiles: config.maxFiles,
      maxFileSizeMb: config.maxFileSizeMb,
      maxPromptChars: config.maxPromptChars,
      acceptedExtensions: SUPPORTED_EXTENSIONS,
      ocrEnabled: config.ocrEnabled,
    };
    res.json(info);
  });

  router.post('/analyses', upload.array('files', config.maxFiles), async (req: Request, res: Response, next: NextFunction) => {
    try {
      const prompt = PromptSchema.safeParse(req.body?.prompt);
      if (!prompt.success) throw new ValidationError(prompt.error.issues[0]?.message ?? 'Invalid instruction.');
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) throw new ValidationError('Upload at least one document.');

      const result = await service.analyse(
        prompt.data,
        files.map((f) => ({
          // multer decodes names as latin1; restore UTF-8
          originalName: Buffer.from(f.originalname, 'latin1').toString('utf8'),
          declaredMimeType: f.mimetype,
          buffer: f.buffer,
        })),
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/analyses', (_req, res) => {
    res.json(repo.list());
  });

  router.get('/analyses/:id', (req, res, next) => {
    try {
      const id = UuidSchema.safeParse(req.params.id);
      if (!id.success) throw new NotFoundError('Analysis not found.');
      const result = repo.get(id.data);
      if (!result) throw new NotFoundError('Analysis not found.');
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/analyses/:id/documents/:label/text', (req, res, next) => {
    try {
      const id = UuidSchema.safeParse(req.params.id);
      const label = LabelSchema.safeParse(req.params.label);
      if (!id.success || !label.success) throw new NotFoundError('Document not found.');
      const doc = repo.getDocumentText(id.data, label.data);
      if (!doc) throw new NotFoundError('Document not found.');
      res.json({ label: label.data, ...doc });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/analyses/:id', (req, res, next) => {
    try {
      const id = UuidSchema.safeParse(req.params.id);
      if (!id.success || !repo.delete(id.data)) throw new NotFoundError('Analysis not found.');
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
