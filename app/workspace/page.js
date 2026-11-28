import { notFound } from 'next/navigation';
import { previewEnabled } from '../../lib/preview-gate.mjs';
export const dynamic='force-dynamic';
import Dashboard from '../ui';

export const metadata = { title: 'Example owner workspace', robots: { index: false } };

// The original, browser-memory walkthrough. Never an authenticated owner session.
export default function Workspace() { if (!previewEnabled(process.env,'DEMO_WORKSPACE_ENABLED')) notFound(); return <Dashboard />; }
