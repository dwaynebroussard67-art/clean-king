import PublicHeader from '../public/header';
import { signOut } from '../owner/actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Access not approved', robots: { index: false, follow: false } };

export default function NotApprovedPage() {
  return (
    <div className="public-page">
      <PublicHeader showLanguageSwitch={false} />
      <main className="public-main">
        <div className="public-card">
          <div className="mini-label">ACCOUNT ACCESS</div>
          <h1>Access is not approved.</h1>
          <p className="public-intro">This account is not an approved owner account or an active employee account. Contact the business owner if you believe this is an error.</p>
          <form action={signOut}>
            <button className="btn light" type="submit">Sign out</button>
          </form>
        </div>
      </main>
    </div>
  );
}
