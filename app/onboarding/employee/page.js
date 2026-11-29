import Link from 'next/link';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Employee onboarding', robots: { index:false, follow:false } };
export default function Page() { return <main className="public-main"><h1>Employee onboarding</h1><p>Ask your supervisor for a fresh private onboarding link. Do not send tax or banking details by email.</p><Link href="/">Back to home</Link></main>; }
