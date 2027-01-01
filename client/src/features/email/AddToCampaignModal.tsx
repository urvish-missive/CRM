import { useState } from 'react';
import { toast } from 'sonner';
import { Field, Modal, Spinner } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { getErrorMessage } from '@/lib/utils';
import type { Campaign } from '@/types';
import { useAddCampaignContactsMutation, useGetCampaignsQuery } from './emailApi';
import { PeoplePicker, addedMessage, countOf, nobody, selectionOf, type People } from './PeoplePicker';

/** What happens to people added to this campaign. */
const nextFor = (status?: Campaign['status']) =>
  status === 'ACTIVE' ? 'They get the first email at the next sending time.' : status ? `They get the first email when you press ${status === 'DRAFT' ? 'Start' : 'Resume'} in the campaign.` : undefined;

/** Add people to a campaign: those ticked on the Contacts page (contactIds), or picked here from inside a campaign. */
export function AddToCampaignModal({ onClose, contactIds, campaign }: { onClose: () => void; contactIds?: string[]; campaign?: Campaign }) {
  const { canUseMailbox, canEdit } = usePermissions();
  const { data: campaigns = [] } = useGetCampaignsQuery(undefined, { skip: Boolean(campaign) });
  const choosable = campaigns.filter((c) => canEdit(c.ownerId) && (!c.sender || canUseMailbox(c.sender.ownerId)));
  const [campaignId, setCampaignId] = useState(campaign?.id ?? '');
  const [people, setPeople] = useState<People>(nobody);
  const [add, { isLoading }] = useAddCampaignContactsMutation();
  const target = campaign ?? choosable.find((c) => c.id === campaignId);
  const count = contactIds?.length ?? countOf(people);

  const submit = async () => {
    try {
      const r = await add({ id: campaignId, ...(contactIds ? { contactIds } : selectionOf(people)) }).unwrap();
      toast.success([addedMessage(r), r.added > 0 && nextFor(target?.status)].filter(Boolean).join(' '));
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size={contactIds ? 'md' : 'xl'}
      title={campaign ? `Add people to "${campaign.name}"` : 'Add to a campaign'}
      description={nextFor(target?.status)}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={!target || !count || isLoading} onClick={submit}>
            {isLoading && <Spinner />} Add {count || ''} {count === 1 ? 'person' : 'people'}
          </button>
        </>
      }
    >
      {contactIds ? (
        <Field label="Campaign" htmlFor="atc-campaign" hint={choosable.length ? undefined : 'You have no campaigns yet. Choose "New campaign with them" instead.'}>
          <select id="atc-campaign" className="input" value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            <option value="">Choose…</option>
            {choosable.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <PeoplePicker value={people} onChange={setPeople} />
      )}
    </Modal>
  );
}
