/* ============================================================
   MATHQUESTIONS – config.js
   Ajustes que puedes cambiar sin tocar el resto del código.
============================================================ */
window.MQ_CONFIG = {
  APP_NAME: 'MathQuestions',
  MOTTO: 'La educación es cosa del corazón',

  // Biografía que se muestra al tocar a Don Bosco.
  DON_BOSCO_BIO: 'Don Bosco fue el gran maestro y amigo de los niños, que enseñaba con amor y alegría. Él nos demostró que aprender es un camino para ser felices, descubrir nuestros talentos y hacer del mundo un lugar mejor.',

  // Frases de Don Bosco repartidas por el juego (índice 0 a 3).
  FRASES: [
    'La paciencia todo lo alcanza y todo lo supera.',
    'Caminen con los pies en la tierra, pero habiten con el corazón en el cielo.',
    'La alegría es la verdadera muestra de un corazón que ama a Dios.',
    'Haz el bien a todos, mal a nadie.'
  ],

  // Imagen grande de la bienvenida y el login (Don Bosco con estudiantes).
  // Se carga directo desde la web de los salesianos. Si algún día falla, descarga la
  // imagen, guárdala como assets/don-bosco-fondo.png y usa esa ruta aquí.
  LOGIN_BG_URL: 'https://www.salesianos.org.ec/wp-content/uploads/2023/03/don-bosco-.png',

  // Backend servido por Express en el mismo origen.
  API_URL: '/api',

  // Dominio de los correos institucionales del colegio.
  INSTITUTION_DOMAIN: 'donbosco.edu.ec',

  // Faltas permitidas en una prueba (cambiar de ventana, salir de pantalla
  // completa...) antes de que se entregue sola.
  EXAM_MAX_VIOLATIONS: 3,

  CURSOS: ['1ro Grado A', '1ro Grado B', '1ro Grado C',
           '2do Grado A', '2do Grado B', '2do Grado C',
           '3ro Grado A', '3ro Grado B', '3ro Grado C']
};
