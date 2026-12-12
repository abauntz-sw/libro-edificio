// #124: el menú lateral, como el de Claude. Sustituye a «← Inicio», a «Salir» y a los botones de Inicio.
// En el ordenador está a la izquierda y se pliega; en el móvil se abre con ☰.
// «Cerrar sesión» está en el menú de la persona, al pie, para no pulsarlo sin querer.
import { type BrowserContext, expect, type Page, test } from '@playwright/test'
import { abrir, irA, menu, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

async function entrarComo(page: Page, context: BrowserContext, perfil: ConstructorParameters<typeof SupabaseFalso>[0]) {
  supabase = new SupabaseFalso(perfil)
  await supabase.instalar(context)
  await abrir(page)
}

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

/** Las opciones del menú, de arriba abajo. */
const opciones = (page: Page) => menu(page).getByRole('listitem').getByRole('button')
const marcada = (page: Page) => menu(page).locator('[aria-current="page"]')

test('la administración tiene «Registrar parte» al final de la lista y Configuración abajo', async ({ page, context }) => {
  await entrarComo(page, context, 'admin')
  await expect(opciones(page)).toHaveText(['Inicio', 'Archivo', 'Partes', 'Subir', 'Faltan', 'Registrar parte', 'Configuración'])
  await expect(menu(page)).toContainText('Albergue de Ejemplo (ficticio)')
  await expect(menu(page).getByRole('button', { name: 'Administración de Ejemplo · Administración' })).toBeVisible()
})

test('el menú marca dónde se está, y no queda ni «Salir» ni «← Inicio»', async ({ page, context }) => {
  await entrarComo(page, context, 'guarda')
  await expect(opciones(page)).toHaveText(['Inicio', 'Archivo', 'Partes', 'Faltan', 'Registrar parte'])
  await expect(marcada(page)).toHaveText('Inicio')

  await irA(page, 'Faltan')
  await page.getByRole('heading', { name: 'Documentos que faltan' }).waitFor()
  await expect(marcada(page)).toHaveText('Faltan')
  await expect(page.getByRole('button', { name: 'Salir' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '← Inicio' })).toHaveCount(0)
})

test('«atrás» vuelve a la pantalla anterior; «Inicio» del menú, hasta Inicio, y de ahí «atrás» sale, como antes', async ({ page, context }) => {
  await entrarComo(page, context, 'guarda')
  await irA(page, 'Archivo')
  await irA(page, 'Faltan')
  await page.goBack()
  await page.getByRole('heading', { name: 'Archivo' }).waitFor()

  await irA(page, 'Faltan')
  await irA(page, 'Inicio')
  await page.getByRole('heading', { name: 'Inicio' }).waitFor()
  await page.goBack()
  await expect(page).toHaveURL('about:blank')
})

test('con el parte empezado, el menú pregunta y se puede quedar', async ({ page, context }) => {
  await entrarComo(page, context, 'guarda')
  await irA(page, 'Registrar parte')
  await page.getByRole('button', { name: 'Protección contra incendios' }).click()
  await page.getByLabel('Cuéntalo en una frase').fill('A medias')

  page.once('dialog', d => { expect(d.message()).toContain('no se ha enviado'); d.dismiss() })
  await irA(page, 'Archivo')
  await expect(page.getByLabel('Cuéntalo en una frase')).toHaveValue('A medias')
  await expect(marcada(page)).toHaveText('Registrar parte')

  page.once('dialog', d => d.accept())
  await irA(page, 'Inicio')
  await page.getByRole('heading', { name: 'Inicio' }).waitFor()
})

test('«Cerrar sesión» está en el menú de la persona y pregunta: si dice que no, sigue dentro; si dice que sí, vuelve a la entrada', async ({ page, context }) => {
  await entrarComo(page, context, 'guarda')
  const persona = menu(page).getByRole('button', { name: 'Guarda de Ejemplo · Guarda' })
  const cerrar = page.getByRole('button', { name: 'Cerrar sesión' })
  await expect(cerrar).toHaveCount(0)

  // Escape cierra el menú de la persona, y el foco vuelve a ella.
  await persona.click()
  await expect(persona).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await expect(cerrar).toHaveCount(0)
  await expect(persona).toBeFocused()

  await persona.click()
  page.once('dialog', d => { expect(d.message()).toContain('código nuevo'); d.dismiss() })
  await cerrar.click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()

  await persona.click()
  page.once('dialog', d => d.accept())
  await cerrar.click()
  await expect(page.getByLabel('Correo')).toBeVisible()
})

test('en el ordenador, el menú se pliega a los iconos y sigue plegado al volver a abrir', async ({ page, context }) => {
  await entrarComo(page, context, 'admin')
  const ancho = async () => (await menu(page).boundingBox())?.width ?? 0
  expect(await ancho()).toBeGreaterThan(200)

  await page.getByRole('button', { name: 'Plegar el menú' }).click()
  await expect(page.getByRole('button', { name: 'Desplegar el menú' })).toHaveAttribute('aria-expanded', 'false')
  expect(await ancho()).toBeLessThan(80)
  // Los nombres no se ven, pero el lector de pantalla los sigue leyendo.
  await expect(opciones(page)).toHaveText(['Inicio', 'Archivo', 'Partes', 'Subir', 'Faltan', 'Registrar parte', 'Configuración'])

  await page.reload()
  await page.getByRole('heading', { name: 'Inicio' }).waitFor()
  expect(await ancho()).toBeLessThan(80)
  await page.getByRole('button', { name: 'Desplegar el menú' }).click()
  expect(await ancho()).toBeGreaterThan(200)
})

test.describe('en el móvil', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('☰ abre el menú por encima; se cierra con Escape, con ✕, tocando fuera o al elegir', async ({ page, context }) => {
    await entrarComo(page, context, 'guarda')
    const abrirMenu = page.getByRole('button', { name: 'Abrir el menú' })
    await expect(menu(page)).toBeHidden()

    await abrirMenu.click()
    await expect(menu(page)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cerrar el menú' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toBeHidden()
    await expect(abrirMenu).toBeFocused()

    await abrirMenu.click()
    await page.getByRole('button', { name: 'Cerrar el menú' }).click()
    await expect(menu(page)).toBeHidden()

    // Fuera del menú, a la derecha, queda un poco de la pantalla, oscurecida.
    await abrirMenu.click()
    await expect(menu(page)).toBeVisible()
    await page.mouse.click(375, 420)
    await expect(menu(page)).toBeHidden()

    await irA(page, 'Archivo')
    await page.getByRole('heading', { name: 'Archivo' }).waitFor()
    await expect(menu(page)).toBeHidden()
    await expect(page.getByRole('banner')).toContainText('Archivo')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  test('arriba, «+» registra un parte, salvo donde ya hay un botón para hacerlo', async ({ page, context }) => {
    await entrarComo(page, context, 'admin')
    const mas = page.getByRole('banner').getByRole('button', { name: 'Registrar parte' })
    await mas.click()
    await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
    await expect(mas).toHaveCount(0)
  })
})
