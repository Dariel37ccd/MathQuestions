-- MathQuest · Consultas listas para pgAdmin
-- No incluyen datos de menores ni contraseñas. Ejecutar sobre la base de MathQuest.

-- 1. Totales del panel administrador
SELECT
  (SELECT COUNT(*) FROM cursos WHERE eliminado_en IS NULL) AS cursos_activos,
  (SELECT COUNT(*) FROM usuarios
    WHERE estado = 'ACTIVA' AND verificado_en IS NOT NULL AND eliminado_en IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM correos_autorizados ca
        WHERE ca.email = usuarios.email AND ca.activo AND ca.rol <> 'ESTUDIANTE'
      )) AS estudiantes,
  (SELECT COUNT(DISTINCT estudiante_id) FROM matriculas WHERE estado = 'ACTIVA') AS estudiantes_matriculados,
  (SELECT COUNT(*) FROM correos_autorizados ca
    JOIN usuarios u ON u.email = ca.email
    WHERE ca.activo AND ca.rol = 'DOCENTE' AND u.estado = 'ACTIVA'
      AND u.verificado_en IS NOT NULL AND u.eliminado_en IS NULL) AS docentes_activos,
  (SELECT COUNT(*) FROM correos_autorizados ca
    JOIN usuarios u ON u.email = ca.email
    WHERE ca.activo AND ca.rol = 'ADMINISTRADOR' AND u.estado = 'ACTIVA'
      AND u.verificado_en IS NOT NULL AND u.eliminado_en IS NULL) AS administradores_activos,
  (SELECT COUNT(*) FROM calificaciones WHERE eliminado_en IS NULL) AS notas_registradas;

-- 2. Estudiantes por curso (incluye pendientes y expulsados para control del docente)
SELECT c.codigo, c.nombre AS curso,
       COUNT(m.id) FILTER (WHERE m.estado = 'ACTIVA') AS activos,
       COUNT(m.id) FILTER (WHERE m.estado = 'PENDIENTE') AS pendientes,
       COUNT(m.id) FILTER (WHERE m.estado = 'EXPULSADA') AS expulsados
FROM cursos c
LEFT JOIN matriculas m ON m.curso_id = c.id
WHERE c.eliminado_en IS NULL
GROUP BY c.id, c.codigo, c.nombre
ORDER BY c.nombre;

-- 3. Notas acumulativas por curso (las borradas lógicamente no aparecen)
SELECT c.codigo, c.nombre AS curso, u.apellidos, u.nombres,
       e.titulo AS nivel_o_examen, ca.porcentaje, ca.puntaje, ca.total_puntos,
       ca.actualizado_en
FROM calificaciones ca
JOIN cursos c ON c.id = ca.curso_id
JOIN usuarios u ON u.id = ca.estudiante_id
JOIN evaluaciones e ON e.id = ca.evaluacion_id
WHERE ca.eliminado_en IS NULL AND c.eliminado_en IS NULL
ORDER BY c.nombre, u.apellidos, u.nombres, e.titulo;

-- 4. Estudiantes que nunca han entrado
SELECT u.id, u.email, u.nombres, u.apellidos, u.creado_en
FROM usuarios u
WHERE u.verificado_en IS NOT NULL AND u.ultimo_acceso IS NULL
  AND u.eliminado_en IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM correos_autorizados ca
    WHERE ca.email = u.email AND ca.activo AND ca.rol <> 'ESTUDIANTE'
  )
ORDER BY u.creado_en;

-- 5. Estudiantes sin ninguna matrícula activa
SELECT u.email, u.nombres, u.apellidos, u.ultimo_acceso
FROM usuarios u
WHERE u.verificado_en IS NOT NULL AND u.eliminado_en IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM correos_autorizados ca
    WHERE ca.email = u.email AND ca.activo AND ca.rol <> 'ESTUDIANTE'
  )
  AND NOT EXISTS (
    SELECT 1 FROM matriculas m WHERE m.estudiante_id = u.id AND m.estado = 'ACTIVA'
  )
ORDER BY u.apellidos, u.nombres;

-- 6. Docentes activos y cursos asignados
SELECT ca.email, u.nombres, u.apellidos, u.ultimo_acceso,
       STRING_AGG(c.nombre || ' (' || c.codigo || ')', ', ' ORDER BY c.nombre) AS cursos
FROM correos_autorizados ca
JOIN usuarios u ON u.email = ca.email
LEFT JOIN curso_docentes cd ON cd.usuario_id = u.id
LEFT JOIN cursos c ON c.id = cd.curso_id AND c.eliminado_en IS NULL
WHERE ca.activo AND ca.rol = 'DOCENTE' AND u.estado = 'ACTIVA'
  AND u.verificado_en IS NOT NULL AND u.eliminado_en IS NULL
GROUP BY ca.email, u.nombres, u.apellidos, u.ultimo_acceso
ORDER BY u.apellidos, u.nombres;

-- 7. Preguntas más falladas por clase/curso
SELECT c.codigo, p.enunciado, COUNT(*) AS respuestas_incorrectas,
       COUNT(DISTINCT ir.intento_id) AS intentos_afectados
FROM intento_respuestas ir
JOIN intentos i ON i.id = ir.intento_id
JOIN cursos c ON c.id = i.curso_id
JOIN preguntas p ON p.id = ir.pregunta_id
WHERE NOT ir.es_correcta AND i.entregado_en IS NOT NULL AND c.eliminado_en IS NULL
GROUP BY c.id, c.codigo, p.id, p.enunciado
ORDER BY respuestas_incorrectas DESC, c.nombre
LIMIT 50;

-- 8. Semáforo del curso: verde >=70, amarillo >=50, rojo <50; sin intentos = rojo
WITH promedios AS (
  SELECT m.curso_id, m.estudiante_id, AVG(ca.porcentaje) AS promedio
  FROM matriculas m
  LEFT JOIN calificaciones ca ON ca.estudiante_id = m.estudiante_id
    AND ca.curso_id = m.curso_id AND ca.eliminado_en IS NULL
  WHERE m.estado = 'ACTIVA'
  GROUP BY m.curso_id, m.estudiante_id
)
SELECT c.nombre AS curso, u.apellidos, u.nombres, u.ultimo_acceso,
       ROUND(COALESCE(p.promedio, 0), 2) AS promedio,
       CASE
         WHEN u.ultimo_acceso IS NULL THEN 'ROJO_SIN_ENTRAR'
         WHEN COALESCE(p.promedio, 0) >= 70 THEN 'VERDE'
         WHEN COALESCE(p.promedio, 0) >= 50 THEN 'AMARILLO'
         ELSE 'ROJO'
       END AS semaforo
FROM promedios p
JOIN cursos c ON c.id = p.curso_id
JOIN usuarios u ON u.id = p.estudiante_id
WHERE c.eliminado_en IS NULL
ORDER BY c.nombre, u.apellidos, u.nombres;

-- 9. Auditoría reciente (no contiene contraseñas)
SELECT a.creado_en, actor.email AS ejecutado_por, a.accion, a.entidad,
       a.entidad_id, a.detalles
FROM auditoria a
LEFT JOIN usuarios actor ON actor.id = a.usuario_id
ORDER BY a.creado_en DESC
LIMIT 100;
