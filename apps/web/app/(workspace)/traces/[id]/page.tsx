import { TraceDetail } from '../../../../ui/traces';
export default async function TracePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <TraceDetail id={(await params).id} />;
}
