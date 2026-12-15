// Los tipos de documento en la carga local (issue #137).
//
// En la columna `tipo` del listado vale el identificador (contrato-mantenimiento) o el nombre (Contrato de mantenimiento).
// Lo que no es ninguno de los que hay es un tipo nuevo: `importar` lo enseña y solo lo crea con --crear-tipos.
// Aquí no se toca ni el disco ni la base de datos.

import { limpiar } from '../../supabase/functions/_compartido/nombres.ts'
import type { Fila } from './csv.ts'

export interface TipoDocumento { id: string; nombre: string }

/** Un tipo del listado que no está en el Libro. */
export interface TipoNuevo {
  /** Como se escribió la primera vez, sin espacios de más. */
  nombre: string
  /** Las filas que lo llevan. */
  filas: number[]
  /** Los nombres de los tipos que se le parecen: puede ser una errata. */
  parecidos: string[]
}

/** Lo que admite la base de datos como nombre de un tipo. */
export const LARGO_TIPO = 100

/** El nombre de un tipo, sin espacios de más. Lo deja igual que tipo_documento_para, en la base de datos. */
export const nombreDeTipo = (texto: string) => texto.normalize('NFC').replace(/\s+/g, ' ').trim()

/**
 * El tipo que tiene ese identificador o, si no, ese nombre, sin distinguir mayúsculas, tildes, espacios ni signos.
 * Por nombre encuentra lo mismo que tipo_documento_para si los tipos llegan en su orden: primero los de serie.
 */
export function buscarTipo(texto: string, tipos: TipoDocumento[]): TipoDocumento | undefined {
  const id = texto.trim().toLowerCase()
  const nombre = limpiar(texto)
  // Sin letras ni números no hay nombre que buscar: una columna vacía no es de ningún tipo.
  return tipos.find(t => t.id === id) ?? (nombre === '' ? undefined : tipos.find(t => limpiar(t.nombre) === nombre))
}

/** Por qué un texto no puede ser el nombre de un tipo nuevo, o '' si puede. Son las reglas de tipo_documento_para. */
export function noValeComoTipo(texto: string): string {
  const nombre = nombreDeTipo(texto)
  if (nombre === '') return 'falta el tipo'
  if (limpiar(nombre) === '') return `el tipo «${nombre}» no vale: no tiene letras ni números`
  return nombre.length > LARGO_TIPO ? `el nombre del tipo es demasiado largo: ${LARGO_TIPO} caracteres como mucho` : ''
}

/** Palabras que no cuentan al comparar dos nombres: «Contrato mantenimiento» es «Contrato de mantenimiento». */
const ENLACES = new Set(['de', 'del', 'el', 'en', 'la', 'las', 'los', 'para', 'y'])
const palabras = (texto: string) => limpiar(texto).split('-').filter(p => p !== '' && !ENLACES.has(p))

/** Cuántas letras hay que poner, quitar o cambiar para pasar de una palabra a otra. */
function distancia(a: string, b: string): number {
  let anterior = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const fila = [i]
    for (let j = 1; j <= b.length; j++) {
      fila.push(Math.min(anterior[j] + 1, fila[j - 1] + 1, anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)))
    }
    anterior = fila
  }
  return anterior[b.length]
}

/**
 * La misma palabra, su plural o una errata: una letra en palabras de 6 o más, y dos en las de 9 o más.
 * En las cortas no se admiten erratas: «plan» no es «plano», ni «anual» es «manual».
 */
function casiIgual(a: string, b: string): boolean {
  if (a === b || [`${a}s`, `${a}es`].includes(b) || [`${b}s`, `${b}es`].includes(a)) return true
  const corta = Math.min(a.length, b.length)
  return distancia(a, b) <= (corta >= 9 ? 2 : corta >= 6 ? 1 : 0)
}

/** Si todas las palabras de una lista tienen su pareja en la otra. */
const todasEn = (unas: string[], otras: string[]) => unas.length > 0 && unas.every(a => otras.some(b => casiIgual(a, b)))

/**
 * Los nombres de los tipos que se parecen a uno que no está. Primero se buscan los que dicen lo mismo, con erratas.
 * Si no hay, los que tienen palabras de más o de menos: «Póliza» y «Póliza de seguro».
 */
export function parecidos(nombre: string, tipos: TipoDocumento[]): string[] {
  const suyas = palabras(nombre)
  const que = (seParecen: (otras: string[]) => boolean) =>
    tipos.filter(t => [t.nombre, t.id].some(texto => seParecen(palabras(texto)))).map(t => t.nombre)
  const iguales = que(otras => todasEn(suyas, otras) && todasEn(otras, suyas))
  return iguales.length > 0 ? iguales : que(otras => todasEn(suyas, otras) || todasEn(otras, suyas))
}

/** Cuántas filas de cada tipo nuevo se enseñan, para encontrarlas en el listado sin llenar la pantalla. */
const FILAS_A_LA_VISTA = 5

/** Una línea por tipo nuevo, por orden alfabético: cuántos documentos lleva, en qué filas y a cuál se parece. */
export function contarTiposNuevos(nuevos: TipoNuevo[]): string[] {
  return [...nuevos].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map(({ nombre, filas, parecidos }) => {
    const resto = filas.length - FILAS_A_LA_VISTA
    const cuales = filas.slice(0, FILAS_A_LA_VISTA).join(', ') + (resto > 0 ? ` y ${resto} más` : '')
    const pregunta = parecidos.length > 0 ? `. ¿Querías decir ${parecidos.map(p => `«${p}»`).join(' o ')}?` : ''
    return `${nombre}: ${filas.length === 1 ? '1 documento (fila' : `${filas.length} documentos (filas`} ${cuales})${pregunta}`
  })
}

/**
 * Cuántas filas hay de cada tipo, de más a menos, y al final las que no tienen: «certificado 12 · informe 8 · sin tipo 40».
 * `escanear` no se conecta al Libro, así que no sabe que un identificador y un nombre distintos son el mismo tipo.
 */
export function resumenTipos(filas: Fila[]): string {
  const grupos = new Map<string, { nombre: string; cuantas: number }>()
  let sinTipo = 0
  for (const fila of filas) {
    const nombre = nombreDeTipo(fila.tipo ?? '')
    if (nombre === '') { sinTipo++; continue }
    const clave = limpiar(nombre) || nombre
    const grupo = grupos.get(clave)
    if (grupo) grupo.cuantas++
    else grupos.set(clave, { nombre, cuantas: 1 })
  }
  const partes = [...grupos.values()]
    .sort((a, b) => b.cuantas - a.cuantas || a.nombre.localeCompare(b.nombre, 'es'))
    .map(g => `${g.nombre} ${g.cuantas}`)
  if (sinTipo > 0) partes.push(`sin tipo ${sinTipo}`)
  return partes.join(' · ')
}
