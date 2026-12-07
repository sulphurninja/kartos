import * as G from '@/components/brand/glyphs';
import { redirect } from 'next/navigation';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { Button, PageHeader } from '@/components/ui/kit';
import { SegmentBuilder } from '../SegmentBuilder';

export const metadata = { title: 'New segment' };
export const dynamic = 'force-dynamic';

export default async function NewSegmentPage() {
  const ctx = await requireWorkspace();
  if (!canEdit(ctx.role)) redirect('/app/segments');
  return (
    <div>
      <PageHeader icon={G.Segments} eyebrow="Segments" title="New segment" description="Pick the rules. The count on the right updates as you go." actions={<Button href="/app/segments" variant="ghost">Cancel</Button>} />
      <SegmentBuilder initial={{ name: '', match: 'all', rules: [] }} canEdit />
    </div>
  );
}
