/**
 * Demo data for local development.
 * Login: demo@example.com / demo-password-123 (local test account only)
 */
import '../src/config/env.js';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const layout = (title: string, body: string) => `<!doctype html>
<html><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;">
<tr><td style="padding:32px 40px 8px;font-size:22px;font-weight:bold;color:#0f172a;">${title}</td></tr>
<tr><td style="padding:8px 40px 32px;font-size:15px;line-height:24px;color:#334155;">${body}</td></tr>
<tr><td style="padding:16px 40px;border-top:1px solid #e2e8f0;font-size:12px;color:#94a3b8;text-align:center;">
&copy; {{year}} Missive Digital &middot; <a href="{{unsubscribeUrl}}" style="color:#64748b;">Unsubscribe</a></td></tr>
</table></td></tr></table></body></html>`;

async function main() {
  const email = 'demo@example.com';
  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { name: 'Demo User', email, passwordHash: await bcrypt.hash('demo-password-123', 12) },
  });

  if (await prisma.template.count({ where: { userId: user.id } })) {
    console.log('Seed data already present, skipping.');
    return;
  }

  const welcome = await prisma.template.create({
    data: {
      userId: user.id,
      name: 'Welcome email',
      subject: 'Welcome aboard, {{firstName}}!',
      html: layout(
        'Welcome, {{firstName}} 👋',
        `<p>Thanks for joining us{{#if company}} from <strong>{{company}}</strong>{{/if}}. We're glad you're here.</p>
<p>Over the next few days we'll send you a couple of short emails to help you get the most out of your account.</p>
<p style="margin:28px 0;"><a href="https://example.com/get-started" style="background:#0f766e;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold;">Get started</a></p>`,
      ),
    },
  });

  const followUp = await prisma.template.create({
    data: {
      userId: user.id,
      name: 'Day 3 tips',
      subject: '3 quick tips to get started',
      html: layout(
        'Three quick wins',
        `<p>Hi {{firstName}},</p><ol><li>Import your contacts from a CSV.</li><li>Group them into lists.</li><li>Turn on an automatic campaign to greet every new subscriber.</li></ol>
<p><a href="https://example.com/docs" style="color:#0f766e;">Read the docs &rarr;</a></p>`,
      ),
    },
  });

  const newsletter = await prisma.template.create({
    data: {
      userId: user.id,
      name: 'Monthly newsletter',
      subject: 'What’s new this month',
      html: layout(
        'This month at Missive',
        `<p>Hi {{firstName}},</p><p>Here's a round-up of what we shipped and what we've been reading.</p>
<p><a href="https://example.com/blog" style="color:#0f766e;">Read the full update &rarr;</a></p>`,
      ),
    },
  });

  const list = await prisma.list.create({
    data: { userId: user.id, name: 'Newsletter subscribers', description: 'Everyone who opted in to the newsletter' },
  });
  const vip = await prisma.tag.create({ data: { userId: user.id, name: 'vip' } });

  const people = [
    ['ava.patel@example.com', 'Ava', 'Patel', 'Northwind'],
    ['liam.smith@example.com', 'Liam', 'Smith', 'Contoso'],
    ['sofia.garcia@example.com', 'Sofia', 'Garcia', 'Fabrikam'],
    ['noah.kim@example.com', 'Noah', 'Kim', null],
    ['mia.chen@example.com', 'Mia', 'Chen', 'Globex'],
  ] as const;

  for (const [i, [addr, firstName, lastName, company]] of people.entries()) {
    const contact = await prisma.contact.create({
      data: { userId: user.id, email: addr, firstName, lastName, company },
    });
    await prisma.listMember.create({ data: { listId: list.id, contactId: contact.id } });
    if (i < 2) await prisma.contactTag.create({ data: { contactId: contact.id, tagId: vip.id } });
  }

  await prisma.campaign.create({
    data: {
      userId: user.id,
      name: 'December newsletter',
      subject: newsletter.subject,
      html: newsletter.html,
      previewText: 'Product updates and reading list',
      listId: list.id,
      templateId: newsletter.id,
    },
  });

  // Automatic campaigns: a welcome email right away, then tips 3 days later.
  for (const [name, t, delayMinutes] of [
    ['Welcome email', welcome, 0],
    ['Tips follow-up', followUp, 3 * 24 * 60],
  ] as const) {
    await prisma.campaign.create({
      data: {
        userId: user.id,
        name,
        subject: t.subject,
        html: t.html,
        templateId: t.id,
        triggerType: 'LIST_JOINED',
        triggerValue: list.id,
        delayMinutes,
      },
    });
  }

  console.log(`Seeded demo account ${email}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
