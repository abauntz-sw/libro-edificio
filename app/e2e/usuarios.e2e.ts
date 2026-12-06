// Issue #101: la administración invita, cambia y da de baja a las personas desde el móvil.
import { expect, type Page, test } from '@playwright/test'
import { abrir, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

const fila = (page: Page, nombre: string) => page.getByRole('list', { name: 'Usuarios' }).getByRole('listitem').filter({ hasText: nombre })

async function entrar(page: Page) {
  await abrir(page)
  await page.getByRole('button', { name: 'Usuarios' }).click()
  await page.getByRole('heading', { name: 'Usuarios' }).waitFor()
}

test('invita a una guarda nueva, le reenvía la invitación y la da de baja', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await entrar(page)
  await expect(fila(page, 'Administración de Ejemplo')).toContainText('Activo')

  await page.getByRole('button', { name: 'Invitar a una persona' }).click()
  await page.getByLabel('Nombre').fill('Guarda Nueva')
  await page.getByLabel('Correo').fill('nueva@example.com')
  await page.getByLabel('Perfil').selectOption('Guarda')
  // Sin elegir a quién corresponde, el navegador no deja enviar.
  await page.getByRole('button', { name: 'Enviar invitación' }).click()
  expect(supabase.invitaciones).toEqual([])
  await page.locator('select[name=contacto]').selectOption('nuevo')
  // Nada se sale de la pantalla del móvil.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Enviar invitación' }).click()

  await expect(page.getByRole('status')).toHaveText('Invitación enviada a nueva@example.com.')
  await expect(fila(page, 'Guarda Nueva')).toContainText('No ha entrado')
  expect(supabase.invitaciones[0]).toMatchObject({ accion: 'invitar', perfil: 'guarda', contacto: 'nuevo' })

  await page.getByRole('button', { name: 'Editar a Guarda Nueva' }).click()
  await page.getByRole('button', { name: 'Reenviar invitación' }).click()
  await expect(page.getByRole('status')).toHaveText('Invitación enviada otra vez a nueva@example.com.')
  expect(supabase.invitaciones[1]).toMatchObject({ accion: 'reenviar' })

  page.on('dialog', d => d.accept())
  await page.getByRole('button', { name: 'Editar a Guarda Nueva' }).click()
  await page.getByRole('button', { name: 'Dar de baja' }).click()
  await expect(fila(page, 'Guarda Nueva')).toContainText('De baja')
  await page.getByRole('button', { name: 'Editar a Guarda Nueva' }).click()
  await expect(page.getByRole('button', { name: 'Reenviar invitación' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Reactivar' }).click()
  await expect(fila(page, 'Guarda Nueva')).toContainText('No ha entrado')
})

test('si la función o la base de datos dicen que no, se ve por qué y no se pierde lo escrito', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await entrar(page)

  supabase.errorInvitar = 'Ya hay una persona con ese correo en la lista.'
  await page.getByRole('button', { name: 'Invitar a una persona' }).click()
  await page.getByLabel('Nombre').fill('Vocal Repetida')
  await page.getByLabel('Correo').fill('admin@example.com')
  await page.getByRole('button', { name: 'Enviar invitación' }).click()
  await expect(page.getByRole('alert')).toHaveText('Ya hay una persona con ese correo en la lista.')
  await expect(page.getByLabel('Nombre')).toHaveValue('Vocal Repetida')

  // La única administradora no puede dejar de serlo: lo impide la base de datos.
  await page.getByRole('button', { name: '← Usuarios' }).click()
  await page.getByRole('button', { name: 'Editar a Administración de Ejemplo' }).click()
  await page.getByLabel('Perfil').selectOption('Consulta')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByRole('alert')).toContainText('debe conservar al menos una persona administradora')
})

test('la guarda no ve los usuarios, y al abrir se apunta su acceso', async ({ page, context }) => {
  supabase = new SupabaseFalso('guarda')
  await supabase.instalar(context)
  await abrir(page)
  await expect(page.getByRole('button', { name: 'Registrar parte' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Usuarios' })).toHaveCount(0)
  await expect.poll(() => supabase.accesos).toBeGreaterThan(0)
})
