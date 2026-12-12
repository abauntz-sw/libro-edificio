// Issue #20: la administración cambia la ficha del edificio desde Configuración.
import { expect, test } from '@playwright/test'
import { abrirConfiguracion, abrirMenu, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

test('cambia la ficha, y el menú enseña el nombre nuevo', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await abrirConfiguracion(page, 'Edificio')
  await expect(page.getByLabel('Nombre', { exact: true })).toHaveValue('Albergue de Ejemplo (ficticio)')
  await expect(page.getByLabel('Capacidad, en personas (opcional)')).toHaveValue('40')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await page.getByLabel('Nombre', { exact: true }).fill('Albergue Renombrado (ficticio)')
  await page.getByLabel('Código postal (opcional)').fill('31415')
  await page.getByLabel('Abre en (opcional)').fill('')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()

  await expect(page.getByRole('status')).toHaveText('Guardado.')
  await expect(await abrirMenu(page)).toContainText('Albergue Renombrado (ficticio)')
  // El Supabase de mentira, como la base de datos, rechazaría el repositorio o el identificador.
  expect(supabase.edificio).toMatchObject({
    nombre: 'Albergue Renombrado (ficticio)', codigo_postal: '31415', temporada_apertura: null, capacidad_personas: 40, ano_construccion: 1975,
  })
})

test('lo que no vale se dice junto a su campo, y no se guarda', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await abrirConfiguracion(page, 'Edificio')

  await page.getByLabel('Código postal (opcional)').fill('3141')
  await page.getByLabel('Año de la última reforma (opcional)').fill('1960')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByLabel('Código postal (opcional)')).toHaveJSProperty('validationMessage', 'El código postal tiene 5 cifras.')
  await expect(page.getByLabel('Año de la última reforma (opcional)'))
    .toHaveJSProperty('validationMessage', 'La última reforma no puede ser anterior a la construcción.')
  await expect(page.getByRole('status')).toHaveCount(0)
  expect(supabase.edificio).toMatchObject({ codigo_postal: null, ano_ultima_reforma: 2021 })

  // Al corregirlo, se guarda.
  await page.getByLabel('Código postal (opcional)').fill('31415')
  await page.getByLabel('Año de la última reforma (opcional)').fill('2021')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByRole('status')).toHaveText('Guardado.')
  expect(supabase.edificio).toMatchObject({ codigo_postal: '31415' })
})
