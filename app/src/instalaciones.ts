// Las instalaciones del edificio, para darlas de alta, cambiarlas y borrarlas (issue #102).
// Solo la administración: la base de datos lo comprueba igualmente.
//
// La base de datos tampoco deja borrar una instalación con documentos o partes. Aquí se cuenta
// lo que tiene para no ofrecer un botón que va a fallar.

import type { SupabaseClient } from '@supabase/supabase-js'
import { HaCambiado } from './fichas.ts'

export type Estado = 'por-confirmar' | 'activa' | 'fuera-de-servicio' | 'no-aplica'

export const NOMBRE_ESTADO: Record<Estado, string> = {
  activa: 'Activa',
  'por-confirmar': 'Por confirmar',
  'fuera-de-servicio': 'Fuera de servicio',
  'no-aplica': 'No aplica',
}

export interface Instalacion {
  id: string
  nombre: string
  tipo: string
  estado: Estado
  ubicacion: string | null
  marca: string | null
  modelo: string | null
  numeroSerie: string | null
  ano: number | null
  empresa: string | null
  notas: string | null
  documentos: number
  partes: number
  revisiones: number
}

export interface Opcion { id: string; nombre: string }

export interface Datos {
  edificio: string
  instalaciones: Instalacion[]
  tipos: Opcion[]
  empresas: Opcion[]
}

/** Lo que se rellena en el formulario. Los campos vacíos van como ''. */
export interface Borrador {
  nombre: string
  tipo: string
  estado: Estado
  ubicacion: string
  marca: string
  modelo: string
  numeroSerie: string
  ano: string
  /** El identificador de una empresa, '' si no tiene, o EMPRESA_NUEVA. */
  empresa: string
  notas: string
  /** Solo si `empresa` es EMPRESA_NUEVA. */
  empresaNueva: { nombre: string; telefono: string; email: string }
}

/** En el formulario, para crear la empresa responsable sin salir de él. */
export const EMPRESA_NUEVA = 'nueva'

// Las cuentas salen de la base de datos con los permisos de quien pregunta: la administración lo ve todo,
// también los documentos de la papelera, que tampoco dejan borrar la instalación.
const CAMPOS = 'id, nombre, tipo_id, estado, ubicacion, marca, modelo, numero_serie, ano_instalacion, empresa_id, notas, documento_instalaciones(count), partes(count), revisiones(count)'

const cuantos = (relacion: unknown) => (relacion as { count: number }[] | null)?.[0]?.count ?? 0

export async function leerInstalaciones(supabase: SupabaseClient): Promise<Datos> {
  const [edificio, instalaciones, tipos, empresas] = await Promise.all([
    supabase.from('edificios').select('id').single(),
    supabase.from('instalaciones').select(CAMPOS).order('nombre'),
    supabase.from('tipos_instalacion').select('id, nombre').order('nombre'),
    supabase.from('contactos').select('id, nombre').eq('rol', 'mantenedora').order('nombre'),
  ])
  if (edificio.error) throw new Error(`No se pudo leer el edificio: ${edificio.error.message}`)
  if (instalaciones.error) throw new Error(`No se pudieron leer las instalaciones: ${instalaciones.error.message}`)
  if (tipos.error) throw new Error(`No se pudieron leer los tipos de instalación: ${tipos.error.message}`)
  if (empresas.error) throw new Error(`No se pudieron leer las empresas: ${empresas.error.message}`)
  return {
    edificio: edificio.data.id,
    instalaciones: instalaciones.data.map(i => ({
      id: i.id, nombre: i.nombre, tipo: i.tipo_id, estado: i.estado, ubicacion: i.ubicacion, marca: i.marca,
      modelo: i.modelo, numeroSerie: i.numero_serie, ano: i.ano_instalacion, empresa: i.empresa_id, notas: i.notas,
      documentos: cuantos(i.documento_instalaciones), partes: cuantos(i.partes), revisiones: cuantos(i.revisiones),
    })),
    tipos: tipos.data,
    empresas: empresas.data,
  }
}

/** El borrador de una instalación que ya existe, o de una nueva. */
export function borradorDe(i?: Instalacion): Borrador {
  return {
    nombre: i?.nombre ?? '', tipo: i?.tipo ?? '', estado: i?.estado ?? 'activa', ubicacion: i?.ubicacion ?? '',
    marca: i?.marca ?? '', modelo: i?.modelo ?? '', numeroSerie: i?.numeroSerie ?? '', ano: i?.ano?.toString() ?? '',
    empresa: i?.empresa ?? '', notas: i?.notas ?? '', empresaNueva: { nombre: '', telefono: '', email: '' },
  }
}

/** Dice qué no vale del año, o undefined si vale. Vacío vale: no siempre se sabe. */
export function faltaEnAno(ano: string, esteAno = new Date().getFullYear()): string | undefined {
  if (ano.trim() === '') return undefined
  const n = Number(ano)
  if (!/^[0-9]{4}$/.test(ano.trim()) || n < 1800 || n > esteAno) return `El año de instalación tiene que estar entre 1800 y ${esteAno}.`
  return undefined
}

