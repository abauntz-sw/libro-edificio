// Parte un PDF escaneado en un PDF por documento, usando las hojas separadoras como cortes.

import { createCanvas } from '@napi-rs/canvas'
import lectorQR from 'jsqr'
import { PDFDocument } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { leerCodigo } from './separadora.ts'

// jsqr es un módulo antiguo: sus tipos lo describen envuelto en «default», pero Node entrega la función directamente.
const leerQR = lectorQR as unknown as typeof lectorQR.default

// Cada página se dibuja como imagen para buscar el QR. Con 150 ppp el QR se lee bien y va rápido.
const ESCALA = 150 / 72

/** Lo que se sabe de un PDF tras mirarlo página a página. */
export interface Analisis {
  paginas: number
  /** Posiciones de las hojas separadoras, también las de tipo. La primera página es la 0. */
  separadoras: number[]
  /** De esas, las que son de tipo: su posición y el nombre del tipo, como «Certificado». */
  tipos: Map<number, string>
  /** Cuántas páginas tienen texto que se puede buscar. */
  paginasConTexto: number
}

/** Mira cada página: si es una hoja separadora y si tiene texto. */
export async function analizar(pdf: Uint8Array): Promise<Analisis> {
  // pdf.js se queda con los datos que recibe y no admite un Buffer de Node, así que se le da una copia.
  const tarea = getDocument({ data: new Uint8Array(pdf), verbosity: 0 })
  const analisis: Analisis = { paginas: 0, separadoras: [], tipos: new Map(), paginasConTexto: 0 }
  try {
    const documento = await tarea.promise
    analisis.paginas = documento.numPages
    for (let n = 1; n <= documento.numPages; n++) {
      const pagina = await documento.getPage(n)

      const contenido = await pagina.getTextContent()
      if (contenido.items.some(i => 'str' in i && i.str.trim() !== '')) analisis.paginasConTexto++

      const vista = pagina.getViewport({ scale: ESCALA })
      const ancho = Math.ceil(vista.width)
      const alto = Math.ceil(vista.height)
      const lienzo = createCanvas(ancho, alto)
      // El lienzo de @napi-rs/canvas hace el papel del de un navegador, que es lo que espera pdf.js.
      await pagina.render({ canvas: lienzo as unknown as HTMLCanvasElement, viewport: vista }).promise
      const imagen = lienzo.getContext('2d').getImageData(0, 0, ancho, alto)
      const hoja = leerCodigo(leerQR(imagen.data, ancho, alto)?.data)
      if (hoja) analisis.separadoras.push(n - 1)
      if (hoja?.tipo) analisis.tipos.set(n - 1, hoja.tipo)
      pagina.cleanup()
    }
  } finally {
    await tarea.destroy()
  }
  return analisis
}

/** Devuelve las posiciones de las páginas que son hojas separadoras. La primera página es la 0. */
export async function buscarSeparadoras(pdf: Uint8Array): Promise<number[]> {
  return (await analizar(pdf)).separadoras
}

/**
 * Dice si un PDF ya está listo para `escanear` y no hay que tocarlo:
 * no tiene hojas separadoras y todas sus páginas tienen texto.
 * Si se tocara, la copia tendría otra huella y `escanear` no la reconocería como repetida.
 */
export const yaEstaListo = (analisis: Analisis) =>
  analisis.separadoras.length === 0 && analisis.paginas > 0 && analisis.paginasConTexto === analisis.paginas

/**
 * Agrupa las páginas en documentos: cada separadora cierra un documento y no entra en ninguno.
 * Dos separadoras seguidas, o una al principio o al final, no crean documentos vacíos.
 */
export function agrupar(totalPaginas: number, separadoras: number[]): number[][] {
  const cortes = new Set(separadoras)
  const grupos: number[][] = []
  let actual: number[] = []
  for (let pagina = 0; pagina < totalPaginas; pagina++) {
    if (!cortes.has(pagina)) { actual.push(pagina); continue }
    if (actual.length > 0) grupos.push(actual)
    actual = []
  }
  if (actual.length > 0) grupos.push(actual)
  return grupos
}

/**
 * El tipo de cada documento de `agrupar`: el de la última hoja de tipo que tiene delante. Vacío si no hay ninguna.
 * Una hoja separadora normal no lo cambia: detrás de una hoja de tipo puede ir todo un montón de certificados.
 */
export function tipoDeCada(grupos: number[][], tipos: Map<number, string>): string[] {
  const hojas = [...tipos.keys()].sort((a, b) => a - b)
  return grupos.map(grupo => {
    const ultima = hojas.filter(hoja => hoja < grupo[0]).at(-1)
    return ultima === undefined ? '' : tipos.get(ultima)!
  })
}

/**
 * Parte el PDF y devuelve un PDF por documento, sin las hojas separadoras. Las páginas se copian tal cual.
 * Si ya se conocen las separadoras, se pueden pasar para no volver a buscarlas.
 */
export async function partir(pdf: Uint8Array, separadoras?: number[]): Promise<Uint8Array[]> {
  const original = await PDFDocument.load(pdf)
  const grupos = agrupar(original.getPageCount(), separadoras ?? await buscarSeparadoras(pdf))
  const partes: Uint8Array[] = []
  for (const grupo of grupos) {
    const parte = await PDFDocument.create()
    for (const pagina of await parte.copyPages(original, grupo)) parte.addPage(pagina)
    partes.push(await parte.save())
  }
  return partes
}
