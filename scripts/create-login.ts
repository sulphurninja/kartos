/**
 * Give someone a password login to an existing workspace.
 *
 *   npx tsx scripts/create-login.ts <email> <workspaceId> [role] [name]
 *
 * Creates the user (or resets the password of an existing one in that
 * workspace) and prints a generated password once. Password sign-in also
 * needs PASSWORD_LOGIN=1 on the server.
 */
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';

for (const file of ['.env.local', '.env']) {
  const p = path.join(process.cwd(), file);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m) process.env[m[1]!] ??= m[2]!.replace(/^["']|["']$/g, '');
  }
}

async function main() {
  const [email, workspaceId, role = 'admin', name] = process.argv.slice(2);
  if (!email || !workspaceId || !mongoose.isValidObjectId(workspaceId) || !['admin', 'member', 'viewer'].includes(role)) {
    console.error('Usage: npx tsx scripts/create-login.ts <email> <workspaceId> [admin|member|viewer] [name]');
    process.exit(1);
  }
  const { hashPassword, generatePassword } = await import('../src/lib/auth/password');
  const User = (await import('../src/models/User')).default;
  const Workspace = (await import('../src/models/Workspace')).default;
  await mongoose.connect(process.env.MONGODB_URI!);
  const ws = await Workspace.findById(workspaceId).select('name').lean();
  if (!ws) throw new Error('No workspace with that id.');
  const existing = await User.findOne({ email: email.toLowerCase() }).lean();
  if (existing && String(existing.workspaceId) !== workspaceId) throw new Error(`${email} already belongs to another workspace.`);
  const password = generatePassword();
  const passwordHash = await hashPassword(password);
  await User.updateOne(
    { email: email.toLowerCase() },
    { $set: { passwordHash, role, ...(name ? { name } : {}) }, $setOnInsert: { email: email.toLowerCase(), workspaceId: ws._id, providers: [] } },
    { upsert: true },
  );
  console.log(`\n${existing ? 'Password reset' : 'Login created'} in "${ws.name}" (${role})\n  email:    ${email.toLowerCase()}\n  password: ${password}\n`);
  await mongoose.disconnect();
}

main().catch((err) => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
