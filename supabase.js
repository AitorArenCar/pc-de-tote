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

  function campaignLocalDate() {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone: 'Atlantic/Canary',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  async function upsertCampaignReminder(reminder) {
    const user = await getUser();
    if (!user?.email) throw new Error('Debes iniciar sesión con un email válido');
    if (String(user.id) !== String(reminder?.ownerUserId || '')) {
      throw new Error('La sesión cambió. Vuelve a abrir la nota antes de guardar el recordatorio');
    }
    if (!reminder?.noteId || !reminder.reminderDate || !reminder.createdDay ||
        reminder.reminderDate <= campaignLocalDate() ||
        reminder.reminderDate <= reminder.createdDay) {
      throw new Error('La fecha del recordatorio debe ser posterior a hoy y al día de creación');
    }

    const { error } = await sb.from('campaign_reminders').upsert({
      user_id: user.id,
      note_id: String(reminder.noteId),
      recipient_email: user.email,
      note_title: String(reminder.title || 'Recordatorio del máster').slice(0, 120),
      note_body: String(reminder.body || '').slice(0, 20000),
      reminder_date: reminder.reminderDate,
      created_day: reminder.createdDay
    }, { onConflict: 'user_id,note_id' });
    if (error) throw error;
  }

  async function deleteCampaignReminder(noteId, ownerUserId) {
    const user = await getUser();
    if (!user) throw new Error('Debes iniciar sesión');
    if (String(user.id) !== String(ownerUserId || '')) {
      throw new Error('La sesión cambió. Vuelve a abrir la nota antes de cancelar el recordatorio');
    }
    const { error } = await sb.from('campaign_reminders')
      .delete()
      .eq('user_id', user.id)
      .eq('note_id', String(noteId));
    if (error) throw error;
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

  // expone helpers
  window.Supa = { 
    signUp, signIn, signOut, getUser, uploadBg, saveBox, loadBox, listBoxes, listUserBoxes, renameBox, getBoxById,
    createBoxBackup, listBoxBackups, subscribeBoxChanges, upsertCampaignReminder, deleteCampaignReminder,
    listUsers, createTrade, getPendingTrades, getUserTrades, acceptBoxTrade, rejectTrade,
    getTradeById, subscribeTrades
  };
})();
