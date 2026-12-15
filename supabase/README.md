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

## Recordatorios de notas del máster

Los recordatorios son locales a cada navegador y no usan Supabase, Resend,
correo electrónico ni notificaciones del sistema. Al activar el recordatorio,
aparece un punto rojo junto a la nota en su fecha, usando la zona horaria de
Canarias. El punto desaparece al abrir esa nota.

Como las notas se guardan en el almacenamiento local del navegador, el punto
solo aparece en ese navegador mientras la aplicación esté abierta y se consulte
el listado de notas. No se muestra si la fecha ya pasó.

## Salas compartidas de batalla

El cliente requiere `migrations/20261215_shared_campaign_battles.sql`. Antes
de desplegar `supabase.js` y `js/campaign-tools.js`, ejecuta el archivo completo
en el SQL Editor del proyecto Supabase como propietario de la base de datos.
La migración crea una tabla protegida por RLS y la añade a `supabase_realtime`;
no se ha aplicado a la base alojada desde este repositorio.

Si ya aplicaste esa migración, ejecuta también
`migrations/20261216_allow_shared_campaign_battle_accounts.sql` para permitir
invitar cuentas con cualquier correo. Si aún no la aplicaste, ejecuta ambas
migraciones, en ese orden. La política sigue validando que todos los IDs sean
cuentas existentes y no estén duplicados.

El creador de la sala invita a todos y asigna a cada jugador a Policía o
Máster. Cada persona añade Pokémon desde su propia caja; la base de datos
comprueba que el Pokémon pertenece a esa cuenta y que, para Policía, está en el
equipo activo o enlazado a uno. Los cambios se comparten en directo. El Máster
puede retirar cualquier entrada y los jugadores pueden retirar las suyas.

Para abrir las fichas y cambiar un Pokémon activo por otro que no esté ya en la
batalla, ejecuta también `migrations/20261215_campaign_battle_replacement.sql`
en el mismo proyecto antes de desplegar los nuevos archivos. La función valida
la propiedad, el equipo asignado y la disponibilidad bajo bloqueo de la sala;
mantiene la tirada de velocidad al reemplazar. Los cambios de forma enlazada y
los cambios guardados desde la ficha actualizan el participante en directo.

Para activar el botón de siguiente turno, ejecuta también
`migrations/20261215_campaign_battle_turns.sql`. El turno se comparte en la
sala, avanza en el orden de velocidad y vuelve al primero. Solo quien posee el
Pokémon del turno actual puede avanzar; el Máster puede hacerlo siempre. El
bloqueo de la fila evita que dos pulsaciones simultáneas avancen dos turnos.

El seguimiento por rondas requiere
`migrations/20261217_campaign_battle_round_turns.sql` en la base de pruebas.
La función registra qué participantes ya actuaron y elige al más rápido
entre quienes aún tienen turno. Cuando todos han actuado, abre la siguiente
ronda. En una sala anterior a este cambio, el seguimiento empieza en el turno
vigente porque la sala solo conserva quién tiene el turno actual.

## Estados de combate

Ejecuta `migrations/20261218_campaign_battle_statuses.sql` después de la
migración de rondas. Solo un jugador del equipo contrario puede aplicar un
estado. La duración queda en una tabla privada y la sala comparte los iconos
de los estados activos. Cada contador baja al cerrar el turno del Pokémon
afectado. Aplicar de nuevo el mismo estado reinicia su duración. Al sustituir
o retirar al Pokémon, sus estados salen de la sala.

## Ajustes temporales de estadísticas

La rama que incorpora estos ajustes usa
`migrations/20261216_campaign_battle_stat_stages.sql` después de las funciones
de salas compartidas. Verifica la función en un Supabase de pruebas antes de
habilitarla en un entorno compartido. Guarda los puntos de ajuste en el JSON
de cada sala. Cada pulsación suma o resta un punto a la estadística base en
esa batalla.
