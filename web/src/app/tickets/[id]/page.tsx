import { Suspense } from 'react';
import { AppShell } from '@/components/app-shell';
import { TicketScreen } from '@/components/ticket-screen';
import { TicketSkeleton } from '@/components/ui/skeleton';

export default function TicketPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<TicketSkeleton />}>
      <AppShell>
        <TicketLoader params={params} />
      </AppShell>
    </Suspense>
  );
}

async function TicketLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TicketScreen id={id} />;
}
