import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import {
  setup,
  as,
  ORG_A,
  ORG_B,
  OWNER_A,
  OWNER_B,
  EMP_A,
  EMP_B1,
} from '../scripts/fixtures/business-db.mjs';
const hash = (s) => createHash('sha256').update(s).digest('hex');
test('scan transactions, time and assignment checks, soft flags, rotation, durations, RLS and emergency stop', async () => {
  const db = await setup();
  try {
    const q = async (sql, args = []) => (await db.query(sql, args)).rows;
    await as(db, 'service_role');
    const manage = async (action, data, org = ORG_A, actor = OWNER_A) =>
      (
        await q('select public.manage_scan_site($1,$2,$3,$4::jsonb) id', [
          org,
          actor,
          action,
          JSON.stringify(data),
        ])
      )[0].id;
    const siteData = {
      name: 'Test',
      address: 'Synthetic street',
      site_type: 'school',
      require_cart_first: true,
      lat: 30,
      lng: -91,
      radius_m: 100,
    };
    const site = await manage('site', siteData),
      other = await manage('site', siteData, ORG_B, OWNER_B);
    await assert.rejects(manage('site', siteData, ORG_B, OWNER_A));
    const area = async (label, kind, priority) => {
      const token = randomBytes(32).toString('base64url');
      const data = {
        site_id: site,
        label,
        kind,
        sort_priority: priority,
        token_hash: hash(token),
        days_of_week: [0, 1, 2, 3, 4, 5, 6],
        min_seconds_since_prev: 20,
      };
      return { ...data, token, id: await manage('area', data) };
    };
    const cart = await area('Supplies', 'supply', 5),
      classroom = await area('Classroom', 'classroom', 2),
      baths = [];
    for (let i = 0; i < 5; i++) baths.push(await area('Bathroom ' + i, 'bathroom', i));
    const scan = async (a, device = 'd', loc = null, org = ORG_A, user = EMP_A) =>
      (
        await q('select * from public.record_scan($1,$2,$3,$4,$5,$6,$7)', [
          org,
          user,
          a.token_hash,
          hash(device),
          ...(loc || [null, null, null]),
        ])
      )[0];
    assert.equal((await scan(classroom)).result, 'rejected_not_assigned');
    assert.equal((await scan(cart, 'd', null, ORG_B, EMP_A)).area_label, null);
    const dates = (
      await q(
        "select (now() at time zone 'America/Chicago'-interval '1 hour')::text starts_at,(now() at time zone 'America/Chicago'+interval '1 hour')::text ends_at",
      )
    )[0];
    const shift = await manage('assign', { site_id: site, user_id: EMP_A, ...dates });
    await assert.rejects(manage('assign', { site_id: other, user_id: EMP_A, ...dates }));
    assert.deepEqual((await scan(classroom)).flags, ['cart_first_required']);
    assert.equal((await scan({ token_hash: hash('unknown') })).result, 'rejected_inactive');
    const today = (await q("select extract(dow from now() at time zone 'America/Chicago')::int d"))[0].d;
    await manage('schedule_area', { ...cart, days_of_week: [(today + 1) % 7] });
    assert.equal((await scan(cart)).result, 'rejected_outside_window');
    await manage('schedule_area', cart);
    const outside = (
      await q(
        "select (now() at time zone 'America/Chicago'+interval '1 hour')::time::text window_start,(now() at time zone 'America/Chicago'+interval '2 hours')::time::text window_end",
      )
    )[0];
    await manage('schedule_area', { ...cart, ...outside });
    assert.equal((await scan(cart)).result, 'rejected_outside_window');
    await manage('schedule_area', cart);
    const r = await scan(cart);
    assert.equal(r.result, 'accepted');
    assert.ok(r.flags.includes('cart_confirmed'));
    assert.equal((await scan(cart)).result, 'rejected_duplicate');
    const next = await scan(classroom, 'e', [33.12345, -90.54321, 25]);
    assert.equal(next.result, 'accepted');
    for (const flag of ['too_fast', 'out_of_sequence', 'new_device', 'far_from_site'])
      assert.ok(next.flags.includes(flag), flag);
    let last;
    for (const a of baths) last = await scan(a);
    assert.equal(last.result, 'accepted');
    assert.ok(last.flags.includes('burst'));
    const newHash = hash(randomBytes(32));
    await q('select public.rotate_site_codes($1,$2,$3,$4)', [
      ORG_A,
      OWNER_A,
      site,
      JSON.stringify([{ id: cart.id, token_hash: newHash }]),
    ]);
    assert.equal((await scan(cart)).result, 'rejected_inactive');
    assert.equal((await scan({ ...cart, token_hash: newHash })).result, 'rejected_duplicate');
    await db.exec('reset role');
    const times = await q('select * from public.scan_area_durations');
    assert.equal(times.length, 7);
    assert.equal(times.filter((x) => x.seconds == null).length, 1);
    assert.ok(times.some((x) => Number.isFinite(x.median_seconds)));
    const eventRows = await q('select * from public.scan_events');
    assert.equal(eventRows.find((x) => x.geo_lat)?.geo_lat, '33.123');
    const stored = JSON.stringify([eventRows, await q('select * from public.site_areas')]);
    for (const a of [cart, classroom, ...baths]) assert.ok(!stored.includes(a.token));
    await assert.rejects(q('delete from public.scan_events'), /append-only/);
    await assert.rejects(q('update public.scan_events set scanned_at=now()'), /append-only/);
    // Simulate an earlier accepted visit without editing any event; 30+ minutes is a valid revisit.
    const revisit = await (async () => {
      await as(db, 'service_role');
      return area('Revisit', 'other', 6);
    })();
    await db.exec('reset role');
    await q(
      "insert into public.scan_events(organization_id,user_id,site_id,area_id,assignment_id,result,scanned_at) values($1,$2,$3,$4,$5,'accepted',now()-interval '31 minutes')",
      [ORG_A, EMP_A, site, revisit.id, shift],
    );
    await as(db, 'service_role');
    assert.equal((await scan(revisit)).result, 'accepted');
    await db.exec('reset role');
    await q('update public.sites set active=false where id=$1', [site]);
    await as(db, 'service_role');
    assert.equal((await scan(classroom)).result, 'rejected_inactive');
    await db.exec('reset role');
    await q('update public.sites set active=true where id=$1', [site]);
    await q('update public.site_areas set active=false where id=$1', [cart.id]);
    await as(db, 'service_role');
    assert.equal((await scan({ ...cart, token_hash: newHash })).result, 'rejected_inactive');
    await manage('cancel', { id: shift });
    assert.equal((await scan(classroom)).result, 'rejected_not_assigned');
    for (const role of ['anon', 'service_role']) {
      await as(db, role);
      for (const table of ['sites', 'site_areas', 'site_assignments', 'scan_events', 'scan_area_durations'])
        await assert.rejects(q(`select id from public.${table}`), { code: '42501' });
    }
    await as(db, 'authenticated', OWNER_B);
    assert.deepEqual(await q('select id from public.sites'), [{ id: other }]);
    for (const t of ['site_areas', 'site_assignments', 'scan_events', 'scan_area_durations'])
      assert.deepEqual(await q(`select id from public.${t}`), []);
    await as(db, 'authenticated', OWNER_A);
    assert.deepEqual(await q('select id from public.sites'), [{ id: site }]);
    assert.ok((await q('select id from public.scan_events')).length > 10);
    assert.ok(
      (
        await q("select * from public.scan_day_events($1,(now() at time zone 'America/Chicago')::date,$2)", [
          ORG_A,
          site,
        ])
      ).some((x) => x.area_label === 'Classroom'),
    );
    await assert.rejects(q('select token_hash from public.site_areas'), { code: '42501' });
    await assert.rejects(q('select device_hash from public.scan_events'), { code: '42501' });
    await assert.rejects(scan(classroom), { code: '42501' });
    await assert.rejects(manage('site', siteData), { code: '42501' });
    await as(db, 'authenticated', EMP_B1);
    assert.deepEqual(await q('select id from public.scan_events'), []);
    await as(db, 'authenticated', EMP_A);
    assert.deepEqual(await q('select id from public.sites'), []);
    assert.ok((await q('select id from public.scan_events')).length > 10);
    await assert.rejects(q('delete from public.scan_events'), { code: '42501' });
    await db.exec('reset role; update public.owner_access_control set enabled=false');
    await as(db, 'authenticated', OWNER_A);
    assert.deepEqual(await q('select id from public.scan_events'), []);
    await as(db, 'authenticated', EMP_A);
    assert.deepEqual(await q('select id from public.scan_area_durations'), []);
    await as(db, 'service_role');
    assert.equal((await scan(classroom)).result, 'rejected_inactive');
    await assert.rejects(manage('site', siteData));
    for (let i = 0; i < 25; i++) last = await scan(classroom);
    assert.equal(last.result, 'rate_limited');
  } finally {
    await db.close();
  }
});

