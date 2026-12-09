# MathQuest · Don Bosco — Autenticación, Docentes y Administrador

Backend Node.js + Express + PostgreSQL. El lado del estudiante (niveles, ejercicios, cuadro interactivo) **no se reescribió**; se integra por los endpoints de abajo.

---

## 1. Arquitectura y carpetas

```
mathquest/
├─ index.html · style.css · js/        ← JUEGO del estudiante (ya hecho). js/store.js es su única puerta al servidor
├─ public/                             ← panel.html/.js/.css (Docente + Administrador) y verificar.html/.js
└─ backend/
   ├─ server.js                        ← arma la app: helmet/CSP, límites, sesión, CSRF, rutas
   ├─ src/
   │  ├─ config.js        variables de entorno (.env)        ├─ db.js        pool PostgreSQL + transacciones
   │  ├─ security.js      bcrypt, tokens, CSRF, claves temp.  ├─ http.js      validación y errores públicos
   │  ├─ middleware.js    loadSession · requireMinRole · CSRF · audit · assertCourseAccess
   │  ├─ auth-service.js  registro, verificación, rol por correo  ├─ auth-routes.js  /api/auth/*
   │  ├─ courses.js       cursos, matrícula, CSV              ├─ assessments.js  niveles/exámenes, banco, intentos
   │  ├─ importers.js     lector/validador .docx y .pdf        ├─ grades.js       notas, CSV/PDF, reportes, avisos
   │  ├─ support.js       desbloquear / restablecer clave      ├─ admin.js        resumen, correos autorizados, auditoría
   │  ├─ student-compat.js progreso del juego                  ├─ mailer.js · rate-limit.js
   ├─ sql/  01_esquema.sql · 02_consultas_pgadmin.sql · 03_actualizacion_v2.sql
   ├─ scripts/ migrate.cjs · setup-admin.cjs
   └─ tests/seguridad.test.cjs
```

**Regla central:** el rol **nunca** viene del navegador. `loadSession` (middleware) vuelve a calcularlo en **cada petición** con `COALESCE(correos_autorizados.rol, 'ESTUDIANTE')` donde `activo = TRUE`. Quitar un correo de la lista = pierde el acceso en la siguiente petición. `requireMinRole('DOCENTE'|'ADMINISTRADOR')` responde **403**; sin sesión, **401**.

## 2. Flujo de cada función

| Función | Flujo |
|---|---|
| **Registro** | `POST /api/auth/registro` → valida formato `apellido.nombre[num]@donbosco.edu.ec` y dominio (servidor, minúsculas) → clave (estudiante ≥ 4; correo en lista docente/admin ≥ 12) → crea cuenta `PENDIENTE` con **hash bcrypt** → token de 24 h, un solo uso (se guarda solo su SHA-256) → correo con enlace. Respuesta **idéntica** exista o no el correo. Un registro repetido de una cuenta aún sin verificar reemplaza la clave (gana el último, evita "tomar" un correo ajeno). |
| **Verificación** | `verificar.html#token=…` → `POST /api/auth/verificar` → token válido/no usado/no vencido → cuenta `ACTIVA` + sesión. Sin SMTP: Administrador → *Pendientes* → **Activar cuenta** (auditado). |
| **Ingreso** | `POST /api/auth/acceso` → bcrypt (también con correo inexistente, para no filtrar tiempos) → 5 fallos = bloqueo 15 min → cookie `httpOnly` + `SameSite=Lax` (+ `Secure` en producción) + CSRF. Estudiante → `index.html`; Docente/Admin → `panel.html`. Si debe cambiar clave, todo lo demás da `CAMBIO_OBLIGATORIO` hasta que la cambie. |
| **Soporte (clave)** | Docente (solo estudiantes **de sus cursos**) o Administrador → *Restablecer*: (a) nueva escrita 2 veces, o (b) clave temporal generada (se muestra **una sola vez** al que ayuda, vence en 24 h, no se registra en logs ni auditoría). En ambos casos: sesiones cerradas, `debe_cambiar_clave = TRUE`, queda en auditoría. También *Desbloquear*. El Administrador no puede restablecer a otro administrador. |
| **Matrícula** | Curso con modo `LIBRE` · `CLAVE` (hash) · `APROBACION`. El estudiante usa `POST /api/cursos/unirse` (código + clave); solo cuentas de estudiante. Búsqueda por nombre solo en cursos `publico`; los privados solo con código. El docente aprueba/rechaza/expulsa, cierra matrícula, cambia la clave, sube CSV. Una expulsión **no se puede deshacer** saliendo y volviendo a entrar. |
| **Generación de niveles** | Docente sube `.docx`/`.pdf` → `POST /api/docente/importar` → el validador exige, por pregunta, enunciado + opciones A–D + `RESPUESTA:` y devuelve errores claros (422) → vista previa/edición en el panel → *Publicar*. La respuesta correcta vive en `respuestas_correctas`; el endpoint del niño **nunca** la consulta. Plantilla Word: `GET /api/docente/plantilla`. |
| **Notas y avisos** | Al entregar un intento se califica en el servidor; la nota es acumulativa (borrado lógico con doble confirmación); la **primera** vez que un niño completa una evaluación el docente recibe un aviso con su resultado. |

