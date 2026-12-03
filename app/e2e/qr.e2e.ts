// Tarea 2.2: el QR de una instalación abre el formulario de parte con esa instalación ya elegida.
import { expect, test } from '@playwright/test'
import { SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.beforeEach(async ({ context }) => {
  supabase = new SupabaseFalso()
  await supabase.instalar(context)
})

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

test('el QR de una instalación abre el parte con ella elegida y se quita de la dirección', async ({ page }) => {
  await page.goto('/?instalacion=i-incendios&equipo=1')
  await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
  await expect(page.getByRole('button', { name: 'Protección contra incendios' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/\/$/)

  // Al volver al inicio y entrar otra vez, el formulario empieza vacío.
  await page.getByRole('button', { name: '← Inicio' }).click()
  await page.getByRole('button', { name: 'Registrar parte' }).click()
  await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
  await expect(page.getByRole('button', { name: 'Protección contra incendios' })).toHaveAttribute('aria-pressed', 'false')
})

test('el QR de una instalación que no es suya avisa y deja elegir', async ({ page }) => {
  await page.goto('/?instalacion=otra-instalacion')
  await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
  await expect(page.getByText(/no tienes a tu cargo/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Protección contra incendios' })).toHaveAttribute('aria-pressed', 'false')
})

test('sin instalación en la dirección se abre el inicio, como siempre', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('heading', { name: 'Inicio' }).waitFor()
})
