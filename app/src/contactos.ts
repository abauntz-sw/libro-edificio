// Configuración › Empresas y personas (issue #20): quién trabaja en el edificio.
// Solo la administración las da de alta, las cambia y las borra. La base de datos lo comprueba igualmente.
//
// La base de datos no deja borrar un contacto en uso: el de una instalación, una revisión, un parte o una cuenta
// para entrar. Aquí se cuenta lo que tiene para no ofrecer un botón que va a fallar.

import type { SupabaseClient } from '@supabase/supabase-js'
import { HaCambiado } from './fichas.ts'
import { cuenta } from './instalaciones.ts'

export type Tipo = 'empresa' | 'persona'
export type Rol = 'mantenedora' | 'guarda' | 'administrador' | 'redactor' | 'otro'

export const NOMBRE_TIPO: Record<Tipo, string> = { empresa: 'Una empresa', persona: 'Una persona' }

export const NOMBRE_ROL: Record<Rol, string> = {
  mantenedora: 'Empresa mantenedora',
  guarda: 'Guarda',
  administrador: 'Administración',
  redactor: 'Técnico redactor',
  otro: 'Otro',
}

export interface Contacto {
  id: string
  nombre: string
  tipo: Tipo
  rol: Rol
  telefono: string | null
  email: string | null
  /** Las instalaciones de las que es la empresa responsable. */
  mantiene: string[]
  /** Las revisiones de las que se encarga. */
  revisiones: number
  /** Los partes de su empresa. */
  partes: number
  /** Las cuentas para entrar enlazadas a este contacto: la de la guarda o la de la empresa. */
  usuarios: number
}

export interface Datos {
  edificio: string
  contactos: Contacto[]
}

// Cada relación sale de su clave ajena: instalaciones.empresa_id, revisiones.responsable_id, partes.empresa_id
// y usuarios.contacto_id. Las cuentas salen con los permisos de quien pregunta: la administración lo ve todo.
const CAMPOS = 'id, nombre, tipo, rol, telefono, email, instalaciones(nombre), revisiones(count), partes(count), usuarios(count)'

const cuantos = (relacion: unknown) => (relacion as { count: number }[] | null)?.[0]?.count ?? 0

// Orden alfabético en español: la «Ñ» después de la «N» y sin distinguir tildes ni mayúsculas.
const orden = new Intl.Collator('es', { sensitivity: 'base' })

export async function leerContactos(supabase: SupabaseClient): Promise<Datos> {
  const [edificio, contactos] = await Promise.all([
    supabase.from('edificios').select('id').single(),
    supabase.from('contactos').select(CAMPOS),
  ])
  if (edificio.error) throw new Error(`No se pudo leer el edificio: ${edificio.error.message}`)
  if (contactos.error) throw new Error(`No se pudieron leer las empresas y personas: ${contactos.error.message}`)
  return {
    edificio: edificio.data.id,
    contactos: contactos.data.map(c => ({
      id: c.id, nombre: c.nombre, tipo: c.tipo, rol: c.rol, telefono: c.telefono, email: c.email,
      mantiene: ((c.instalaciones as { nombre: string }[] | null) ?? []).map(i => i.nombre).sort(orden.compare),
      revisiones: cuantos(c.revisiones), partes: cuantos(c.partes), usuarios: cuantos(c.usuarios),
    })).sort((a, b) => orden.compare(a.nombre, b.nombre)),
  }
}

/** La línea de la lista: «Empresa mantenedora · 600 000 001 · Mantiene: Calefacción y agua caliente». */
export function resumen(c: Contacto): string {
  return [NOMBRE_ROL[c.rol], c.telefono, c.mantiene.length > 0 && `Mantiene: ${c.mantiene.join(', ')}`].filter(Boolean).join(' · ')
}

/** «En uso: 1 instalación, 2 partes.», o '' si no se usa en ningún sitio y se puede borrar. */
export function enUso(c: Contacto): string {
  const usos = [
    c.mantiene.length > 0 && cuenta(c.mantiene.length, 'instalación', 'instalaciones'),
    c.partes > 0 && cuenta(c.partes, 'parte', 'partes'),
    c.revisiones > 0 && cuenta(c.revisiones, 'revisión', 'revisiones'),
    c.usuarios > 0 && cuenta(c.usuarios, 'cuenta para entrar', 'cuentas para entrar'),
  ].filter(Boolean)
  return usos.length === 0 ? '' : `En uso: ${usos.join(', ')}.`
}

/**
 * Si su papel no se puede cambiar. La aplicación elige por el papel: Instalaciones ofrece solo las empresas
 * mantenedoras, y una cuenta de guarda o de empresa va con un contacto de ese papel. Cambiarlo los descolgaría.
 */
export const papelFijo = (c: Contacto) => c.mantiene.length > 0 || c.usuarios > 0

/** Lo que se rellena en el formulario. Los campos vacíos van como ''. */
export interface Borrador {
  nombre: string
  tipo: Tipo
  rol: Rol
  telefono: string
  email: string
}

/** El borrador de un contacto que ya existe, o de uno nuevo: por defecto, una empresa mantenedora. */
export function borradorDe(c?: Contacto): Borrador {
  return {
    nombre: c?.nombre ?? '', tipo: c?.tipo ?? 'empresa', rol: c?.rol ?? 'mantenedora', telefono: c?.telefono ?? '', email: c?.email ?? '',
  }
}

/** La fila que se guarda. Lo vacío va como null, no como texto vacío. */
export function filaDe(b: Borrador) {
  return { nombre: b.nombre.trim(), tipo: b.tipo, rol: b.rol, telefono: b.telefono.trim() || null, email: b.email.trim() || null }
}

/** Da de alta un contacto o guarda sus cambios. */
export async function guardar(supabase: SupabaseClient, edificio: string, b: Borrador, id?: string): Promise<void> {
  const fila = filaDe(b)
  const { error, count } = id
    ? await supabase.from('contactos').update(fila, { count: 'exact' }).eq('id', id)
    : await supabase.from('contactos').insert({ ...fila, edificio_id: edificio }, { count: 'exact' })
  if (error) throw new Error(`No se ha podido guardar: ${error.message}`)
  if (count === 0) throw new Error('No se ha podido guardar: no tienes permiso, o ya no está.')
}

/** Borra un contacto que no está en uso. */
export async function borrar(supabase: SupabaseClient, id: string): Promise<void> {
  const { error, count } = await supabase.from('contactos').delete({ count: 'exact' }).eq('id', id)
  // 23503: algo lo usa. Puede que se haya empezado a usar después de abrir la lista.
  if (error?.code === '23503') throw new HaCambiado('Está en uso, así que no se puede borrar.')
  if (error) throw new Error(`No se ha podido borrar: ${error.message}`)
  if (count === 0) throw new Error('No se ha podido borrar: no tienes permiso, o ya no está.')
}
