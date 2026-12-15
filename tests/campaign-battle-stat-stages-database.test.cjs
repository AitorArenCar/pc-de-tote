// PGLITE_PATH points to an extracted @electric-sql/pglite package (tested: 0.5.15).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(path.join(process.env.PGLITE_PATH, 'dist/index.cjs'));
const statStagesMigration = '20261216_campaign_battle_stat_stages.sql';
const migrationSql = name => fs.readFileSync(path.join(__dirname, '../supabase/migrations', name), 'utf8');

test('battle stat stages are atomic, owner-scoped and separate from saved Pokémon', async t => {
  const db = new PGlite();
  const host = '00000000-0000-0000-0000-000000000001';
  const member = '00000000-0000-0000-0000-000000000002';
  const outsider = '00000000-0000-0000-0000-000000000003';
  const room = '00000000-0000-0000-0000-000000000010';
  const otherRoom = '00000000-0000-0000-0000-000000000020';
  const closedRoom = '00000000-0000-0000-0000-000000000030';
  const participants = [
    { id: 'host-slot', ownerUserId: host, pokemonId: 'host-pokemon', side: 'master', speed: 20, roll: 4, total: 24 },
    { id: 'member-slot', ownerUserId: member, pokemonId: 'member-pokemon', side: 'policia', speed: 12, roll: 5, total: 17 }
  ];
  const originalRoom = { participants, turnParticipantId: 'member-slot', weather: 'clear' };
  const savedBox = {
    entries: [
      { id: 'member-pokemon', name: 'pikachu', inTeam: true, stats: { atk: 15, spe: 12 } },
      { id: 'member-alternate', name: 'raichu', inTeam: true, stats: { atk: 20, spe: 17 } }
    ]
  };
  const asUser = id => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  const stage = async (stat, before, after, { inRoom = room, slot = 'member-slot', pokemon = 'member-pokemon' } = {}) => (
    await db.query(
      'select to_jsonb(public.campaign_battle_set_stat_stage($1, $2, $3, $4, $5, $6)) as result',
      [inRoom, slot, pokemon, stat, before, after]
    )
  ).rows[0].result;
  const roomData = async (id = room) => (
    await db.query('select data from public.campaign_battles where id = $1', [id])
  ).rows[0].data;

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table auth.users(id uuid primary key, email text not null);
      create table public.poke_boxes(user_id uuid not null, data jsonb not null);
      create publication supabase_realtime;
    `);
    for (const [id, label] of [[host, 'host'], [member, 'member'], [outsider, 'outsider']]) {
      await db.query('insert into auth.users values ($1, $2)', [id, `aitorarencar-${label}@example.invalid`]);
    }
    for (const migration of [
      '20261215_shared_campaign_battles.sql',
      '20261215_campaign_battle_replacement.sql',
      '20261215_campaign_battle_turns.sql',
      statStagesMigration
    ]) {
      await db.exec(migrationSql(migration));
    }
    await db.query('insert into public.poke_boxes values ($1, $2)', [member, savedBox]);
    for (const [id, status] of [[room, 'active'], [otherRoom, 'active'], [closedRoom, 'closed']]) {
      await db.query(
        'insert into public.campaign_battles (id, host_user_id, member_user_ids, data, status) values ($1, $2, $3, $4, $5)',
        [id, host, [member], originalRoom, status]
      );
    }

    await t.test('rejects anonymous access, outsiders, closed rooms and editing another owner', async () => {
      await db.exec('set role anon');
      await assert.rejects(stage('atk', 0, 1), /permission denied/);
      await db.exec('reset role; set role authenticated;');
      await asUser(outsider);
      await assert.rejects(stage('atk', 0, 1), /not active or accessible/);
      await asUser(host);
      await assert.rejects(stage('atk', 0, 1), /another player/);
      await asUser(member);
      await assert.rejects(stage('atk', 0, 1, { inRoom: closedRoom }), /not active or accessible/);
      await assert.rejects(stage('atk', 0, 1, { slot: 'missing' }), /participant not found/);
      await assert.rejects(stage('atk', 0, 1, { pokemon: 'member-alternate' }), /Pokémon changed/);
      assert.deepEqual(await roomData(), originalRoom);
    });

    await t.test('restricts stat keys and requires one step per request', async () => {
      await assert.rejects(stage('hp', 0, 1), /Invalid battle stat/);
      await assert.rejects(stage(null, 0, 1), /Invalid battle stat/);
      await assert.rejects(stage('atk', null, 1), /Invalid battle stat stage/);
      await assert.rejects(stage('atk', 0, null), /Invalid battle stat stage/);
      await assert.rejects(stage('atk', 0, 2), /must change by one/);
      await assert.rejects(stage('atk', -2147483648, 2147483647), /must change by one/);
    });

    await t.test('updates only this Pokémon in this room and treats the same retry as a no-op', async () => {
      const updated = await stage('atk', 0, 1);
      assert.deepEqual(updated.data, {
        ...originalRoom, statStages: { 'member-slot': { 'member-pokemon': { atk: 1 } } }
      });
      assert.deepEqual(await stage('atk', 0, 1), updated);
      assert.deepEqual(await roomData(otherRoom), originalRoom);
      await asUser(host);
      const hostUpdate = await stage('atk', 0, -1, { slot: 'host-slot', pokemon: 'host-pokemon' });
      assert.deepEqual(hostUpdate.data.statStages['member-slot'], { 'member-pokemon': { atk: 1 } });
      assert.deepEqual(hostUpdate.data.statStages['host-slot'], { 'host-pokemon': { atk: -1 } });
      await asUser(member);
    });

    await t.test('permits stages beyond six in both directions and preserves them when reapplied', async () => {
      const inputs = { inRoom: otherRoom };
      for (let before = 0; before < 7; before++) {
        await stage('atk', before, before + 1, inputs);
        await stage('spe', -before, -before - 1, inputs);
      }
      const modified = await roomData(otherRoom);
      assert.deepEqual(modified.statStages['member-slot']['member-pokemon'], { atk: 7, spe: -7 });
      await db.exec('reset role');
      await db.exec(migrationSql(statStagesMigration));
      await db.exec('set role authenticated');
      assert.deepEqual(await roomData(otherRoom), modified);
      const updated = await stage('atk', 7, 8, inputs);
      assert.equal(updated.data.statStages['member-slot']['member-pokemon'].atk, 8);
    });

    await t.test('rejects a stale change to the same stat and merges changes to separate stats', async () => {
      // PGlite serializes statements. These operations still use the same originally observed stage.
      const competing = await Promise.allSettled([stage('spe', 0, 1), stage('spe', 0, -1)]);
      assert.equal(competing.filter(result => result.status === 'fulfilled').length, 1);
      assert.match(competing.find(result => result.status === 'rejected').reason.message, /stage changed/);
      await Promise.all([stage('def', 0, 1), stage('spd', 0, -1)]);
      const stages = (await roomData()).statStages['member-slot']['member-pokemon'];
      assert.deepEqual(stages, { atk: 1, spe: stages.spe, def: 1, spd: -1 });
      assert.ok(Math.abs(stages.spe) === 1);
      await stage('def', 1, 0);
      assert.equal((await roomData()).statStages['member-slot']['member-pokemon'].def, undefined);
    });

    await t.test('turns preserve stages and replacement isolates the other Pokémon', async () => {
      const stages = (await roomData()).statStages;
      await db.query('select public.campaign_battle_next_turn($1, $2, $3)', [room, 'member-slot', 'host-slot']);
      assert.deepEqual((await roomData()).statStages, stages);
      await db.query('select public.campaign_battle_replace_participant($1, $2, $3)', [room, 'member-slot', 'member-alternate']);
      await assert.rejects(stage('atk', 1, 2), /Pokémon changed/);
      const swapped = await stage('atk', 0, -1, { pokemon: 'member-alternate' });
      assert.deepEqual(swapped.data.statStages['member-slot'], {
        'member-pokemon': stages['member-slot']['member-pokemon'],
        'member-alternate': { atk: -1 }
      });
      assert.equal(swapped.data.turnParticipantId, 'host-slot');
      assert.equal(swapped.data.participants[1].speed, 17);
      assert.equal(swapped.data.participants[1].total, 22);
      await stage('atk', -1, 0, { pokemon: 'member-alternate' });
      assert.equal((await roomData()).statStages['member-slot']['member-alternate'], undefined);
      await db.exec('reset role');
      assert.deepEqual((await db.query('select data from public.poke_boxes')).rows, [{ data: savedBox }]);
    });
  } finally {
    await db.close();
  }
});
