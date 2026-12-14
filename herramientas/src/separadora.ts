// La hoja separadora: una página con un código QR que se pone entre documento y documento
// antes de escanear un montón de papel seguido.
//
// Una hoja de tipo (#137) es una separadora que además dice el tipo de lo que va detrás: «Certificado».

import { PDFDocument, type PDFFont, StandardFonts } from 'pdf-lib'
import QRCode from 'qrcode'
import { limpiar } from '../../supabase/functions/_compartido/nombres.ts'

/** Texto que lleva el QR. Es fijo: todas las hojas separadoras son iguales. */
export const CODIGO_SEPARADORA = 'LIBRO-DEL-EDIFICIO:HOJA-SEPARADORA'
/** Como empieza el QR de una hoja de tipo. Detrás va el nombre del tipo. */
const CODIGO_TIPO = 'LIBRO-DEL-EDIFICIO:HOJA-TIPO:'

const A4: [number, number] = [595.28, 841.89]   // en puntos
/** Lo que admite también la base de datos. */
const LARGO_TIPO = 100

/** Si el texto de un QR es de una hoja separadora. En una de tipo, dice cuál. Si es otro QR, null. */
export function leerCodigo(texto: string | undefined): { tipo: string } | null {
  if (texto === CODIGO_SEPARADORA) return { tipo: '' }
  return texto?.startsWith(CODIGO_TIPO) ? { tipo: texto.slice(CODIGO_TIPO.length).trim() } : null
}

/** El nombre de un tipo, sin espacios de más. Da un error si no vale. */
function comprobarTipo(tipo: string, fuente: PDFFont): string {
  const nombre = tipo.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (limpiar(nombre) === '') throw new Error('Escribe el nombre del tipo, por ejemplo: --tipo "Certificado"')
  if (nombre.length > LARGO_TIPO) throw new Error(`El nombre del tipo es demasiado largo: ${LARGO_TIPO} caracteres como mucho`)
  // La letra de la hoja solo tiene las letras y los signos del español y los idiomas cercanos.
  try { fuente.encodeText(nombre) } catch { throw new Error(`«${nombre}» lleva algún signo que no se puede imprimir en la hoja`) }
  return nombre
}

/** Reparte el texto en dos líneas como mucho, con la letra más grande que quepa. */
function enGrande(texto: string, fuente: PDFFont, ancho: number): { lineas: string[]; tamano: number } {
  for (let tamano = 44; ; tamano -= 2) {
    const lineas = ['']
    for (const palabra of texto.split(' ')) {
      const junta = `${lineas.at(-1)} ${palabra}`.trim()
      if (lineas.at(-1) === '' || fuente.widthOfTextAtSize(junta, tamano) <= ancho) lineas[lineas.length - 1] = junta
      else lineas.push(palabra)
    }
    const cabe = lineas.length <= 2 && lineas.every(l => fuente.widthOfTextAtSize(l, tamano) <= ancho)
    if (cabe || tamano <= 6) return { lineas, tamano }
  }
}

/** Crea el PDF imprimible de la hoja separadora, en A4. Con `tipo`, el de la hoja de ese tipo. */
export async function crearSeparadora(tipo?: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const pagina = pdf.addPage(A4)
  const [ancho, alto] = A4
  const normal = await pdf.embedFont(StandardFonts.Helvetica)
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold)

  const centrado = (texto: string, y: number, tamano: number, fuente = normal) =>
    pagina.drawText(texto, { x: (ancho - fuente.widthOfTextAtSize(texto, tamano)) / 2, y, size: tamano, font: fuente })

  let codigo = CODIGO_SEPARADORA
  let lineas = [
    'Pon una hoja como esta entre un documento y el siguiente.',
    'Después escanea todo el montón seguido.',
    'El programa parte el escaneo por estas hojas y las descarta.',
  ]
  if (tipo === undefined) {
    pdf.setTitle('Hoja separadora del Libro del Edificio')
    centrado('HOJA SEPARADORA', alto - 110, 34, negrita)
    centrado('Libro del Edificio', alto - 145, 16)
  } else {
    const nombre = comprobarTipo(tipo, negrita)
    codigo = CODIGO_TIPO + nombre
    pdf.setTitle(`Hoja de tipo del Libro del Edificio: ${nombre}`)
    centrado('HOJA DE TIPO · Libro del Edificio', alto - 80, 16)
    const grande = enGrande(nombre, negrita, ancho - 100)
    grande.lineas.forEach((linea, i) => centrado(linea, alto - 140 - i * grande.tamano * 1.15, grande.tamano, negrita))
    lineas = [
      'Pon esta hoja delante de los documentos de este tipo.',
      'Entre un documento y el siguiente, pon una hoja separadora.',
      'El programa apunta el tipo, parte el escaneo por esta hoja y la descarta.',
    ]
  }

  // QR grande y con mucha corrección de errores, para que se lea aunque el escaneo salga torcido o sucio.
  const lado = 320
  const qr = await pdf.embedPng(await QRCode.toBuffer(codigo, { errorCorrectionLevel: 'H', margin: 4, width: 1200 }))
  pagina.drawImage(qr, { x: (ancho - lado) / 2, y: (alto - lado) / 2, width: lado, height: lado })

  lineas.push('Se puede reutilizar. No la grapes ni escribas sobre el código.')
  lineas.forEach((linea, i) => centrado(linea, 190 - i * 24, 14))
  return pdf.save()
}
