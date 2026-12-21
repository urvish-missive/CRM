import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import * as z from 'zod/v4';
import type { LinkedInKind, StepChannel } from '@prisma/client';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';

/**
 * Personalised sales messages written by Claude from what the CRM knows about a contact.
 * Credentials: ANTHROPIC_API_KEY in server/.env, or an `ant auth login` profile on this machine
 * (the SDK's zero-argument client finds either).
 */
let client: Anthropic | null = null;

/** True when some credential is set up: an API key, an auth token, or an `ant auth login` profile. */
export const aiCredentialsPresent = () =>
  Boolean(env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN?.trim() || existsSync(join(homedir(), '.config', 'anthropic')));

export const aiNotConfigured = () =>
  new AppError(
    503,
    'AI writing is not set up yet. Add ANTHROPIC_API_KEY to server/.env (or run `ant auth login` on the server machine) and restart the API.',
    'AI_NOT_CONFIGURED',
  );

const getClient = () => (client ??= new Anthropic(env.ANTHROPIC_API_KEY ? { apiKey: env.ANTHROPIC_API_KEY } : {}));

export const CONNECT_NOTE_LIMIT = 300;

export interface WriteRequest {
  workspaceId: string;
  contactId: string;
  channel: StepChannel;
  linkedinKind?: LinkedInKind | null;
  /** What the message is for: "first touch", "follow up after demo", or a full brief. */
  goal?: string | null;
  tone?: string | null;
  /** Extra instructions from the rep, e.g. "mention our new Leeds office". */
  instructions?: string | null;
  /** A template or step text to personalise rather than write from scratch. */
  baseText?: string | null;
  baseSubject?: string | null;
  /** Campaign context: what we sell, the offer, the call to action. */
  brief?: string | null;
  /** The rep the message is from. */
  senderName?: string | null;
  dealId?: string | null;
}

export interface WrittenMessage {
  subject: string;
  body: string;
}

const Draft = z.object({
  subject: z.string().describe('Email subject line. Empty string for LinkedIn messages.'),
  body: z.string().describe('The message text, plain text with line breaks, ready to send.'),
});

const SYSTEM = `You write short, personal B2B sales messages for a sales rep: cold and warm emails, LinkedIn connection notes and LinkedIn direct messages.

What good looks like:
- It reads like one person writing to another, not marketing. Plain text, no markdown, no emojis, no hashtags, no bullet lists unless the brief asks for them.
- Open with something specific to this person or their company (their role, company, industry, location, or something from the CRM history). If nothing specific is known, open with a relevant problem for someone in their role instead of inventing details.
- One clear point and one low-effort call to action (a question, or a short call). Never pushy.
- Use only facts given in the brief and the contact data. Never invent numbers, customer names, mutual connections, events, posts or things the person "said".
- Write in the language of the base text or instructions; English if none is given.
- Use the contact's real first name. Never leave placeholders like [Name] or {{firstName}}.

Channel rules:
- EMAIL: a subject under 50 characters, specific, lowercase-friendly, no clickbait or ALL CAPS. Body 50-130 words, signed off with the sender's first name.
- LINKEDIN CONNECT: a connection note of at most 280 characters including spaces. No subject. No sign-off needed. Say why connecting makes sense.
- LINKEDIN MESSAGE: 30-90 words, conversational, no subject, ends with a simple question.

If base text is given, keep its offer, intent and call to action, and rewrite it so it fits this specific person. Keep any links from the base text exactly as written.`;

