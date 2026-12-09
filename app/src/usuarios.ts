// Quién puede entrar en el Libro y con qué perfil (issue #101). Solo lo usa la administración.
//
// Invitar pasa por la función «usuarios», porque crear una cuenta necesita la clave secreta.
// Lo demás se cambia directamente en la base de datos, que comprueba los permisos y no deja
// el edificio sin administración.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from './acceso.ts'
import { hoy, motivoFuncion, SIN_RED } from './archivo.ts'

export interface Usuario {
  id: string
  nombre: string
  correo: string | null
  perfil: Perfil
  /** Su ficha de contacto. La llevan la guarda y las empresas. */
  contacto: string | null
  /** Último día de acceso, como 2026-03-10. null: no caduca. */
  caduca: string | null
  activo: boolean
  /** La última vez que abrió la aplicación. null: no ha entrado nunca. */
  ultimoAcceso: string | null
}

export interface Contacto {
  id: string
  nombre: string
  rol: string
}

/** Lo que se rellena en el formulario. Los campos vacíos van como ''. */
export interface Borrador {
  nombre: string
  correo: string
  perfil: Perfil
  /** El identificador de un contacto, o CONTACTO_NUEVO. */
  contacto: string
  caduca: string
}

/** Al invitar, crea la ficha de contacto con el mismo nombre y correo. */
export const CONTACTO_NUEVO = 'nuevo'

export async function leerUsuarios(supabase: SupabaseClient): Promise<{ usuarios: Usuario[]; contactos: Contacto[] }> {
  const [usuarios, contactos] = await Promise.all([
    supabase.from('usuarios').select('id, nombre, email, perfil, contacto_id, acceso_caduca, activo, ultimo_acceso').order('nombre'),
    supabase.from('contactos').select('id, nombre, rol').order('nombre'),
  ])
  if (usuarios.error) throw new Error(`No se pudieron leer los usuarios: ${usuarios.error.message}`)
  if (contactos.error) throw new Error(`No se pudieron leer los contactos: ${contactos.error.message}`)
  return {
    usuarios: usuarios.data.map(u => ({
      id: u.id, nombre: u.nombre, correo: u.email, perfil: u.perfil, contacto: u.contacto_id,
      caduca: u.acceso_caduca, activo: u.activo, ultimoAcceso: u.ultimo_acceso,
    })),
    contactos: contactos.data,
  }
}

/** El papel que tiene el contacto de cada perfil. La administración y la consulta no llevan contacto. */
const ROL_CONTACTO: Partial<Record<Perfil, string>> = { guarda: 'guarda', empresa: 'mantenedora' }

export const llevaContacto = (perfil: Perfil) => ROL_CONTACTO[perfil] !== undefined

/** Los contactos que se pueden elegir para un perfil. */
export const contactosDe = (perfil: Perfil, contactos: Contacto[]) => contactos.filter(c => c.rol === ROL_CONTACTO[perfil])

export type Estado = 'baja' | 'caducado' | 'sin-entrar' | 'activo'

export function estado(u: Usuario, dia = hoy()): Estado {
  if (!u.activo) return 'baja'
  if (u.caduca !== null && u.caduca < dia) return 'caducado'
  return u.ultimoAcceso === null ? 'sin-entrar' : 'activo'
}

/** Da de alta a una persona y le envía el correo para entrar. */
export const invitar = (supabase: SupabaseClient, b: Borrador) => llamar(supabase, { accion: 'invitar', ...b })

/** Vuelve a enviar el correo a quien no ha entrado nunca. */
export const reenviar = (supabase: SupabaseClient, id: string) => llamar(supabase, { accion: 'reenviar', id })

async function llamar(supabase: SupabaseClient, body: Record<string, string>): Promise<void> {
  let error: unknown
  try {
    ({ error } = await supabase.functions.invoke('usuarios', { body, timeout: 60_000 }))
  } catch {
    throw new Error(SIN_RED)
  }
  if (error) throw new Error(await motivoFuncion(error, 'No se ha podido enviar la invitación'))
}

/** Guarda la ficha. El correo no se cambia: es el de su cuenta. */
export const guardar = (supabase: SupabaseClient, id: string, b: Borrador) => cambiar(supabase, id, {
  nombre: b.nombre.trim(),
  perfil: b.perfil,
  contacto_id: llevaContacto(b.perfil) ? b.contacto : null,
  acceso_caduca: b.caduca || null,
})

/** Da de baja o reactiva. Quien está de baja no ve nada, aunque tenga la sesión abierta. */
export const activar = (supabase: SupabaseClient, id: string, activo: boolean) => cambiar(supabase, id, { activo })

async function cambiar(supabase: SupabaseClient, id: string, campos: Record<string, string | boolean | null>) {
  // count: si la base de datos no deja cambiarlo, no da error: simplemente no cambia ninguna fila.
  const { error, count } = await supabase.from('usuarios').update(campos, { count: 'exact' }).eq('id', id)
  if (error) throw new Error(`No se ha podido guardar: ${error.message}`)
  if (count === 0) throw new Error('No se ha podido guardar: no tienes permiso, o esa persona ya no está.')
}
