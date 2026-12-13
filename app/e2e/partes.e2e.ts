// Issue #80: los partes que ya han llegado al Libro, de todas las instalaciones o de una, de 20 en 20,
// con su ficha, sus fotos y su certificado. Qué partes recibe cada perfil lo decide la base de datos
// (lo comprueba comprobar.mjs: «empresa no ve partes ajenos»); aquí se prueba lo que enseña la pantalla.
import { type BrowserContext, expect, type Page, test } from '@playwright/test'
import { abrir, barra, irA, rellenarParte, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

const filas = (page: Page, nombre: string) => page.getByRole('list', { name: nombre }).getByRole('listitem')
const ficha = (page: Page) => page.getByRole('article', { name: /^Ficha del parte del / })
/** El botón de la fila de un parte: el primero de su fila, porque debajo puede estar su ficha abierta. */
const fila = (page: Page, frase: string) => filas(page, 'Partes').filter({ hasText: frase }).getByRole('button').first()

async function entrarComo(page: Page, context: BrowserContext, perfil: ConstructorParameters<typeof SupabaseFalso>[0], antes?: () => void) {
  supabase = new SupabaseFalso(perfil)
  antes?.()
  await supabase.instalar(context)
  await abrir(page)
}

/** Una foto de 800 × 600, dibujada por el propio navegador. */
async function foto(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const lienzo = document.createElement('canvas')
    lienzo.width = 800
    lienzo.height = 600
    const contexto = lienzo.getContext('2d')!
    contexto.fillStyle = '#1d5c4d'
    contexto.fillRect(0, 0, 800, 600)
    return lienzo.toDataURL('image/jpeg', 0.9).split(',')[1]
  })
  return Buffer.from(base64, 'base64')
}

test('la guarda envía un parte con una foto, lo ve entre sus últimos partes y abre su ficha con la foto', async ({ page, context }) => {
  await entrarComo(page, context, 'guarda')
  await page.getByRole('button', { name: 'Registrar parte' }).click()
  await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
  await rellenarParte(page, 'Extintor del pasillo revisado, con foto.')
  await page.locator('input[accept="image/*"]').setInputFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: await foto(page) })
  await expect(page.getByRole('list', { name: 'Fotos del parte' }).getByRole('listitem')).toHaveCount(1)
  await page.getByRole('button', { name: 'Enviar parte' }).click()
  await expect(page.getByText(/^Parte enviado, con una foto\./)).toBeVisible()

  // En Inicio, el primero de los últimos partes. Al tocarlo se abre su ficha, en la pantalla Partes.
  await irA(page, 'Inicio')
  const ultimo = filas(page, 'Últimos partes').first()
  await expect(ultimo).toContainText('Extintor del pasillo revisado, con foto.')
  await expect(ultimo).toContainText('Tuyo')
  await ultimo.getByRole('button').click()
  await expect(page.getByRole('heading', { name: 'Partes', level: 1 })).toBeVisible()
  await expect(fila(page, 'Extintor del pasillo')).toHaveAttribute('aria-expanded', 'true')
  await expect(fila(page, 'Extintor del pasillo')).toContainText('Cierra: Revisión de extintores y equipos por el titular · Una foto')
  await expect(ficha(page)).toContainText('Extintor del pasillo revisado, con foto.')
  await expect(ficha(page)).toContainText('Tú')

  // La miniatura es la foto que se envió, bajada de la función «archivos».
  const miniatura = ficha(page).getByRole('button', { name: 'Ver en grande la foto 1 de 1' })
  await expect(miniatura).toBeVisible()
  expect(await miniatura.locator('img').evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth))).toBe(800)
  expect(supabase.fotosBajadas).toEqual([...supabase.fotos.keys()])

  // En grande, en un diálogo: se cierra con Escape y el foco vuelve a la miniatura.
  await miniatura.click()
  const dialogo = page.getByRole('dialog', { name: 'Foto 1 de 1' })
  await expect(dialogo.getByRole('img', { name: 'Foto 1 del parte' })).toBeVisible()
  await expect(dialogo.getByRole('button', { name: 'Cerrar' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialogo).toBeHidden()
  await expect(miniatura).toBeFocused()
  // Tocando fuera de la foto, también.
  await miniatura.click()
  await expect(dialogo).toBeVisible()
  await page.mouse.click(4, 4)
  await expect(dialogo).toBeHidden()

  // «Atrás» vuelve a Inicio.
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Inicio', level: 1 })).toBeVisible()
})