test('enrollment never moves a worker; an overnight window uses yesterday in the site timezone', async () => {
  const db = await setup();
  try {
    const q = async (sql, args = []) => (await db.query(sql, args)).rows;
    const employee = randomUUID();
    await q('insert into auth.users(id) values($1)', [employee]);
    const { tz, yesterday } = (
      await q(
        "select name tz,extract(dow from (now() at time zone name)::date-1)::int yesterday from pg_timezone_names where name like 'Etc/GMT%' and extract(hour from now() at time zone name) between 1 and 3 limit 1",
      )
    )[0];
    await q('update public.organizations set timezone=$1 where id=$2', [tz, ORG_A]);
    await as(db, 'service_role');
    const enroll = (org, actor) =>
      q('select public.enroll_scan_employee($1,$2,$3,$4)', [org, actor, employee, 'Fixture']);
    await assert.rejects(enroll(ORG_A, OWNER_B));
    await enroll(ORG_A, OWNER_A);
    await assert.rejects(enroll(ORG_B, OWNER_B), { code: '23505' });
    const command = async (action, fields) =>
      (
        await q('select public.manage_scan_site($1,$2,$3,$4::jsonb) id', [
          ORG_A,
          OWNER_A,
          action,
          JSON.stringify(fields),
        ])
      )[0].id;
    const site = await command('site', { name: 'Night shift', address: 'Synthetic', site_type: 'office' });
    const token = hash('night fixture');
    const schedule = {
      site_id: site,
      kind: 'other',
      label: 'Hall',
      token_hash: token,
      sort_priority: 1,
      days_of_week: [yesterday],
      min_seconds_since_prev: 20,
      window_start: '22:00',
      window_end: '06:00',
    };
    const id = await command('area', schedule);
    const times = (
      await q(
        "select (now() at time zone $1-interval '4 hours')::text starts_at,(now() at time zone $1+interval '4 hours')::text ends_at",
        [tz],
      )
    )[0];
    await command('assign', { ...times, site_id: site, user_id: employee });
    const scan = async () =>
      (
        await q('select * from public.record_scan($1,$2,$3,$4,null,null,null)', [
          ORG_A,
          employee,
          token,
          hash('device'),
        ])
      )[0].result;
    assert.equal(await scan(), 'accepted');
    await command('schedule_area', { ...schedule, id, days_of_week: [(yesterday + 1) % 7] });
    assert.equal(await scan(), 'rejected_outside_window');
    await command('edit_site', {
      site_id: site,
      name: 'Night shift',
      address: 'Synthetic',
      site_type: 'office',
      require_cart_first: false,
      active: false,
    });
    assert.equal(await scan(), 'rejected_inactive');
  } finally {
    await db.close();
  }
});
