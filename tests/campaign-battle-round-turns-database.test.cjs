// PGLITE_PATH points to an extracted @electric-sql/pglite package (tested: 0.5.15).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(path.join(process.env.PGLITE_PATH, 'dist/index.cjs'));

test('battle round turns use current speed and allow each active participant to act once', async t => {
  const db = new PGlite();
  const host = '00000000-0000-0000-0000-000000000001';
  const member = '00000000-0000-0000-0000-000000000002';
  const outsider = '00000000-0000-0000-0000-000000000003';
  const first = { id: 'a', ownerUserId: host, pokemonId: 'pikachu', total: 30, side: 'master' };
  const second = { id: 'b', ownerUserId: member, pokemonId: 'eevee', total: 20, side: 'policia' };
  const third = { id: 'c', ownerUserId: host, pokemonId: 'ditto', total: 10 };
  const fourth = { id: 'd', ownerUserId: member, pokemonId: 'mudkip', total: 12 };
  const participants = [first, second, third, fourth];
  const asUser = id => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  const advance = async (room, current, next, sequence) => (
    await db.query(
      'select to_jsonb(public.campaign_battle_advance_round_turn($1, $2, $3, $4)) as result',
      [room, current, next, sequence]
    )
  ).rows[0].result.data;
  const advanceLegacy = async (room, current, next) => (
    await db.query(
      'select to_jsonb(public.campaign_battle_next_turn($1, $2, $3)) as result',
      [room, current, next]
    )
  ).rows[0].result.data;
  const shiftSpeed = async (room, participant, from, to) => {
    const step = Math.sign(to - from);
    for (let before = from; before !== to; before += step) {
      await db.query('select public.campaign_battle_set_stat_stage($1, $2, $3, $4, $5, $6)',
        [room, participant.id, participant.pokemonId, 'spe', before, before + step]);
    }
  };
  const checkTurn = (data, current, round, acted, sequence) => {
    assert.equal(data.turnParticipantId, current);
    assert.equal(data.turnRound, round);
    assert.deepEqual(data.actedParticipantIds, acted);
    assert.equal(data.turnSequence, sequence);
  };
  const roomData = async id => (await db.query('select data from public.campaign_battles where id = $1', [id])).rows[0].data;
  const makeRoom = async (data, status = 'active') => (
    await db.query(
      'insert into public.campaign_battles (host_user_id, member_user_ids, data, status) values ($1, $2, $3, $4) returning id',
      [host, [member], data, status]
    )
  ).rows[0].id;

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
    for (const name of [
      '20261215_shared_campaign_battles.sql',
      '20261215_campaign_battle_turns.sql',
      '20261216_campaign_battle_stat_stages.sql',
      '20261217_campaign_battle_round_turns.sql',
      '20261218_campaign_battle_statuses.sql'
    ]) await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations', name), 'utf8'));

    const battle = await makeRoom({ participants, weather: 'clear' });
    const duel = await makeRoom({ participants: [first, second] });
    const statusRoom = await makeRoom({ participants: [first, second] });
    const legacy = await makeRoom({
      participants: [first, second, { ...third, total: second.total }],
      turnParticipantId: 'a'
    });
    const tiedStart = await makeRoom({ participants: [second, { ...third, total: second.total }] });
    const staleRemoval = await makeRoom({
      participants: [first, second, third],
      turnParticipantId: 'b', turnRound: 2, turnSequence: 4, actedParticipantIds: ['a']
    });
    const exhaustedRemoval = await makeRoom({
      participants: [first, second, third],
      turnParticipantId: 'b', turnRound: 2, turnSequence: 5, actedParticipantIds: ['a', 'c']
    });
    const one = await makeRoom({ participants: [first] });
    const closed = await makeRoom({ participants }, 'closed');

    await t.test('rejects anonymous calls, unrelated users, closed rooms and non-owners of the current turn', async () => {
      await db.exec('set role anon');
      await assert.rejects(advance(battle, 'a', 'b', 0), /permission denied/);
      await db.exec('reset role; set role authenticated;');
      await asUser(outsider);
      await assert.rejects(advance(battle, 'a', 'b', 0), /not active or accessible/);
      await asUser(member);
      await assert.rejects(advance(battle, 'a', 'b', 0), /current Pokémon owner/);
      await asUser(host);
      await assert.rejects(advance(closed, 'a', 'b', 0), /not active or accessible/);
      await assert.rejects(advance(one, 'a', 'a', 0), /at least two/);
      assert.deepEqual(await roomData(battle), { participants, weather: 'clear' });
    });

    await t.test('reorders only the unacted Pokémon after speed updates', async () => {
      checkTurn(await advance(battle, 'a', 'b', 0), 'b', 1, ['a'], 1);
      await shiftSpeed(battle, third, 0, 25);
      await asUser(member);
      checkTurn(await advance(battle, 'b', 'd', 1), 'c', 1, ['a', 'b'], 2);
      await asUser(host);
      checkTurn(await advance(battle, 'c', 'a', 2), 'd', 1, ['a', 'b', 'c'], 3);
    });

    await t.test('starts another round at the fastest Pokémon and rejects a duplicate even if the current ID is unchanged', async () => {
      await asUser(member);
      await shiftSpeed(battle, fourth, 0, 40);
      const competing = await Promise.allSettled([
        advance(battle, 'd', 'a', 3),
        advance(battle, 'd', 'c', 3)
      ]);
      assert.equal(competing.filter(entry => entry.status === 'fulfilled').length, 1);
      assert.equal(competing.find(entry => entry.status === 'rejected').reason.code, '40001');
      const data = await roomData(battle);
      checkTurn(data, 'd', 2, [], 4);
      assert.deepEqual(data.participants, participants);
      assert.equal(data.weather, 'clear');
      assert.deepEqual(data.statStages, { c: { ditto: { spe: 25 } }, d: { mudkip: { spe: 40 } } });
      checkTurn(await advance(battle, 'd', 'a', 4), 'c', 2, ['d'], 5);
    });

    await t.test('gives the newly fastest Pokémon the first turn of the next round in a duel', async () => {
      await asUser(host);
      checkTurn(await advance(duel, 'a', 'b', 0), 'b', 1, ['a'], 1);
      await asUser(member);
      await shiftSpeed(duel, second, 0, 11);
      checkTurn(await advance(duel, 'b', 'a', 1), 'b', 2, [], 2);
      checkTurn(await advance(duel, 'b', 'a', 2), 'a', 2, ['b'], 3);
    });

    await t.test('uses requested ties and preserves legacy clients with an untracked current turn', async () => {
      await asUser(host);
      checkTurn(await advanceLegacy(legacy, 'a', 'c'), 'c', 1, ['a'], 1);
      checkTurn(await advanceLegacy(legacy, 'c', 'a'), 'b', 1, ['a', 'c'], 2);
      checkTurn(await advance(tiedStart, 'c', 'not-an-eligible-id', 0), 'b', 1, ['c'], 1);
      checkTurn(await advance(tiedStart, 'b', 'not-an-eligible-id', 1), 'b', 2, [], 2);
    });

    await t.test('reconciles removing the current Pokémon and advances from the remaining unacted entry', async () => {
      await db.query('select public.campaign_battle_remove_participant($1, $2)', [staleRemoval, 'b']);
      await assert.rejects(advance(staleRemoval, 'b', 'c', 4), { code: '40001' });
      checkTurn(await advance(staleRemoval, 'c', 'a', 4), 'a', 3, [], 5);
    });

    await t.test('normalizes an exhausted active set after the last unacted Pokémon is removed', async () => {
      await db.query('select public.campaign_battle_remove_participant($1, $2)', [exhaustedRemoval, 'b']);
      checkTurn(await advance(exhaustedRemoval, 'a', 'c', 5), 'c', 3, ['a'], 6);
    });

    await t.test('keeps opponent-applied counters private and ticks simultaneous states independently', async () => {
      const apply = (participant, condition, turns, room = statusRoom, pokemonId = participant.pokemonId) =>
        db.query('select public.campaign_battle_set_status($1, $2, $3, $4, $5)',
          [room, participant.id, pokemonId, condition, turns]);
      const advanceWithStatuses = async (current, next, sequence) => (
        await db.query('select public.campaign_battle_advance_turn_with_statuses($1, $2, $3, $4) as result',
          [statusRoom, current, next, sequence])
      ).rows[0].result;

      await asUser(outsider);
      await assert.rejects(apply(first, 'burn', 1), /not active or accessible/);
      await asUser(host);
      await assert.rejects(apply(first, 'burn', 1), /opposing team/);
      await assert.rejects(apply(second, 'burn', 1, statusRoom, 'old-pokemon'), /opposing team/);
      await assert.rejects(apply(second, 'burn', 0), /positive number/);
      await apply(second, 'poison', 1);
      await apply(second, 'toxic', 1);
      await apply(second, 'toxic', 2);
      assert.deepEqual((await roomData(statusRoom)).participantStatuses, { b: ['poison', 'toxic'] });
      assert.equal((await roomData(duel)).participantStatuses, undefined);
      await assert.rejects(db.query('select turns_left from public.campaign_battle_statuses'), /permission denied/);
      assert.deepEqual((await advanceWithStatuses('a', 'b', 0)).ongoing, []);

      await asUser(member);
      await assert.rejects(db.query('select turns_left from public.campaign_battle_statuses'), /permission denied/);
      const firstTick = await advanceWithStatuses('b', 'a', 1);
      assert.deepEqual(firstTick.cured, ['poison']);
      assert.deepEqual(firstTick.ongoing, ['toxic']);
      assert.deepEqual(firstTick.room.data.participantStatuses, { b: ['toxic'] });
      await assert.rejects(advanceWithStatuses('b', 'a', 1), { code: '40001' });
      await asUser(host);
      await advanceLegacy(statusRoom, 'a', 'b');
      await asUser(member);
      const secondTick = await advanceWithStatuses('b', 'a', 3);
      assert.deepEqual(secondTick.cured, ['toxic']);
      assert.deepEqual(secondTick.ongoing, []);
      assert.equal(secondTick.room.data.participantStatuses, undefined);

      await apply(first, 'sleep', 3);
      await asUser(host);
      await db.query('select public.campaign_battle_remove_participant($1, $2)', [statusRoom, 'a']);
      assert.equal((await roomData(statusRoom)).participantStatuses, undefined);
    });
  } finally {
    await db.close();
  }
});
