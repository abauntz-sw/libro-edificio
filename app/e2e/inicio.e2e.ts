// Issue #111: al entrar, cada perfil ve lo que le toca: avisos, próximas revisiones, últimos partes
// y cuántos documentos faltan. Qué filas recibe cada perfil lo decide la base de datos
// (lo comprueba comprobar.mjs); aquí se prueba lo que enseña la pantalla a cada uno.
import { expect, type Page, test } from '@playwright/test'
import { abrir, abrirMenu, barra, irA, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

const lista = (page: Page, nombre: string) => page.getByRole('list', { name: nombre })
const filas = (page: Page, nombre: string) => lista(page, nombre).getByRole('listitem')

async function entrarComo(page: Page, context: Parameters<SupabaseFalso['instalar']>[0], perfil: ConstructorParameters<typeof SupabaseFalso>[0]) {
  supabase = new SupabaseFalso(perfil)
  await supabase.instalar(context)
  await abrir(page)
  await lista(page, 'Avisos').waitFor()
}

/** En el ordenador: si el botón grande «Registrar parte» está más arriba que los avisos. */
async function registrarArriba(page: Page) {
  const boton = await page.getByRole('main').getByRole('button', { name: 'Registrar parte' }).boundingBox()
  const avisos = await page.getByRole('heading', { name: 'Avisos' }).boundingBox()
  return boton !== null && avisos !== null && boton.y < avisos.y
}

/** En el móvil, «Registrar parte» está abajo, en la barra, y no se repite en la pantalla (#131). */
async function registrarEnLaBarra(page: Page) {
  await expect(barra(page).getByRole('button', { name: 'Registrar parte' })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Registrar parte' })).toHaveCount(1)
}

test('la administración ve lo vencido, lo que vence en 30 días, lo próximo, los últimos partes y lo que falta', async ({ page, context }) => {
  await entrarComo(page, context, 'admin')

  // Primero lo vencido, en rojo. El certificado que caduca en 40 días no sale: Inicio mira 30.
  await expect(filas(page, 'Avisos')).toHaveCount(2)
  await expect(filas(page, 'Avisos').nth(0)).toContainText(/Contrato de calefacción.*Caducó hace \d+ días · Calefacción y agua caliente.*Urgente/)
  await expect(filas(page, 'Avisos').nth(1)).toContainText(/Revisión de extintores y equipos por el titular.*Vence el .* · Protección contra incendios.*Pronto/)

  // Las próximas, aunque falten más de 30 días.
  await expect(filas(page, 'Próximas revisiones')).toHaveText([/Revisión de extintores/, /Revisión anual por empresa mantenedora/])

  // Los cinco últimos partes, con quién los hizo. A la administración no se le marca ninguno.
  await expect(filas(page, 'Últimos partes')).toHaveCount(5)
  await expect(filas(page, 'Últimos partes').first()).toContainText('Purga del circuito y ajuste de presión.')
  await expect(filas(page, 'Últimos partes').first()).toContainText('Técnico de Ejemplo (Calor Ficticio SL)')
  await expect(lista(page, 'Últimos partes')).not.toContainText('Comprobación de luces de emergencia.')
  await expect(lista(page, 'Últimos partes')).not.toContainText('Tuyo')

  await expect(page.getByText('Faltan 3 documentos en 2 instalaciones.')).toBeVisible()
  // Nada se sale de la pantalla del móvil.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  // Un documento lleva a su ficha del Archivo.
  await lista(page, 'Avisos').getByRole('button', { name: /Contrato de calefacción/ }).click()
  await expect(page.getByRole('heading', { name: 'Contrato de calefacción', level: 2 })).toBeInViewport()

  // Lo que falta lleva al informe de huecos.
  await irA(page, 'Inicio')
  await page.getByRole('button', { name: 'Ver qué falta' }).click()
  await expect(page.getByRole('heading', { name: 'Documentos que faltan' })).toBeVisible()
})

test('la guarda tiene «Registrar parte» abajo, ve sus partes marcados y un parte nuevo sale entre los últimos', async ({ page, context }) => {
  await entrarComo(page, context, 'guarda')
  await registrarEnLaBarra(page)

  // Sus partes, marcados. El sexto, más viejo, no sale.
  await expect(filas(page, 'Últimos partes').filter({ hasText: 'Tuyo' })).toHaveCount(2)
  await expect(filas(page, 'Últimos partes').filter({ hasText: 'Revisión visual de extintores' })).toContainText('· Tú')
  await expect(filas(page, 'Próximas revisiones').first()).toContainText('Protección contra incendios · A tu cargo')

  // Una revisión lleva a registrar su parte, con la instalación ya elegida.
  await lista(page, 'Avisos').getByRole('button', { name: /Revisión de extintores/ }).click()
  await expect(page.getByRole('button', { name: 'Protección contra incendios' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /Revisión de extintores/ }).click()
  await page.getByRole('button', { name: 'Comprobación' }).click()
  await page.getByLabel('Cuéntalo en una frase').fill('Extintores revisados desde Inicio.')
  await page.getByRole('button', { name: 'Enviar parte' }).click()
  await expect(page.getByText(/queda hecha hoy/)).toBeVisible()

  await irA(page, 'Inicio')
  await expect(filas(page, 'Últimos partes').first()).toContainText('Extintores revisados desde Inicio.')
  await expect(filas(page, 'Últimos partes').first()).toContainText('Tuyo')

  // «Buscar», en la barra, lleva al Archivo con el buscador listo para escribir.
  await barra(page).getByRole('button', { name: 'Buscar' }).click()
  await expect(page.getByRole('heading', { name: 'Archivo', level: 1 })).toBeVisible()
  await expect(page.getByLabel('Buscar documentos')).toBeFocused()
})

test('una empresa ve sus instalaciones y los partes de su empresa marcados', async ({ page, context }) => {
  await entrarComo(page, context, 'empresa')
  await registrarEnLaBarra(page)
  await expect(page.getByText(/^Tus instalaciones:/)).toBeVisible()

  await expect(filas(page, 'Últimos partes').filter({ hasText: 'Tuyo' })).toHaveCount(1)
  await expect(filas(page, 'Últimos partes').filter({ hasText: 'Tuyo' })).toContainText('Técnico de Ejemplo (tu empresa)')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('la consulta lo ve todo, pero una revisión no la lleva a registrar nada', async ({ page, context }) => {
  await entrarComo(page, context, 'consulta')
  await expect(page.getByRole('button', { name: 'Registrar parte' })).toHaveCount(0)
  await expect(barra(page).getByRole('button')).toHaveText(['Buscar'])

  // En los avisos solo se toca el documento. Las revisiones se leen.
  await expect(filas(page, 'Avisos')).toHaveCount(2)
  await expect(lista(page, 'Avisos').getByRole('button')).toHaveCount(1)
  await expect(filas(page, 'Próximas revisiones')).toHaveCount(2)
  await expect(lista(page, 'Próximas revisiones').getByRole('button')).toHaveCount(0)
  await expect(page.getByText('Toca un documento para ver su ficha.')).toBeVisible()
  // Tampoco en el menú.
  await expect((await abrirMenu(page)).getByRole('button', { name: 'Registrar parte' })).toHaveCount(0)
})

test('sin conexión se ve lo de la última vez, con el aviso', async ({ page, context }) => {
  await entrarComo(page, context, 'guarda')
  await expect(filas(page, 'Avisos')).toHaveCount(2)
  await irA(page, 'Archivo')

  await supabase.red(false)
  await irA(page, 'Inicio')
  await expect(page.getByText('Sin conexión. Ves los avisos de la última vez que hubo red.')).toBeVisible()
  await expect(filas(page, 'Avisos').first()).toContainText('Contrato de calefacción')
  await expect(filas(page, 'Últimos partes')).toHaveCount(5)
})

test('con red, si la lectura falla, se ve lo de la última vez sin decir «Sin conexión»', async ({ page, context }) => {
  await entrarComo(page, context, 'guarda')
  await expect(filas(page, 'Avisos')).toHaveCount(2)
  await irA(page, 'Archivo')

  // Como si la web llegara antes que la migración: la vista `avisos` aún no tiene las columnas que pide Inicio.
  await page.route('**/rest/v1/avisos*', ruta => ruta.request().method() === 'OPTIONS' ? ruta.fallback() : ruta.fulfill({
    status: 400, headers: { 'access-control-allow-origin': '*' },
    json: { code: '42703', message: 'column avisos.instalacion_id does not exist', details: null, hint: null },
  }))
  await irA(page, 'Inicio')
  await expect(page.getByText('No se ha podido leer lo de ahora. Ves los avisos de la última vez.')).toBeVisible()
  await expect(page.getByText(/Sin conexión/)).toHaveCount(0)
  await expect(filas(page, 'Avisos').first()).toContainText('Contrato de calefacción')
})

test('si no hay nada vencido ni que venza pronto, lo dice', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  supabase.avisos = []
  await supabase.instalar(context)
  await abrir(page)
  await expect(page.getByText('No hay nada vencido ni que venza en 30 días.')).toBeVisible()
  await expect(lista(page, 'Avisos')).toHaveCount(0)
})

test('en el ordenador, la guarda tiene «Registrar parte» arriba y grande, y no hay barra abajo', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await entrarComo(page, context, 'guarda')
  expect(await registrarArriba(page)).toBe(true)
  await expect(barra(page)).toHaveCount(0)
})
