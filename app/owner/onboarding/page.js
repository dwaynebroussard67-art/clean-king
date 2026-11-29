/**
 * Owner onboarding checklist (WP-G4).
 * Shows tiered onboarding fields from the manifest, with status per tier.
 * Tier 0/1: owner can propose values. Tier 2: secure entry via encrypted vault.
 */

import Link from 'next/link';
import { redirect } from 'next/navigation';
import PublicHeader from '../../public/header';
import { ownerLoginEnabled, sessionClient } from '../../../lib/server/supabase';
import { fieldsByTier, TIER } from '../../../lib/onboarding/manifest.mjs';
import OnboardingClient from './onboarding-client';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Onboarding checklist', robots: { index: false, follow: false } };

async function getTenantId(client, user) {
  if (!client || !user) return null;
  const { data } = await client
    .from('owner_memberships')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('role', 'owner')
    .eq('active', true)
    .limit(1);
  if (data?.length > 0) return data[0].organization_id;
  return null;
}

export default async function OnboardingPage() {
  if (!ownerLoginEnabled()) redirect('/owner/login');

  const client = await sessionClient();
  if (!client) redirect('/owner/login');

  const { data: { user } = {}, error } = await client.auth.getUser();
  if (error || !user) redirect('/owner/login');

  const tenantId = await getTenantId(client, user);
  if (!tenantId) redirect('/not-approved');

  const publicFields = fieldsByTier(TIER.PUBLIC);
  const delegatedFields = fieldsByTier(TIER.DELEGATED);
  const sensitiveFields = fieldsByTier(TIER.SENSITIVE);

  return (
    <div className="public-page">
      <PublicHeader showLanguageSwitch={false} />
      <main className="public-main">
        <div className="public-card">
          <Link className="back-link" href="/owner">← Owner inbox</Link>
          <div className="mini-label">OWNER WORKSPACE · ONBOARDING VAULT</div>
          <h1>Onboarding checklist</h1>
          <p className="public-intro">
            Provide your business information tier by tier. Tier 0 is public data already on your listings; Tier 1 is delegated data you confirm; Tier 2 is sensitive data you (or your employees) enter securely.
          </p>

          <section className="onboarding-tier">
            <h2>Tier 0 — Public (from your listings)</h2>
            <p className="muted">These fields are public and can be confirmed without additional verification.</p>
            {publicFields.map((f) => (
              <div key={f.key} className="onboarding-field">
                <label>{f.label.en}</label>
                <span className="tier-badge tier-0">0</span>
              </div>
            ))}
          </section>

          <section className="onboarding-tier">
            <h2>Tier 1 — Delegated (you confirm)</h2>
            <p className="muted">Review and confirm business and team values before they become active.</p>
            {delegatedFields.map((f) => (
              <div key={f.key} className="onboarding-field">
                <label>{f.label.en}</label>
                <span className="tier-badge tier-1">1</span>
              </div>
            ))}
          </section>

          <section className="onboarding-tier">
            <h2>Tier 2 — Sensitive (encrypted vault)</h2>
            <p className="muted">Never imported. You or your employees enter these values directly into the encrypted vault. Plaintext is never stored.</p>
            {sensitiveFields.map((f) => (
              <div key={f.key} className="onboarding-field">
                <label>{f.label.en}</label>
                <span className="tier-badge tier-2">2</span>
              </div>
            ))}
            <p className="public-intro">
              Owner secrets (SSN, EIN, bank) are entered on your authenticated session. Employee secrets (SSN, ID, direct deposit) are collected through one-time links sent directly to each employee.
            </p>
          </section>

          <OnboardingClient />
        </div>
      </main>
    </div>
  );
}
