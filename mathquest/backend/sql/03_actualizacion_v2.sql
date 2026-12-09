-- MathQuest · actualización para bases YA creadas con el esquema anterior (idempotente).
-- En una base nueva NO hace falta: 01_esquema.sql ya lo incluye.
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS clave_temporal_expira_en TIMESTAMPTZ;

-- v3: retención de notas (marca de descarga + aviso previo al borrado automático)
ALTER TABLE calificaciones ADD COLUMN IF NOT EXISTS exportada_en TIMESTAMPTZ;
ALTER TABLE calificaciones ADD COLUMN IF NOT EXISTS aviso_borrado_en TIMESTAMPTZ;

-- v3b: índices para la retención y la limpieza
CREATE INDEX IF NOT EXISTS idx_calificaciones_retencion ON calificaciones (actualizado_en) WHERE eliminado_en IS NULL;
CREATE INDEX IF NOT EXISTS idx_intentos_limpieza ON intentos (iniciado_en);