/** La fila que se guarda. Lo vacío va como null, no como texto vacío. */
export function filaDe(b: Borrador, empresa: string | null) {
  const texto = (t: string) => t.trim() || null
  return {
    nombre: b.nombre.trim(), tipo_id: b.tipo, estado: b.estado, ubicacion: texto(b.ubicacion), marca: texto(b.marca),
    modelo: texto(b.modelo), numero_serie: texto(b.numeroSerie), ano_instalacion: b.ano.trim() ? Number(b.ano) : null,
    empresa_id: empresa, notas: texto(b.notas),
  }
}

/** Pasa a lenguaje llano los errores de la base de datos al guardar o borrar. Con `HaCambiado`, la lista se vuelve a leer. */
function explicar(error: { code?: string; message: string }, que: 'guardar' | 'borrar'): Error {
  // 23505: el nombre se repite. 23503 al borrar: tiene documentos o partes que la usan.
  // 23503 al guardar: la empresa elegida ya no existe (la ha borrado alguien mientras tanto).
  if (error.code === '23505') return new HaCambiado('Ya hay una instalación con ese nombre. Elige otro.')
  if (error.code === '23503' && que === 'borrar') {
    return new HaCambiado('Tiene documentos o partes, así que no se puede borrar. Márcala como «Fuera de servicio» o «No aplica».')
  }
  if (error.code === '23503') return new HaCambiado('La empresa elegida ya no existe. Elige otra, o déjala sin empresa.')
  return new Error(`No se ha podido ${que} la instalación: ${error.message}`)
}

/**
 * Da de alta una instalación o guarda sus cambios. Si se pide, crea antes la empresa responsable.
 * Si la instalación no se guarda, esa empresa nueva se borra, para no dejarla a medias.
 */
export async function guardar(supabase: SupabaseClient, edificio: string, b: Borrador, id?: string): Promise<void> {
  let empresa = b.empresa || null
  let creada: string | null = null
  if (empresa === EMPRESA_NUEVA) {
    const e = b.empresaNueva
    const { data, error } = await supabase.from('contactos').insert({
      edificio_id: edificio, tipo: 'empresa', rol: 'mantenedora', nombre: e.nombre.trim(),
      telefono: e.telefono.trim() || null, email: e.email.trim() || null,
    }).select('id').single()
    if (error) throw new Error(`No se ha podido crear la empresa: ${error.message}`)
    empresa = creada = data.id as string
  }

  const fila = filaDe(b, empresa)
  // Sin .select(): la base de datos no deja devolver la instalación nueva en la misma orden, porque
  // veo_instalacion la busca en la tabla y todavía no está. Sin pedirla, Supabase solo cuenta las filas.
  const { error, count } = id
    ? await supabase.from('instalaciones').update(fila, { count: 'exact' }).eq('id', id)
    : await supabase.from('instalaciones').insert({ ...fila, edificio_id: edificio }, { count: 'exact' })
  const fallo = error ? explicar(error, 'guardar')
    : count === 0 ? new Error('No se ha podido guardar: no tienes permiso, o la instalación ya no está.') : null
  if (fallo) {
    if (creada) await supabase.from('contactos').delete().eq('id', creada)
    throw fallo
  }
}

/** Borra una instalación sin documentos ni partes. Sus revisiones previstas se borran con ella. */
export async function borrar(supabase: SupabaseClient, id: string): Promise<void> {
  const { error, count } = await supabase.from('instalaciones').delete({ count: 'exact' }).eq('id', id)
  if (error) throw explicar(error, 'borrar')
  if (count === 0) throw new Error('No se ha podido borrar: no tienes permiso, o la instalación ya no está.')
}

// Orden alfabético en español: la «Ñ» después de la «N» y sin distinguir tildes ni mayúsculas.
const orden = new Intl.Collator('es', { sensitivity: 'base' })

/** Las instalaciones agrupadas por tipo, con los tipos por orden alfabético. Los tipos sin instalaciones no salen. */
export function porTipo(instalaciones: Instalacion[], tipos: Opcion[]): { tipo: string; nombre: string; instalaciones: Instalacion[] }[] {
  const nombre = new Map(tipos.map(t => [t.id, t.nombre]))
  const grupos = new Map<string, Instalacion[]>()
  for (const i of instalaciones) grupos.set(i.tipo, [...grupos.get(i.tipo) ?? [], i])
  return [...grupos].map(([tipo, lista]) => ({
    tipo, nombre: nombre.get(tipo) ?? tipo, instalaciones: [...lista].sort((a, b) => orden.compare(a.nombre, b.nombre)),
  })).sort((a, b) => orden.compare(a.nombre, b.nombre))
}

/** El enlace de su código QR: abre el formulario de parte con esta instalación elegida (tarea 2.2). */
export const enlaceQR = (id: string, web = window.location.origin) => `${web}/?instalacion=${id}`

/** «3 documentos», «1 parte», «sin partes». */
export const cuenta = (n: number, uno: string, varios: string) => n === 0 ? `sin ${varios}` : `${n} ${n === 1 ? uno : varios}`
