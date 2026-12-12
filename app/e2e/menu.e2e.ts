// «Salir» vuelve a la pantalla anterior; «Cerrar sesión» está aparte, al final de Inicio, y pregunta.
// Antes «Salir» cerraba la sesión y se pulsaba sin querer.
import { expect, test } from '@playwright/test'
import { abrir, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.beforeEach(async ({ context }) => {
  supabase = new SupabaseFalso()
  await supabase.instalar(context)
})

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

test('en Inicio no hay «Salir»: solo «Cerrar sesión», al final', async ({ page }) => {
  await abrir(page)
  await expect(page.getByRole('button', { name: 'Salir' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible()
})

test('«Salir» vuelve a Inicio sin cerrar la sesión', async ({ page }) => {
  await abrir(page)
  await page.getByRole('button', { name: 'Archivo' }).click()
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Salir' }).click()
  await page.getByRole('heading', { name: 'Inicio' }).waitFor()
})

test('con el parte empezado, «Salir» pregunta y se puede quedar', async ({ page }) => {
  await abrir(page)
  await page.getByRole('button', { name: 'Registrar parte' }).click()
  await page.getByRole('button', { name: 'Protección contra incendios' }).click()
  await page.getByLabel('Cuéntalo en una frase').fill('A medias')

  page.once('dialog', d => { expect(d.message()).toContain('no se ha enviado'); d.dismiss() })
  await page.getByRole('button', { name: 'Salir' }).click()
  await expect(page.getByLabel('Cuéntalo en una frase')).toHaveValue('A medias')
})

test('«Cerrar sesión» pregunta: si dice que no, sigue dentro; si dice que sí, vuelve a la entrada', async ({ page }) => {
  await abrir(page)

  page.once('dialog', d => { expect(d.message()).toContain('código nuevo'); d.dismiss() })
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()

  page.once('dialog', d => d.accept())
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page.getByLabel('Correo')).toBeVisible()
})
