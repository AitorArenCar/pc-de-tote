const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup() {
    const ctx = vm.createContext({ calcDamageTier: power => power > 50 ? 2 : 1, DAMAGE_TIER_MAP: {} });
    for (const file of ['battle-stats.js', 'moves.js', 'campaign-tools.js']) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'), ctx);
    }
    return ctx;
}

test('battle modifiers add signed points without changing the saved stats', () => {
    const ctx = setup();
    const pokemon = { stats: { hp: 20, atk: 11, def: 20, spa: 24, spd: 100, spe: 30 } };
    const modifiers = { hp: 6, atk: 12, def: -3, spa: 7, spd: -107, spe: 0 };
    const effective = ctx.battleEffectivePokemon(pokemon, modifiers);

    assert.deepEqual({ ...effective.stats }, { hp: 20, atk: 23, def: 17, spa: 31, spd: -7, spe: 30 });
    assert.deepEqual(pokemon.stats, { hp: 20, atk: 11, def: 20, spa: 24, spd: 100, spe: 30 });
    assert.equal(ctx.battleEffectiveStat(20, 7), 27);
    assert.equal(ctx.battleEffectiveStat(2, -15), -13);
    assert.equal(ctx.battleEffectiveStat(20, 0.5), 20);
    assert.equal(ctx.battleStatModifier(-12), -12);
    assert.equal(ctx.formatBattleStatModifier(12), '+12');
    assert.match(ctx.formatBattleStatModifier(-3), /^[-−]3$/);
});

test('damage and STAB use modified stats while Stored Power retains its example table', () => {
    const ctx = setup();
    const pokemon = { types: ['water', 'psychic'], stats: { atk: 10, spa: 20 } };
    const modifiers = { atk: 12, spa: -3, spe: 8 };
    const effective = ctx.battleEffectivePokemon(pokemon, modifiers);

    const physical = { id: 'waterfall', power: 80, class: 'physical', type: 'water' };
    const special = { id: 'psychic', power: 90, class: 'special', type: 'psychic' };
    const storedPower = { ...special, id: 'stored-power' };
    assert.equal(ctx.calculateMoveDamage(pokemon, physical).damage, 17);
    assert.equal(ctx.calculateMoveDamage(effective, physical).damage, 35);
    assert.equal(ctx.calculateMoveDamage(effective, special).damage, 28);
    assert.equal(ctx.calculateStab(effective, physical).bonus, 11);
    assert.equal(ctx.calculateStab(effective, special).bonus, 9);

    const baseExamples = ctx.calculateMoveDamage(pokemon, storedPower).table;
    const result = ctx.calculateMoveDamage(effective, storedPower, modifiers);
    assert.equal(result.damage, null);
    assert.equal(result.isVariablePower, true);
    assert.deepEqual(Array.from(result.table, row => row.boosts), Array.from(baseExamples, row => row.boosts));
    assert.deepEqual(Array.from(result.table, row => row.daño), Array.from(baseExamples, row => row.daño - 4));
});

test('signed speed modifiers change turns and doubling only for the matching Pokémon and room', () => {
    const ctx = setup();
    const a = { id: 'a', pokemonId: 'pikachu', speed: 20, roll: 4, total: 24 };
    const b = { id: 'b', pokemonId: 'eevee', speed: 25, roll: 4, total: 29 };
    const room = {
        data: { turnParticipantId: 'b', statStages: { a: { pikachu: { spe: 40 } }, b: { eevee: { spe: -3 } } } }
    };
    const entrants = [a, b];
    const orderedIds = (pokemon, battle) => Array.from(ctx.battleOrderParticipants(pokemon, battle), entry => entry.id);
    const ordered = ctx.battleOrderParticipants(entrants, room);

    assert.deepEqual(orderedIds(entrants, room), ['a', 'b']);
    assert.equal(ordered[0].speed, 60);
    assert.equal(ordered[0].total, 64);
    assert.equal(ordered[1].speed, 22);
    assert.equal(ordered[1].total, 26);
    assert.equal(ctx.battleSpeedDoubles(ordered[0], ordered)[0].id, 'b');
    assert.equal(ctx.battleCurrentTurnParticipantId(room, ordered), 'b');
    assert.equal(ctx.battleNextTurnParticipantId(ordered, 'b'), 'a');
    assert.deepEqual(orderedIds(entrants, { data: {} }), ['b', 'a']);
    assert.deepEqual(orderedIds([{ ...a, pokemonId: 'raichu' }, b], room), ['b', 'a']);
    assert.equal(a.speed, 20);
    assert.equal(a.total, 24);
    assert.equal(b.speed, 25);
    assert.equal(b.total, 29);
});
