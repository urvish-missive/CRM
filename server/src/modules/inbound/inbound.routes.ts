import { Router } from 'express';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { timingSafeEqual } from 'node:crypto';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { normalizeLinkedInUrl } from '../../lib/linkedin.js';
import { leadEvent } from '../../services/automations.js';
import { logger } from '../../lib/logger.js';

/**
 * Website forms (WordPress Contact Form 7 and others) post here: POST /api/inbound/forms
 * No login: the workspace's secret form key goes in the X-CRM-Key header (or a "crm_key" field).
 * Body: { form?: string, page?: string, fields: { "your-name": "...", "your-email": "...", ... } }
 *   (JSON or form-encoded; a flat body without "fields" works too).
 * Other tools can post here as well (LinkedIn Lead Gen Forms through Zapier or Make): add "source" next to
 * "fields" to say where the lead came from, e.g. "LinkedIn Lead Gen Form".
 * New people become New Lead contacts; someone already in the CRM (same email) gets their blanks filled in.
 * Every submission is kept as a note on the contact.
 */
const router = Router();

router.use(express.urlencoded({ extended: true, limit: '200kb' }));
router.use(rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false }));

const clean = (v: unknown, max: number) => {
  if (v === undefined || v === null) return null;
  const s = (Array.isArray(v) ? v.join(', ') : String(v)).replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};

/** Field name → what it is. Matches CF7's defaults (your-name, your-email…) and common custom names. */
const matchers: [keyof Mapped, RegExp][] = [
  ['email', /(^|[-_ ])e-?mail($|[-_ ])|^email/i],
  ['firstName', /first[-_ ]?name|^fname$|given[-_ ]?name/i],
  ['lastName', /last[-_ ]?name|^lname$|surname|family[-_ ]?name/i],
  ['company', /company|organi[sz]ation|business|^org$/i],
  ['fullName', /(^|[-_ ])(full[-_ ]?)?name$|^name$/i],
  ['phone', /phone|mobile|^tel|[-_]tel$|whatsapp|contact[-_ ]?number/i],
  ['jobTitle', /job|title|position|designation|role/i],
  ['linkedin', /linkedin/i],
  ['message', /message|comment|enquiry|inquiry|details|requirement|note/i],
];

interface Mapped {
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  fullName: string | null;
  phone: string | null;
  company: string | null;
  jobTitle: string | null;
  linkedin: string | null;
  message: string | null;
}

const prettyLabel = (key: string) =>
  key
    .replace(/^your[-_]/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());

function mapFields(fields: Record<string, unknown>) {
  const mapped: Mapped = { email: null, firstName: null, lastName: null, fullName: null, phone: null, company: null, jobTitle: null, linkedin: null, message: null };
  const extra: [string, string][] = [];
  for (const [key, raw] of Object.entries(fields)) {
    if (key.startsWith('_') || /crm_key|g-recaptcha|captcha|acceptance|consent|honeypot/i.test(key)) continue;
    const value = clean(raw, /message|comment|enquiry|inquiry|details|requirement|note/i.test(key) ? 5000 : 500);
    if (!value) continue;
    const hit = matchers.find(([, re]) => re.test(key));
    if (hit && !mapped[hit[0]]) mapped[hit[0]] = value;
    else extra.push([prettyLabel(key), value]);
  }
  // A value that looks like an email wins even under an odd field name.
  if (!mapped.email) {
    const found = extra.find(([, v]) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));
    if (found) mapped.email = found[1];
  }
  if (mapped.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mapped.email)) mapped.email = null;
  if (!mapped.firstName && mapped.fullName) {
    const [first, ...rest] = mapped.fullName.split(' ');
    mapped.firstName = first ?? null;
    mapped.lastName = mapped.lastName ?? (rest.join(' ') || null);
  }
  return { mapped, extra };
}

