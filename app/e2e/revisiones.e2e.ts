// Issue #20: la administración da de alta, cambia y borra las revisiones previstas desde la ficha de cada instalación.
import { expect, type Page, test } from '@playwright/test'
import { hoyLocal } from '../src/parte.ts'
import { abrirConfiguracion, elegirDonde, fila, irA, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

/** Entra como administración y abre la ficha de una instalación. */
async function abrirFicha(page: Page, instalacion: string) {
  await abrirConfiguracion(page, 'Instalaciones')
  await fila(page, instalacion).click()
  await page.getByRole('heading', { name: 'Revisiones previstas' }).waitFor()
}

const revisiones = (page: Page, instalacion: string) => page.getByRole('list', { name: `Revisiones previstas de ${instalacion}` })

test('añade una revisión con la próxima fecha calculada, y sale en el formulario de parte', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await abrirFicha(page, 'Calefacción y agua caliente')
  await expect(page.getByText('Todavía no tiene revisiones previstas.')).toBeVisible()

  await page.getByRole('button', { name: 'Añadir revisión' }).click()
  await page.getByLabel('Qué se revisa').fill('Mantenimiento de la caldera')
  await page.getByLabel('Cada cuántos meses (opcional)').fill('12')
  await page.locator('select[name=responsable]').selectOption('Calor Ficticio SL')
  await page.getByLabel('Última vez (opcional)').fill('2026-01-31')
  // La próxima se deja vacía: el formulario dice cuál será.
  await expect(page.getByText('Quedará el 31 ene 2027.')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Añadir revisión' }).click()

  await expect(page.getByRole('status')).toHaveText('Añadida: Mantenimiento de la caldera.')
  await expect(revisiones(page, 'Calefacción y agua caliente')).toContainText('Cada año · Calor Ficticio SL · Próxima: 31 ene 2027')
  await expect(revisiones(page, 'Calefacción y agua caliente')).toContainText('Sin confirmar')
  expect(supabase.revisionesPrevistas.find(r => r.descripcion === 'Mantenimiento de la caldera')).toMatchObject({
    edificio_id: 'e1', instalacion_id: 'i-calor', periodicidad_meses: 12, responsable_id: 'c-calor', ultima: '2026-01-31',
    proxima: '2027-01-31', fuente: 'pendiente', verificado: false,
  })

  // La fila de la instalación la cuenta, y la revisión se puede cerrar con un parte.
  await expect(fila(page, 'Calefacción y agua caliente')).toContainText('1 revisión')
  await irA(page, 'Inicio')
  await irA(page, 'Registrar parte')
  await elegirDonde(page, 'Calefacción y agua caliente')
  await expect(page.getByRole('button', { name: /^Mantenimiento de la caldera/ })).toBeVisible()
})

test('sin próxima fecha no se guarda, y para confirmarla pide la fuente', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await abrirFicha(page, 'Protección contra incendios')
  await expect(revisiones(page, 'Protección contra incendios')).toContainText('Cada 3 meses · Guarda de Ejemplo')

  await fila(page, 'Revisión de extintores y equipos por el titular').click()
  const proxima = page.getByLabel('Próxima')
  await proxima.fill('')
  await page.getByRole('button', { name: 'Guardar revisión' }).click()
  await expect(proxima).toHaveJSProperty('validationMessage',
    'Falta la próxima fecha. Escríbela, o pon la última vez y cada cuántos meses para calcularla.')

  // Con la última vez, se calcula. Pero una fecha de mañana no vale.
  const manana = new Date(Date.now() + 86_400_000)
  await page.getByLabel('Última vez (opcional)').fill(hoyLocal(manana))
  await page.getByRole('button', { name: 'Guardar revisión' }).click()
  await expect(page.getByLabel('Última vez (opcional)')).toHaveJSProperty('validationMessage', 'La última vez no puede ser después de hoy.')
  await page.getByLabel('Última vez (opcional)').fill('2026-09-15')

  const confirmada = page.getByLabel('Confirmada por un técnico competente')
  await confirmada.check()
  await page.getByRole('button', { name: 'Guardar revisión' }).click()
  await expect(confirmada).toHaveJSProperty('validationMessage', 'Para darla por confirmada, escribe antes de qué norma o documento sale.')
  expect(supabase.revisionesPrevistas.find(r => r.id === 'r-extintores')).toMatchObject({ verificado: false, fuente: 'pendiente' })

  await page.getByLabel('Fuente o norma (opcional)').fill('Norma ficticia de ejemplo, anexo 1')
  await page.getByRole('button', { name: 'Guardar revisión' }).click()
  await expect(page.getByRole('status')).toHaveText('Guardada: Revisión de extintores y equipos por el titular.')
  await expect(revisiones(page, 'Protección contra incendios')).toContainText('Próxima: 15 dic 2026')
  await expect(revisiones(page, 'Protección contra incendios')).toContainText('Confirmada')
  expect(supabase.revisionesPrevistas.find(r => r.id === 'r-extintores')).toMatchObject({
    ultima: '2026-09-15', proxima: '2026-12-15', fuente: 'Norma ficticia de ejemplo, anexo 1', verificado: true,
  })
})

