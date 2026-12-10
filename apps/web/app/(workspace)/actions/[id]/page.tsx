import { ActionDetail } from '../../../../ui/actions';
export default async function ActionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <ActionDetail id={(await params).id} />;
}
