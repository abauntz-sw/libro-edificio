// Lo que `preparar` ya ha procesado, para que `escanear` lo reconozca.
//
// Tras `preparar`, los originales siguen en su carpeta: el PDF de la tanda con las hojas separadoras y los
// .docx. Si después se escanea esa carpeta, salen en el listado junto a los PDF preparados, y alguien podría
// marcar con «si» la tanda entera o el .docx. Por eso `preparar` deja en la carpeta de la tanda una lista,
// `.preparados.csv`, con la huella de cada original. `escanear` la busca y avisa, e `importar` no los carga.
//
// Se reconoce por la huella, no por el nombre: así da igual si el original se ha movido o renombrado.
//
// Si el montón llevaba hojas de tipo (#137), deja otra lista, `.tipos.csv`, con el tipo de cada PDF que ha salido.
// `escanear` lo pone en la columna `tipo`, para no escribirlo fila a fila.

import { existsSync } from 'node:fs'
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { escribirCsv, type Fila, leerCsv } from './csv.ts'
import { AVISO_PREPARADO, juntarAvisos } from './listado.ts'

/** Empieza por un punto: `escanear` no lo lista como documento. */
export const LISTA_PREPARADOS = '.preparados.csv'
const COLUMNAS = ['original', 'sha256', 'pdf']
export const LISTA_TIPOS = '.tipos.csv'
const COLUMNAS_TIPOS = ['pdf', 'sha256', 'tipo']

export interface Preparado {
  original: string
  sha256: string
  /** Los PDF que salieron de él, separados por «, ». */
  pdf: string
}

/** El tipo de un PDF de la tanda, según su hoja de tipo. */
export interface ConTipo {
  pdf: string
  sha256: string
  tipo: string
}

/** Suma filas a una lista. Si todavía no existe, la crea. */
async function sumar(ruta: string, columnas: string[], nuevas: Fila[]): Promise<void> {
  if (nuevas.length === 0) return
  const anteriores = existsSync(ruta) ? leerCsv(await readFile(ruta, 'utf8')).filas : []
  await writeFile(ruta, escribirCsv(columnas, [...anteriores, ...nuevas]), 'utf8')
}

/** Añade a la lista de la carpeta de la tanda lo que se acaba de preparar. Si la lista ya existe, se suma. */
export const apuntarPreparados = (carpetaTanda: string, nuevos: Preparado[]) =>
  sumar(join(carpetaTanda, LISTA_PREPARADOS), COLUMNAS, nuevos.map(p => ({ ...p })))

/** Añade a la lista de la carpeta de la tanda el tipo de los PDF que acaban de salir. Si la lista ya existe, se suma. */
export const apuntarTipos = (carpetaTanda: string, nuevos: ConTipo[]) =>
  sumar(join(carpetaTanda, LISTA_TIPOS), COLUMNAS_TIPOS, nuevos.map(p => ({ ...p })))

/** Busca las listas que se llaman `lista` dentro de una carpeta y sus subcarpetas. */
async function buscarDentro(carpeta: string, lista: string, encontradas: string[]): Promise<void> {
  let entradas
  try {
    entradas = await readdir(carpeta, { withFileTypes: true })
  } catch {
    return
  }
  for (const entrada of entradas) {
    const completa = join(carpeta, entrada.name)
    if (entrada.isFile() && entrada.name === lista) encontradas.push(completa)
    else if (entrada.isDirectory() && !entrada.name.startsWith('.')) await buscarDentro(completa, lista, encontradas)
  }
}

/**
 * Las listas que se llaman `nombreLista`, dentro de lo escaneado y en las carpetas «Escaneos …» de al lado,
 * que es donde `preparar` deja la tanda si no se le dice otra cosa. Cada una, una vez.
 */
async function buscarListas(rutas: string[], nombreLista: string): Promise<Set<string>> {
  const listas = new Set<string>()
  const vecinas = new Set<string>()
  for (const ruta of rutas.map(r => resolve(r))) {
    const carpeta = (await stat(ruta)).isDirectory() ? ruta : dirname(ruta)
    const dentro: string[] = []
    await buscarDentro(carpeta, nombreLista, dentro)
    for (const lista of dentro) listas.add(lista)
    vecinas.add(dirname(carpeta))
  }
  for (const padre of vecinas) {
    let hermanas: string[] = []
    try { hermanas = await readdir(padre) } catch { /* sin permiso: se sigue */ }
    for (const nombre of hermanas.filter(n => n.startsWith('Escaneos '))) {
      const lista = join(padre, nombre, nombreLista)
      if (existsSync(lista)) listas.add(lista)
    }
  }
  return listas
}

/** Las huellas de los originales ya preparados, con la carpeta de su tanda. */
export async function buscarPreparados(rutas: string[]): Promise<Map<string, string>> {
  const preparados = new Map<string, string>()
  for (const lista of await buscarListas(rutas, LISTA_PREPARADOS)) {
    for (const fila of leerCsv(await readFile(lista, 'utf8')).filas) {
      if (fila.sha256) preparados.set(fila.sha256, dirname(lista))
    }
  }
  return preparados
}

/** Las huellas de los PDF que salieron de detrás de una hoja de tipo, con su tipo. */
export async function buscarTipos(rutas: string[]): Promise<Map<string, string>> {
  const tipos = new Map<string, string>()
  for (const lista of await buscarListas(rutas, LISTA_TIPOS)) {
    for (const fila of leerCsv(await readFile(lista, 'utf8')).filas) {
      if (fila.sha256 && fila.tipo) tipos.set(fila.sha256, fila.tipo)
    }
  }
  return tipos
}

/**
 * Pone el tipo de su hoja a lo recién escaneado. Devuelve a cuántas filas.
 * Va antes de `combinar`, que solo añade las filas nuevas: lo que una persona haya cambiado o borrado no se toca.
 */
export function ponerTipos(escaneadas: Fila[], tipos: Map<string, string>): number {
  const conTipo = escaneadas.filter(f => tipos.has(f.sha256))
  for (const fila of conTipo) fila.tipo = tipos.get(fila.sha256)!
  return conTipo.length
}

/** Añade el aviso a las filas cuyo archivo ya se preparó. Devuelve cuántas son. */
export function marcarPreparados(filas: Fila[], preparados: Map<string, string>): number {
  let marcadas = 0
  for (const fila of filas) {
    const tanda = preparados.get(fila.sha256)
    if (!tanda) continue
    fila.aviso = juntarAvisos(fila.aviso, `${AVISO_PREPARADO}: usa los PDF de «${basename(tanda)}» (${tanda})`)
    marcadas++
  }
  return marcadas
}
