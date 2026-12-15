// Las revisiones previstas de una instalación (issue #20): las que avisan en Inicio cuando se acerca su fecha.
// Solo la administración las da de alta, las cambia y las borra. La base de datos lo comprueba igualmente.
//
// Al registrar el parte de una revisión, la base de datos mueve sola su próxima fecha (`actualizar_revision`).
// Aquí solo se pone la primera, o se corrige a mano.

import type { SupabaseClient } from '@supabase/supabase-js'
import { fechaCorta } from './archivo.ts'
import { HaCambiado } from './fichas.ts'
import { cuenta } from './instalaciones.ts'
import { sumarMeses } from './parte.ts'

export interface Revision {
  id: string
  descripcion: string
  /** Cada cuántos meses toca. null: todavía no se sabe. */
  meses: number | null
  /** El contacto que se encarga de ella. */
  responsable: string | null
  /** De dónde sale la periodicidad: la norma, el contrato o el manual. null si no se ha dicho. */
  fuente: string | null
  /** Si un técnico competente ha comprobado la periodicidad con su fuente. */
  verificado: boolean
  ultima: string | null
  proxima: string | null
  /** Cuántos partes la han cerrado. */
  partes: number
}

export interface Contacto { id: string; nombre: string }

/** Lo que pone la base de datos en `fuente` mientras nadie la ha dicho. */
const SIN_FUENTE = 'pendiente'

const CAMPOS = 'id, descripcion, periodicidad_meses, responsable_id, fuente, verificado, ultima, proxima, partes(count)'

const cuantos = (relacion: unknown) => (relacion as { count: number }[] | null)?.[0]?.count ?? 0

/** Las revisiones de una instalación y los contactos que pueden encargarse de ellas. */
export async function leerRevisiones(supabase: SupabaseClient, instalacion: string): Promise<{ revisiones: Revision[]; contactos: Contacto[] }> {
  const [revisiones, contactos] = await Promise.all([
    supabase.from('revisiones').select(CAMPOS).eq('instalacion_id', instalacion),
    supabase.from('contactos').select('id, nombre').order('nombre'),
  ])
  if (revisiones.error) throw new Error(`No se pudieron leer las revisiones: ${revisiones.error.message}`)
  if (contactos.error) throw new Error(`No se pudieron leer las empresas y personas: ${contactos.error.message}`)
  return {
    revisiones: ordenar(revisiones.data.map(r => ({
      id: r.id, descripcion: r.descripcion, meses: r.periodicidad_meses, responsable: r.responsable_id,
      fuente: r.fuente === SIN_FUENTE ? null : r.fuente, verificado: r.verificado, ultima: r.ultima, proxima: r.proxima,
      partes: cuantos(r.partes),
    }))),
    contactos: contactos.data,
  }
}

/** Primero la que toca antes. Las que no tienen fecha, al final. */
export function ordenar(revisiones: Revision[]): Revision[] {
  return [...revisiones].sort((a, b) =>
    (a.proxima ?? '9999').localeCompare(b.proxima ?? '9999') || a.descripcion.localeCompare(b.descripcion, 'es'))
}

/** «Cada mes», «Cada 3 meses», «Cada año», «Cada 5 años». */
export function cadaCuanto(meses: number | null): string {
  if (meses === null) return 'Sin periodicidad'
  if (meses === 1) return 'Cada mes'
  if (meses === 12) return 'Cada año'
  if (meses % 12 === 0) return `Cada ${meses / 12} años`
  return `Cada ${meses} meses`
}

/** La línea de la lista: «Cada 3 meses · Guarda de Ejemplo · Próxima: 15 dic 2026». */
export function resumen(r: Revision, contactos: Contacto[]): string {
  return [
    cadaCuanto(r.meses),
    contactos.find(c => c.id === r.responsable)?.nombre ?? 'Sin responsable',
    r.proxima ? `Próxima: ${fechaCorta(r.proxima)}` : 'Sin próxima fecha',
  ].join(' · ')
}

/** Lo que se rellena en el formulario. Los campos vacíos van como ''. */
export interface Borrador {
  descripcion: string
  meses: string
  responsable: string
  fuente: string
  verificado: boolean
  ultima: string
  proxima: string
}

/** El borrador de una revisión que ya existe, o de una nueva. */
export function borradorDe(r?: Revision): Borrador {
  return {
    descripcion: r?.descripcion ?? '', meses: r?.meses?.toString() ?? '', responsable: r?.responsable ?? '',
    fuente: r?.fuente ?? '', verificado: r?.verificado ?? false, ultima: r?.ultima ?? '', proxima: r?.proxima ?? '',
  }
}

