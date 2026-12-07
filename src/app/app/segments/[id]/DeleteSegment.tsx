'use client';

import { useRouter } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/ui/forms';
import { deleteSegment } from '../actions';

export function DeleteSegment({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <ActionForm action={deleteSegment.bind(null, id)} confirm={`Delete “${name}”? Campaigns already sent are not affected.`} refresh={false} onDone={(r) => { if (r.ok) router.push('/app/segments'); }}>
      <SubmitButton variant="danger" size="sm">Delete segment</SubmitButton>
    </ActionForm>
  );
}
