// Issue #20: la administración ve los tipos de documento y añade, renombra y borra los propios del edificio.
import { expect, type Page, test } from '@playwright/test'
import { abrirConfiguracion, fila, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

const tipo = (page: Page, nombre: string) =>
  page.getByRole('list', { name: 'Tipos de documento' }).getByRole('listitem').filter({ has: page.getByText(nombre, { exact: true }) })

test('añade un tipo, lo renombra y, como no tiene documentos, lo borra', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await abrirConfiguracion(page, 'Tipos de documento')
  await expect(tipo(page, 'Certificado')).toContainText('2 documentos')
  await expect(tipo(page, 'Certificado')).toContainText('De serie')
  // Los de serie no se abren: su fila no es un botón.
  await expect(fila(page, 'Certificado')).toHaveCount(0)

  await page.getByRole('button', { name: 'Añadir tipo' }).click()
  await page.getByLabel('Nombre del tipo').fill('Registro de legionela')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Añadido: Registro de legionela.')
  await expect(tipo(page, 'Registro de legionela')).toContainText('Sin documentos')
  const nuevo = () => supabase.tiposDocumento.find(t => t.edificio_id === 'e1')
  // Con un identificador legible: es el que va en el nombre de sus archivos (#137).
  expect(nuevo()).toMatchObject({ id: 'registro-de-legionela', nombre: 'Registro de legionela' })

  await fila(page, 'Registro de legionela').click()
  await page.getByLabel('Nombre del tipo').fill('Registro de legionela y ACS')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  // El aviso sale junto a su fila, y el foco vuelve a ella.
  await expect(tipo(page, 'Registro de legionela y ACS').getByRole('status')).toHaveText('Guardado: Registro de legionela y ACS.')
  await expect(fila(page, 'Registro de legionela y ACS')).toBeFocused()
  expect(nuevo()).toMatchObject({ nombre: 'Registro de legionela y ACS' })

  let pregunta = ''
  page.on('dialog', d => { pregunta = d.message(); void d.accept() })
  await fila(page, 'Registro de legionela y ACS').click()
  await page.getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByRole('status')).toHaveText('Borrado: Registro de legionela y ACS.')
  expect(pregunta).toBe('¿Borrar el tipo «Registro de legionela y ACS»?')
  expect(nuevo()).toBeUndefined()
})

test('no repite el nombre de otro tipo, y uno con documentos no se borra', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  supabase.tiposDocumento.push({ id: 't-libro', edificio_id: 'e1', nombre: 'Libro de visitas' })
  supabase.documentos[0].tipo_id = 't-libro'
  await supabase.instalar(context)
  await abrirConfiguracion(page, 'Tipos de documento')

  await fila(page, 'Libro de visitas').click()
  await expect(page.getByText('En uso: 1 documento. Mientras tenga documentos, no se puede borrar.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Borrar' })).toHaveCount(0)

  // Uno de serie tampoco se repite, aunque cambien las mayúsculas.
  await page.getByLabel('Nombre del tipo').fill('certificado')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByLabel('Nombre del tipo')).toHaveJSProperty('validationMessage', 'Ya hay un tipo que se llama «Certificado».')
  expect(supabase.tiposDocumento.find(t => t.id === 't-libro')).toMatchObject({ nombre: 'Libro de visitas' })
})

test('si la base de datos no deja borrarlo, lo dice y no se pierde nada', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  supabase.tiposDocumento.push({ id: 't-libro', edificio_id: 'e1', nombre: 'Libro de visitas' })
  await supabase.instalar(context)
  await abrirConfiguracion(page, 'Tipos de documento')

  // Mientras tanto, alguien ha subido un documento de ese tipo.
  await fila(page, 'Libro de visitas').click()
  supabase.documentos[0].tipo_id = 't-libro'
  page.on('dialog', d => void d.accept())
  await page.getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByRole('alert')).toHaveText('Tiene documentos, así que no se puede borrar. Vuelve a la lista para ver cuántos.')
  expect(supabase.tiposDocumento.find(t => t.id === 't-libro')).toBeDefined()
})