async function contactContext(workspaceId: string, contactId: string, dealId?: string | null) {
  const contact = await prisma.contact.findFirst({
    where: { id: contactId, workspaceId },
    include: {
      company: true,
      deals: {
        where: dealId ? { id: dealId } : { stage: { kind: 'OPEN' } },
        include: { stage: { select: { name: true } } },
        take: 3,
        orderBy: { updatedAt: 'desc' },
      },
      activities: { orderBy: { createdAt: 'desc' }, take: 8, select: { type: true, subject: true, body: true, createdAt: true } },
    },
  });
  if (!contact) throw new AppError(404, 'Contact not found', 'NOT_FOUND');
  const c = contact.company;
  const lines = [
    `Name: ${[contact.firstName, contact.lastName].filter(Boolean).join(' ')}`,
    contact.jobTitle && `Job title: ${contact.jobTitle}`,
    c && `Company: ${c.name}${c.industry ? ` (${c.industry})` : ''}${c.size ? `, ${c.size} employees` : ''}`,
    c && (c.city || c.country) && `Location: ${[c.city, c.country].filter(Boolean).join(', ')}`,
    c?.domain && `Company website: ${c.domain}`,
    `CRM stage: ${contact.lifecycle.toLowerCase().replace(/_/g, ' ')}`,
    contact.source && `Lead source: ${contact.source}`,
    contact.notes && `Notes about them:\n${contact.notes.slice(0, 1500)}`,
    c?.notes && `Notes about the company:\n${c.notes.slice(0, 1000)}`,
    contact.deals.length &&
      `Deals: ${contact.deals.map((d) => `"${d.title}" (${d.stage.name}${d.notes ? `; ${d.notes.slice(0, 200)}` : ''})`).join('; ')}`,
    contact.activities.length &&
      `Recent history, newest first:\n${contact.activities
        .map((a) => `- ${a.createdAt.toISOString().slice(0, 10)} ${a.type.toLowerCase()}: ${a.subject}${a.body ? ` - ${a.body.slice(0, 200)}` : ''}`)
        .join('\n')}`,
  ];
  return { contact, text: lines.filter(Boolean).join('\n') };
}

function channelLabel(channel: StepChannel, kind?: LinkedInKind | null) {
  if (channel === 'EMAIL') return 'EMAIL';
  return kind === 'CONNECT' ? 'LINKEDIN CONNECT' : 'LINKEDIN MESSAGE';
}

export async function writeMessage(req: WriteRequest): Promise<WrittenMessage> {
  const { text: contactText } = await contactContext(req.workspaceId, req.contactId, req.dealId);
  const label = channelLabel(req.channel, req.linkedinKind);
  const prompt = [
    `Channel: ${label}`,
    req.senderName && `Sender: ${req.senderName}`,
    req.brief && `What we sell and why we're reaching out:\n${req.brief}`,
    req.goal && `Goal of this message: ${req.goal}`,
    req.tone && `Tone: ${req.tone}`,
    req.instructions && `Extra instructions from the rep:\n${req.instructions}`,
    (req.baseText || req.baseSubject) &&
      `Base text to personalise:\n${req.baseSubject ? `Subject: ${req.baseSubject}\n` : ''}${req.baseText ?? ''}`,
    `About the person:\n${contactText}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  let response;
  try {
    response = await getClient().beta.messages.parse({
      model: env.AI_MODEL,
      max_tokens: 16000,
      // On a policy decline the API retries on a suitable fallback model within the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(Draft) },
      system: SYSTEM,
      messages: [{ role: 'user', content: prompt }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || (err instanceof Error && /credentials|api key|apiKey/i.test(err.message))) {
      throw new AppError(
        503,
        'AI writing is not set up yet. Add ANTHROPIC_API_KEY to server/.env (or run `ant auth login` on the server machine) and restart the API.',
        'AI_NOT_CONFIGURED',
      );
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new AppError(429, 'The AI service is busy. Try again in a minute.', 'AI_RATE_LIMITED');
    }
    if (err instanceof Anthropic.APIError) {
      logger.error({ status: err.status, message: err.message }, 'Claude API error');
      throw new AppError(502, `AI writing failed: ${err.message}`, 'AI_ERROR');
    }
    throw err;
  }

  if (response.stop_reason === 'refusal') {
    throw new AppError(422, 'The AI declined to write this message. Try different instructions.', 'AI_REFUSED');
  }
  const draft = response.parsed_output;
  if (response.stop_reason === 'max_tokens' || !draft) {
    throw new AppError(502, 'The AI response was incomplete. Please try again.', 'AI_INCOMPLETE');
  }

  let body = draft.body.trim();
  if (req.channel === 'LINKEDIN' && req.linkedinKind === 'CONNECT' && body.length > CONNECT_NOTE_LIMIT) {
    body = body.slice(0, CONNECT_NOTE_LIMIT - 1).replace(/\s+\S*$/, '') + '…';
  }
  return { subject: req.channel === 'EMAIL' ? draft.subject.trim().slice(0, 255) : '', body };
}
