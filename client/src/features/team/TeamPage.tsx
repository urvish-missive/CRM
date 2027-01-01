import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, CheckCircle2, Copy, Link2, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, Badge, Field, Modal, PageHeader, PageLoader, Spinner } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { formatDate, getErrorMessage, roleLabels } from '@/lib/utils';
import type { CreatedInvite, Role } from '@/types';
import { useCreateInviteMutation, useGetInvitesQuery, useGetTeamQuery, useRevokeInviteMutation, useUpdateMemberMutation } from './teamApi';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

const roleHelp: Record<Role, string> = {
  ADMIN: 'Sees and edits everything, plus team and workspace settings',
  MANAGER: 'Sees and edits only their own records, and can hand them to a teammate',
  REP: 'Sees and edits only their own records',
};

export default function TeamPage() {
  const { isAdmin, user } = usePermissions();
  const { data: team, isLoading } = useGetTeamQuery();
  const { data: invites = [] } = useGetInvitesQuery(undefined, { skip: !isAdmin });
  const [updateMember] = useUpdateMemberMutation();
  const [revoke] = useRevokeInviteMutation();
  const [inviteOpen, setInviteOpen] = useState(false);

  if (isLoading || !team) return <PageLoader />;

  const change = async (id: string, patch: { role?: Role; active?: boolean }, message: string) => {
    try {
      await updateMember({ id, ...patch }).unwrap();
      toast.success(message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Team"
        description={isAdmin ? 'Invite your sales team and choose what each person can do.' : 'Everyone in your workspace.'}
        actions={
          isAdmin && (
            <button className="btn-primary" onClick={() => setInviteOpen(true)}>
              <UserPlus className="h-4 w-4" /> Invite teammate
            </button>
          )
        }
      />

      <div className="card overflow-hidden">
        <div className="table-scroll-box">
        <table className="table-base">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Status</th>
              <th>Joined</th>
              {isAdmin && <th className="text-right">Access</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {team.map((m) => (
              <tr key={m.id} className={m.active ? '' : 'opacity-60'}>
                <td>
                  <span className="flex items-center gap-3">
                    <Avatar name={m.name} className="h-8 w-8 text-xs" />
                    <span>
                      <span className="font-medium text-slate-900">
                        {m.name} {m.id === user?.id && <span className="text-xs font-normal text-slate-400">(you)</span>}
                      </span>
                      <span className="block text-xs text-slate-500">{m.email}</span>
                    </span>
                  </span>
                </td>
                <td>
                  {isAdmin && m.id !== user?.id ? (
                    <select
                      className="input w-auto py-1"
                      value={m.role}
                      onChange={(e) => change(m.id, { role: e.target.value as Role }, `${m.name} is now ${roleLabels[e.target.value as Role].toLowerCase()}`)}
                      title={roleHelp[m.role]}
                    >
                      {(Object.keys(roleLabels) as Role[]).map((r) => (
                        <option key={r} value={r}>
                          {roleLabels[r]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span title={roleHelp[m.role]}>{roleLabels[m.role]}</span>
                  )}
                </td>
                <td>{m.active ? <Badge tone="green">Active</Badge> : <Badge>Turned off</Badge>}</td>
                <td>{formatDate(m.createdAt, false)}</td>
                {isAdmin && (
                  <td className="text-right">
                    {m.id !== user?.id &&
                      (m.active ? (
                        <button
                          className="btn-ghost btn-sm text-red-600"
                          onClick={async () => {
                            if (
                              await confirmDialog({
                                title: `Turn off ${m.name}'s access?`,
                                message: 'They will be signed out. Their records stay, and you can reassign them.',
                                confirmLabel: 'Turn off access',
                              })
                            )
                              void change(m.id, { active: false }, `${m.name} can no longer sign in`);
                          }}
                        >
                          Turn off access
                        </button>
                      ) : (
                        <button className="btn-ghost btn-sm" onClick={() => change(m.id, { active: true }, `${m.name} can sign in again`)}>
                          Restore access
                        </button>
                      ))}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        {(Object.keys(roleLabels) as Role[]).map((r) => (
          <div key={r} className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
            <dt className="font-medium text-slate-800">{roleLabels[r]}</dt>
            <dd className="text-slate-500">{roleHelp[r]}</dd>
          </div>
        ))}
      </dl>

      {isAdmin && invites.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Pending invites</h2>
          <ul className="card divide-y divide-slate-100">
            {invites.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span>
                  <span className="font-medium">{inv.email}</span> · {roleLabels[inv.role]}
                  <span className="block text-xs text-slate-500">
                    Expires {formatDate(inv.expiresAt, false)}
                    {inv.invitedBy && ` · invited by ${inv.invitedBy.name}`}
                  </span>
                </span>
                <button
                  className="btn-ghost btn-sm"
                  onClick={async () => {
                    try {
                      await revoke(inv.id).unwrap();
                      toast.success('Invite cancelled');
                    } catch (err) {
                      toast.error(getErrorMessage(err));
                    }
                  }}
                >
                  <X className="h-3.5 w-3.5" /> Cancel invite
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">Email not received, or link lost? Invite the same address again to send a new link; the old one stops working.</p>
        </section>
      )}

      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} />
    </div>
  );
}

/** Whether the invite was emailed, and if not, what to do. */
function InviteDelivery({ created, onLeave }: { created: CreatedInvite; onLeave: () => void }) {
  const to = <span className="font-medium text-slate-900">{created.email}</span>;
  if (created.emailedFrom)
    return (
      <p className="flex gap-2 rounded-lg bg-emerald-50 p-3 text-emerald-900">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
        <span>
          Emailed to {to} from {created.emailedFrom}. If they can't find it, ask them to check their spam folder.
        </span>
      </p>
    );
  return (
    <p className="flex gap-2 rounded-lg bg-amber-50 p-3 text-amber-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
      <span className="min-w-0 break-words">
        {created.emailProblem === 'NO_MAILBOX' ? (
          <>
            Not emailed: you have no mailbox connected. Copy the link and send it to {to} yourself, or connect one in{' '}
            <Link to="/email/setup" onClick={onLeave} className="font-medium underline">
              Email setup
            </Link>{' '}
            to have invites sent for you.
          </>
        ) : created.emailProblem === 'LOCAL_ONLY' ? (
          <>Not emailed: this CRM runs on your computer, so the link only opens here. Invite {to} from your live site instead.</>
        ) : (
          <>
            The email could not be sent{created.emailError && ` (${created.emailError})`}. Copy the link and send it to {to} yourself.
          </>
        )}
      </span>
    </p>
  );
}

function InviteModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [create, { isLoading }] = useCreateInviteMutation();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('REP');
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  const [copied, setCopied] = useState(false);

  const close = () => {
    setEmail('');
    setRole('REP');
    setCreated(null);
    setCopied(false);
    onClose();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setCreated(await create({ email: email.trim(), role }).unwrap());
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.link);
      setCopied(true);
      toast.success('Invite link copied');
    } catch {
      toast.error('Could not copy. Select the link and copy it yourself.');
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={!created ? 'Invite a teammate' : created.emailedFrom ? 'Invitation sent' : 'Send this invite link'}
      footer={
        created ? (
          <button className="btn-primary" onClick={close}>
            Done
          </button>
        ) : (
          <>
            <button className="btn-secondary" onClick={close}>
              Cancel
            </button>
            <button type="submit" form="invite-form" className="btn-primary" disabled={isLoading || !email}>
              {isLoading && <Spinner />} Send invite
            </button>
          </>
        )
      }
    >
      {created ? (
        <div className="space-y-3 text-sm">
          <InviteDelivery created={created} onLeave={close} />
          <p className="text-slate-600">
            They open the link, choose a password, and join as {roleLabels[created.role].toLowerCase()}. It works once and expires on{' '}
            {formatDate(created.expiresAt, false)}.
          </p>
          <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200">
            <Link2 className="h-4 w-4 shrink-0 text-slate-400" />
            <input className="min-w-0 flex-1 bg-transparent font-mono text-xs outline-none" readOnly value={created.link} onFocus={(e) => e.target.select()} />
            <button className="btn-secondary btn-sm" onClick={copy}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-xs text-slate-500">For security this link is shown only now.{created.emailedFrom && ' You can also send it by chat if the email does not arrive.'}</p>
        </div>
      ) : (
        <form id="invite-form" onSubmit={submit} className="space-y-4">
          <Field label="Their work email" htmlFor="inv-email">
            <input id="inv-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required />
          </Field>
          <Field label="Role" htmlFor="inv-role" hint={roleHelp[role]}>
            <select id="inv-role" className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {(Object.keys(roleLabels) as Role[]).map((r) => (
                <option key={r} value={r}>
                  {roleLabels[r]}
                </option>
              ))}
            </select>
          </Field>
        </form>
      )}
    </Modal>
  );
}
