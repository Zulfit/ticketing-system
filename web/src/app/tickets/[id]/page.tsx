import { Suspense } from 'react';
import { AppShell } from '@/components/app-shell';
import { TicketScreen } from '@/components/ticket-screen';

export default function TicketPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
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
