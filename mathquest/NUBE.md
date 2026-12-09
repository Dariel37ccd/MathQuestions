# MathQuest en la nube (base de datos que no depende de tu PC)

**Idea:** el videojuego NUNCA habla directo con la base de datos. Habla con el servidor de MathQuest (Node), y el servidor habla con PostgreSQL en la nube. Así la clave de la base nunca llega al navegador de los niños.

```
Niño / Docente (navegador)  -->  Servidor MathQuest (Railway o Render)  -->  PostgreSQL en la nube (Neon)
```

Por eso no hay `API_KEY` en el juego: una clave en el navegador la podría leer cualquiera.
Se usa **Neon** (PostgreSQL) porque el proyecto ya está hecho para PostgreSQL: no se reescribe nada. Firebase y Turso no son PostgreSQL, y usarlos obligaría a rehacer todo el servidor. Supabase también sirve (es PostgreSQL): se configura igual.

## 1. Crear la base en Neon (sin pgAdmin)
1. Entra a neon.tech, crea una cuenta y un proyecto nuevo (región cercana).
2. Pulsa **Connect** y copia la cadena de conexión. Para el servidor usa la conexión **directa** (sin "-pooler" en el nombre del host). Termina en `?sslmode=require`.
3. No crees tablas a mano: **MathQuest las crea solo** la primera vez que arranca con la base vacía (`AUTO_MIGRATE=true`).
   Si alguna vez las quieres crear tú: `ESQUEMA-NUBE.sql` es el mismo script, listo para pegar en el editor SQL de Neon.

## 2. Conectar el servidor
En el archivo `backend/.env` (en tu PC) o en las *Variables* de Railway/Render:

| Variable | Valor |
|---|---|
| `DATABASE_URL` | la cadena de Neon (con `?sslmode=require`) |
| `CSRF_SECRET` | texto largo y aleatorio nuevo (32+ caracteres) |
| `APP_ORIGIN` | la dirección final de tu página, por ejemplo `https://mathquest.up.railway.app` |
| `NODE_ENV` | `production` |
| `TRUST_PROXY` | `true` |
| `COOKIE_SECURE` | `true` |
| `SETUP_TOKEN` | un código largo inventado por ti, solo para crear tu contraseña de administrador una vez (luego bórralo) |

Con la base en Neon puedes hasta seguir usando tu PC para probar: el servidor local guarda en la nube, no en tu computadora.

## 3. Qué se guarda y qué cambió en el código
- **Guardar / actualizar / cargar:** el progreso del niño (`progreso`), sus intentos y notas (`intentos`, `calificaciones`), cursos y matrículas. Ya existían y no se tocaron las mecánicas del juego.
- **Si falla la red hacia el servidor** (`js/store.js`): el juego no se bloquea. El progreso queda en el dispositivo y se envía solo al volver el internet (y cada 30 s). Solo se reenvía a la misma cuenta que lo generó.
- **Si falla la red hacia la base** (`backend/src/retry.js`, `db.js`): las lecturas se reintentan solas 2 veces (la base gratuita de Neon se duerme y tarda unos segundos en despertar). Las escrituras NO se repiten solas, para no duplicar notas. Al arrancar, el servidor reintenta crear/revisar las tablas hasta 5 veces.
- **Compatible con conexiones por pooler:** los candados internos son por transacción.
- **Borrado de notas:** pasados 6 meses, con aviso previo y mínimo 7 días entre el aviso y el borrado.

## 4. Respaldos
`RESPALDO.bat` funciona con la base en la nube (usa el mismo `DATABASE_URL`). Neon también guarda un historial de restauración; revisa en tu plan cuántos días conserva.

## 5. Lo que no pude comprobar
Probé todo contra PostgreSQL local y con cortes de red simulados. **No pude probarlo contra tu cuenta real de Neon** (no tengo acceso a internet para eso ni a tu cuenta). Si al arrancar sale un error de conexión, copia el mensaje.
