import Form from './employee-form';
export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };
export default function Page() {
  return <Form />;
}
