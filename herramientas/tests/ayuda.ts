// Ayudas comunes a varias pruebas. Todo lo que crean es ficticio.

import { PDFDocument, StandardFonts } from 'pdf-lib'
import { crearSeparadora } from '../src/separadora.ts'

// Dibujar el QR es lo que más tarda: cada hoja se crea una sola vez.
const hojas = new Map<string, Promise<Uint8Array>>()
function hoja(tipo: string): Promise<Uint8Array> {
  if (!hojas.has(tipo)) hojas.set(tipo, crearSeparadora(tipo || undefined))
  return hojas.get(tipo)!
}

/** Crea un PDF ficticio. Cada texto es una página; «---» es una hoja separadora, y «--- Informe», una hoja de tipo. */
export async function pdfFicticio(paginas: string[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const fuente = await pdf.embedFont(StandardFonts.Helvetica)
  for (const texto of paginas) {
    if (texto.startsWith('---')) {
      const separadora = await PDFDocument.load(await hoja(texto.slice(3).trim()))
      pdf.addPage((await pdf.copyPages(separadora, [0]))[0])
    } else {
      pdf.addPage([595.28, 841.89]).drawText(texto, { x: 60, y: 760, size: 18, font: fuente })
    }
  }
  return pdf.save()
}
