-- MathQuest / Don Bosco · PostgreSQL 14+
-- Ejecutar una sola vez sobre una base nueva. No contiene contraseñas ni secretos.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE rol_usuario AS ENUM ('ESTUDIANTE', 'DOCENTE', 'ADMINISTRADOR');
CREATE TYPE estado_cuenta AS ENUM ('PENDIENTE', 'ACTIVA', 'BLOQUEADA');
CREATE TYPE modo_matricula AS ENUM ('LIBRE', 'CLAVE', 'APROBACION');
CREATE TYPE estado_matricula AS ENUM ('PENDIENTE', 'ACTIVA', 'EXPULSADA', 'RECHAZADA');
CREATE TYPE tipo_evaluacion AS ENUM ('NIVEL', 'EXAMEN');
CREATE TYPE estado_evaluacion AS ENUM ('BORRADOR', 'PUBLICADA', 'CERRADA', 'ARCHIVADA');
CREATE TYPE tipo_pregunta AS ENUM ('OPCION_MULTIPLE', 'NUMERICA');
CREATE TYPE estado_intento AS ENUM ('EN_CURSO', 'ENTREGADO');

CREATE TABLE usuarios (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email                VARCHAR(254) NOT NULL UNIQUE,
  nombres              VARCHAR(80) NOT NULL,
  apellidos            VARCHAR(80) NOT NULL,
  password_hash        VARCHAR(255) NOT NULL,
  estado               estado_cuenta NOT NULL DEFAULT 'PENDIENTE',
  verificado_en        TIMESTAMPTZ,
  ultimo_acceso        TIMESTAMPTZ,
  ultima_actividad     TIMESTAMPTZ,
  intentos_fallidos    SMALLINT NOT NULL DEFAULT 0 CHECK (intentos_fallidos >= 0),
  bloqueado_hasta      TIMESTAMPTZ,
  debe_cambiar_clave   BOOLEAN NOT NULL DEFAULT FALSE,
  clave_temporal_expira_en TIMESTAMPTZ,   -- si hay clave temporal/restablecida, hasta cuándo sirve
  creado_en            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  eliminado_en         TIMESTAMPTZ,
  CONSTRAINT email_institucional CHECK (
    email = LOWER(email) AND email ~ '^[a-z0-9]+(\.[a-z0-9]+)+@donbosco\.edu\.ec$'
  ),
  CONSTRAINT nombres_no_vacios CHECK (BTRIM(nombres) <> '' AND BTRIM(apellidos) <> '')
);

CREATE TABLE correos_autorizados (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email        VARCHAR(254) NOT NULL UNIQUE,
  rol          rol_usuario NOT NULL,
  activo       BOOLEAN NOT NULL DEFAULT TRUE,
  creado_por   UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT correo_autorizado_valido CHECK (
    email = LOWER(email) AND email ~ '^[a-z0-9]+(\.[a-z0-9]+)+@donbosco\.edu\.ec$'
  )
);

