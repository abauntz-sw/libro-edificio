// Subir documentos desde la web (tarea 1.2).
//
// La web no habla con GitHub. Manda cada PDF a la función «archivos», que comprueba el permiso,
// lo guarda en el repositorio del edificio y crea su ficha con registrar_documento.
//
// Aquí está lo que no depende de la pantalla: comprobar cada archivo, calcular su huella,
// buscar duplicados y mandarlo. Así se puede probar sin navegador.

import type { SupabaseClient } from '@supabase/supabase-js'
import { limpiar } from '../../supabase/functions/_compartido/nombres.ts'

/** El mismo límite que la función «archivos». GitHub admite más, pero la función tiene poca memoria. */
export const LIMITE_BYTES = 25 * 1024 * 1024
const MEGAS = LIMITE_BYTES / 1024 / 1024

/** Un archivo elegido, con su ficha, mientras se prepara y se sube. */
export interface Fila {
  /** Se crea al elegir el archivo y no cambia. Si la subida se repite, la función no duplica nada. */
  id: string
  archivo: File
  titulo: string
  /** El identificador de su tipo. Si es nuevo y aún no está en el Libro, la clave de su TipoNuevo. */
  tipo: string
  fecha: string
  caduca: string
  instalaciones: string[]
  /** La huella SHA-256, cuando ya está calculada. */
  huella?: string
  /** Si el archivo no se puede subir: es demasiado grande o no es un PDF. */
  rechazo?: string
  /** Si ya está en el Libro, o en esta misma tanda. */
  duplicado?: string
  estado: 'lista' | 'subiendo' | 'hecha' | 'error'
  mensaje?: string
}

export interface Opcion {
  id: string
  nombre: string
}

/**
 * Un tipo de documento que se ha escrito en la tanda y no está en el Libro (#137).
 * Se crea al guardar su primer documento: si se deja la tanda, no queda un tipo vacío.
 */
export interface TipoNuevo {
  /** Lo que llevan en `tipo` las filas que lo han elegido, hasta que se crea. */
  clave: string
  nombre: string
  /** La fila en la que se eligió «Nuevo tipo…»: en ella se escribe el nombre. */
  fila: string
}

/** Lo que falta en cada instalación, según la plantilla: los identificadores de sus tipos de documento. */
export type Faltan = Map<string, string[]>

