// #93: el botón «atrás» del móvil vuelve a la pantalla anterior en vez de cerrar la aplicación.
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

test('«atrás» desde el formulario de parte vuelve a Inicio', async ({ page }) => {
  await abrir(page)
  await page.getByRole('button', { name: 'Registrar parte' }).click()
  await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
  await page.goBack()
  await page.getByRole('heading', { name: 'Inicio' }).waitFor()
})

test('el botón «← Inicio» y luego «atrás» no vuelven al formulario dos veces', async ({ page }) => {
  await abrir(page)
  await page.getByRole('button', { name: 'Registrar parte' }).click()
  await page.getByRole('button', { name: '← Inicio' }).click()
  await page.getByRole('heading', { name: 'Inicio' }).waitFor()
  await page.getByRole('button', { name: 'Registrar parte' }).click()
  await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
  await page.goBack()
  await page.getByRole('heading', { name: 'Inicio' }).waitFor()
})

test('con el parte empezado, «atrás» pregunta y se puede quedar', async ({ page }) => {
  await abrir(page)
  await page.getByRole('button', { name: 'Registrar parte' }).click()
  await page.getByRole('button', { name: 'Protección contra incendios' }).click()
  await page.getByLabel('Cuéntalo en una frase').fill('A medias')

  // Dice que no: se queda en el formulario, con lo escrito.
  page.once('dialog', d => { expect(d.message()).toContain('no se ha enviado'); d.dismiss() })
  await page.goBack()
  await expect(page.getByLabel('Cuéntalo en una frase')).toHaveValue('A medias')

  // Dice que sí: vuelve a Inicio.
  page.once('dialog', d => d.accept())
  await page.goBack()
  await page.getByRole('heading', { name: 'Inicio' }).waitFor()
})

test('desde el QR, «atrás» lleva a Inicio', async ({ page }) => {
  await page.goto('/?instalacion=i-incendios')
  await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
  await page.goBack()
  await page.getByRole('heading', { name: 'Inicio' }).waitFor()
  await expect(page).toHaveURL(/\/$/)
})