CREATE TABLE tokens_verificacion (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id  UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash  CHAR(64) NOT NULL UNIQUE,
  expira_en   TIMESTAMPTZ NOT NULL,
  usado_en    TIMESTAMPTZ,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tokens_restablecimiento (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id        UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash        CHAR(64) NOT NULL UNIQUE,
  nueva_clave_hash  VARCHAR(255) NOT NULL,
  expira_en         TIMESTAMPTZ NOT NULL,
  usado_en          TIMESTAMPTZ,
  creado_por        UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sesiones (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id   UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash   CHAR(64) NOT NULL UNIQUE,
  csrf_hash    CHAR(64) NOT NULL,
  expira_en    TIMESTAMPTZ NOT NULL,
  ultimo_uso   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revocada_en  TIMESTAMPTZ,
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE cursos (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo             VARCHAR(12) NOT NULL UNIQUE,
  nombre             VARCHAR(120) NOT NULL,
  publico            BOOLEAN NOT NULL DEFAULT FALSE,
  modo_matricula     modo_matricula NOT NULL DEFAULT 'LIBRE',
  clave_hash         VARCHAR(255),
  matricula_abierta  BOOLEAN NOT NULL DEFAULT TRUE,
  creado_por         UUID NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  archivado_en       TIMESTAMPTZ,
  eliminado_en       TIMESTAMPTZ,
  creado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT curso_clave_coherente CHECK (
    (modo_matricula = 'CLAVE' AND clave_hash IS NOT NULL) OR
    (modo_matricula <> 'CLAVE' AND clave_hash IS NULL)
  ),
  CONSTRAINT curso_nombre_valido CHECK (BTRIM(nombre) <> '')
);

CREATE TABLE curso_docentes (
  curso_id    UUID NOT NULL REFERENCES cursos(id) ON DELETE CASCADE,
  usuario_id  UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  asignado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (curso_id, usuario_id)
);

CREATE TABLE matriculas (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  curso_id          UUID NOT NULL REFERENCES cursos(id) ON DELETE CASCADE,
  estudiante_id     UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  estado            estado_matricula NOT NULL DEFAULT 'PENDIENTE',
  solicitado_en     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  respondido_en     TIMESTAMPTZ,
  respondido_por    UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  actualizado_en    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (curso_id, estudiante_id)
);

CREATE TABLE evaluaciones (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  curso_id       UUID REFERENCES cursos(id) ON DELETE CASCADE,
  tipo           tipo_evaluacion NOT NULL,
  titulo         VARCHAR(140) NOT NULL,
  descripcion    TEXT NOT NULL DEFAULT '',
  tema           TEXT,
  duracion_minutos INTEGER NOT NULL DEFAULT 0 CHECK (duracion_minutos >= 0 AND duracion_minutos <= 180),
  estado         estado_evaluacion NOT NULL DEFAULT 'BORRADOR',
  apertura_en    TIMESTAMPTZ,
  cierre_en      TIMESTAMPTZ,
  creado_por     UUID NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  publicado_en   TIMESTAMPTZ,
  duplicado_de   UUID REFERENCES evaluaciones(id) ON DELETE SET NULL,
  eliminado_en   TIMESTAMPTZ,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT evaluacion_titulo_valido CHECK (BTRIM(titulo) <> ''),
  CONSTRAINT fechas_coherentes CHECK (apertura_en IS NULL OR cierre_en IS NULL OR cierre_en > apertura_en)
);

CREATE TABLE preguntas (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  curso_id       UUID REFERENCES cursos(id) ON DELETE SET NULL,
  tipo           tipo_pregunta NOT NULL DEFAULT 'OPCION_MULTIPLE',
  enunciado      TEXT NOT NULL,
  explicacion    TEXT NOT NULL DEFAULT '',
  visual         TEXT,
  creado_por     UUID NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  eliminado_en   TIMESTAMPTZ,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT enunciado_valido CHECK (BTRIM(enunciado) <> '')
);

CREATE TABLE opciones (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pregunta_id  UUID NOT NULL REFERENCES preguntas(id) ON DELETE CASCADE,
  etiqueta     CHAR(1) NOT NULL CHECK (etiqueta IN ('A', 'B', 'C', 'D')),
  texto        VARCHAR(500) NOT NULL,
  orden        SMALLINT NOT NULL DEFAULT 0,
  UNIQUE (pregunta_id, etiqueta),
  UNIQUE (id, pregunta_id)
);

-- Esta tabla nunca se incluye en las consultas del endpoint de juego del estudiante.
CREATE TABLE respuestas_correctas (
  pregunta_id  UUID PRIMARY KEY REFERENCES preguntas(id) ON DELETE CASCADE,
  opcion_id    UUID REFERENCES opciones(id) ON DELETE CASCADE,
  valor        VARCHAR(120),
  CONSTRAINT respuesta_unica CHECK (
    (opcion_id IS NOT NULL AND valor IS NULL) OR (opcion_id IS NULL AND valor IS NOT NULL)
  ),
  FOREIGN KEY (opcion_id, pregunta_id) REFERENCES opciones(id, pregunta_id)
);

CREATE TABLE evaluacion_preguntas (
  evaluacion_id UUID NOT NULL REFERENCES evaluaciones(id) ON DELETE CASCADE,
  pregunta_id   UUID NOT NULL REFERENCES preguntas(id) ON DELETE RESTRICT,
  orden         SMALLINT NOT NULL,
  puntos        NUMERIC(5,2) NOT NULL DEFAULT 1 CHECK (puntos > 0),
  PRIMARY KEY (evaluacion_id, pregunta_id),
  UNIQUE (evaluacion_id, orden)
);

CREATE TABLE intentos (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  estudiante_id   UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  evaluacion_id   UUID NOT NULL REFERENCES evaluaciones(id) ON DELETE CASCADE,
  curso_id        UUID REFERENCES cursos(id) ON DELETE SET NULL,
  estado          estado_intento NOT NULL DEFAULT 'EN_CURSO',
  puntaje         NUMERIC(6,2),
  total_puntos    NUMERIC(6,2) NOT NULL DEFAULT 0,
  porcentaje      NUMERIC(5,2),
  iniciado_en     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  entregado_en    TIMESTAMPTZ
);

CREATE TABLE intento_respuestas (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intento_id         UUID NOT NULL REFERENCES intentos(id) ON DELETE CASCADE,
  pregunta_id        UUID NOT NULL REFERENCES preguntas(id) ON DELETE CASCADE,
  opcion_id          UUID REFERENCES opciones(id) ON DELETE SET NULL,
  respuesta          VARCHAR(120),
  es_correcta        BOOLEAN NOT NULL,
  puntos_obtenidos   NUMERIC(6,2) NOT NULL DEFAULT 0,
  UNIQUE (intento_id, pregunta_id)
);

CREATE TABLE calificaciones (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  estudiante_id   UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  evaluacion_id   UUID NOT NULL REFERENCES evaluaciones(id) ON DELETE CASCADE,
  curso_id        UUID REFERENCES cursos(id) ON DELETE SET NULL,
  intento_id      UUID NOT NULL UNIQUE REFERENCES intentos(id) ON DELETE CASCADE,
  puntaje         NUMERIC(6,2) NOT NULL,
  total_puntos    NUMERIC(6,2) NOT NULL,
  porcentaje      NUMERIC(5,2) NOT NULL,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  eliminado_por   UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  eliminado_en    TIMESTAMPTZ,
  exportada_en    TIMESTAMPTZ,   -- cuándo el docente la descargó/copió por última vez (NULL = sin descargar)
  aviso_borrado_en TIMESTAMPTZ,  -- cuándo se avisó al docente que se borrará pronto
  CONSTRAINT calificacion_rango CHECK (porcentaje >= 0 AND porcentaje <= 100)
);

CREATE UNIQUE INDEX calificacion_vigente_unica
  ON calificaciones (estudiante_id, evaluacion_id) WHERE eliminado_en IS NULL;

CREATE TABLE progreso (
  usuario_id     UUID PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  datos          JSONB NOT NULL,
  puntaje        INTEGER NOT NULL DEFAULT 0 CHECK (puntaje >= 0),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE notificaciones (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id     UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo           VARCHAR(40) NOT NULL,
  titulo         VARCHAR(160) NOT NULL,
  mensaje        TEXT NOT NULL,
  evaluacion_id  UUID REFERENCES evaluaciones(id) ON DELETE CASCADE,
  leida_en       TIMESTAMPTZ,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE auditoria (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id   UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  accion       VARCHAR(80) NOT NULL,
  entidad      VARCHAR(80) NOT NULL,
  entidad_id   VARCHAR(100),
  detalles     JSONB NOT NULL DEFAULT '{}'::jsonb,
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_usuarios_estado ON usuarios (estado) WHERE eliminado_en IS NULL;
CREATE INDEX idx_usuarios_apellido ON usuarios (LOWER(apellidos), LOWER(nombres));
CREATE INDEX idx_allowlist_rol ON correos_autorizados (rol, activo);
CREATE INDEX idx_verificacion_usuario ON tokens_verificacion (usuario_id, expira_en);
CREATE INDEX idx_reset_usuario ON tokens_restablecimiento (usuario_id, expira_en);
CREATE INDEX idx_sesiones_usuario ON sesiones (usuario_id, expira_en);
CREATE INDEX idx_cursos_activos ON cursos (eliminado_en) WHERE eliminado_en IS NULL;
CREATE INDEX idx_matriculas_curso_estado ON matriculas (curso_id, estado);
CREATE INDEX idx_matriculas_estudiante ON matriculas (estudiante_id, estado);
CREATE INDEX idx_evaluaciones_curso ON evaluaciones (curso_id, estado, eliminado_en);
CREATE INDEX idx_preguntas_banco ON preguntas (curso_id, eliminado_en);
CREATE INDEX idx_intentos_evaluacion ON intentos (evaluacion_id, estado);
CREATE INDEX idx_intentos_estudiante ON intentos (estudiante_id, entregado_en DESC);
CREATE INDEX idx_respuestas_pregunta ON intento_respuestas (pregunta_id, es_correcta);
CREATE INDEX idx_calificaciones_curso ON calificaciones (curso_id, eliminado_en);
CREATE INDEX idx_notificaciones_pendientes ON notificaciones (usuario_id, leida_en);
CREATE INDEX IF NOT EXISTS idx_calificaciones_retencion ON calificaciones (actualizado_en) WHERE eliminado_en IS NULL;
CREATE INDEX IF NOT EXISTS idx_intentos_limpieza ON intentos (iniciado_en);
CREATE INDEX idx_auditoria_fecha ON auditoria (creado_en DESC);

COMMIT;
