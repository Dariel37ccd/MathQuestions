/** "cuenca.dariel3937@..." -> { apellidos: "Cuenca", nombres: "Dariel" } (apellido primero, nombre después) */
function namesFromEmail(email) {
  const parts = String(email || '').split('@')[0].replace(/[0-9]+/g, '').split(/[._-]+/).filter(Boolean);
  const cap = s => s[0].toUpperCase() + s.slice(1).toLowerCase();
  const apellidos = parts[0] ? cap(parts[0]) : 'Estudiante';
  const nombres = parts.length > 1 ? parts.slice(1).map(cap).join(' ') : apellidos;
  return { apellidos, nombres };
}
module.exports = { namesFromEmail };
