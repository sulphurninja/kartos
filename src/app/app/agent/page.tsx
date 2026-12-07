import * as G from '@/components/brand/glyphs';
import mongoose from 'mongoose';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { claudeAvailable } from '@/lib/ai/claude';
import { listMoves } from '@/lib/agent/facts';
import { BRAND } from '@/lib/brand';
import Store from '@/models/Store';
import MoveDecision from '@/models/MoveDecision';
import { Button, Card, Kbd, LinkTabs, Notice, PageHeader } from '@/components/ui/kit';
import { Hl } from '@/components/ui/story';
import { MovesList } from '@/components/agent/MovesList';
import { Chat } from '@/components/agent/Chat';

export const metadata = { title: 'Agent' };
export const dynamic = 'force-dynamic';

export default async function AgentPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireWorkspace();
  const { tab: rawTab } = await searchParams;
  const tab = rawTab === 'moves' ? 'moves' : 'chat';
  const [moves, aiReady, store, recent] = await Promise.all([
    listMoves(ctx.workspaceId),
    claudeAvailable(ctx.workspaceId),
    Store.findOne({ workspaceId: ctx.ws, uninstalledAt: { $exists: false } }).select('name shop').lean(),
    MoveDecision.find({ workspaceId: new mongoose.Types.ObjectId(ctx.workspaceId) }).sort({ decidedAt: -1 }).limit(10).lean(),
  ]);
  const editable = canEdit(ctx.role);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={G.Agent}
        title="Agent"
        description={<>Ask anything about your store, or decide on what the agent noticed. {moves.length ? <><Hl tone="brand">{moves.length} move{moves.length === 1 ? '' : 's'}</Hl> waiting for you.</> : 'No moves waiting right now.'} Nothing changes until you approve it.</>}
      >
        <LinkTabs active={tab} items={[{ id: 'chat', label: 'Ask', href: '/app/agent' }, { id: 'moves', label: 'Moves', href: '/app/agent?tab=moves', count: moves.length }]} />
      </PageHeader>

      {tab === 'chat' ? (
        aiReady ? (
          <Chat canAct={editable} storeName={store?.name ?? store?.shop} />
        ) : (
          <Notice tone="warning" title="Connect Claude to chat with the agent" action={<Button href="/app/integrations" variant="primary">Open Integrations</Button>}>
            The chat runs on Claude. Add your Anthropic API key in Integrations, or ask your {BRAND.name} admin to set a platform key. Moves below still work without it.
          </Notice>
        )
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div>
            <p className="mb-3 flex flex-wrap items-center gap-1.5 text-[12.5px] text-ink-3">Keyboard: <Kbd>j</Kbd><Kbd>k</Kbd> move, <Kbd>a</Kbd> approve, <Kbd>d</Kbd> dismiss for 30 days.</p>
            <MovesList moves={moves} keyboard canAct={editable} />
          </div>
          <Card title="Recent decisions" pad={false}>
            {recent.length === 0 ? <p className="px-5 py-6 text-[13px] text-ink-3">No decisions yet.</p> : (
              <ul>
                {recent.map((d) => (
                  <li key={String(d._id)} className="flex items-center gap-2 border-b border-line px-5 py-2.5 text-[12.5px] last:border-0">
                    <span className={d.decision === 'approved' ? 'font-medium text-success-text' : 'text-ink-3'}>{d.decision === 'approved' ? 'Approved' : 'Dismissed'}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-2">{d.moveId}</span>
                    {d.result?.href && <a href={d.result.href} className="text-brand">Open</a>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