test('la administración ve los partes de todas las instalaciones o de una, de 20 en 20', async ({ page, context }) => {
  await entrarComo(page, context, 'admin', () => supabase.anadirPartesViejos(25))
  await irA(page, 'Partes')

  // Los 20 más nuevos, con la instalación en cada fila. Primero el de la caldera, con su certificado.
  await expect(filas(page, 'Partes')).toHaveCount(20)
  await expect(page.getByText('Los 20 más recientes · todas las instalaciones', { exact: true })).toBeVisible()
  await expect(filas(page, 'Partes').first()).toContainText('Purga del circuito y ajuste de presión.')
  await expect(filas(page, 'Partes').first()).toContainText('Calefacción y agua caliente')
  await expect(filas(page, 'Partes').first()).toContainText('Con certificado')
  await page.getByRole('button', { name: 'Ver más partes' }).click()
  await expect(filas(page, 'Partes')).toHaveCount(31)
  await expect(page.getByText('31 partes · todas las instalaciones', { exact: true })).toBeVisible()
  await expect(filas(page, 'Partes').last()).toContainText('Comprobación rutinaria 25.')
  await expect(page.getByRole('button', { name: 'Ver más partes' })).toHaveCount(0)

  // Los de una instalación, sin repetir su nombre en cada fila. En el móvil se elige en una hoja, desde la barra.
  await barra(page).getByRole('button', { name: 'Instalación' }).click()
  await page.getByRole('dialog', { name: 'Instalación' }).getByRole('button', { name: 'Protección contra incendios' }).click()
  await expect(page.getByText('3 partes · Protección contra incendios', { exact: true })).toBeVisible()
  await expect(filas(page, 'Partes')).toHaveCount(3)
  await expect(filas(page, 'Partes').first()).not.toContainText('Protección contra incendios')
  await expect(fila(page, 'Revisión anual de extintores.')).toContainText('Cierra: Revisión anual por empresa mantenedora')

  // Su ficha se abre debajo y se cierra con «Cerrar», en la barra; el foco vuelve a su fila.
  await fila(page, 'Revisión anual de extintores.').click()
  await expect(fila(page, 'Revisión anual de extintores.')).toHaveAttribute('aria-expanded', 'true')
  await expect(ficha(page)).toContainText('Extintores Ficticios SL')
  await expect(ficha(page).getByRole('definition').filter({ hasText: 'No lleva' })).toBeVisible()
  await barra(page).getByRole('button', { name: 'Cerrar' }).click()
  await expect(ficha(page)).toBeHidden()
  await expect(fila(page, 'Revisión anual de extintores.')).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('una empresa abre desde Inicio todos los partes y descarga el certificado de uno de su empresa', async ({ page, context }) => {
  await entrarComo(page, context, 'empresa')
  await page.getByRole('button', { name: 'Ver todos los partes' }).click()

  await expect(fila(page, 'Purga del circuito')).toContainText('Tuyo')
  await fila(page, 'Purga del circuito').click()
  await expect(ficha(page)).toContainText('Técnico de Ejemplo (tu empresa)')
  await expect(ficha(page)).toContainText('1,5 h')
  await expect(ficha(page)).toContainText('Válvula de purga')
  await expect(ficha(page)).toContainText('Revisión de la caldera')

  const descarga = page.waitForEvent('download')
  await barra(page).getByRole('button', { name: 'Certificado' }).click()
  expect((await descarga).suggestedFilename()).toBe('scan0015.pdf')
  expect(supabase.bajados).toEqual(['d-caldera'])
})

test('sin cobertura, la foto que no baja se dice y se puede reintentar', async ({ page, context }) => {
  await entrarComo(page, context, 'admin')
  supabase.fotos.set('f-luces', { parte: 'p-luces', bytes: await foto(page) })
  await irA(page, 'Partes')
  await expect(fila(page, 'Comprobación de luces')).toContainText('Una foto')

  await supabase.red(false)
  await fila(page, 'Comprobación de luces').click()
  await expect(page.getByRole('alert')).toHaveText('Una foto no se ha podido bajar: No hay conexión. Prueba otra vez cuando haya cobertura.')
  await expect(ficha(page)).toContainText('Sin foto')

  await supabase.red(true)
  await page.getByRole('button', { name: 'Reintentar las fotos' }).click()
  await expect(ficha(page).getByRole('button', { name: 'Ver en grande la foto 1 de 1' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
