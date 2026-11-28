export function postLoginDestination({ isOwner, activeEmployee }) {
  if (isOwner === true) return '/owner';
  if (activeEmployee === true) return '/crew/scan';
  return '/not-approved';
}

export async function signedInDestination(client, userId, preferCrew = false) {
  if (!client || typeof userId !== 'string' || userId.length === 0) return '/not-approved';
  try {
    const { data: owner, error: ownerError } = await client
      .from('owner_memberships')
      .select('user_id')
      .eq('user_id', userId)
      .eq('active', true)
      .eq('role', 'owner')
      .limit(1)
      .maybeSingle();
    if (ownerError) return '/not-approved';
    if (owner && !preferCrew) return postLoginDestination({ isOwner: true, activeEmployee: false });

    const { data: employee, error: employeeError } = await client
      .from('employee_memberships')
      .select('active')
      .eq('user_id', userId)
      .maybeSingle();
    if (employeeError) return '/not-approved';
    if (employee?.active === true) return '/crew/scan';
    return postLoginDestination({ isOwner: !!owner, activeEmployee: false });
  } catch {
    return '/not-approved';
  }
}
