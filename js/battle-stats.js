const BATTLE_MODIFIABLE_STATS = ['atk', 'def', 'spa', 'spd', 'spe'];

function battleStatModifier(value) {
    const modifier = Number(value);
    return Number.isSafeInteger(modifier) ? modifier : 0;
}

function formatBattleStatModifier(value) {
    if (value > 0) return `+${value}`;
    if (value < 0) return `−${Math.abs(value)}`;
    return '0';
}

function battleEffectiveStat(baseValue, modifier) {
    const base = Number(baseValue);
    return (Number.isFinite(base) ? base : 0) + battleStatModifier(modifier);
}

function battleEffectivePokemon(pokemon, modifiers) {
    const stats = { ...pokemon.stats };
    for (const stat of BATTLE_MODIFIABLE_STATS) {
        stats[stat] = battleEffectiveStat(stats[stat], modifiers?.[stat]);
    }
    return { ...pokemon, stats };
}

function battlePokemonStatModifiers(room, participantId, pokemonId) {
    const modifiers = room?.data?.statStages?.[participantId]?.[pokemonId];
    return Object.fromEntries(BATTLE_MODIFIABLE_STATS.map(stat => [stat, battleStatModifier(modifiers?.[stat])]));
}

function battleParticipantWithEffectiveSpeed(participant, room) {
    const speedModifier = battlePokemonStatModifiers(room, participant.id, participant.pokemonId).spe;
    if (!speedModifier) return participant;
    const speed = battleEffectiveStat(participant.speed, speedModifier);
    const total = battleEffectiveStat(participant.total, speedModifier);
    return { ...participant, baseSpeed: participant.speed, speed, total, speedModifier };
}
