/**
 * One-time move: turn each old automation into automatic campaigns, one per "send email" step,
 * with the waits added up (e.g. send, wait 3 days, send → two campaigns at 0 and 3 days).
 * Old automations are turned off and marked, so running this again does nothing.
 *
 *   npm run convert:automations -w server
 */
import '../src/config/env.js';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const MARK = '[Moved to campaigns]';

async function main() {
  const automations = await prisma.automation.findMany({
    include: { steps: { orderBy: { position: 'asc' }, include: { template: { include: { attachments: true } } } } },
  });
  let made = 0;
  for (const a of automations) {
    if (a.description?.startsWith(MARK)) continue;
    let delay = 0;
    let n = 0;
    const emails = a.steps.filter((s) => s.type === 'SEND_EMAIL').length;
    for (const step of a.steps) {
      if (step.type === 'WAIT') {
        delay += step.delayMinutes ?? 0;
        continue;
      }
      if (!step.template) continue;
      n += 1;
      await prisma.campaign.create({
        data: {
          userId: a.userId,
          name: (emails > 1 ? `${a.name} · email ${n}` : a.name).slice(0, 150),
          subject: (step.subject || step.template.subject).slice(0, 500),
          html: step.template.html,
          templateId: step.template.id,
          senderId: a.senderId,
          triggerType: a.triggerType,
          triggerValue: a.triggerValue,
          delayMinutes: delay,
          status: a.status === 'ACTIVE' ? 'ACTIVE' : 'DRAFT',
          attachments: { connect: step.template.attachments.map((f) => ({ id: f.id })) },
        },
      });
      made += 1;
    }
    await prisma.automation.update({
      where: { id: a.id },
      data: {
        status: a.status === 'ACTIVE' ? 'PAUSED' : a.status,
        description: `${MARK} ${a.description ?? ''}`.trim().slice(0, 500),
      },
    });
    console.log(`Moved "${a.name}" → ${n} automatic campaign${n === 1 ? '' : 's'}`);
  }
  console.log(made ? `Done: ${made} automatic campaigns created.` : 'Nothing to move.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
