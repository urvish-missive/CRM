import { PageHeader } from '@/components/ui';
import { MessagesTable } from './MessagesTable';

export default function ActivityPage() {
  return (
    <>
      <PageHeader title="Activity" description="Every email your campaigns have sent" />
      <MessagesTable pollingInterval={20_000} />
    </>
  );
}