const mesesValidos = (meses: string) => /^[0-9]+$/.test(meses.trim()) && Number(meses) >= 1

/** La próxima fecha: la escrita o, si está vacía, la última vez más los meses. '' si no se puede saber. */
export function proximaDe(b: Borrador): string {
  if (b.proxima) return b.proxima
  return b.ultima && mesesValidos(b.meses) ? sumarMeses(b.ultima, Number(b.meses)) : ''
}

/** Los campos del formulario que pueden llevar un aviso. */
export type Campo = 'meses' | 'ultima' | 'proxima' | 'verificado'

/** Dice qué falta o qué no vale, y en qué campo. undefined si se puede guardar. */
export function faltaEnRevision(b: Borrador, hoy: string): { campo: Campo; mensaje: string } | undefined {
  if (b.meses.trim() !== '' && !mesesValidos(b.meses)) {
    return { campo: 'meses', mensaje: 'Los meses tienen que ser un número entero, de 1 en adelante.' }
  }
  if (b.ultima > hoy) return { campo: 'ultima', mensaje: 'La última vez no puede ser después de hoy.' }
  const proxima = proximaDe(b)
  // Sin próxima fecha, la revisión no avisaría nunca.
  if (!proxima) {
    return { campo: 'proxima', mensaje: 'Falta la próxima fecha. Escríbela, o pon la última vez y cada cuántos meses para calcularla.' }
  }
  if (b.ultima && proxima <= b.ultima) return { campo: 'proxima', mensaje: 'La próxima tiene que ser después de la última vez.' }
  // Una periodicidad sin fuente revisada no se da por buena (CLAUDE.md).
  if (b.verificado && !b.fuente.trim()) {
    return { campo: 'verificado', mensaje: 'Para darla por confirmada, escribe antes de qué norma o documento sale.' }
  }
  return undefined
}

/** La fila que se guarda. Lo vacío va como null, salvo la fuente, que la base de datos pide siempre. */
export function filaDe(b: Borrador) {
  return {
    descripcion: b.descripcion.trim(), periodicidad_meses: b.meses.trim() ? Number(b.meses) : null,
    responsable_id: b.responsable || null, fuente: b.fuente.trim() || SIN_FUENTE, verificado: b.verificado,
    ultima: b.ultima || null, proxima: proximaDe(b) || null,
  }
}

/** Da de alta una revisión en una instalación, o guarda sus cambios. */
export async function guardar(supabase: SupabaseClient, edificio: string, instalacion: string, b: Borrador, id?: string): Promise<void> {
  const fila = filaDe(b)
  // Sin .select(), como en las instalaciones: la base de datos solo cuenta las filas.
  const { error, count } = id
    ? await supabase.from('revisiones').update(fila, { count: 'exact' }).eq('id', id)
    : await supabase.from('revisiones').insert({ ...fila, edificio_id: edificio, instalacion_id: instalacion }, { count: 'exact' })
  // 23503: alguien ha borrado mientras tanto el responsable o la instalación. El nombre de la clave dice cuál de los dos.
  if (error?.code === '23503' && error.message.includes('responsable_id')) {
    throw new HaCambiado('El responsable elegido ya no existe. Elige otro, o déjala sin responsable.')
  }
  // Aquí no se vuelve a leer la lista: sin su instalación, se cerraría la ficha, y con ella el error y lo escrito.
  if (error?.code === '23503') throw new Error('Esta instalación ya no existe. Vuelve a cargar la pantalla para ver las que hay.')
  if (error) throw new Error(`No se ha podido guardar la revisión: ${error.message}`)
  if (count === 0) throw new Error('No se ha podido guardar: no tienes permiso, o la revisión ya no está.')
}

/** Borra una revisión. Sus partes se quedan: la base de datos solo les quita el enlace a ella. */
export async function borrar(supabase: SupabaseClient, id: string): Promise<void> {
  const { error, count } = await supabase.from('revisiones').delete({ count: 'exact' }).eq('id', id)
  if (error) throw new Error(`No se ha podido borrar la revisión: ${error.message}`)
  if (count === 0) throw new Error('No se ha podido borrar: no tienes permiso, o la revisión ya no está.')
}

/** Lo que se pregunta antes de borrar: deja de avisar, y sus partes pierden el enlace a ella. */
export function preguntaBorrar(r: Revision): string {
  const partes = r.partes === 0 ? ''
    : r.partes === 1 ? ' Su parte se conserva, pero dejará de estar enlazado a esta revisión.'
    : ` Sus ${cuenta(r.partes, 'parte', 'partes')} se conservan, pero dejarán de estar enlazados a esta revisión.`
  return `¿Borrar «${r.descripcion}»? Dejará de avisar en Inicio.${partes}`
}