/** Propone un título a partir del nombre del archivo: sin extensión y con espacios. */
export function tituloDesdeNombre(nombre: string): string {
  return nombre.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Un PDF empieza siempre por «%PDF-». Así no se cuela otro archivo con el nombre cambiado. */
export function esPdf(inicio: Uint8Array): boolean {
  return [0x25, 0x50, 0x44, 0x46, 0x2d].every((byte, i) => inicio[i] === byte)
}

/** Huella SHA-256 del contenido, en hexadecimal. Es la misma que calcula la función. */
export async function huellaSha256(contenido: ArrayBuffer): Promise<string> {
  const huella = new Uint8Array(await crypto.subtle.digest('SHA-256', contenido))
  return [...huella].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Dice por qué un archivo no se puede subir, o `undefined` si vale.
 * Mira el tamaño antes de leerlo, para no cargar en memoria un archivo enorme.
 */
export async function comprobarArchivo(archivo: File): Promise<string | undefined> {
  if (archivo.size === 0) return 'El archivo está vacío.'
  if (archivo.size > LIMITE_BYTES) {
    const pesa = (archivo.size / 1024 / 1024).toFixed(1).replace('.', ',')
    return `Pesa ${pesa} MB y el límite es ${MEGAS} MB. Redúcelo o cárgalo con la herramienta de carga local.`
  }
  const inicio = new Uint8Array(await archivo.slice(0, 5).arrayBuffer())
  if (!esPdf(inicio)) return 'No es un PDF. Desde la web solo se suben PDF.'
  return undefined
}

/** Prepara la fila de un archivo recién elegido: comprueba el archivo y calcula su huella. */
export async function prepararFila(archivo: File, id: string): Promise<Fila> {
  const fila: Fila = {
    id, archivo, titulo: tituloDesdeNombre(archivo.name), tipo: '', fecha: '', caduca: '', instalaciones: [], estado: 'lista',
  }
  fila.rechazo = await comprobarArchivo(archivo)
  if (!fila.rechazo) fila.huella = await huellaSha256(await archivo.arrayBuffer())
  return fila
}

/**
 * Busca en el Libro los documentos con estas huellas. Devuelve su título por huella.
 * Solo encuentra los que la persona puede ver. Los de la papelera los ve la administración, y lo dice.
 */
export async function buscarDuplicados(supabase: SupabaseClient, huellas: string[]): Promise<Map<string, string>> {
  const encontrados = new Map<string, string>()
  if (huellas.length === 0) return encontrados
  const { data, error } = await supabase.from('documentos').select('sha256, titulo, eliminado_en').in('sha256', huellas)
  if (error) throw new Error(`No se pudo comprobar si ya están en el Libro: ${error.message}`)
  for (const d of data) encontrados.set(d.sha256, d.eliminado_en ? `«${d.titulo}», en la papelera` : `«${d.titulo}»`)
  return encontrados
}

/**
 * Marca las filas repetidas: las que ya están en el Libro y las que se repiten dentro de la tanda.
 * Devuelve filas nuevas, sin cambiar las de entrada.
 */
export function marcarDuplicados(filas: Fila[], enElLibro: Map<string, string>): Fila[] {
  const vistas = new Map<string, string>()
  return filas.map(fila => {
    if (!fila.huella) return fila
    const enLibro = enElLibro.get(fila.huella)
    const enTanda = vistas.get(fila.huella)
    if (!enTanda) vistas.set(fila.huella, fila.archivo.name)
    const duplicado = enLibro
      ? `Ya está en el Libro como ${enLibro}.`
      : enTanda ? `Es el mismo archivo que «${enTanda}».` : undefined
    return { ...fila, duplicado }
  })
}

/**
 * Lo que le falta a una ficha para poder subirla, o una lista vacía si está completa.
 * Una empresa tiene que marcar al menos una instalación suya: la base de datos no le deja otra cosa.
 */
export function faltaEnFicha(fila: Fila, esEmpresa: boolean, nuevos: TipoNuevo[] = []): string[] {
  const falta: string[] = []
  if (fila.titulo.trim() === '') falta.push('el título')
  else if (fila.titulo.trim().length > 200) falta.push('un título más corto, de 200 letras como mucho')
  const nuevo = nuevos.find(n => n.clave === fila.tipo)
  if (fila.tipo === '') falta.push('el tipo')
  else if (nuevo && limpiar(nuevo.nombre) === '') falta.push('el nombre del tipo nuevo')
  if (fila.fecha === '') falta.push('la fecha')
  if (fila.caduca !== '' && fila.fecha !== '' && fila.caduca < fila.fecha) falta.push('una caducidad posterior a la fecha')
  if (esEmpresa && fila.instalaciones.length === 0) falta.push('la instalación')
  return falta
}

/**
 * El tipo que ya está en el Libro con ese nombre, sin distinguir mayúsculas, tildes, espacios ni signos.
 * Son las reglas de tipo_documento_para: si lo hay, la base de datos no crea otro.
 */
export function tipoConNombre(nombre: string, tipos: Opcion[]): Opcion | undefined {
  const limpio = limpiar(nombre)
  return limpio === '' ? undefined : tipos.find(t => limpiar(t.nombre) === limpio)
}

/** En qué fila se escribe el nombre de un tipo nuevo: donde se eligió o, si ya no lo lleva, en la primera que lo lleve. */
export function filaQueNombra(nuevo: TipoNuevo, filas: Fila[]): string | undefined {
  const suyas = filas.filter(f => f.tipo === nuevo.clave)
  return (suyas.find(f => f.id === nuevo.fila) ?? suyas[0])?.id
}

/** Los tipos para elegir: primero los que faltan en las instalaciones marcadas, y después los demás. */
export function ordenarTipos(tipos: Opcion[], faltan: Faltan, instalaciones: string[]): { faltan: Opcion[]; demas: Opcion[] } {
  const queFaltan = new Set(instalaciones.flatMap(i => faltan.get(i) ?? []))
  return { faltan: tipos.filter(t => queFaltan.has(t.id)), demas: tipos.filter(t => !queFaltan.has(t.id)) }
}

// Orden alfabético en español, como en las demás listas.
const orden = new Intl.Collator('es', { sensitivity: 'base' })

/**
 * Cuántos documentos hay de cada tipo, por orden alfabético, y al final los que no tienen:
 * «Certificado 3 · Contrato de mantenimiento 2 · Sin tipo 1». Un tipo nuevo aún sin nombre cuenta como sin tipo.
 */
export function contarPorTipo(filas: Fila[], tipos: Opcion[], nuevos: TipoNuevo[] = []): string {
  const grupos = new Map<string, { nombre: string; cuantos: number }>()
  let sinTipo = 0
  for (const fila of filas) {
    const nombre = (tipos.find(t => t.id === fila.tipo) ?? nuevos.find(n => n.clave === fila.tipo))?.nombre.trim() ?? ''
    const limpio = limpiar(nombre)
    if (limpio === '') { sinTipo++; continue }
    const grupo = grupos.get(limpio)
    if (grupo) grupo.cuantos++
    else grupos.set(limpio, { nombre: tipoConNombre(nombre, tipos)?.nombre ?? nombre, cuantos: 1 })
  }
  const partes = [...grupos.values()].sort((a, b) => orden.compare(a.nombre, b.nombre)).map(g => `${g.nombre} ${g.cuantos}`)
  if (sinTipo > 0) partes.push(`Sin tipo ${sinTipo}`)
  return partes.join(' · ')
}

/** El formulario que espera la función «archivos». */
export function formulario(fila: Fila): FormData {
  const datos = new FormData()
  datos.append('archivo', fila.archivo, fila.archivo.name)
  datos.append('id', fila.id)
  datos.append('tipo', fila.tipo)
  datos.append('titulo', fila.titulo.trim())
  datos.append('fecha', fila.fecha)
  if (fila.caduca) datos.append('caduca', fila.caduca)
  for (const instalacion of fila.instalaciones) datos.append('instalaciones', instalacion)
  return datos
}

/**
 * Manda un documento a la función «archivos». Devuelve el mensaje de error, o `undefined` si ha ido bien.
 * Si la función responde con un error, se muestra su motivo, que ya está escrito para la persona.
 */
export async function subir(supabase: SupabaseClient, fila: Fila): Promise<string | undefined> {
  const { error } = await supabase.functions.invoke('archivos', { body: formulario(fila) })
  if (!error) return undefined
  // Con un error de la función, `context` es su respuesta. Lleva un JSON con el motivo.
  const respuesta: unknown = (error as { context?: unknown }).context
  if (respuesta instanceof Response) {
    const cuerpo = await respuesta.json().catch(() => null) as { error?: string } | null
    if (cuerpo?.error) return cuerpo.error
  }
  return navigator.onLine ? 'No se pudo subir. Vuelve a intentarlo.' : SIN_RED_AL_GUARDAR
}

/** Lo que se dice si se va la red al guardar. */
export const SIN_RED_AL_GUARDAR = 'No hay conexión. Cuando vuelva, pulsa Guardar otra vez.'

/** Lo que la persona puede elegir: los tipos de documento y las instalaciones, por orden alfabético, y lo que falta en cada una. */
export async function leerOpciones(supabase: SupabaseClient): Promise<{ tipos: Opcion[]; instalaciones: Opcion[]; faltan: Faltan }> {
  const [tipos, instalaciones, huecos] = await Promise.all([
    supabase.from('tipos_documento').select('id, nombre').order('nombre'),
    supabase.from('instalaciones').select('id, nombre').order('nombre'),
    supabase.from('huecos').select('instalacion_id, tipo_documento_id'),
  ])
  if (tipos.error) throw new Error(`No se pudieron leer los tipos de documento: ${tipos.error.message}`)
  if (instalaciones.error) throw new Error(`No se pudieron leer las instalaciones: ${instalaciones.error.message}`)
  // Lo que falta solo sirve para ordenar la lista de tipos. Si no se puede leer, se sube igual.
  const faltan: Faltan = new Map()
  for (const h of huecos.data ?? []) faltan.set(h.instalacion_id, [...faltan.get(h.instalacion_id) ?? [], h.tipo_documento_id])
  return { tipos: tipos.data, instalaciones: instalaciones.data, faltan }
}
