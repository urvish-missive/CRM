import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { parse } from '../../lib/validate.js';
import { userId } from '../../middleware/auth.js';
import { generateEmail, generateInput } from '../../services/ai-writer.js';
import { env } from '../../config/env.js';

const router = Router();

// Generation is slow and costs money: cap it per user.
const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 60,
  keyGenerator: (req) => userId(req),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { message: 'AI generation limit reached. Try again later.', code: 'AI_RATE_LIMITED' } },
});

router.get('/status', (_req, res) => {
  res.json({ model: env.AI_MODEL, apiKeyConfigured: Boolean(env.ANTHROPIC_API_KEY) });
});

router.post('/generate', aiLimiter, async (req, res) => {
  const input = parse(generateInput, req.body);
  res.json(await generateEmail(input));
});

export default router;