## 3. Base de datos

`sql/01_esquema.sql` (tablas, claves, índices y restricciones) y `sql/02_consultas_pgadmin.sql` (totales, estudiantes por curso, notas, estudiantes sin entrar, docentes activos, preguntas más falladas, semáforo, auditoría). Borrado lógico (`eliminado_en`) en usuarios, cursos, evaluaciones, preguntas y calificaciones. Solo datos mínimos de menores: correo, nombre, apellido.
Si **ya** creaste la base con el esquema anterior: `psql … -f sql/03_actualizacion_v2.sql` (agrega `clave_temporal_expira_en`).

## 4. Cómo ejecutarlo

```bash
cd backend
npm install
cp .env.example .env        # completa DATABASE_URL y CSRF_SECRET (node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
npm run migrate             # crea las tablas (o ejecuta sql/01_esquema.sql en pgAdmin)
npm run setup:admin         # pide la contraseña SIN mostrarla (mín. 12), la guarda cifrada y marca la cuenta verificada
npm start                   # http://localhost:3000  ·  panel en /panel.html
```
`setup:admin` toma el correo de `ADMIN_EMAIL`, no escribe ninguna contraseña en disco y **no sobrescribe** una cuenta existente.

## 5. Pruebas

```bash
createdb mathquest_test                      # base DESECHABLE; el nombre debe contener "test"
TEST_DATABASE_URL=postgresql://usuario@localhost:5432/mathquest_test npm test
```
(¡Borra y recrea el esquema de esa base!) Sin `TEST_DATABASE_URL` las pruebas se saltan. Las claves de prueba se generan al azar en cada ejecución. Resultado actual: **18/18 pasan**. Incluyen:
- **Prueba 1** — un estudiante recibe **403** en 14 rutas de docente/administrador (y 401 sin sesión).
- **Prueba 4** — **no se puede quitar al último administrador**: ni borrándolo, ni degradándolo a docente, ni con contraseña incorrecta; con un segundo admin sí, y el último vuelve a quedar protegido.
- También: docente sin acceso a administración, pérdida inmediata de rol, bloqueo por intentos, respuesta uniforme al registrarse, restablecimiento (2 veces / temporal / vencida), expulsión, **la respuesta correcta no viaja al niño**, alerta al docente, importador A–D.

Prueba manual rápida: entra como estudiante y abre `http://localhost:3000/api/admin/resumen` → `{"error":"No tienes permiso para esta acción"}` (403).

## 6. Qué cambió respecto al paquete que recibí (fallos corregidos)

| # | Fallo | Efecto | Archivo |
|---|---|---|---|
| 1 | Variable `modo` inexistente al auditar | **Restablecer clave daba error 500 siempre** | `support.js` |
| 2 | `POST correos-autorizados` con otro rol sobrescribía el existente | Se podía **degradar al último administrador** sin contraseña | `admin.js` |
| 3 | `$1` usado como UUID y texto en la auditoría | `cambiar-clave` y **`setup:admin` fallaban** (error SQL 42P08) | `auth-routes.js`, `setup-admin.cjs` |
| 4 | `salir` borraba también matrículas `EXPULSADA` | El expulsado volvía a entrar | `courses.js` |
| 5 | El registro respondía distinto si la cuenta ya existía | Se podía **descubrir qué correos existen** | `auth-service.js`, `auth-routes.js` |
| 6 | Un registro previo de una cuenta `PENDIENTE` ignoraba la clave nueva | Alguien podía adelantarse con el correo de otro y fijar la clave | `auth-service.js` |
| 7 | Un docente podía matricularse como "estudiante" y otro docente restablecerle la clave con 4 caracteres | **Escalada a cuenta docente** | `courses.js`, `support.js` |
| 8 | La clave temporal/restablecida no vencía | Sirve 24 h máximo (`clave_temporal_expira_en`) | `support.js`, `auth-routes.js`, SQL |
| 9 | Docente/admin con clave corta (cuenta creada antes de autorizarse) | Ahora se les obliga a cambiarla (≥ 12) | `auth-routes.js` |
| 10 | La nueva clave podía ser igual a la actual; `unirse` sin freno de intentos | Se exige distinta; límite 15 intentos/15 min | `auth-routes.js`, `rate-limit.js` |
| 11 | Respuestas con formato inválido provocaban error 500 | Ahora 400 | `assessments.js` |

### Lado estudiante: qué debe cambiar (solo 1 línea)
`js/app.js`, función `save()`: llamaba `Store.saveProgress(S.user.email, {…})` pero `saveProgress(data)` recibe un solo argumento, así que el servidor rechazaba el progreso. Ahora: `Store.saveProgress({ player: S.player, progress: S.progress })`. Todo lo demás ya usa `store.js` correctamente.

