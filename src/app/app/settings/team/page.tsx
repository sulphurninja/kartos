import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canAdmin } from '@/lib/auth/guard';
import User from '@/models/User';
import Invite from '@/models/Invite';
import { Badge, Card, DataTable } from '@/components/ui/kit';
import { ActionButton, ActionForm, Dialog, Field, Input, Select, SubmitButton, btnClass } from '@/components/ui/forms';
import { SettingsHeader } from '@/components/settings/SettingsTabs';
import { changeRole, inviteMember, removeMember, revokeInvite } from '../actions';

export const metadata = { title: 'Team · Settings' };
export const dynamic = 'force-dynamic';

const ROLE_HELP: Record<string, string> = {
  owner: 'Everything, including owners and billing',
  admin: 'Integrations, team, rules',
  member: 'Run journeys, campaigns, segments; export contacts',
  viewer: 'Read only; contacts masked',
};
const ROLES = ['owner', 'admin', 'member', 'viewer'];
const date = (d?: Date) => (d ? new Date(d).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }) : '–');

export default async function TeamPage() {
  const ctx = await requireWorkspace();
  const admin = canAdmin(ctx.role);
  const [members, invites] = await Promise.all([
    User.find({ workspaceId: ctx.ws }).sort({ createdAt: 1 }).select('email name role lastLoginAt createdAt').lean(),
    Invite.find({ workspaceId: ctx.ws, acceptedAt: null }).sort({ createdAt: -1 }).lean(),
  ]);
  const roleOptions = (ctx.role === 'owner' ? ROLES : ROLES.slice(1)).map((r) => ({ value: r, label: r[0]!.toUpperCase() + r.slice(1) }));
  const now = Date.now();
  const appUrl = (process.env.APP_URL ?? '').replace(/\/$/, '');

  return (
    <div className="flex flex-col gap-6">
      <SettingsHeader
        active="team"
        description={<>Who can see and change this workspace. Invited people join when they first sign in with the invited email{appUrl ? <> at <span className="font-mono">{appUrl}/login</span></> : ''}.</>}
        actions={admin ? (
          <Dialog title="Invite a teammate" description="They join this workspace the first time they sign in with this email (Google or Zaptick)." trigger={<button type="button" className={btnClass('primary', 'md')}><G.Team className="size-3.5" />Invite</button>}>
            <ActionForm action={inviteMember} className="flex flex-col gap-4" resetOnSuccess>
              <Field label="Email"><Input name="email" type="email" required placeholder="name@brand.com" /></Field>
              <Field label="Role" hint="Admins manage integrations and the team. Members do the day-to-day work."><Select name="role" defaultValue="member" options={roleOptions.filter((r) => r.value !== 'owner')} /></Field>
              <SubmitButton>Send invite</SubmitButton>
            </ActionForm>
          </Dialog>
        ) : undefined}
      />

      <Card title="Members" pad={false}>
        <DataTable
          rows={members}
          rowKey={(u) => String(u._id)}
          columns={[
            { key: 'n', label: 'Person', render: (u) => <div><p className="font-medium">{u.name || u.email}{String(u._id) === ctx.userId && <span className="ml-1.5 text-[12px] font-normal text-ink-3">(you)</span>}</p><p className="text-[12px] text-ink-3">{u.email}</p></div> },
            {
              key: 'r', label: 'Role', render: (u) => admin && (u.role !== 'owner' || ctx.role === 'owner') ? (
                <ActionForm action={changeRole.bind(null, String(u._id))} className="flex items-center gap-2">
                  <Select name="role" defaultValue={u.role} options={roleOptions} className="h-8 w-32" aria-label="Role" />
                  <SubmitButton size="sm" variant="secondary">Save</SubmitButton>
                </ActionForm>
              ) : <span title={ROLE_HELP[u.role]}><Badge tone={u.role === 'owner' ? 'brand' : 'neutral'}>{u.role}</Badge></span>,
            },
            { key: 'l', label: 'Last sign-in', render: (u) => <span className="text-ink-2">{date(u.lastLoginAt)}</span> },
            { key: 'x', label: '', align: 'right', render: (u) => admin && String(u._id) !== ctx.userId && (u.role !== 'owner' || ctx.role === 'owner')
              ? <ActionButton action={removeMember.bind(null, String(u._id))} variant="danger" confirm={`Remove ${u.email} from this workspace?`}>Remove</ActionButton> : null },
          ]}
        />
      </Card>

      <Card title="Pending invites" pad={false}>
        <DataTable
          rows={invites}
          rowKey={(i) => String(i._id)}
          empty="No pending invites."
          columns={[
            { key: 'e', label: 'Email', render: (i) => i.email },
            { key: 'r', label: 'Role', render: (i) => <Badge>{i.role}</Badge> },
            { key: 'x', label: 'Expires', render: (i) => new Date(i.expiresAt).getTime() < now ? <Badge tone="warning">Expired</Badge> : <span className="text-ink-2">{date(i.expiresAt)}</span> },
            { key: 'a', label: '', align: 'right', render: (i) => admin ? <span className="flex justify-end gap-2">
              {new Date(i.expiresAt).getTime() < now && <ActionForm action={inviteMember} className="contents"><input type="hidden" name="email" value={i.email} /><input type="hidden" name="role" value={i.role} /><SubmitButton size="sm" variant="secondary">Renew</SubmitButton></ActionForm>}
              <ActionButton action={revokeInvite.bind(null, String(i._id))} variant="ghost">Revoke</ActionButton>
            </span> : null },
          ]}
        />
      </Card>

      <Card title="What each role can do">
        <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-[100px_1fr]">
          {ROLES.map((r) => <div key={r} className="contents"><dt className="font-medium capitalize">{r}</dt><dd className="text-ink-2">{ROLE_HELP[r]}</dd></div>)}
        </dl>
      </Card>
    </div>
  );
}
