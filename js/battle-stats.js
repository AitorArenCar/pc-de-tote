const BATTLE_STAT_STAGE_LIMIT = 6;
const BATTLE_STAGE_STATS = ['atk', 'def', 'spa', 'spd', 'spe'];

function battleStatStage(value) {
    const stage = Number(value);
    if (!Number.isInteger(stage)) return 0;
    return Math.max(-BATTLE_STAT_STAGE_LIMIT, Math.min(BATTLE_STAT_STAGE_LIMIT, stage));
}

function battleEffectiveStat(baseValue, stageValue) {
    const base = Number(baseValue);
    if (!Number.isFinite(base)) return 0;
    const stage = battleStatStage(stageValue);
    if (!stage) return base;
    return Math.max(base > 0 ? 1 : 0, Math.floor(
        stage > 0 ? base * (2 + stage) / 2 : base * 2 / (2 - stage)
    ));
}

function battleEffectivePokemon(pokemon, stages) {
    const stats = { ...pokemon.stats };
    for (const stat of BATTLE_STAGE_STATS) {
        stats[stat] = battleEffectiveStat(stats[stat], stages?.[stat]);
    }
    return { ...pokemon, stats };
}

function battlePokemonStatStages(room, participantId, pokemonId) {
    const stages = room?.data?.statStages?.[participantId]?.[pokemonId];
    return Object.fromEntries(BATTLE_STAGE_STATS.map(stat => [stat, battleStatStage(stages?.[stat])]));
}

function battleParticipantWithEffectiveSpeed(participant, room) {
    const stage = battlePokemonStatStages(room, participant.id, participant.pokemonId).spe;
    if (!stage) return participant;
    const speed = battleEffectiveStat(participant.speed, stage);
    return { ...participant, speed, total: speed + Number(participant.roll || 0), speedStage: stage };
}