test('si el responsable elegido ya no existe, lo dice, deja de salir y se puede guardar con lo escrito (#153)', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  supabase.contactos.push({ id: 'c-nueva', nombre: 'Pinturas Ficticias SL', tipo: 'empresa', rol: 'otro' })
  await supabase.instalar(context)
  await abrirFicha(page, 'Calefacción y agua caliente')
  await page.getByRole('button', { name: 'Añadir revisión' }).click()
  await page.getByLabel('Qué se revisa').fill('Mantenimiento de la caldera')
  await page.getByLabel('Próxima', { exact: true }).fill('2027-01-31')
  const responsable = page.locator('select[name=responsable]')
  await responsable.selectOption('Pinturas Ficticias SL')
  // Mientras tanto, otra persona borra ese contacto.
  supabase.contactos = supabase.contactos.filter(c => c.id !== 'c-nueva')
  await page.getByRole('button', { name: 'Añadir revisión' }).click()
  await expect(page.getByRole('alert')).toHaveText('El responsable elegido ya no existe. Elige otro, o déjala sin responsable.')
  await expect(responsable.getByRole('option', { name: 'Pinturas Ficticias SL' })).toHaveCount(0)
  await expect(responsable).toHaveValue('')
  await expect(page.getByLabel('Qué se revisa')).toHaveValue('Mantenimiento de la caldera')

  await page.getByRole('button', { name: 'Añadir revisión' }).click()
  await expect(page.getByRole('status')).toHaveText('Añadida: Mantenimiento de la caldera.')
  await expect(revisiones(page, 'Calefacción y agua caliente')).toContainText('Sin responsable · Próxima: 31 ene 2027')
})

test('si otra persona ha borrado la instalación, al añadirle una revisión se dice (#153)', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await abrirFicha(page, 'Calefacción y agua caliente')
  await page.getByRole('button', { name: 'Añadir revisión' }).click()
  await page.getByLabel('Qué se revisa').fill('Mantenimiento de la caldera')
  await page.getByLabel('Próxima', { exact: true }).fill('2027-01-31')
  supabase.instalaciones = supabase.instalaciones.filter(i => i.id !== 'i-calor')
  await page.getByRole('button', { name: 'Añadir revisión' }).click()
  await expect(page.getByRole('alert')).toHaveText('Esta instalación ya no existe. Vuelve a cargar la pantalla para ver las que hay.')
  await expect(page.getByLabel('Qué se revisa')).toHaveValue('Mantenimiento de la caldera')
})

test('al borrar una revisión, sus partes se quedan sin el enlace a ella', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  supabase.partes.set('p-extintores', { id: 'p-extintores', instalacion_id: 'i-incendios', revision_id: 'r-extintores' })
  await supabase.instalar(context)
  await abrirFicha(page, 'Protección contra incendios')

  let pregunta = ''
  page.on('dialog', d => { pregunta = d.message(); void d.accept() })
  await fila(page, 'Revisión de extintores y equipos por el titular').click()
  await page.getByRole('button', { name: 'Borrar revisión' }).click()
  // El aviso sale en la lista, en el sitio de la revisión borrada.
  await expect(revisiones(page, 'Protección contra incendios').getByRole('status'))
    .toHaveText('Borrada: Revisión de extintores y equipos por el titular.')
  expect(pregunta).toBe('¿Borrar «Revisión de extintores y equipos por el titular»? Dejará de avisar en Inicio. '
    + 'Su parte se conserva, pero dejará de estar enlazado a esta revisión.')
  // La instalación tiene otra revisión, la anual de la empresa: esa se queda.
  await expect(fila(page, 'Revisión de extintores y equipos por el titular')).toHaveCount(0)
  await expect(fila(page, 'Revisión anual por empresa mantenedora')).toBeVisible()
  expect(supabase.revisionesPrevistas.find(r => r.id === 'r-extintores')).toBeUndefined()
  expect(supabase.partes.get('p-extintores')).toMatchObject({ revision_id: null })
})
