import { useState } from 'react';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { usePermissions } from '@/hooks/usePermissions';
import { getErrorMessage } from '@/lib/utils';
import type { Campaign } from '@/types';
import { useCreateCampaignMutation, useDeleteCampaignMutation, usePauseCampaignMutation, useStartCampaignMutation } from './emailApi';
import { toDrafts } from './EmailsEditor';
import { scheduleSummary } from './schedule';

/** Start, pause, copy and delete, shared by the campaigns table and the campaign page. */
export function useCampaignActions() {
  const [startCampaign] = useStartCampaignMutation();
  const [pauseCampaign] = usePauseCampaignMutation();
  const [deleteCampaign] = useDeleteCampaignMutation();
  const [createCampaign] = useCreateCampaignMutation();
  const { canUseMailbox } = usePermissions();
  const [busyId, setBusyId] = useState<string | null>(null);

  /** Runs one action and reports how it went; true when it worked. */
  const run = async (c: Campaign, action: () => Promise<unknown>, ok: string) => {
    setBusyId(c.id);
    try {
      await action();
      toast.success(ok);
      return true;
    } catch (err) {
      toast.error(getErrorMessage(err));
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const start = async (c: Campaign) => {
    const draft = c.status === 'DRAFT';
    const ok = await confirmDialog(
      draft
        ? {
            title: `Start "${c.name}"?`,
            message: `The first email goes to ${c.stats.enrolled} ${c.stats.enrolled === 1 ? 'person' : 'people'}, ${scheduleSummary(c)}. Follow-ups go only to people who did not reply.`,
            confirmLabel: 'Start campaign',
            danger: false,
          }
        : { title: `Resume "${c.name}"?`, message: 'Sending picks up where it stopped.', confirmLabel: 'Resume', danger: false },
    );
    return ok && run(c, () => startCampaign(c.id).unwrap(), draft ? 'Campaign started' : 'Campaign resumed');
  };

  const pause = (c: Campaign) => run(c, () => pauseCampaign(c.id).unwrap(), 'Campaign paused');

  const remove = async (c: Campaign) =>
    (await confirmDialog({ title: `Delete "${c.name}"?`, message: "Its tag goes from the contacts too, so they show as not in a campaign. Emails already sent stay in their history." })) &&
    run(c, () => deleteCampaign(c.id).unwrap(), 'Campaign deleted');

  /** A new draft with the same emails and schedule, without people or a start date. */
  const duplicate = (c: Campaign) =>
    run(
      c,
      () =>
        createCampaign({
          name: `Copy of ${c.name}`.slice(0, 150),
          // A teammate's mailbox can't be used for your own copy.
          senderId: c.sender?.active && canUseMailbox(c.sender.ownerId) ? c.senderId : null,
          sendDays: c.sendDays,
          sendFrom: c.sendFrom,
          sendTo: c.sendTo,
          timezone: c.timezone,
          steps: toDrafts(c.steps),
        }).unwrap(),
      'Copy created as a draft',
    );

  return { start, pause, remove, duplicate, busyId };
}
