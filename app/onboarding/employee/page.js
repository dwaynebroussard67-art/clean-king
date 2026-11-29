import EmployeeOnboardingClient from './employee-client';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Crew onboarding',
  robots: { index: false, follow: false },
};

export default async function EmployeeOnboardingPage({ searchParams }) {
  const params = await searchParams;
  const token = typeof params?.token === 'string' ? params.token : '';
  const lang = params?.lang === 'es' ? 'es' : 'en';
  return <EmployeeOnboardingClient token={token} initialLang={lang} />;
}
