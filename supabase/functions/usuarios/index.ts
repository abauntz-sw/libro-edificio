// Función «usuarios»: da de alta a una persona y le envía el correo para entrar.
//
//   POST /usuarios   { accion: 'invitar', nombre, correo, perfil, contacto, caduca }
//   POST /usuarios   { accion: 'reenviar', id }
//
// Solo la usa la administración del edificio. Lo demás (cambiar el perfil, dar de baja…) lo hace
// la aplicación directamente en la base de datos, que ya comprueba los permisos.
//
// Este archivo solo junta las piezas. Lo que hace cada una está en los demás.

import { crearCuentas } from './cuentas.ts'
import { crearLibro } from './libro.ts'
import { atender } from './peticion.ts'

/** Lee un secreto de la función. Si falta, lo dice con su nombre, que no es secreto. */
function secreto(nombre: string): string {
  const valor = Deno.env.get(nombre)
  if (!valor) throw new Error(`Falta el secreto ${nombre}`)
  return valor
}

/** La clave pública de Supabase. Sin la sesión de una persona no da acceso a nada. */
function clavePublica(): string {
  const nuevas = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')
  return nuevas ? JSON.parse(nuevas).default : secreto('SUPABASE_ANON_KEY')
}

/** La clave secreta de Supabase. Salta los permisos por filas: solo se usa aquí, nunca en el navegador. */
function claveSecreta(): string {
  const nuevas = Deno.env.get('SUPABASE_SECRET_KEYS')
  return nuevas ? JSON.parse(nuevas).default : secreto('SUPABASE_SERVICE_ROLE_KEY')
}

Deno.serve(peticion =>
  atender(peticion, {
    libro: autorizacion => crearLibro(secreto('SUPABASE_URL'), clavePublica(), autorizacion),
    cuentas: () => crearCuentas(secreto('SUPABASE_URL'), claveSecreta()),
  })
)
