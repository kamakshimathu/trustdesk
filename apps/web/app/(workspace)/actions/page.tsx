import { Actions } from '../../../ui/actions';
export default async function ActionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status } = await searchParams;
  return (
    <Actions
      initialStatus={
        status &&
        ['approval_required', 'approved', 'rejected', 'executed'].includes(
          status,
        )
          ? status
          : ''
      }
    />
  );
}
