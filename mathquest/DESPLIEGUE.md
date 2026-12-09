# Publicar MathQuest y obtener el enlace (Railway)

Necesitas: una cuenta de GitHub y una de Railway (railway.app). Tiempo: ~15 minutos.

## 1. Sube el proyecto a GitHub
Crea un repositorio **privado** y sube TODO el contenido de esta carpeta (el archivo `.gitignore` ya evita subir `.env` y `node_modules`).

## 2. Crea el servicio en Railway
1. *New Project → Deploy from GitHub repo* → elige tu repositorio.
2. En el mismo proyecto: *New → Database → PostgreSQL*.
3. Entra al servicio de tu app → *Variables* y crea (copia y pega, cambiando lo indicado):

| Variable | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | usa *Add Reference* → PostgreSQL → `DATABASE_URL` |
| `CSRF_SECRET` | una cadena larga y aleatoria (ver abajo) |
| `APP_ORIGIN` | el enlace final, p. ej. `https://mathquest-production.up.railway.app` (sin `/` final) |
| `TRUST_PROXY` | `true` |
| `COOKIE_SECURE` | `true` |
| `INSTITUTION_DOMAIN` | `donbosco.edu.ec` |
| `ADMIN_EMAIL` | `cuenca.dariel3937@donbosco.edu.ec` |
| `SETUP_TOKEN` | cadena secreta que inventes (solo para el paso 3; luego se borra) |

Generar `CSRF_SECRET`: en tu computador `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

4. *Settings → Networking → Generate Domain*. Ese es tu enlace. Cópialo en `APP_ORIGIN` y guarda (Railway reinicia solo).
   **Si `APP_ORIGIN` no coincide exactamente con el enlace, el inicio de sesión fallará (protección CSRF).**

## 3. Crea la contraseña del administrador (sin terminal)
Las tablas se crean solas la primera vez que arranca el servidor. Solo falta tu contraseña de administrador:

1. En Railway → Variables, agrega `SETUP_TOKEN` con una cadena larga que inventes (mínimo 24 caracteres; puedes generar una igual que `CSRF_SECRET`). Guarda y espera a que reinicie.
2. Abre `https://TU-ENLACE/setup.html`. Verás tu correo (`ADMIN_EMAIL`).
3. Escribe el código `SETUP_TOKEN`, **inventa tu contraseña** (mínimo 12 caracteres) y repítela. Esa contraseña solo la sabes tú: se guarda cifrada y ni yo ni nadie puede verla. No existe ninguna contraseña por defecto.
4. Entra a `https://TU-ENLACE/panel.html` con tu correo y esa contraseña.
5. **Borra la variable `SETUP_TOKEN`** (la página se cierra sola, pero así queda limpio).

*Alternativa con terminal:* `npm run migrate` y `npm run setup:admin` desde tu computador con la `DATABASE_URL` pública de Railway.

## 3b. Agregar a los docentes
Panel → **Docentes** → escribe el correo institucional de cada profesor y *Agregar*. Cuando el profesor se registre y active su cuenta (con contraseña de mínimo 12 caracteres), entrará con sus herramientas de docente.

## 4. Correo de verificación (opcional pero recomendado)
Agrega estas variables con los datos SMTP de tu proveedor (Gmail con contraseña de aplicación, Brevo, Mailgun…):
`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`.
**Sin SMTP** nadie recibe el enlace: el administrador activa las cuentas a mano en *Panel → Pendientes*.

## 5. Probar
- `https://TU-ENLACE/api/health` → `{"ok":true,...}`
- `https://TU-ENLACE/` → el juego. `https://TU-ENLACE/panel.html` → entras con tu correo de administrador.
- Agrega docentes en *Panel → Docentes* (el correo debe estar en la lista antes de que el docente se registre).

## Alternativa: Render
Web Service desde GitHub · Build: `npm install` · Start: `npm start` · mismas variables de entorno · base: *New PostgreSQL* (usa su *Internal Database URL* como `DATABASE_URL`).
