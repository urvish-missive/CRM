import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z as z3 } from 'zod';
import * as z from 'zod/v4';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

/**
 * AI email writer backed by Claude. Credentials: ANTHROPIC_API_KEY, or the profile from
 * `ant auth login` (the SDK's zero-arg client resolves either).
 */
let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic(env.ANTHROPIC_API_KEY ? { apiKey: env.ANTHROPIC_API_KEY } : {}));

/** Request body (zod v3, like the rest of the API's validation). */
export const generateInput = z3.object({
  topic: z3.string().trim().min(3).max(200),
  description: z3.string().trim().max(3000).default(''),
  emailType: z3
    .enum(['newsletter', 'promotion', 'welcome', 'announcement', 'event', 're-engagement', 'follow-up', 'other'])
    .default('newsletter'),
  tone: z3.enum(['friendly', 'professional', 'enthusiastic', 'casual', 'formal', 'urgent']).default('friendly'),
  length: z3.enum(['short', 'medium', 'long']).default('medium'),
  audience: z3.string().trim().max(300).default(''),
  brandName: z3.string().trim().max(100).default(''),
  brandColor: z3
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#0f766e'),
  ctaText: z3.string().trim().max(60).default(''),
  ctaUrl: z3.string().trim().max(500).default(''),
});
export type GenerateInput = z3.infer<typeof generateInput>;

const EmailDraft = z.object({
  name: z.string().describe('Short internal name for this template, e.g. "Spring sale announcement"'),
  subject: z.string().describe('Subject line, under 60 characters, may use {{firstName}}'),
  previewText: z.string().describe('Inbox preview text, 40-100 characters, complements the subject'),
  html: z.string().describe('Complete HTML email document'),
});
export type EmailDraft = z.infer<typeof EmailDraft>;

const SYSTEM = `You are an expert email marketer and HTML email developer. You write high-converting marketing emails and code them so they render correctly in Gmail, Outlook, Apple Mail and mobile clients.

Copywriting rules:
- Lead with the value to the reader. One main message and one primary call-to-action per email.
- Short paragraphs (1-3 sentences), scannable, concrete, no clichés or filler. Never invent statistics, prices, dates or testimonials that the brief did not give; use clear placeholders like [date] instead.
- Subject line under 60 characters, specific, no ALL CAPS and no spammy words like "FREE!!!".

Personalisation (Handlebars merge tags; use them exactly as written):
- {{firstName}} for the greeting; {{company}} only inside {{#if company}}...{{/if}}.
- The footer MUST contain an unsubscribe link: <a href="{{unsubscribeUrl}}">Unsubscribe</a>.
- Do not use any other merge tags.

HTML rules:
- A complete document: <!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>...</body></html>.
- Table-based layout (role="presentation"), a centred 600px-wide container with max-width:600px and width:100%, inline CSS only (no <style> blocks, classes, scripts, forms, web fonts or external CSS).
- Font stack Arial, Helvetica, sans-serif; body text 15-16px with line-height around 1.6; good colour contrast.
- Buttons are bulletproof: a <table> cell with a background colour containing an <a> with padding, using the brand colour.
- No images unless essential; if you use one, use https://placehold.co/600x240 as a placeholder with descriptive alt text.
- Use the brand colour for the header band and buttons, and a light neutral page background (#f1f5f9).`;

function buildPrompt(i: GenerateInput) {
  const lengthGuide = { short: 'about 80-120 words', medium: 'about 150-250 words', long: 'about 300-450 words' }[i.length];
  return [
    `Write a ${i.emailType.replace('-', ' ')} email.`,
    `Topic: ${i.topic}`,
    i.description && `Details from the sender:\n${i.description}`,
    i.audience && `Audience: ${i.audience}`,
    `Tone: ${i.tone}. Length of body copy: ${lengthGuide}.`,
    `Brand name: ${i.brandName || 'Your Company'}. Brand colour: ${i.brandColor}.`,
    i.ctaText || i.ctaUrl
      ? `Primary call-to-action: "${i.ctaText || 'Learn more'}" linking to ${i.ctaUrl || 'https://example.com'}.`
      : 'Choose a fitting primary call-to-action that links to https://example.com.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function generateEmail(input: GenerateInput): Promise<EmailDraft> {
  let response;
  try {
    response = await getClient().beta.messages.parse({
      model: env.AI_MODEL,
      max_tokens: 16000,
      // On a policy decline, the API retries on a suitable fallback model within the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(EmailDraft) },
      system: SYSTEM,
      messages: [{ role: 'user', content: buildPrompt(input) }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || (err instanceof Error && /credentials|api key|apiKey/i.test(err.message))) {
      throw new AppError(
        503,
        'AI is not configured. Run `ant auth login` on the server machine or set ANTHROPIC_API_KEY in server/.env, then restart the API.',
        'AI_NOT_CONFIGURED',
      );
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new AppError(429, 'The AI service is busy right now. Please try again in a minute.', 'AI_RATE_LIMITED');
    }
    if (err instanceof Anthropic.APIError) {
      logger.error({ status: err.status, message: err.message }, 'Claude API error');
      throw new AppError(502, `AI generation failed: ${err.message}`, 'AI_ERROR');
    }
    throw err;
  }

  if (response.stop_reason === 'refusal') {
    throw new AppError(422, 'The AI declined to write this email. Try rephrasing the topic or description.', 'AI_REFUSED');
  }
  if (response.stop_reason === 'max_tokens' || !response.parsed_output) {
    throw new AppError(502, 'The AI response was incomplete. Please try again (a shorter length may help).', 'AI_INCOMPLETE');
  }

  const draft = response.parsed_output;
  // Safety net: every marketing email must carry an unsubscribe link.
  if (!/\{\{\s*unsubscribeUrl\s*\}\}/.test(draft.html)) {
    const link = `<p style="text-align:center;font:12px Arial,sans-serif;color:#94a3b8;"><a href="{{unsubscribeUrl}}" style="color:#64748b;">Unsubscribe</a></p>`;
    draft.html = /<\/body>/i.test(draft.html) ? draft.html.replace(/<\/body>/i, `${link}</body>`) : draft.html + link;
  }
  return {
    name: draft.name.slice(0, 120),
    subject: draft.subject.slice(0, 500),
    previewText: draft.previewText.slice(0, 255),
    html: draft.html,
  };
}