## 7. Seguridad: lo que sí y lo que debes vigilar
- Contraseñas: solo hash bcrypt (12 rondas); nadie, ni el administrador, puede verlas. No hay contraseñas en código, SQL, `.env.example` ni documentación.
- **El `.env` real venía dentro del .7z** (con `CSRF_SECRET` y la URL de la base). No lo subas a GitHub/Railway ni lo compartas; en producción genera un `CSRF_SECRET` nuevo. `backend/.gitignore` ya lo excluye.
- En producción: `NODE_ENV=production`, HTTPS, `TRUST_PROXY=true` si hay proxy (Railway/Render), `COOKIE_SECURE=true`, `DB_SSL=true` si el proveedor lo exige.
- Sin SMTP configurado el administrador activa cuentas a mano (Panel → *Pendientes*). Con SMTP, el enlace de activación llega por correo.
- Limitación conocida: la clave temporal se muestra una vez a quien ayuda (docente/admin) para entregarla en persona; así lo pide el flujo "clave temporal". Nunca se guarda recuperable ni se registra.
- Limitación conocida: si alguien registra el correo de otra persona *entre* el registro de ella y su clic en el enlace, la clave que prevalece es la última registrada. Con correo institucional real solo el dueño del buzón puede activar.
- PDF escaneados o con fórmulas pueden requerir ajuste manual (el sistema lo avisa).
- Sin scraping ni sincronización con el aula virtual: solo un enlace a https://aulavirtual.donbosco.edu.ec/.

## 8. Mejoras futuras
1. Correo "ya tienes cuenta / restablecer" para evitar confusión sin revelar existencia.
2. Recuperación de clave por correo para Docentes/Administradores.
3. Verificación en dos pasos (TOTP) para administradores.
4. Cambiar bcrypt por argon2id (`argon2`) y aumentar rondas según el servidor.
5. Limitar intentos por evaluación y opción de aleatorizar orden de preguntas/opciones por niño.
6. Exportar notas con el formato exacto que pida el aula virtual (importación manual).
7. OCR opcional para PDF escaneados con revisión obligatoria.
8. Panel de auditoría con filtros y exportación; alertas por correo al docente.
9. PIN con emojis para niños de 5 a 6 años (la validación ya admite claves cortas).
10. Suite de pruebas para cursos por aprobación, CSV masivo y reportes; integración continua.

## 9. Retención de notas (descarga + aviso + borrado automático)

- Cada nota guarda `exportada_en` (última descarga/copia) y `aviso_borrado_en`. En **Notas** el docente ve la etiqueta **Descargada / Sin descargar**, la fecha **Se borra el** y un cuadro resumen. Si el niño repite la prueba, la nota cambia y vuelve a quedar *Sin descargar*.
- Se marca como descargada al **Exportar CSV**, **Exportar PDF** o **Copiar datos** (solo docentes de ese curso; otro docente recibe 403).
- `src/retention.js` corre 15 s después de arrancar y luego cada 24 h (con candado para que solo una instancia lo haga):
  1. **Aviso**: `RETENTION_WARN_DAYS` (30) días antes de cumplirse `RETENTION_MONTHS` (6), cada docente del curso recibe un aviso (tipo `RETENCION`) con cuántas notas se borrarán y cuántas **aún no ha descargado**. Una sola vez por nota.
  2. **Borrado definitivo**: solo notas ya avisadas y con más de `RETENTION_MONTHS`. Se elimina el intento y sus respuestas. Auditoría `PURGA_AUTOMATICA` con solo `{borradas, meses}` (sin nombres).
- Se cuenta desde la última actualización de la nota. Para bases ya creadas: `psql … -f sql/03_actualizacion_v2.sql` (o se aplica sola al arrancar con `AUTO_MIGRATE=true`).
- Prueba **11b** cubre todo el ciclo. Resultado actual: **18/18 pasan**.
- Nota: en Railway/Render la base debe tener respaldos; el borrado automático es permanente.

## 10. Respaldos y usuario de base de datos

- **`RESPALDO.bat`** (doble clic) crea `respaldos/mathquest_AAAA-MM-DD_HHMM.dump` con `pg_dump` y conserva los últimos 14 (`BACKUP_KEEP`). Cópialos a una USB o a la nube.
- **`RESTAURAR.bat`** lista los respaldos y restaura el elegido; exige escribir `RESTAURAR`. Reemplaza todos los datos actuales. Probado: respaldo → borrar datos → restaurar → datos de vuelta.
- En Railway: activa *Backups* en el servicio de PostgreSQL y usa `node backend/scripts/respaldo.cjs` desde tu PC con la URL pública si quieres una copia local.
- **`npm run` → `node backend/scripts/crear-usuario-app.cjs`** crea el usuario `mathquest_app` (solo leer/escribir datos, sin poder borrar tablas). Pide la contraseña oculta y deja la línea `DATABASE_URL` en `backend/.env.app` (ignorado por git). Con ese usuario pon `AUTO_MIGRATE=false` y aplica cambios de tablas con el usuario administrador (`npm run migrate`).
- Nuevos índices para la retención y la limpieza; la retención también borra intentos viejos sin nota (repeticiones anteriores).
