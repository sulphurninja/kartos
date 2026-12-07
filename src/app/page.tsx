import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';

/** The marketing site lives elsewhere; the app root just routes people in. */
export default async function Home() {
  const session = await getSession();
  redirect(session ? '/app' : '/login');
}
