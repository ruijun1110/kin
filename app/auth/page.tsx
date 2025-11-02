import { redirect } from 'next/navigation';

/**
 * Redirect /auth to /oauth for backwards compatibility
 */
export default function AuthPage() {
  redirect('/oauth');
}

