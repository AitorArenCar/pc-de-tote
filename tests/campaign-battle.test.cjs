const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../js/campaign-tools.js'),
  'utf8'
);

function battleHelpers(db) {
  const context = {
    db,
    cap: value => value ? value[0].toUpperCase() + value.slice(1) : '',
    linkedPokemon: pokemon => db.filter(entry =>
      entry.id === pokemon.id ||
      (pokemon.linkGroupId && entry.linkGroupId === pokemon.linkGroupId)
    )
  };
  return vm.runInNewContext(
    `${source}\n({ battleEligiblePokemon, battleReplacementOptions, battleTurnState, battleCanAdvanceTurn, renumberMasterDuplicates, normalizeBattleParticipants, battleParticipantLabel, battleAssignedSide, battleOrderParticipants, battleSpeedDoubles })`,
    context
  );
}

test('Police can select active team members and their linked forms only', () => {
  const db = [
    { id: 'active', name: 'pikachu', inTeam: true, linkGroupId: 'forms' },
    { id: 'linked', name: 'raichu', linkGroupId: 'forms' },
    { id: 'other', name: 'eevee', inTeam: false },
    { id: 'standalone', name: 'snorlax', inTeam: true }
  ];
  const { battleEligiblePokemon } = battleHelpers(db);

  assert.deepEqual(
    Array.from(battleEligiblePokemon('policia'), pokemon => pokemon.id),
    ['active', 'linked', 'standalone']
  );
  assert.deepEqual(
    Array.from(battleEligiblePokemon('master'), pokemon => pokemon.id),
    ['active', 'linked', 'other', 'standalone']
  );
});

test('replacement choices include only eligible Pokémon not already in battle', () => {
  const db = [
    { id: 'active', name: 'pikachu', inTeam: true, linkGroupId: 'forms' },
    { id: 'linked', name: 'raichu', linkGroupId: 'forms' },
    { id: 'other', name: 'eevee', inTeam: false },
    { id: 'standalone', name: 'snorlax', inTeam: true },
    { id: 'free', name: 'charmander', inTeam: true }
  ];
  const participants = [
    { id: 'current', side: 'policia', pokemonId: 'active' },
    { id: 'other-player', side: 'policia', pokemonId: 'standalone' }
  ];
  const { battleReplacementOptions } = battleHelpers(db);

  assert.deepEqual(
    Array.from(battleReplacementOptions(participants[0], participants), pokemon => pokemon.id),
    ['linked', 'free']
  );
});

test('Master duplicate numbers stay grouped by Pokémon and close gaps after removal', () => {
  const participants = [
    { id: 'raikou-1', side: 'master', dexId: 243 },
    { id: 'raikou-2', side: 'master', dexId: 243 },
    { id: 'police-raikou', side: 'policia', dexId: 243 },
    { id: 'entei', side: 'master', dexId: 244 }
  ];
  const { renumberMasterDuplicates } = battleHelpers([]);

  renumberMasterDuplicates(participants);
  assert.deepEqual(
    participants.map(participant => participant.copyNumber || null),
    [1, 2, null, 1]
  );
  participants.splice(0, 1);
  renumberMasterDuplicates(participants);
  assert.equal(participants[0].copyNumber, 1);
  assert.equal(participants[2].copyNumber, 1);
});

test('unsupported participant sides are normalized before rendering', () => {
  const participants = [{ side: 'enemy', dexId: 243, realName: 'Raikou' }];
  const { normalizeBattleParticipants } = battleHelpers([]);

  normalizeBattleParticipants(participants);
  assert.equal(participants[0].side, 'master');
  assert.equal(participants[0].copyNumber, 1);
});

test('participant label shows nickname, real species, and Master copy number', () => {
  const { battleParticipantLabel } = battleHelpers([]);
  assert.deepEqual(
    { ...battleParticipantLabel({
      side: 'master',
      nickname: 'Rayo',
      realName: 'Raikou',
      copyNumber: 2
    }) },
    { primary: 'Rayo', secondary: 'Raikou #2' }
  );
  assert.deepEqual(
    { ...battleParticipantLabel({
      side: 'master',
      realName: 'Raikou',
      copyNumber: 1
    }) },
    { primary: 'Raikou #1', secondary: '' }
  );
  assert.deepEqual(
    { ...battleParticipantLabel({
      side: 'policia',
      realName: 'Pikachu',
      copyNumber: 9
    }) },
    { primary: 'Pikachu', secondary: '' }
  );
});

test('Master assignments determine each player team with safe defaults', () => {
  const { battleAssignedSide } = battleHelpers([]);
  const room = {
    host_user_id: 'host',
    member_user_ids: ['player'],
    team_assignments: { host: 'policia', player: 'master' }
  };

  assert.equal(battleAssignedSide(room, 'host'), 'policia');
  assert.equal(battleAssignedSide(room, 'player'), 'master');
  assert.equal(battleAssignedSide({ host_user_id: 'host' }, 'host'), 'master');
  assert.equal(battleAssignedSide({ host_user_id: 'host' }, 'player'), 'policia');
});

