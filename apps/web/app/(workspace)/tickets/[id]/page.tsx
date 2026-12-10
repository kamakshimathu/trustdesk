import { TicketDetail } from '../../../../ui/ticket-detail';
export default async function TicketPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <TicketDetail id={(await params).id} />;
}
