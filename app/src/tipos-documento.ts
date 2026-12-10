// Configuración › Tipos de documento (issue #20): las clases de documento que se eligen al subir un archivo.
// Los de serie valen para cualquier edificio y no se cambian. Cada edificio puede añadir los suyos.
// Solo la administración añade, renombra y borra los propios. La base de datos lo comprueba igualmente.
//
// La base de datos no deja borrar un tipo con documentos. Aquí se cuentan para no ofrecer un botón que va a fallar.

import type { SupabaseClient } from '@supabase/supabase-js'
import { cuenta } from './instalaciones.ts'

export interface TipoDocumento {
  id: string
  nombre: string
  /** Vale para cualquier edificio (en la base de datos, sin edificio) y no se cambia. */
  deSerie: boolean
  /** Sus documentos, también los de la Papelera: con ellos tampoco se puede borrar. */
  documentos: number
}

export interface Datos {
  edificio: string
  tipos: TipoDocumento[]
}

// Orden alfabético en español, y sin distinguir tildes ni mayúsculas al ver si un nombre se repite.
const orden = new Intl.Collator('es', { sensitivity: 'base' })

export async function leerTipos(supabase: SupabaseClient): Promise<Datos> {
  const [edificio, tipos] = await Promise.all([
    supabase.from('edificios').select('id').single(),
    // Los documentos salen de su clave ajena, documentos.tipo_id, con los permisos de quien pregunta.
    supabase.from('tipos_documento').select('id, nombre, edificio_id, documentos(count)'),
  ])
  if (edificio.error) throw new Error(`No se pudo leer el edificio: ${edificio.error.message}`)
  if (tipos.error) throw new Error(`No se pudieron leer los tipos de documento: ${tipos.error.message}`)
  return {
    edificio: edificio.data.id,
    tipos: tipos.data.map(t => ({
      id: t.id, nombre: t.nombre, deSerie: t.edificio_id === null,
      documentos: (t.documentos as { count: number }[] | null)?.[0]?.count ?? 0,
    })).sort((a, b) => orden.compare(a.nombre, b.nombre)),
  }
}

/** La línea de la lista: «2 documentos», «Sin documentos». */
export function resumen(t: TipoDocumento): string {
  const texto = cuenta(t.documentos, 'documento', 'documentos')
  return texto[0].toUpperCase() + texto.slice(1)
}

/** «En uso: 2 documentos.», o '' si no tiene ninguno y se puede borrar. */
export const enUso = (t: TipoDocumento) => t.documentos === 0 ? '' : `En uso: ${cuenta(t.documentos, 'documento', 'documentos')}.`

/**
 * Lo que no vale del nombre, o '' si vale. No se repite el de otro tipo, tampoco el de uno de serie:
 * al subir un documento, dos tipos con el mismo nombre no se distinguirían. `id` es el del tipo que se cambia.
 */
export function faltaEnNombre(nombre: string, tipos: TipoDocumento[], id?: string): string {
  if (!nombre.trim()) return 'Escribe un nombre.'
  const igual = tipos.find(t => t.id !== id && orden.compare(t.nombre, nombre.trim()) === 0)
  return igual ? `Ya hay un tipo que se llama «${igual.nombre}».` : ''
}

/** Añade un tipo propio o le cambia el nombre. */
export async function guardar(supabase: SupabaseClient, edificio: string, nombre: string, id?: string): Promise<void> {
  const { error, count } = id
    ? await supabase.from('tipos_documento').update({ nombre: nombre.trim() }, { count: 'exact' }).eq('id', id)
    : await supabase.from('tipos_documento').insert({ edificio_id: edificio, nombre: nombre.trim() }, { count: 'exact' })
  // 23505: otro tipo propio con ese nombre. Puede que lo haya añadido alguien después de abrir la lista.
  if (error?.code === '23505') throw new Error('Ya hay un tipo con ese nombre. Vuelve a la lista para verlo.')
  if (error) throw new Error(`No se ha podido guardar: ${error.message}`)
  if (count === 0) throw new Error('No se ha podido guardar: no tienes permiso, o ya no está.')
}

/** Borra un tipo propio que no tiene documentos. */
export async function borrar(supabase: SupabaseClient, id: string): Promise<void> {
  const { error, count } = await supabase.from('tipos_documento').delete({ count: 'exact' }).eq('id', id)
  // 23503: tiene documentos. Puede que se haya subido uno después de abrir la lista.
  if (error?.code === '23503') throw new Error('Tiene documentos, así que no se puede borrar. Vuelve a la lista para ver cuántos.')
  if (error) throw new Error(`No se ha podido borrar: ${error.message}`)
  if (count === 0) throw new Error('No se ha podido borrar: no tienes permiso, o ya no está.')
}