test('battle order uses total speed and detects double-or-greater speed matchups', () => {
  const participants = [
    { id: 'half', nickname: 'Half', total: 60 },
    { id: 'fast', nickname: 'Fast', total: 120 },
    { id: 'near', nickname: 'Near', total: 61 },
    { id: 'third', nickname: 'Third', total: 40 },
    { id: 'zero', nickname: 'Zero', total: 0 }
  ];
  const { battleOrderParticipants, battleSpeedDoubles } = battleHelpers([]);
  const ordered = battleOrderParticipants(participants);

  assert.deepEqual(
    Array.from(ordered, participant => participant.id),
    ['fast', 'near', 'half', 'third', 'zero']
  );
  assert.deepEqual(
    Array.from(battleSpeedDoubles(ordered[0], ordered), participant => participant.id),
    ['half', 'third']
  );
});

test('new battles start with the fastest Pokémon and existing battles retain the current turn', () => {
  const participants = [
    { id: 'slow', total: 10 },
    { id: 'fast', total: 30 },
    { id: 'middle', total: 20 }
  ];
  const { battleOrderParticipants, battleTurnState } = battleHelpers([]);
  const ordered = battleOrderParticipants(participants);

  const fresh = battleTurnState({ data: {} }, ordered);
  assert.equal(fresh.round, 1);
  assert.equal(fresh.sequence, 0);
  assert.equal(fresh.current.id, 'fast');
  assert.equal(fresh.next.id, 'middle');
  assert.equal(battleTurnState({ data: { turnParticipantId: 'middle' } }, ordered).current.id, 'middle');
  assert.equal(battleTurnState({ data: { turnParticipantId: 'removed' } }, ordered).current.id, 'fast');
  assert.equal(battleTurnState({ data: {} }, [ordered[0]]).next, undefined);
});

test('speed changes skip Pokémon that have acted until the next round', () => {
  const { battleTurnState } = battleHelpers([]);
  const first = { id: 'first', total: 30 };
  const boosted = { id: 'boosted', total: 40 };
  const last = { id: 'last', total: 10 };
  const reordered = [boosted, first, last];
  const room = {
    data: { turnRound: 3, turnSequence: 6, turnParticipantId: 'boosted', actedParticipantIds: ['first'] }
  };
  const turn = battleTurnState(room, reordered);
  assert.equal(turn.current.id, 'boosted');
  assert.equal(turn.next.id, 'last');
  assert.equal(turn.round, 3);
  assert.equal(turn.sequence, 6);
  assert.deepEqual([...turn.acted], ['first']);

  const end = { data: { ...room.data, turnParticipantId: 'last', actedParticipantIds: ['first', 'boosted'] } };
  assert.equal(battleTurnState(end, reordered).next.id, 'boosted');

  const twoLeft = battleTurnState(room, [boosted, first]);
  assert.equal(twoLeft.current.id, 'boosted');
  assert.equal(twoLeft.next.id, 'boosted');
});

test('removing the current Pokémon selects an unacted one or opens the next round', () => {
  const { battleTurnState } = battleHelpers([]);
  const ordered = [{ id: 'fast', total: 30 }, { id: 'slow', total: 10 }];
  const room = { data: { turnRound: 2, turnParticipantId: 'removed', actedParticipantIds: ['fast'] } };
  assert.equal(battleTurnState(room, ordered).current.id, 'slow');
  room.data.actedParticipantIds.push('slow');
  const restarted = battleTurnState(room, ordered);
  assert.equal(restarted.round, 3);
  assert.equal(restarted.current.id, 'fast');
  assert.equal(restarted.next.id, 'slow');
  assert.equal(restarted.acted.size, 0);
});

test('only the current Pokémon owner or the Master can advance a turn', () => {
  const { battleCanAdvanceTurn } = battleHelpers([]);
  const room = { host_user_id: 'master-user' };
  const currentParticipant = { ownerUserId: 'player-user' };

  assert.equal(battleCanAdvanceTurn(room, 'player-user', currentParticipant), true);
  assert.equal(battleCanAdvanceTurn(room, 'master-user', currentParticipant), true);
  assert.equal(battleCanAdvanceTurn(room, 'other-user', currentParticipant), false);
  assert.equal(battleCanAdvanceTurn(room, 'player-user', null), false);
});

test('session reset clears stale battle room and invitee UI', () => {
  const elements = {
    battleRoomList: { innerHTML: '<button>stale room</button>', querySelectorAll: () => [] },
    battleInviteeList: { innerHTML: '<span>stale invitee</span>', querySelectorAll: () => [] },
    createBattleBtn: { disabled: true, textContent: '' },
    battleLobby: { hidden: true },
    battleRoomView: { hidden: false }
  };
  const context = {
    document: { getElementById: id => elements[id] || null },
    console
  };
  const result = vm.runInNewContext(`${source}
    campaignBattleRooms = [{ id: 'old-room' }];
    pendingBattleInvitees = [{ id: 'old-player', email: 'old@example.test' }];
    activeBattleRoom = { id: 'old-room' };
    resetCampaignBattleSession();
    ({
      rooms: document.getElementById('battleRoomList').innerHTML,
      invitees: document.getElementById('battleInviteeList').innerHTML,
      createDisabled: document.getElementById('createBattleBtn').disabled,
      createText: document.getElementById('createBattleBtn').textContent,
      lobbyHidden: document.getElementById('battleLobby').hidden,
      roomHidden: document.getElementById('battleRoomView').hidden
    });
  `, context);

  assert.match(result.rooms, /No hay salas activas/);
  assert.equal(result.invitees, '');
  assert.equal(result.createDisabled, true);
  assert.equal(result.createText, 'Crear sala');
  assert.equal(result.lobbyHidden, false);
  assert.equal(result.roomHidden, true);
});
