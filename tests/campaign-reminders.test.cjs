const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(path.join(process.env.PGLITE_PATH, 'dist/index.cjs'));

function addDays(date, amount) {
  const next = new Date(`${date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + amount);
  return next.toISOString().slice(0, 10);
}

test('campaign reminders enforce future dates and claim each email once', async t => {
  const db = new PGlite();
  const allowedUser = '00000000-0000-0000-0000-000000000011';
  const otherUser = '00000000-0000-0000-0000-000000000012';
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key);
      insert into auth.users values ('${allowedUser}'), ('${otherUser}');
      create function auth.uid() returns uuid language sql as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create function auth.jwt() returns jsonb language sql as $$
        select current_setting('request.jwt.claims', true)::jsonb
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid(), auth.jwt() to authenticated;
      grant usage on schema public to service_role;
    `);
    await db.exec(fs.readFileSync(
      path.join(__dirname, '../supabase/migrations/20261214_campaign_reminders.sql'),
      'utf8'
    ));

    const todayResult = await db.query(
      "select (now() at time zone 'Atlantic/Canary')::date::text as today"
    );
    const today = todayResult.rows[0].today;
    const tomorrow = addDays(today, 1);
    const yesterday = addDays(today, -1);
    const setUser = async (id, email) => db.query(
      `select set_config('request.jwt.claim.sub', $1, false),
        set_config('request.jwt.claims', $2, false)`,
      [id, JSON.stringify({ email })]
    );
    const newReminder = (id, email, date, createdDay) => db.query(`
      insert into public.campaign_reminders(
        user_id, note_id, recipient_email, note_title, note_body, reminder_date, created_day
      ) values ($1, $2, $3, 'Nota', 'Contenido', $4, $5)
      on conflict (user_id, note_id) do update set
        recipient_email = excluded.recipient_email,
        note_title = excluded.note_title,
        note_body = excluded.note_body,
        reminder_date = excluded.reminder_date,
        created_day = excluded.created_day
    `, [id, 'note-1', email, date, createdDay]);

    await t.test('allowlisted account can create and update its future reminder', async () => {
      await setUser(allowedUser, 'aitorarencar@example.com');
      await db.exec('set role authenticated');
      await newReminder(allowedUser, 'aitorarencar@example.com', tomorrow, today);
      await db.query(`
        insert into public.campaign_reminders(
          user_id, note_id, recipient_email, note_title, note_body, reminder_date, created_day
        ) values ($1, 'note-1', 'aitorarencar@example.com', 'Actualizada', 'Texto', $2, $3)
        on conflict (user_id, note_id) do update set
          recipient_email = excluded.recipient_email,
          note_title = excluded.note_title,
          note_body = excluded.note_body,
          reminder_date = excluded.reminder_date,
          created_day = excluded.created_day
      `, [allowedUser, tomorrow, today]);
      const { rows } = await db.query(
        'select note_title from public.campaign_reminders where user_id = $1 and note_id = $2',
        [allowedUser, 'note-1']
      );
      assert.equal(rows[0].note_title, 'Actualizada');
      await db.exec('reset role');
    });

    await t.test('current-day, past-day and unapproved accounts cannot schedule', async () => {
      await setUser(allowedUser, 'aitorarencar@example.com');
      await db.exec('set role authenticated');
      await assert.rejects(
        newReminder(allowedUser, 'aitorarencar@example.com', today, yesterday),
        /row-level security|check constraint/
      );
      await assert.rejects(
        newReminder(allowedUser, 'aitorarencar@example.com', yesterday, addDays(yesterday, -1)),
        /row-level security/
      );
      await setUser(otherUser, 'someone@example.com');
      await assert.rejects(
        newReminder(otherUser, 'someone@example.com', tomorrow, today),
        /row-level security/
      );
      await db.exec('reset role');
    });

    await t.test('creation day cannot be changed after scheduling', async () => {
      await setUser(allowedUser, 'aitorarencar@example.com');
      await db.exec('set role authenticated');
      await assert.rejects(
        db.query(
          'update public.campaign_reminders set created_day = $1 where user_id = $2 and note_id = $3',
          [yesterday, allowedUser, 'note-1']
        ),
        /immutable/
      );
      await db.exec('reset role');
    });

    await t.test('claiming is atomic and does not return the same reminder twice', async () => {
      await db.exec('set role service_role');
      const firstClaim = await db.query(
        'select * from public.claim_campaign_reminders($1::date)',
        [tomorrow]
      );
      const secondClaim = await db.query(
        'select * from public.claim_campaign_reminders($1::date)',
        [tomorrow]
      );
      assert.equal(firstClaim.rows.length, 1);
      assert.equal(firstClaim.rows[0].status, 'sending');
      assert.equal(secondClaim.rows.length, 0);
      await db.exec('reset role');
    });
  } finally {
    await db.close();
  }
});
