import type { Role } from '@prisma/client';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import type { AuthUser } from '../../middleware/auth.js';
import { sendEmail } from '../../services/mailer.js';

const roleNames: Record<Role, string> = { ADMIN: 'an admin', MANAGER: 'a manager', REP: 'a sales rep' };
const TIMEOUT_MS = 25_000;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface InviteDelivery {
  /** The mailbox the invite went out from, or null when it was not emailed. */
  emailedFrom: string | null;
  /** Why it was not emailed. */
  emailProblem: 'NO_MAILBOX' | 'LOCAL_ONLY' | 'FAILED' | null;
  emailError: string | null;
}

const notSent = (emailProblem: InviteDelivery['emailProblem'], emailError: string | null = null): InviteDelivery => ({
  emailedFrom: null,
  emailProblem,
  emailError,
});

/**
 * Emails the invite link from the admin's own mailbox (or one that belongs to nobody), never from a teammate's.
 * Never throws: the admin can always copy the link instead.
 */
export async function emailInvite(me: AuthUser, invite: { email: string; role: Role; expiresAt: Date }, link: string): Promise<InviteDelivery> {
  // A link to this computer would not open for anyone else.
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(env.CLIENT_URL).hostname)) return notSent('LOCAL_ONLY');

  let timer: NodeJS.Timeout | undefined;
  try {
    const senders = await prisma.senderAccount.findMany({
      where: { workspaceId: me.workspaceId, active: true, OR: [{ ownerId: me.id }, { ownerId: null }] },
      orderBy: { createdAt: 'asc' },
    });
    const sender = senders.find((s) => s.ownerId === me.id) ?? senders[0];
    if (!sender) return notSent('NO_MAILBOX');

    const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: me.workspaceId }, select: { name: true } });
    const intro = `${me.name} invited you to join ${workspace.name} on the sales CRM as ${roleNames[invite.role]}.`;
    const until = `The link works once, until ${invite.expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.`;
    const ignore = 'If you did not expect this, you can ignore this email.';

    await Promise.race([
      sendEmail(sender, {
        to: invite.email,
        subject: `${me.name} invited you to ${workspace.name}`,
        text: `Hi,\n\n${intro}\n\nOpen this link and choose a password:\n${link}\n\n${until} Please don't forward it.\n\n${ignore}\n`,
        html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1e293b;max-width:520px">
<p>Hi,</p>
<p>${esc(intro)}</p>
<p style="margin:24px 0"><a href="${esc(link)}" style="background:#dc2626;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">Accept the invitation</a></p>
<p>Or open this link and choose a password:<br><a href="${esc(link)}" style="color:#b91c1c;word-break:break-all">${esc(link)}</a></p>
<p style="color:#64748b;font-size:13px">${esc(until)} Please don't forward it.<br>${ignore}</p>
</div>`,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('The mail server did not answer in time')), TIMEOUT_MS);
      }),
    ]);
    return { emailedFrom: sender.fromEmail, emailProblem: null, emailError: null };
  } catch (err) {
    logger.warn({ err }, 'Could not email an invite');
    return notSent('FAILED', (err instanceof Error ? err.message : String(err)).slice(0, 300));
  } finally {
    clearTimeout(timer);
  }
}
