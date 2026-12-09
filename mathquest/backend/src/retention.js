'use strict';
// Retención de notas: avisa al docente y, pasados RETENTION_MONTHS, borra definitivamente.
const config = require('./config');
const { pool } = require('./db');

const DAY_MS = 24 * 60 * 60 * 1000;

async function runRetention() {
  const months = config.retentionMonths;
  const warnDays = config.retentionWarnDays;
  const client = await pool.connect();
  const out = { avisados: 0, borradas: 0 };
  try {
    // Todo en UNA transacción con candado "de transacción": funciona también detrás de un pooler (Neon/pgBouncer)
    // y evita que dos instancias corran a la vez.
    try {
      await client.query('BEGIN');
      const lock = await client.query('SELECT pg_try_advisory_xact_lock(727301) AS ok');
      if (!lock.rows[0].ok) { await client.query('ROLLBACK'); return out; }
      // 1) Aviso: notas que se borrarán dentro de <= warnDays y aún sin aviso
      const due = await client.query(
        `SELECT ca.curso_id, c.nombre, COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE ca.exportada_en IS NULL OR ca.exportada_en < ca.actualizado_en)::int AS sin_descargar,
                MIN(ca.actualizado_en + make_interval(months => $1)) AS primera_fecha
         FROM calificaciones ca JOIN cursos c ON c.id = ca.curso_id
         WHERE ca.eliminado_en IS NULL AND ca.aviso_borrado_en IS NULL
           AND ca.actualizado_en + make_interval(months => $1) <= NOW() + make_interval(days => $2)
         GROUP BY ca.curso_id, c.nombre`,
        [months, warnDays]
      );
      for (const row of due.rows) {
        const fecha = new Date(row.primera_fecha).toLocaleDateString('es-EC');
        const extra = row.sin_descargar > 0
          ? ` ${row.sin_descargar} de ellas AÚN NO las has descargado: entra a Notas y exporta CSV/PDF antes de esa fecha.`
          : ' Ya las descargaste todas.';
        const teachers = await client.query('SELECT usuario_id FROM curso_docentes WHERE curso_id = $1', [row.curso_id]);
        for (const t of teachers.rows) {
          await client.query(
            `INSERT INTO notificaciones (usuario_id, tipo, titulo, mensaje) VALUES ($1, 'RETENCION', $2, $3)`,
            [t.usuario_id, `Notas por borrarse: ${row.nombre}`,
             `${row.total} nota(s) del curso "${row.nombre}" se borrarán automáticamente desde el ${fecha} (se conservan ${months} meses).${extra}`]
          );
        }
        await client.query(
          `UPDATE calificaciones SET aviso_borrado_en = NOW()
           WHERE curso_id = $1 AND eliminado_en IS NULL AND aviso_borrado_en IS NULL
             AND actualizado_en + make_interval(months => $2) <= NOW() + make_interval(days => $3)`,
          [row.curso_id, months, warnDays]
        );
        out.avisados += row.total;
      }

      // 2) Borrado definitivo (también arrastra el intento y sus respuestas por cascada).
      // Solo se borran notas avisadas hace 7 días o más (aunque ya hubieran vencido).
      const del = await client.query(
        `DELETE FROM intentos WHERE id IN (
           SELECT intento_id FROM calificaciones
           WHERE aviso_borrado_en IS NOT NULL
             AND aviso_borrado_en <= NOW() - INTERVAL '7 days'   -- el docente tiene al menos 7 días tras el aviso
             AND actualizado_en + make_interval(months => $1) <= NOW())
         RETURNING id`,
        [months]
      );
      out.borradas = del.rowCount;
      // Intentos viejos que ya no tienen nota (repeticiones anteriores o abandonados)
      const orphan = await client.query(
        `DELETE FROM intentos i WHERE i.iniciado_en + make_interval(months => $1) <= NOW()
           AND NOT EXISTS (SELECT 1 FROM calificaciones ca WHERE ca.intento_id = i.id)`,
        [months]
      );
      out.intentosViejos = orphan.rowCount;
      if (del.rowCount) {
        await client.query(
          `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, detalles) VALUES (NULL, 'PURGA_AUTOMATICA', 'calificaciones', NULL, $1::jsonb)`,
          [JSON.stringify({ borradas: del.rowCount, meses: months })]
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    }
  } finally {
    client.release();
  }
  return out;
}

function start() {
  const tick = () => runRetention().then(r => {
    if (r.avisados || r.borradas) console.log(`Retención de notas: ${r.avisados} avisadas, ${r.borradas} borradas.`);
  }).catch(e => console.error('Retención de notas falló:', e.message));
  setTimeout(tick, 15 * 1000).unref();
  setInterval(tick, DAY_MS).unref();
}

module.exports = { runRetention, start };
