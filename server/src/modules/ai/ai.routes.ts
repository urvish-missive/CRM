import { Router } from 'express';
import { LinkedInKind, StepChannel } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { assertLinks } from '../../lib/access.js';
import { optionalText, parse } from '../../lib/validate.js';
import { currentUser } from '../../middleware/auth.js';
import { writeMessage, aiCredentialsPresent } from '../../services/ai-writer.js';

const router = Router();

/** Whether AI credentials are set up (an API key or an `ant auth login` profile). */
router.get('/status', (_req, res) => {
  res.json({ keyConfigured: aiCredentialsPresent(), model: env.AI_MODEL });
});

/** Write one personalised email or LinkedIn message for a contact. */
router.post('/write', async (req, res) => {
  const me = currentUser(req);
  const body = parse(
    z.object({
      contactId: z.string().max(50),
      channel: z.nativeEnum(StepChannel),
      linkedinKind: z.nativeEnum(LinkedInKind).nullish(),
      goal: optionalText(300),
      tone: optionalText(60),
      instructions: optionalText(3000),
      dealId: z.string().max(50).nullish(),
    }),
    req.body,
  );
  await assertLinks(me, { contactId: body.contactId, dealId: body.dealId });
  res.json(await writeMessage({ ...body, workspaceId: me.workspaceId, senderName: me.name }));
});

export default router;
