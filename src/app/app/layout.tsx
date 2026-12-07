import { redirect } from 'next/navigation';
import mongoose from 'mongoose';
import { getSession } from '@/lib/session';
import { dbConnect } from '@/lib/db';
import Store from '@/models/Store';
import Workspace from '@/models/Workspace';
import { Sidebar } from '@/components/shell/Sidebar';
import { Topbar } from '@/components/shell/Topbar';
import { Toaster } from '@/components/ui/toast';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect('/login?next=/app');

  await dbConnect();
  const ws = new mongoose.Types.ObjectId(session.workspaceId);
  const [workspace, stores] = await Promise.all([
    Workspace.findById(ws).select('name').lean(),
    Store.find({ workspaceId: ws, uninstalledAt: { $exists: false } }).select('name shop').limit(5).lean(),
  ]);

  return (
    <div className="flex min-h-screen">
      <Sidebar
        workspaceName={workspace?.name ?? 'Workspace'}
        userName={session.name}
        userEmail={session.email}
        role={session.role ?? 'owner'}
        live={stores.length > 0}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar storeName={stores[0]?.name ?? stores[0]?.shop} live={stores.length > 0} />
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 pb-20 pt-7 lg:px-8">{children}</main>
      </div>
      <Toaster />
    </div>
  );
}
