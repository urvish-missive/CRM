/**
 * Demo data: one workspace with an admin, a manager and two reps, plus companies, contacts,
 * deals across the pipeline, and a history of calls, meetings, notes and open tasks.
 * Safe to run more than once: it replaces the demo workspace each time.
 *
 * Every demo user signs in with the password `demo-password-123`.
 */
// Load the app's settings first: they build DATABASE_URL from DB_* safely before Prisma reads .env.
import '../src/config/env.js';
import bcrypt from 'bcryptjs';
import { PrismaClient, type ActivityType, type LifecycleStage } from '@prisma/client';
import { createDefaultStages } from '../src/services/workspace.js';

const prisma = new PrismaClient();
const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = 'demo-password-123';

// Deterministic pseudo-random numbers so every seed run looks the same.
let state = 42;
const rand = () => ((state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
const daysAhead = (n: number) => new Date(Date.now() + n * DAY);

const team = [
  { name: 'Alex Morgan', email: 'demo@example.com', role: 'ADMIN' as const },
  { name: 'Priya Shah', email: 'manager@example.com', role: 'MANAGER' as const },
  { name: 'Jordan Lee', email: 'rep1@example.com', role: 'REP' as const },
  { name: 'Sam Ortiz', email: 'rep2@example.com', role: 'REP' as const },
];

const companies = [
  ['Northwind Logistics', 'northwind.example', 'Logistics', '201-500', 'Chicago', 'USA'],
  ['Bluepeak Software', 'bluepeak.example', 'Software', '51-200', 'Austin', 'USA'],
  ['Harbor & Finch', 'harborfinch.example', 'Professional services', '11-50', 'Boston', 'USA'],
  ['Greenleaf Foods', 'greenleaf.example', 'Food & beverage', '501-1000', 'Toronto', 'Canada'],
  ['Atlas Manufacturing', 'atlasmfg.example', 'Manufacturing', '1000+', 'Detroit', 'USA'],
  ['Brightline Health', 'brightline.example', 'Healthcare', '201-500', 'Denver', 'USA'],
  ['Copperfield Retail', 'copperfield.example', 'Retail', '51-200', 'London', 'UK'],
  ['Summit Realty Group', 'summitrealty.example', 'Real estate', '11-50', 'Miami', 'USA'],
  ['Kestrel Analytics', 'kestrel.example', 'Software', '11-50', 'Berlin', 'Germany'],
  ['Orchid Hospitality', 'orchid.example', 'Hospitality', '201-500', 'Singapore', 'Singapore'],
  ['Ridgeway Energy', 'ridgeway.example', 'Energy', '501-1000', 'Houston', 'USA'],
  ['Lumen Education', 'lumen.example', 'Education', '51-200', 'Sydney', 'Australia'],
] as const;

const firstNames = ['Olivia', 'Liam', 'Emma', 'Noah', 'Ava', 'Ethan', 'Mia', 'Lucas', 'Zoe', 'Mateo', 'Aisha', 'Ravi', 'Hana', 'Diego', 'Chloe', 'Omar'];
const lastNames = ['Bennett', 'Carter', 'Diaz', 'Evans', 'Foster', 'Gupta', 'Hughes', 'Ito', 'Kim', 'Lopez', 'Nguyen', 'Patel', 'Reyes', 'Silva', 'Turner', 'Walsh'];
const titles = ['Head of Operations', 'CFO', 'VP Sales', 'Procurement Manager', 'CTO', 'Office Manager', 'Director of IT', 'COO', 'Marketing Lead'];
const sources = ['Website', 'Referral', 'Cold outreach', 'Event', 'LinkedIn', 'Partner'];
const dealNames = ['Annual license', 'Pilot project', 'Platform rollout', 'Support renewal', 'Expansion', 'Onboarding package', 'Multi-site deal', 'Consulting retainer'];
const lostReasons = ['Went with a competitor', 'No budget this year', 'Timing — revisit next quarter', 'No decision made'];

async function main() {
  // Replace the previous demo workspace (cascades to everything in it).
  const old = await prisma.user.findUnique({ where: { email: team[0]!.email }, select: { workspaceId: true } });
  if (old) await prisma.workspace.delete({ where: { id: old.workspaceId } });
  await prisma.user.deleteMany({ where: { email: { in: team.map((t) => t.email) } } });

  const workspace = await prisma.workspace.create({ data: { name: 'Demo Sales Co', currency: 'USD' } });
  await createDefaultStages(prisma, workspace.id);
  const stages = await prisma.stage.findMany({ where: { workspaceId: workspace.id }, orderBy: { position: 'asc' } });
  const open = stages.filter((s) => s.kind === 'OPEN');
  const wonStage = stages.find((s) => s.kind === 'WON')!;
  const lostStage = stages.find((s) => s.kind === 'LOST')!;

  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const users = [];
  for (const t of team) {
    users.push(await prisma.user.create({ data: { ...t, passwordHash, workspaceId: workspace.id, createdAt: daysAgo(200) } }));
  }
  const sellers = users.slice(1); // the manager and the reps carry deals

  const companyRows = [];
  for (const [name, domain, industry, size, city, country] of companies) {
    companyRows.push(
      await prisma.company.create({
        data: {
          workspaceId: workspace.id,
          ownerId: pick(sellers).id,
          name,
          domain,
          industry,
          size,
          city,
          country,
          phone: `+1 555 0${Math.floor(100 + rand() * 899)}`,
          createdAt: daysAgo(30 + Math.floor(rand() * 150)),
        },
      }),
    );
  }

  const contactRows = [];
  const lifecycles: LifecycleStage[] = ['NEW_LEAD', 'NOT_CONTACTED', 'CONTACTED', 'RESPONDED', 'INTERESTED', 'MEETING_SCHEDULED', 'CONVERTED_WON'];
  for (let i = 0; i < 36; i++) {
    const company = companyRows[i % companyRows.length]!;
    const firstName = firstNames[i % firstNames.length]!;
    const lastName = lastNames[(i * 7) % lastNames.length]!;
    contactRows.push(
      await prisma.contact.create({
        data: {
          workspaceId: workspace.id,
          ownerId: company.ownerId,
          companyId: i < 32 ? company.id : null,
          firstName,
          lastName,
          email: `${firstName}.${lastName}${i}@${i < 32 ? company.domain : 'mail.example'}`.toLowerCase(),
          phone: `+1 555 01${String(10 + i).padStart(2, '0')}`,
          jobTitle: pick(titles),
          lifecycle: pick(lifecycles),
          source: pick(sources),
          // Most demo contacts have a (made-up) LinkedIn profile, so the LinkedIn queue has something to show.
          linkedinUrl: i % 5 === 4 ? null : `https://www.linkedin.com/in/${firstName}-${lastName}-${1000 + i}`.toLowerCase(),
          createdAt: daysAgo(5 + Math.floor(rand() * 170)),
        },
      }),
    );
  }

  // Deals: about two thirds open, the rest won or lost over the last six months.
  const dealRows = [];
  for (let i = 0; i < 40; i++) {
    const contact = contactRows[i % contactRows.length]!;
    const company = companyRows.find((c) => c.id === contact.companyId);
    const owner = sellers[i % sellers.length]!;
    const r = rand();
    const stage = r < 0.62 ? pick(open) : r < 0.85 ? wonStage : lostStage;
    const createdAt = daysAgo(10 + Math.floor(rand() * 170));
    const closedAt =
      stage.kind === 'OPEN' ? null : new Date(Math.min(Date.now() - DAY, createdAt.getTime() + (14 + rand() * 60) * DAY));
    const value = Math.round((2 + rand() * 58) * 1000 / 500) * 500;
    dealRows.push(
      await prisma.deal.create({
        data: {
          workspaceId: workspace.id,
          ownerId: owner.id,
          stageId: stage.id,
          companyId: company?.id ?? null,
          contactId: contact.id,
          title: `${company?.name ?? `${contact.firstName} ${contact.lastName}`} — ${pick(dealNames)}`,
          value,
          expectedCloseDate:
            stage.kind === 'OPEN' ? (rand() < 0.15 ? daysAgo(3 + Math.floor(rand() * 10)) : daysAhead(5 + Math.floor(rand() * 150))) : closedAt,
          closedAt,
          lostReason: stage.kind === 'LOST' ? pick(lostReasons) : null,
          createdAt,
        },
      }),
    );
  }

  // Logged history
  const logged: { type: ActivityType; subjects: string[] }[] = [
    { type: 'CALL', subjects: ['Discovery call', 'Follow-up call', 'Pricing questions', 'Check-in call'] },
    { type: 'MEETING', subjects: ['Product demo', 'On-site visit', 'Contract review', 'Kick-off meeting'] },
    { type: 'EMAIL', subjects: ['Sent proposal', 'Sent case studies', 'Shared pricing sheet', 'Intro email'] },
    { type: 'NOTE', subjects: ['Budget approved for Q1', 'Decision maker is the COO', 'Using a competitor today', 'Wants a 3-month pilot'] },
  ];
  for (const deal of dealRows) {
    const n = 1 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) {
      const kind = pick(logged);
      const when = new Date(deal.createdAt.getTime() + rand() * (Date.now() - deal.createdAt.getTime()));
      await prisma.activity.create({
        data: {
          workspaceId: workspace.id,
          authorId: deal.ownerId,
          type: kind.type,
          subject: pick(kind.subjects),
          body: kind.type === 'NOTE' ? null : 'Went well. Next step agreed.',
          dealId: deal.id,
          contactId: deal.contactId,
          completedAt: when,
          createdAt: when,
        },
      });
    }
  }

  // Open to-dos: some overdue, some today, some upcoming
  const todo: { type: ActivityType; subject: string }[] = [
    { type: 'CALL', subject: 'Call to confirm decision timeline' },
    { type: 'TASK', subject: 'Send revised proposal' },
    { type: 'MEETING', subject: 'Demo for the wider team' },
    { type: 'TASK', subject: 'Prepare contract draft' },
    { type: 'EMAIL', subject: 'Follow up on pricing' },
  ];
  const openDeals = dealRows.filter((d) => !d.closedAt);
  await prisma.activity.createMany({
    data: openDeals.map((deal, i) => {
      const t = todo[i % todo.length]!;
      const due = new Date();
      due.setHours(10 + (i % 6), 0, 0, 0);
      due.setDate(due.getDate() + (i % 6) - 2); // from 2 days ago to 3 days ahead
      return {
        workspaceId: workspace.id,
        authorId: deal.ownerId,
        assigneeId: deal.ownerId,
        type: t.type,
        subject: t.subject,
        dealId: deal.id,
        contactId: deal.contactId,
        dueAt: due,
      };
    }),
  });

  // Starter templates for the Email and LinkedIn pages.
  await prisma.emailTemplate.createMany({
    data: [
      {
        workspaceId: workspace.id,
        createdById: users[0]!.id,
        name: 'Cold intro',
        channel: 'EMAIL',
        subject: 'quick question, {{firstName}}',
        body: 'Hi {{firstName|there}},\n\nI work with teams like {{company|yours}} on keeping their sales pipeline tidy without the admin.\n\nWould a 15-minute call next week be worth it to see if we can help?\n\n{{senderName}}',
      },
      {
        workspaceId: workspace.id,
        createdById: users[0]!.id,
        name: 'Follow-up (no reply)',
        channel: 'EMAIL',
        subject: 'Re: quick question, {{firstName}}',
        body: 'Hi {{firstName|there}},\n\nJust bumping this up in case it got buried. Is improving how {{company|your team}} tracks deals on your list this quarter?\n\n{{senderName}}',
      },
      {
        workspaceId: workspace.id,
        createdById: users[0]!.id,
        name: 'LinkedIn connect note',
        channel: 'LINKEDIN',
        body: 'Hi {{firstName}}, I work with sales teams in your space and would like to connect and swap notes.',
      },
    ],
  });

  console.log(`Seeded workspace "${workspace.name}"`);
  console.log(`  ${users.length} users, ${companyRows.length} companies, ${contactRows.length} contacts, ${dealRows.length} deals`);
  console.log(`  Sign in as ${team.map((t) => `${t.email} (${t.role.toLowerCase()})`).join(', ')}`);
  console.log(`  Password for all demo users: ${PASSWORD}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
