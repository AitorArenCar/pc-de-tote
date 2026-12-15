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

test('battle stage multipliers use the base value and never change the saved stats', () => {
    const ctx = setup();
    const pokemon = { stats: { hp: 20, atk: 11, def: 20, spa: 24, spd: 100, spe: 30 } };
    const stages = { hp: 6, atk: 1, def: -1, spa: 7, spd: -7, spe: 0 };
    const effective = ctx.battleEffectivePokemon(pokemon, stages);

    assert.deepEqual({ ...effective.stats }, { hp: 20, atk: 16, def: 13, spa: 108, spd: 22, spe: 30 });
    assert.deepEqual(pokemon.stats, { hp: 20, atk: 11, def: 20, spa: 24, spd: 100, spe: 30 });
    assert.equal(ctx.battleEffectiveStat(20, 7), 90);
    assert.equal(ctx.battleEffectiveStat(2, -15), 1);
    assert.equal(ctx.battleEffectiveStat(20, 0.5), 20);
});

test('damage and STAB use temporary stats and boost-dependent moves use positive stages', () => {
    const ctx = setup();
    const pokemon = { types: ['water', 'psychic'], stats: { atk: 10, spa: 20 } };
    const stages = { atk: 1, spa: -1, spe: 8 };
    const effective = ctx.battleEffectivePokemon(pokemon, stages);

    const physical = { id: 'waterfall', power: 80, class: 'physical', type: 'water' };
    const special = { id: 'psychic', power: 90, class: 'special', type: 'psychic' };
    const storedPower = { ...special, id: 'stored-power' };
    assert.equal(ctx.calculateMoveDamage(pokemon, physical).damage, 17);
    assert.equal(ctx.calculateMoveDamage(effective, physical, stages).damage, 25);
    assert.equal(ctx.calculateMoveDamage(effective, special, stages).damage, 22);
    const result = ctx.calculateMoveDamage(effective, storedPower, stages);
    assert.equal(result.damage, 22);
    assert.match(result.description, /9 niveles positivos · Potencia 200/);
    assert.ok(ctx.calculateMoveDamage(pokemon, storedPower).table.length);
});

test('speed stages change upcoming turns and doubling only for the matching Pokémon and room', () => {
    const ctx = setup();
    const a = { id: 'a', pokemonId: 'pikachu', speed: 20, roll: 4, total: 24 };
    const b = { id: 'b', pokemonId: 'eevee', speed: 25, roll: 4, total: 29 };
    const room = { data: { turnParticipantId: 'b', statStages: { a: { pikachu: { spe: 7 } } } } };
    const entrants = [a, b];
    const orderedIds = (pokemon, battle) => Array.from(ctx.battleOrderParticipants(pokemon, battle), entry => entry.id);
    const ordered = ctx.battleOrderParticipants(entrants, room);

    assert.deepEqual(orderedIds(entrants, room), ['a', 'b']);
    assert.equal(ordered[0].speed, 90);
    assert.equal(ordered[0].total, 94);
    assert.equal(ctx.battleSpeedDoubles(ordered[0], ordered)[0].id, 'b');
    assert.equal(ctx.battleCurrentTurnParticipantId(room, ordered), 'b');
    assert.equal(ctx.battleNextTurnParticipantId(ordered, 'b'), 'a');
    assert.deepEqual(orderedIds(entrants, { data: {} }), ['b', 'a']);
    assert.deepEqual(orderedIds([{ ...a, pokemonId: 'raichu' }, b], room), ['b', 'a']);
    assert.equal(a.speed, 20);
    assert.equal(a.total, 24);
});
