// Never guess a different franchise when an explicit selection isn't visible.
export function selectedOrganization(orgs, requested) {
  if (!Array.isArray(orgs)) return null;
  const active = orgs.filter((o) => o?.status === 'active');
  if (requested != null) return active.find((o) => o.id === requested)?.id ?? null;
  return active.map((o) => o.id).sort()[0] ?? null;
}
export async function ownerOrganizations(client, user) {
  const { data, error } = await client
    .from('owner_memberships')
    .select('organizations!inner(id,name,slug,status)')
    .eq('user_id', user.id)
    .eq('active', true)
    .eq('role', 'owner')
    .eq('organizations.status', 'active')
    .order('organization_id');
  return error ? [] : (data || []).map((m) => m.organizations);
}
