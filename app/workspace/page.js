import { notFound } from 'next/navigation';
import Dashboard from '../ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Example owner workspace', robots: { index: false, follow: false } };

// The original, browser-memory walkthrough. Never an authenticated owner session.
export default function Workspace() {
  if (process.env.NODE_ENV === 'production' && process.env.WORKSPACE_DEMO_ENABLED !== 'true') {
    notFound();
  }
  return <Dashboard />;
}
