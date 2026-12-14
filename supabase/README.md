# Intercambios atómicos

El cliente actualizado requiere `migrations/20261103_atomic_trades.sql`. Hasta
aplicarla, las solicitudes y los guardados fallarán sin usar las rutas antiguas.
No se ha aplicado a la base de datos alojada desde este repositorio.

## Aplicación

1. Guarda una copia de las tablas `poke_boxes` y `trades`. Los intercambios ya
   dañados requieren revisión individual; esta migración no intenta reconstruirlos.
2. En el SQL Editor del proyecto Supabase, ejecuta el archivo completo como
   propietario de la base de datos. Todo el archivo se aplica en una transacción.
3. Publica juntos `supabase.js`, `js/auth-cloud.js` y `js/trades.js`, y recarga las
   pestañas abiertas. Los clientes antiguos ya no pueden actualizar cajas ni
   ejecutar las funciones antiguas de intercambio.
4. Comprueba con dos cuentas de prueba: enviar, aceptar, cancelar, repetir una
   aceptación, perder conexión y guardar desde una pestaña con datos antiguos.
   Verifica ambas cajas tras recargar, no solo la notificación de éxito.

La migración usa las columnas que consume el cliente actual y añade los IDs de
caja si faltan. Se ha probado con IDs UUID y datos JSONB en PostgreSQL mediante
PGlite; no se ha inspeccionado el esquema ni las políticas del proyecto alojado.
Conserva las políticas de lectura existentes y comprueba que cada cuenta sigue
pudiendo leer las cajas necesarias para la selección y las suyas tras aceptar.

Si existen triggers activos en `trades`, la migración se detiene deliberadamente
para no ejecutar un intercambio antiguo además del nuevo. Inspecciónalos antes
de adaptar la migración; no los elimines sin comprobar qué hacen:

```sql
select t.tgname, pg_get_triggerdef(t.oid), pg_get_functiondef(t.tgfoid)
from pg_trigger t
where t.tgrelid = 'public.trades'::regclass and not t.tgisinternal;
```

Los guardados usan una revisión esperada bajo bloqueo de fila. Un conflicto
conserva los cambios locales e impide sobrescribir la nube: exporta la caja local
antes de recargar y reconcilia los cambios que quieras conservar. No reimportes
automáticamente una caja anterior al intercambio.

La aceptación bloquea solicitud y cajas, valida usuario, estado, propietarios y
Pokémon, y actualiza las dos cajas y la solicitud en una transacción. Repetir una
solicitud completada devuelve su estado sin mover Pokémon otra vez. Las solicitudes
solapadas se rechazan si sus Pokémon ya no están en las cajas originales.

## Pruebas

Con Node.js:

```sh
node --test tests/trade-safety.test.cjs
```

Para la prueba SQL, instala o extrae `@electric-sql/pglite@0.5.15` fuera del
repositorio y define `PGLITE_PATH` con la carpeta del paquete:

```powershell
$env:PGLITE_PATH = 'C:/ruta/al/paquete/pglite'
node --test tests/trade-database.test.cjs
```

La prueba SQL crea una base de datos efímera, sin conectarse al proyecto Supabase.
Incluye un fallo forzado en la segunda escritura y verifica la reversión de la
primera, reintentos, solicitudes solapadas, permisos y guardados obsoletos. PGlite
no sustituye una prueba de concurrencia con conexiones independientes en staging.

Referencia: [funciones de base de datos y permisos en Supabase](https://supabase.com/docs/guides/database/functions).

## Recordatorios por email de notas del máster

Los recordatorios usan `migrations/20261214_campaign_reminders.sql`,
`functions/send-campaign-reminders/index.ts`, Supabase Cron y Resend. No se
envían desde el navegador: el backend los procesa aunque la app esté cerrada.
El envío está limitado a las cuentas de prueba `aitorarencar` y
`aitorarencar2`, a la fecha futura de la nota y a las 09:00 de `Atlantic/Canary`.
Si el primer intento falla, Cron reintenta cada cinco minutos mientras siga siendo
ese día. Una nota cuya fecha sea igual o anterior a su `created_day` no se envía.

### Configuración

1. En el SQL Editor de Supabase, aplica la migración
   `migrations/20261214_campaign_reminders.sql`.
2. Verifica un dominio y una dirección remitente en Resend.
3. Configura los secretos y publica la función:

   ```sh
   supabase secrets set RESEND_API_KEY=re_... RESEND_FROM_EMAIL="Pc de Tote <avisos@tu-dominio>"
   openssl rand -hex 32
   supabase secrets set CAMPAIGN_REMINDER_CRON_SECRET="PASTE_GENERATED_SECRET_HERE"
   supabase functions deploy send-campaign-reminders --no-verify-jwt
   ```

   `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los proporciona Supabase al
   runtime de Edge Functions. La función no acepta llamadas sin el secreto
   `x-cron-secret`. Guarda el mismo valor generado en Vault en
   el paso siguiente.
4. Habilita `pg_cron`, `pg_net` y `supabase_vault` en **Database → Extensions**.
   En el SQL Editor, guarda la URL del proyecto, la anon key y el mismo secreto
   de Cron en Vault. Sustituye los marcadores por sus valores reales; no los
   guardes en el repositorio:

   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'campaign_project_url');
   select vault.create_secret('<supabase-anon-key>', 'campaign_anon_key');
   select vault.create_secret('PASTE_THE_SAME_CRON_SECRET_HERE', 'campaign_reminder_cron_secret');
   ```
5. Programa la llamada cada 5 minutos:

   ```sql
   select cron.schedule(
     'campaign-reminders-every-5-minutes',
     '*/5 * * * *',
     $$
     select net.http_post(
       url := (select decrypted_secret from vault.decrypted_secrets where name = 'campaign_project_url')
         || '/functions/v1/send-campaign-reminders',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'campaign_anon_key'),
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'campaign_reminder_cron_secret')
       ),
       body := '{}'::jsonb
     );
     $$
   );
   ```

La función solo envía desde las 09:00 de Canarias y solo procesa recordatorios
cuya fecha sea el día actual en esa zona; en condiciones normales, el correo
llega dentro de los cinco minutos posteriores a las 09:00. La clave idempotente de Resend evita
duplicados si el proveedor acepta el correo pero la actualización de estado
falla. Si Resend falla, Cron reintenta cada cinco minutos mientras siga siendo
ese día. Prueba primero con una dirección remitente y un recordatorio de mañana;
comprueba el email, `sent_at` y `status` antes de usarlo en campaña.
