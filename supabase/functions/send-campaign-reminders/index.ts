import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type CampaignReminder = {
  user_id: string;
  note_id: string;
  recipient_email: string;
  note_title: string;
  note_body: string;
  reminder_date: string;
};

function canaryDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Atlantic/Canary',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  return Object.fromEntries(parts.map(part => [part.type, part.value]));
}

async function idempotencyKey(reminder: CampaignReminder) {
  const source = `${reminder.user_id}:${reminder.note_id}:${reminder.reminder_date}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return `campaign-reminder-${hash}`;
}

Deno.serve(async request => {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  const expectedSecret = Deno.env.get('CAMPAIGN_REMINDER_CRON_SECRET');
  if (!expectedSecret || request.headers.get('x-cron-secret') !== expectedSecret) {
    return new Response('Unauthorized', { status: 401 });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const resendApiKey = Deno.env.get('RESEND_API_KEY');
  const fromEmail = Deno.env.get('RESEND_FROM_EMAIL');
  if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !fromEmail) {
    console.error('Campaign reminder secrets are not fully configured');
    return Response.json({ error: 'Reminder email service is not configured' }, { status: 500 });
  }

  const now = new Date();
  const parts = canaryDateParts(now);
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  if (Number(parts.hour) < 9) return Response.json({ sent: 0, skipped: 'before-send-time' });

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: reminders, error: claimError } = await supabase.rpc('claim_campaign_reminders', {
    p_today: today
  });
  if (claimError) {
    console.error('Could not claim campaign reminders:', claimError.message);
    return Response.json({ error: 'Could not load due reminders' }, { status: 500 });
  }

  let sent = 0;
  let failed = 0;
  for (const reminder of (reminders || []) as CampaignReminder[]) {
    try {
      const emailResponse = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': await idempotencyKey(reminder)
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [reminder.recipient_email],
          subject: `Recordatorio: ${reminder.note_title}`,
          text: `${reminder.note_title}\n\n${reminder.note_body || 'Tienes una nota del máster para hoy.'}`
        })
      });

      if (!emailResponse.ok) {
        const details = await emailResponse.text();
        console.error(`Resend failed for reminder ${reminder.note_id}: ${details}`);
        const { error } = await supabase.from('campaign_reminders')
          .update({ status: 'pending', claimed_at: null })
          .eq('user_id', reminder.user_id)
          .eq('note_id', reminder.note_id)
          .eq('status', 'sending');
        if (error) console.error(`Could not release reminder ${reminder.note_id}: ${error.message}`);
        failed++;
        continue;
      }

      const { error } = await supabase.from('campaign_reminders')
        .update({ status: 'sent', claimed_at: null, sent_at: new Date().toISOString() })
        .eq('user_id', reminder.user_id)
        .eq('note_id', reminder.note_id)
        .eq('status', 'sending');
      if (error) throw error;
      sent++;
    } catch (error) {
      console.error(`Could not deliver reminder ${reminder.note_id}:`, error);
      const { error: releaseError } = await supabase.from('campaign_reminders')
        .update({ status: 'pending', claimed_at: null })
        .eq('user_id', reminder.user_id)
        .eq('note_id', reminder.note_id)
        .eq('status', 'sending');
      if (releaseError) console.error(`Could not release reminder ${reminder.note_id}: ${releaseError.message}`);
      failed++;
    }
  }

  return Response.json({ sent, failed });
});
