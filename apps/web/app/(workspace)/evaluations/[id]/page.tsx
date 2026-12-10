import { EvaluationDetail } from '../../../../ui/evaluations';
export default async function EvaluationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <EvaluationDetail id={(await params).id} />;
}
