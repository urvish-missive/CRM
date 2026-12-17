import { formatDelay } from '@/lib/utils';
import type { Campaign, TriggerType } from '@/types';
import { useGetListsQuery } from '@/features/lists/listsApi';
import { useGetTagsQuery } from '@/features/contacts/contactsApi';

export const isAutomatic = (c: Pick<Campaign, 'triggerType'>) => c.triggerType != null;

export const TRIGGER_OPTIONS: { value: TriggerType; label: string }[] = [
  { value: 'LIST_JOINED', label: 'Someone joins a list' },
  { value: 'TAG_ADDED', label: 'Someone gets a tag' },
  { value: 'CONTACT_CREATED', label: 'Any new contact is added' },
];

/** One line saying who gets a campaign and when, e.g. "Automatic · 2 days after joining Newsletter". */
export function useAudienceLabel() {
  const { data: lists = [] } = useGetListsQuery();
  const { data: tags = [] } = useGetTagsQuery();
  return (c: Pick<Campaign, 'triggerType' | 'triggerValue' | 'delayMinutes' | 'list' | '_count' | 'recipients'>) => {
    if (!c.triggerType) {
      if (c.list) return `Once · to ${c.list.name}`;
      const peopleCount = c._count?.recipients ?? c.recipients?.length ?? 0;
      if (peopleCount > 0) return `Once · to ${peopleCount} ${peopleCount === 1 ? 'person' : 'people'}`;
      return 'Once · no recipients chosen';
    }
    const when = c.delayMinutes > 0 ? `${formatDelay(c.delayMinutes)} after` : 'Right after';
    if (c.triggerType === 'CONTACT_CREATED') return `Automatic · ${when.toLowerCase()} a contact is added`;
    if (c.triggerType === 'LIST_JOINED') {
      const name = lists.find((l) => l.id === c.triggerValue)?.name;
      return `Automatic · ${when.toLowerCase()} joining ${name ? `“${name}”` : 'a list'}`;
    }
    const tag = tags.find((t) => t.id === c.triggerValue)?.name;
    return `Automatic · ${when.toLowerCase()} getting the tag ${tag ? `“${tag}”` : ''}`.trim();
  };
}
