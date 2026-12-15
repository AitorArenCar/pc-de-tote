// supabase.js
(() => {
  // TODO: Rellena con tus valores reales
  const SUPABASE_URL = 'https://pvpklqdzvmvhaspsnirm.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB2cGtscWR6dm12aGFzcHNuaXJtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTU2MDAxMTQsImV4cCI6MjA3MTE3NjExNH0.FPlgajGCF5Y7akqaAuRoVsR67iidFOf2luUhDiYtTQ8';

  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  window.sb = sb; // expón para que el resto pueda usarlo

  // === Helpers Auth ===
async function signUp(email, password) {
  const { data, error } = await sb.auth.signUp({ email, password });
  if (error) {
    console.error('SIGNUP error:', error); // 👈 aquí verás más info en la consola del navegador
    throw error;
  }
  console.log('SIGNUP ok:', data);
  return data;
}

async function signIn(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    console.error('SIGNIN error:', error); // 👈 lo mismo para login
    throw error;
  }
  console.log('SIGNIN ok:', data);
  return data;
}

  async function signOut() {
    await sb.auth.signOut();
  }
async function getUser() {
  // 1) mira la sesión guardada (no llama a red si no hay)
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;

  // 2) valida/refresca el usuario (aquí sí puede ir a red)
  const { data, error } = await sb.auth.getUser();
  if (error) return null;
  return data.user || null;
}

  // === Helpers Storage: subir imagen de fondo ===
  // Guarda en: images/backgrounds/<userId>/<uuid>.png
  async function uploadBg(file) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const name = crypto.randomUUID() + '.' + (file.name.split('.').pop() || 'png');
    const path = `backgrounds/${user.id}/${name}`;
    const { error } = await sb.storage.from('images').upload(path, file, {
      upsert: false,
      cacheControl: '31536000',
      contentType: file.type || 'image/png'
    });
    if (error) throw error;
    const { data: pub } = sb.storage.from('images').getPublicUrl(path);
    return pub.publicUrl;
  }

  // === Helpers DB: poke_boxes ===
  // Cada fila de poke_boxes representa una caja. boxId actualiza una caja concreta;
  // si no existe, se inserta una caja nueva para el usuario.
  async function saveBox(payload, name = 'Mi caja', boxId = null, expectedRevision = 0) {
    const { data, error } = await sb.rpc('save_box_v2', {
      p_box_id: boxId ? String(boxId) : null,
      p_data: payload,
      p_name: name,
      p_expected_revision: expectedRevision
    });
    if (error) throw error;
    return data;
  }
  async function loadBox(boxId = null) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');

    if (boxId) {
      const { data, error } = await sb
        .from('poke_boxes')
        .select('id, name, data, updated_at')
        .eq('user_id', user.id)
        .eq('id', boxId)
        .maybeSingle();
      if (error) throw error;
      return data;
    }

    const { data, error } = await sb
      .from('poke_boxes')
      .select('id, name, data, updated_at')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data; // puede ser null si aún no hay caja
  }

  async function listBoxes() {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const { data, error } = await sb
      .from('poke_boxes')
      .select('id, name, data, updated_at')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function listUserBoxes(userId) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    if (!userId) return [];

    const { data, error } = await sb
      .from('poke_boxes')
      .select('id, name, data, updated_at')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function renameBox(boxId, name) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const { data, error } = await sb
      .from('poke_boxes')
      .update({ name, updated_at: new Date().toISOString() })
      .eq('id', boxId)
      .eq('user_id', user.id)
      .select('id, name, data, updated_at')
      .single();
    if (error) throw error;
    return data;
  }

  async function getBoxById(boxId) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    if (!boxId) return null;

    const { data, error } = await sb
      .from('poke_boxes')
      .select('id, user_id, name, data, updated_at')
      .eq('id', boxId)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async function createBoxBackup(payload, reason = 'manual') {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');

    const { data, error } = await sb
      .from('poke_box_backups')
      .insert({
        user_id: user.id,
        user_email: user.email,
        name: `Backup ${new Date().toLocaleString('es-ES')}`,
        reason,
        data: payload,
        device_id: payload?.deviceId || null
      })
      .select('id, created_at')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async function listBoxBackups(limit = 20) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');

    const { data, error } = await sb
      .from('poke_box_backups')
      .select('id, name, reason, created_at, data')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data || [];
  }

  // === Helpers DB: usuarios (para búsqueda de compañeros) ===
  async function listUsers() {
    const currentUser = await getUser();
    if (!currentUser) throw new Error('Debes iniciar sesión');
    
    // Obtener todos los usuarios excepto el actual
    const { data, error } = await sb
      .from('auth.users')
      .select('id, email')
      .neq('id', currentUser.id);
    
    // Si hay error al acceder a auth.users, usar tabla alternativa
    if (error) {
      // Fallback: listar usuarios con cajas
      const { data: boxes, error: boxError } = await sb
        .from('poke_boxes')
        .select('user_id, user_email')
        .neq('user_id', currentUser.id)
        .limit(100);
      
      if (boxError) throw boxError;
      const seen = new Set();
      return (boxes || [])
        .filter(b => {
          if (!b.user_id || seen.has(b.user_id)) return false;
          seen.add(b.user_id);
          return true;
        })
        .map(b => ({ id: b.user_id, email: b.user_email }));
    }
    
    return data || [];
  }

  // === Helpers DB: trades (intercambios) ===
  async function createTrade(tradeData) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');

    const row = {
      initiator_id: user.id,
      initiator_email: user.email,
      target_user_id: tradeData.targetUserId,
      initiator_pokemon_id: tradeData.initiatorPokemonId,
      target_pokemon_id: tradeData.targetPokemonId,
      initiator_box_id: tradeData.initiatorBoxId || tradeData.initiator_pokemon_data?.__cloudBoxId || null,
      target_box_id: tradeData.targetBoxId || tradeData.target_pokemon_data?.__cloudBoxId || null,
      initiator_pokemon_data: tradeData.initiator_pokemon_data || null,
      target_pokemon_data: tradeData.target_pokemon_data || null,
      status: 'pending', // global status (kept for backward compat)
      receiver_status: 'pending',
      initiator_status: 'pending',
      created_at: new Date().toISOString()
    };

    const { data, error } = await sb.rpc('create_trade_v3', { p_trade: row });

    if (error) throw error;
    return data;
  }

  async function getPendingTrades() {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');

    // Devuelve solicitudes relevantes para el usuario: como receptor (receiver_status pending)
    // o como iniciador (initiator_status pending). Excluimos completadas.
    const { data, error } = await sb
      .from('trades')
      .select('*')
      .or(
        `and(target_user_id.eq.${user.id},receiver_status.eq.pending),and(initiator_id.eq.${user.id},initiator_status.eq.pending)`
      )
      .eq('status', 'pending')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data || [];
  }

  async function getUserTrades({ includeClosed = false, limit = 50 } = {}) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');

    let q = sb
      .from('trades')
      .select('*')
      .or(`target_user_id.eq.${user.id},initiator_id.eq.${user.id}`)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (!includeClosed) q = q.eq('status', 'pending');

    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  }

  async function acceptBoxTrade(tradeId) {
    const { data, error } = await sb.rpc('accept_box_trade_v3', { p_trade_id: tradeId });
    if (error) throw error;
    return data;
  }

  async function rejectTrade(tradeId) {
    const { data, error } = await sb.rpc('reject_trade_v2', { p_trade_id: String(tradeId) });
    if (error) throw error;
    return data;
  }
  async function getTradeById(tradeId) {
    const { data, error } = await sb
      .from('trades')
      .select('*')
      .eq('id', tradeId)
      .single();

    if (error) throw error;
    return data;
  }

  // Suscripción en tiempo real a cambios en la tabla trades
  async function subscribeTrades(onEvent) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');

    const channel = sb
      .channel(`public:trades:${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trades' }, (payload) => {
        try {
          const row = payload.new || payload.old || {};
          if (row.initiator_id === user.id || row.target_user_id === user.id) {
            onEvent(payload);
          }
        } catch (e) { console.error('subscribeTrades handler error', e); }
      })
      .subscribe();

    return {
      channel,
      unsubscribe: async () => {
        try { await sb.removeChannel(channel); } catch (e) { console.warn('removeChannel failed', e); }
      }
    };
  }

  async function subscribeBoxChanges(onEvent) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');

    const channel = sb
      .channel(`public:poke_boxes:${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'poke_boxes',
          filter: `user_id=eq.${user.id}`
        },
        (payload) => {
          try {
            onEvent(payload);
          } catch (e) {
            console.error('subscribeBoxChanges handler error', e);
          }
        }
      )
      .subscribe();

    return {
      channel,
      unsubscribe: async () => {
        try { await sb.removeChannel(channel); } catch (e) { console.warn('removeChannel failed', e); }
      }
    };
  }

  async function listCampaignBattles() {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const { data, error } = await sb
      .from('campaign_battles')
      .select('id, host_user_id, member_user_ids, host_email, team_assignments, data, status, created_at, updated_at')
      .eq('status', 'active')
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function createCampaignBattle(memberUserIds, teamAssignments) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const invitees = [...new Set((memberUserIds || []).map(String))]
      .filter(id => id && id !== user.id);
    if (!invitees.length) throw new Error('Invita al menos a otro jugador');
    const { data, error } = await sb
      .from('campaign_battles')
      .insert({
        host_user_id: user.id,
        member_user_ids: invitees,
        host_email: user.email || '',
        team_assignments: teamAssignments,
        data: { participants: [] },
        status: 'active'
      })
      .select('id, host_user_id, member_user_ids, host_email, team_assignments, data, status, created_at, updated_at')
      .single();
    if (error) throw error;
    return data;
  }

  async function setCampaignBattleTeams(battleId, teamAssignments) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const { data, error } = await sb.rpc('campaign_battle_set_teams', {
      p_battle_id: battleId,
      p_team_assignments: teamAssignments
    });
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  }

  async function addCampaignBattleParticipant(battleId, participant) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const { data, error } = await sb.rpc('campaign_battle_add_participant', {
      p_battle_id: battleId,
      p_participant: participant
    });
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  }

  async function removeCampaignBattleParticipant(battleId, participantId) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const { data, error } = await sb.rpc('campaign_battle_remove_participant', {
      p_battle_id: battleId,
      p_participant_id: participantId
    });
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  }

  async function replaceCampaignBattleParticipant(battleId, participantId, pokemonId) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const { data, error } = await sb.rpc('campaign_battle_replace_participant', {
      p_battle_id: battleId,
      p_participant_id: participantId,
      p_pokemon_id: pokemonId
    });
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  }

  async function nextCampaignBattleTurn(battleId, currentParticipantId, nextParticipantId, expectedSequence) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const args = {
      p_battle_id: battleId,
      p_expected_turn_id: currentParticipantId,
      p_next_turn_id: nextParticipantId,
      p_expected_sequence: expectedSequence
    };
    const { data, error } = await sb.rpc('campaign_battle_advance_turn_with_statuses', args);
    if (!error) return data;
    if (error.code !== 'PGRST202' && error.code !== '42883') throw error;

    const previous = await sb.rpc('campaign_battle_advance_round_turn', args);
    if (previous.error?.code === 'PGRST202' || previous.error?.code === '42883') {
      throw new Error('Este servidor todavía no tiene activado el seguimiento de rondas.');
    }
    if (previous.error) throw previous.error;
    return { room: Array.isArray(previous.data) ? previous.data[0] : previous.data, ongoing: [], cured: [] };
  }

  async function setCampaignBattleStatus(battleId, participantId, pokemonId, condition, turns) {
    const { data, error } = await sb.rpc('campaign_battle_set_status', {
      p_battle_id: battleId,
      p_participant_id: participantId,
      p_pokemon_id: pokemonId,
      p_condition: condition,
      p_turns: turns
    });
    if (error?.code === 'PGRST202' || error?.code === '42883') {
      throw new Error('Este servidor todavía no tiene activados los estados de combate.');
    }
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  }

  async function setCampaignBattleStatStage(battleId, participantId, pokemonId, stat, expectedStage, stage) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const { data, error } = await sb.rpc('campaign_battle_set_stat_stage', {
      p_battle_id: battleId,
      p_participant_id: participantId,
      p_pokemon_id: pokemonId,
      p_stat: stat,
      p_expected_stage: expectedStage,
      p_stage: stage
    });
    if (error?.code === 'PGRST202' || error?.code === '42883') {
      throw new Error('Este servidor todavía no tiene activados los cambios de estadísticas en batalla.');
    }
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  }

  async function closeCampaignBattle(battleId) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    const { data, error } = await sb
      .from('campaign_battles')
      .update({ status: 'closed', updated_at: new Date().toISOString() })
      .eq('id', battleId)
      .eq('host_user_id', user.id)
      .eq('status', 'active')
      .select('id, host_user_id, member_user_ids, host_email, team_assignments, data, status, created_at, updated_at')
      .single();
    if (error) throw error;
    return data;
  }

  async function subscribeCampaignBattles(onEvent, onError = error => console.error(error)) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    let resolveReady;
    let rejectReady;
    let readySettled = false;
    let removed = false;
    const ready = new Promise((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    const channel = sb
      .channel(`public:campaign_battles:${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'campaign_battles' }, payload => {
        const row = payload.new || payload.old || {};
        if (row.host_user_id === user.id || row.member_user_ids?.includes(user.id)) onEvent(payload);
      })
      .subscribe((status, error) => {
        if (status === 'SUBSCRIBED' && !readySettled) {
          readySettled = true;
          resolveReady();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          const subscriptionError = error || new Error(`Realtime de batallas: ${status}`);
          if (!readySettled) {
            readySettled = true;
            rejectReady(subscriptionError);
          } else {
            onError(subscriptionError);
          }
        }
      });
    return {
      channel,
      ready,
      unsubscribe: async () => {
        if (removed) return;
        removed = true;
        if (!readySettled) {
          readySettled = true;
          rejectReady(new Error('La suscripción de batalla se cerró antes de conectarse'));
        }
        try { await sb.removeChannel(channel); } catch (e) { console.warn('removeChannel failed', e); }
      }
    };
  }

  // expone helpers
  window.Supa = { 
    signUp, signIn, signOut, getUser, uploadBg, saveBox, loadBox, listBoxes, listUserBoxes, renameBox, getBoxById,
    createBoxBackup, listBoxBackups, subscribeBoxChanges,
    listCampaignBattles, createCampaignBattle, setCampaignBattleTeams,
    addCampaignBattleParticipant, removeCampaignBattleParticipant, replaceCampaignBattleParticipant,
    nextCampaignBattleTurn, setCampaignBattleStatus, setCampaignBattleStatStage, closeCampaignBattle, subscribeCampaignBattles,
    listUsers, createTrade, getPendingTrades, getUserTrades, acceptBoxTrade, rejectTrade,
    getTradeById, subscribeTrades
  };
})();
