import { NextRequest } from 'next/server';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { customersCsvResponse } from '@/lib/analytics/exports';
import { audit } from '@/lib/audit';
import { customerFilter, sortFor } from '../query';

export const dynamic = 'force-dynamic';

/** The customer list as CSV, with the page's search, tier and sort applied. */
export async function GET(req: NextRequest) {
  const ctx = await requireWorkspace();
  const q = Object.fromEntries(req.nextUrl.searchParams);
  const includeContact = canEdit(ctx.role);
  await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'customers.exported', q.tier || q.q ? `tier=${q.tier ?? 'all'} q=${q.q ?? ''}` : 'all customers', includeContact ? 'with contact details' : 'contact details masked');
  return customersCsvResponse(customerFilter(ctx.ws, q), sortFor(q.sort).sort, { includeContact, filename: `customers${q.tier ? `-${q.tier}` : ''}.csv` });
}
