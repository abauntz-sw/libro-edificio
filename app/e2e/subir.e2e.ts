// Issue #137: en Subir, un tipo de documento que no está en la lista se escribe allí mismo y se crea al guardar.
import { expect, type Page, test } from '@playwright/test'
import { abrir, barra, irA, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

async function entrarEnSubir(page: Page, context: Parameters<SupabaseFalso['instalar']>[0], perfil: 'admin' | 'empresa' = 'admin') {
  supabase = new SupabaseFalso(perfil)
  await supabase.instalar(context)
  await abrir(page)
  await irA(page, 'Subir')
}

/** Elige unos PDF ficticios, cada uno con su contenido, y les pone la fecha. */
async function elegir(page: Page, ...nombres: string[]) {
  await page.locator('input[type="file"]').setInputFiles(nombres.map(name => ({
    name, mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.7 ${name}`),
  })))
  for (const nombre of nombres) await ficha(page, nombre).getByLabel('Fecha del documento').fill('2026-03-10')
}

/** La ficha de un archivo. */
const ficha = (page: Page, archivo: string) => page.locator('.tarjeta').filter({ has: page.getByText(archivo, { exact: true }) })
const tipo = (page: Page, archivo: string) => ficha(page, archivo).getByRole('combobox', { name: 'Tipo' })
const guardar = (page: Page) => barra(page).getByRole('button', { name: 'Guardar' })
/** El tipo con que ha llegado cada documento, por su título. */
const llegados = () => Object.fromEntries([...supabase.certificados.values()].map(d => [d.titulo, d.tipo]))

test('un tipo nuevo se escribe una vez, vale para toda la tanda y se crea al guardar', async ({ page, context }) => {
  await entrarEnSubir(page, context)
  await elegir(page, 'uno.pdf', 'dos.pdf', 'tres.pdf')
  await expect(page.getByText('Sin tipo 3')).toBeVisible()

  await tipo(page, 'uno.pdf').selectOption('Certificado')
  await tipo(page, 'dos.pdf').selectOption('Nuevo tipo…')
  const nombre = page.getByLabel('Nombre del tipo nuevo')
  await expect(nombre).toBeFocused()
  // Sin nombre, los demás archivos aún no lo pueden elegir, y no se guarda nada.
  await expect(tipo(page, 'tres.pdf').getByRole('group', { name: 'Nuevos' })).toHaveCount(0)
  await tipo(page, 'tres.pdf').selectOption('Licencia')
  await guardar(page).click()
  await expect(page.getByRole('alert')).toHaveText('A «dos.pdf» le falta el nombre del tipo nuevo.')

  await nombre.fill('Memoria técnica')
  await tipo(page, 'tres.pdf').selectOption('Memoria técnica')
  await expect(nombre).toHaveCount(1)
  await expect(page.getByText('Certificado 1 · Memoria técnica 2')).toBeVisible()
  // Los archivos no cambian de sitio al elegir su tipo.
  await expect(page.locator('.tarjeta .nombre')).toHaveText(['uno.pdf', 'dos.pdf', 'tres.pdf'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(supabase.tiposPedidos).toEqual([])

  await guardar(page).click()
  await expect(page.getByRole('status')).toHaveText(
    '3 documentos guardados en el Libro y en el repositorio del edificio. Por tipo: Certificado 1 · Memoria técnica 2.')
  expect(supabase.tiposPedidos).toEqual(['Memoria técnica'])
  expect(llegados()).toEqual({ uno: 'certificado', dos: 'memoria-tecnica', tres: 'memoria-tecnica' })

  // En el móvil, los grupos están en la hoja «Organizar», que llega abierta.
  await page.getByRole('button', { name: 'Ver en el Archivo, por tipo' }).click()
  const hoja = page.getByRole('dialog', { name: 'Organizar' })
  await expect(hoja.getByRole('button', { name: 'Tipo', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await hoja.getByRole('button', { name: /^Certificado/ }).click()
  await expect(page.getByRole('list', { name: 'Documentos' }).getByRole('listitem')).toHaveCount(2)
})

test('si se deja la tanda o se elige otro tipo, no se crea ninguno', async ({ page, context }) => {
  await entrarEnSubir(page, context)
  await elegir(page, 'uno.pdf', 'dos.pdf')
  await tipo(page, 'uno.pdf').selectOption('Nuevo tipo…')
  await page.getByLabel('Nombre del tipo nuevo').fill('Memoria técnica')
  await tipo(page, 'dos.pdf').selectOption('Memoria técnica')

  // Quien lo escribió cambia de idea: el nombre pasa a la otra ficha, que aún lo lleva, y el foco no se mueve.
  await tipo(page, 'uno.pdf').focus()
  await tipo(page, 'uno.pdf').selectOption('Licencia')
  await expect(ficha(page, 'dos.pdf').getByLabel('Nombre del tipo nuevo')).toHaveValue('Memoria técnica')
  await expect(tipo(page, 'uno.pdf')).toBeFocused()

  await tipo(page, 'dos.pdf').selectOption('Licencia')
  await expect(page.getByLabel('Nombre del tipo nuevo')).toHaveCount(0)
  await expect(tipo(page, 'uno.pdf').getByRole('group', { name: 'Nuevos' })).toHaveCount(0)
  await guardar(page).click()
  await expect(page.getByRole('status')).toContainText('Por tipo: Licencia 2.')
  expect(supabase.tiposPedidos).toEqual([])
})

test('con el nombre de un tipo que ya está, se usa ese', async ({ page, context }) => {
  await entrarEnSubir(page, context)
  await elegir(page, 'uno.pdf')
  await tipo(page, 'uno.pdf').selectOption('Nuevo tipo…')
  await page.getByLabel('Nombre del tipo nuevo').fill('contrato de MANTENIMIENTO')
  await expect(page.getByText('Ya hay un tipo «Contrato de mantenimiento»: se usará ese.')).toBeVisible()
  await guardar(page).click()
  await expect(page.getByRole('status')).toHaveText(
    'Documento guardado en el Libro y en el repositorio del edificio. Por tipo: Contrato de mantenimiento 1.')
  expect(llegados()).toEqual({ uno: 'contrato-mantenimiento' })
  expect(supabase.tiposDocumento.filter(t => t.edificio_id !== null)).toEqual([])
})

test('si el tipo no se puede crear, su archivo lo dice, los demás se guardan, y se puede repetir', async ({ page, context }) => {
  await entrarEnSubir(page, context)
  supabase.errorTipo = 'fallo de prueba'
  await elegir(page, 'uno.pdf', 'dos.pdf')
  await tipo(page, 'uno.pdf').selectOption('Nuevo tipo…')
  await page.getByLabel('Nombre del tipo nuevo').fill('Memoria técnica')
  await tipo(page, 'dos.pdf').selectOption('Licencia')
  await guardar(page).click()
  await expect(ficha(page, 'uno.pdf').getByRole('alert')).toHaveText('No se ha podido crear el tipo «Memoria técnica»: fallo de prueba')
  await expect(ficha(page, 'dos.pdf')).toContainText('Guardado')
  expect(llegados()).toEqual({ dos: 'licencia' })

  supabase.errorTipo = ''
  await expect(page.getByLabel('Nombre del tipo nuevo')).toHaveValue('Memoria técnica')
  await guardar(page).click()
  await expect(page.getByRole('status')).toContainText('2 documentos guardados')
  expect(llegados()).toEqual({ uno: 'memoria-tecnica', dos: 'licencia' })
})

test('al marcar una instalación, primero sale lo que le falta', async ({ page, context }) => {
  await entrarEnSubir(page, context)
  await elegir(page, 'uno.pdf')
  const grupo = (nombre: string) => tipo(page, 'uno.pdf').locator(`optgroup[label="${nombre}"] > option`)
  await expect(tipo(page, 'uno.pdf').locator('optgroup')).toHaveCount(0)
  await tipo(page, 'uno.pdf').selectOption('Licencia')

  await ficha(page, 'uno.pdf').getByLabel('Calefacción y agua caliente').check()
  await expect(grupo('Lo que falta')).toHaveText(['Contrato de mantenimiento'])
  await expect(grupo('Los demás')).toHaveText(['Certificado', 'Licencia'])
  // Lo elegido no cambia.
  await expect(tipo(page, 'uno.pdf')).toHaveValue('licencia')
})

test('una empresa no crea tipos, y al acabar va a sus documentos', async ({ page, context }) => {
  await entrarEnSubir(page, context, 'empresa')
  await elegir(page, 'uno.pdf')
  await expect(tipo(page, 'uno.pdf').locator('option')).toHaveText(['Elige uno', 'Certificado', 'Contrato de mantenimiento', 'Licencia'])
  await tipo(page, 'uno.pdf').selectOption('Certificado')
  await ficha(page, 'uno.pdf').getByLabel('Calefacción y agua caliente').check()
  await guardar(page).click()
  await page.getByRole('button', { name: 'Ver en tus documentos, por tipo' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Tus documentos' })).toBeVisible()
})

test.describe('en el ordenador', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('«Ver en el Archivo, por tipo» lo abre ya organizado por tipo', async ({ page, context }) => {
    await entrarEnSubir(page, context)
    await elegir(page, 'uno.pdf')
    await tipo(page, 'uno.pdf').selectOption('Licencia')
    await page.getByRole('button', { name: 'Guardar 1 documento' }).click()
    await page.getByRole('button', { name: 'Ver en el Archivo, por tipo' }).click()
    await expect(page.getByRole('button', { name: 'Tipo', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('group', { name: 'Grupos' }).getByRole('button')).toHaveText([/^Todos/, /^Certificado/, /^Contrato de mantenimiento/, /^Licencia/])
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})
