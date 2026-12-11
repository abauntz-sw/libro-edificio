// Issue #20: la administración da de alta, cambia y borra las empresas y personas del edificio.
import { expect, type Page, test } from '@playwright/test'
import { abrir, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

async function entrar(page: Page) {
  await abrir(page)
  await page.getByRole('button', { name: 'Empresas y personas' }).click()
  await page.getByRole('heading', { name: 'Empresas y personas' }).waitFor()
}

const lista = (page: Page) => page.getByRole('list', { name: 'Empresas y personas' })

test('añade una empresa, la cambia y, como no se usa, la borra', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await entrar(page)
  await expect(lista(page)).toContainText('Empresa mantenedora · Mantiene: Calefacción y agua caliente')

  await page.getByRole('button', { name: 'Añadir empresa o persona' }).click()
  await page.getByLabel('Nombre').fill('Fontanería Ficticia SL')
  await page.getByLabel('Teléfono (opcional)').fill('600 000 009')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()

  await expect(page.getByRole('status')).toHaveText('Añadido: Fontanería Ficticia SL.')
  await expect(lista(page)).toContainText('Empresa mantenedora · 600 000 009')
  const nueva = () => supabase.contactos.find(c => c.nombre === 'Fontanería Ficticia SL')
  expect(nueva()).toMatchObject({ edificio_id: 'e1', tipo: 'empresa', rol: 'mantenedora', telefono: '600 000 009', email: null })

  await page.getByRole('button', { name: 'Editar Fontanería Ficticia SL' }).click()
  await page.getByLabel('Correo (opcional)').fill('fontaneria@example.com')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByRole('status')).toHaveText('Guardado: Fontanería Ficticia SL.')
  expect(nueva()).toMatchObject({ email: 'fontaneria@example.com' })

  let pregunta = ''
  page.on('dialog', d => { pregunta = d.message(); void d.accept() })
  await page.getByRole('button', { name: 'Editar Fontanería Ficticia SL' }).click()
  await page.getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByRole('status')).toHaveText('Borrado: Fontanería Ficticia SL.')
  expect(pregunta).toBe('¿Borrar «Fontanería Ficticia SL»?')
  expect(nueva()).toBeUndefined()
})

test('una empresa en uso no se borra, y si mantiene instalaciones su papel no cambia', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await entrar(page)

  await page.getByRole('button', { name: 'Editar Calor Ficticio SL' }).click()
  await expect(page.getByText('En uso: 1 instalación. Mientras se use, no se puede borrar.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Borrar' })).toHaveCount(0)
  await expect(page.locator('select[name=rol]')).toBeDisabled()
  // Y se ve bloqueado: no tiene el mismo fondo que los demás campos.
  const fondo = (campo: string) => page.locator(campo).evaluate(e => getComputedStyle(e).backgroundColor)
  expect(await fondo('select[name=rol]')).not.toBe(await fondo('select[name=tipo]'))
  await expect(page.getByText(/Su papel no se puede cambiar porque mantiene instalaciones/)).toBeVisible()

  // La guarda se encarga de una revisión: no se borra, pero su papel sí se puede cambiar.
  await page.getByRole('button', { name: '← Empresas y personas' }).click()
  await page.getByRole('button', { name: 'Editar Guarda de Ejemplo' }).click()
  await expect(page.getByText('En uso: 1 revisión. Mientras se use, no se puede borrar.')).toBeVisible()
  await expect(page.locator('select[name=rol]')).toBeEnabled()
  await expect(page.locator('select[name=tipo]')).toHaveValue('persona')
})

test('si la base de datos no deja borrarla, lo dice y no se pierde nada', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  supabase.contactos.push({ id: 'c-nueva', nombre: 'Pinturas Ficticias SL', tipo: 'empresa', rol: 'otro' })
  await supabase.instalar(context)
  await entrar(page)

  // Mientras tanto, alguien la ha puesto como responsable de una revisión.
  await page.getByRole('button', { name: 'Editar Pinturas Ficticias SL' }).click()
  supabase.revisionesPrevistas.push({ instalacion_id: 'i-calor', responsable_id: 'c-nueva' })
  page.on('dialog', d => void d.accept())
  await page.getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByRole('alert')).toHaveText('Está en uso, así que no se puede borrar. Vuelve a la lista para ver dónde.')
  expect(supabase.contactos.find(c => c.id === 'c-nueva')).toBeDefined()
})

test('la guarda no ve Empresas y personas', async ({ page, context }) => {
  supabase = new SupabaseFalso('guarda')
  await supabase.instalar(context)
  await abrir(page)
  await expect(page.getByRole('button', { name: 'Registrar parte' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Empresas y personas' })).toHaveCount(0)
})