function sameKey(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

router.post('/forms', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const key = String(req.get('x-crm-key') ?? body.crm_key ?? '').trim();
  if (!key || key.length < 20) throw new AppError(401, 'Missing form key', 'FORM_KEY');
  const workspace = await prisma.workspace.findFirst({ where: { formKey: key }, select: { id: true, formKey: true } });
  if (!workspace?.formKey || !sameKey(workspace.formKey, key)) throw new AppError(401, 'Unknown form key', 'FORM_KEY');

  const fields = (body.fields && typeof body.fields === 'object' ? body.fields : body) as Record<string, unknown>;
  const formName = clean(body.form, 80);
  const page = clean(body.page, 300);
  const { mapped, extra } = mapFields(fields);
  if (!mapped.email && !mapped.phone && !mapped.firstName) {
    throw new AppError(422, 'The form had no name, email or phone field', 'NO_CONTACT_FIELDS');
  }

  const email = mapped.email?.toLowerCase() ?? null;
  const linkedinUrl = normalizeLinkedInUrl(mapped.linkedin);
  const namedSource = body.fields && typeof body.fields === 'object' ? clean(body.source, 100) : null;
  const source = namedSource ?? (formName ? `Website: ${formName}` : 'Website form').slice(0, 100);

  // Company: reuse one with the same name, otherwise create it.
  let companyId: string | null = null;
  if (mapped.company) {
    const name = mapped.company.slice(0, 150);
    const found = await prisma.company.findFirst({ where: { workspaceId: workspace.id, name }, select: { id: true } });
    companyId = found?.id ?? (await prisma.company.create({ data: { workspaceId: workspace.id, name }, select: { id: true } })).id;
  }

  const existing = email
    ? await prisma.contact.findFirst({ where: { workspaceId: workspace.id, email }, orderBy: { createdAt: 'asc' } })
    : null;

  let contactId: string;
  let created = false;
  if (existing) {
    // Only fill what is missing: never overwrite what the team already knows.
    await prisma.contact.update({
      where: { id: existing.id },
      data: {
        ...(!existing.lastName && mapped.lastName && { lastName: mapped.lastName.slice(0, 100) }),
        ...(!existing.phone && mapped.phone && { phone: mapped.phone.slice(0, 50) }),
        ...(!existing.jobTitle && mapped.jobTitle && { jobTitle: mapped.jobTitle.slice(0, 120) }),
        ...(!existing.companyId && companyId && { companyId }),
        ...(!existing.linkedinUrl && linkedinUrl && { linkedinUrl }),
      },
    });
    contactId = existing.id;
  } else {
    const contact = await prisma.contact.create({
      data: {
        workspaceId: workspace.id,
        firstName: (mapped.firstName ?? email?.split('@')[0] ?? 'Website visitor').slice(0, 100),
        lastName: mapped.lastName?.slice(0, 100) ?? null,
        email,
        phone: mapped.phone?.slice(0, 50) ?? null,
        jobTitle: mapped.jobTitle?.slice(0, 120) ?? null,
        linkedinUrl,
        companyId,
        source,
        lifecycle: 'NEW_LEAD',
      },
      select: { id: true },
    });
    contactId = contact.id;
    created = true;
  }

  const lines = [
    mapped.message && `Message:\n${mapped.message}`,
    ...extra.map(([k, v]) => `${k}: ${v}`),
    page && `Page: ${page}`,
  ].filter(Boolean);
  await prisma.activity.create({
    data: {
      workspaceId: workspace.id,
      type: 'NOTE',
      subject: `Website form${formName ? `: ${formName}` : ''}`.slice(0, 200),
      body: lines.join('\n') || null,
      contactId,
      companyId,
      completedAt: new Date(),
    },
  });

  void leadEvent('FORM_SUBMITTED', workspace.id, contactId);
  if (created) void leadEvent('LEAD_CREATED', workspace.id, contactId);
  logger.info({ workspaceId: workspace.id, contactId, created }, 'Website form received');
  res.status(created ? 201 : 200).json({ ok: true, contactId, created });
});

export default router;
