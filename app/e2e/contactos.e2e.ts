// Issue #20: la administración da de alta, cambia y borra las empresas y personas del edificio.
import { expect, type Page, test } from '@playwright/test'
import { abrir, abrirConfiguracion, abrirMenu, fila, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

async function entrar(page: Page) {
  await abrirConfiguracion(page, 'Empresas y personas')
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

  await fila(page, 'Fontanería Ficticia SL').click()
  await page.getByLabel('Correo (opcional)').fill('fontaneria@example.com')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByRole('status')).toHaveText('Guardado: Fontanería Ficticia SL.')
  expect(nueva()).toMatchObject({ email: 'fontaneria@example.com' })

  let pregunta = ''
  page.on('dialog', d => { pregunta = d.message(); void d.accept() })
  await fila(page, 'Fontanería Ficticia SL').click()
  await page.getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByRole('status')).toHaveText('Borrado: Fontanería Ficticia SL.')
  expect(pregunta).toBe('¿Borrar «Fontanería Ficticia SL»?')
  expect(nueva()).toBeUndefined()
})

test('una empresa en uso no se borra, y si mantiene instalaciones su papel no cambia', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await entrar(page)

  await fila(page, 'Calor Ficticio SL').click()
  await expect(page.getByText('En uso: 1 instalación. Mientras se use, no se puede borrar.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Borrar' })).toHaveCount(0)
  await expect(page.locator('select[name=rol]')).toBeDisabled()
  // Y se ve bloqueado: no tiene el mismo fondo que los demás campos.
  const fondo = (campo: string) => page.locator(campo).evaluate(e => getComputedStyle(e).backgroundColor)
  expect(await fondo('select[name=rol]')).not.toBe(await fondo('select[name=tipo]'))
  await expect(page.getByText(/Su papel no se puede cambiar porque mantiene instalaciones/)).toBeVisible()

  // La guarda se encarga de una revisión: no se borra, pero su papel sí se puede cambiar.
  // Al abrir su ficha, la de la empresa se cierra: solo hay una abierta.
  await fila(page, 'Guarda de Ejemplo').click()
  await expect(fila(page, 'Calor Ficticio SL')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('select[name=rol]')).toHaveCount(1)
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
  await fila(page, 'Pinturas Ficticias SL').click()
  await page.getByLabel('Teléfono (opcional)').fill('600 000 011')
  supabase.revisionesPrevistas.push({ instalacion_id: 'i-calor', responsable_id: 'c-nueva' })
  page.on('dialog', d => void d.accept())
  await page.getByRole('button', { name: 'Borrar' }).click()
  await expect(page.getByRole('alert')).toHaveText('Está en uso, así que no se puede borrar.')
  expect(supabase.contactos.find(c => c.id === 'c-nueva')).toBeDefined()
  // La lista se vuelve a leer: ya dice dónde se usa. La ficha sigue abierta, con lo escrito (#153).
  await expect(page.getByText('En uso: 1 revisión. Mientras se use, no se puede borrar.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Borrar' })).toHaveCount(0)
  await expect(page.getByLabel('Teléfono (opcional)')).toHaveValue('600 000 011')
})

test('la ficha se abre debajo de su fila, y con cambios sin guardar pregunta antes de perderlos (#123)', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await entrar(page)
  const empresa = lista(page).getByRole('listitem').filter({ has: fila(page, 'Calor Ficticio SL') })

  await fila(page, 'Calor Ficticio SL').click()
  await expect(fila(page, 'Calor Ficticio SL')).toHaveAttribute('aria-expanded', 'true')
  // La ficha está dentro de la lista, en el mismo elemento que su fila.
  await expect(empresa.getByLabel('Teléfono (opcional)')).toBeVisible()
  await empresa.getByLabel('Teléfono (opcional)').fill('600 000 010')

  // Con un cambio sin guardar, abrir otra pregunta. Si no se acepta, todo sigue como estaba.
  const preguntas: string[] = []
  page.once('dialog', d => { preguntas.push(d.message()); void d.dismiss() })
  await fila(page, 'Guarda de Ejemplo').click()
  expect(preguntas).toEqual(['Hay cambios sin guardar. Si sigues, se pierden. ¿Seguir?'])
  await expect(empresa.getByLabel('Teléfono (opcional)')).toHaveValue('600 000 010')
  await expect(fila(page, 'Guarda de Ejemplo')).toHaveAttribute('aria-expanded', 'false')

  // Si se acepta, se pierde el cambio y se abre la otra.
  page.once('dialog', d => void d.accept())
  await fila(page, 'Guarda de Ejemplo').click()
  await expect(fila(page, 'Guarda de Ejemplo')).toHaveAttribute('aria-expanded', 'true')
  await expect(empresa.getByLabel('Teléfono (opcional)')).toHaveCount(0)
  expect(supabase.contactos.find(c => c.nombre === 'Calor Ficticio SL')?.telefono).not.toBe('600 000 010')

  // Sin cambios, tocar la fila abierta la cierra sin preguntar, y el foco se queda en ella.
  await fila(page, 'Guarda de Ejemplo').click()
  await expect(fila(page, 'Guarda de Ejemplo')).toHaveAttribute('aria-expanded', 'false')
  await expect(fila(page, 'Guarda de Ejemplo')).toBeFocused()

  // «Cancelar» también la cierra y devuelve el foco a su fila.
  await fila(page, 'Calor Ficticio SL').click()
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(fila(page, 'Calor Ficticio SL')).toHaveAttribute('aria-expanded', 'false')
  await expect(fila(page, 'Calor Ficticio SL')).toBeFocused()
})

/** Deja en espera los cambios de contactos. Al llamar a lo que devuelve, fallan: así da tiempo a abrir otra ficha. */
async function guardadoQueFalla(page: Page) {
  let fallar = () => {}
  const espera = new Promise<void>(listo => { fallar = listo })
  await page.route(/\/rest\/v1\/contactos(\?|$)/, async ruta => {
    if (!['PATCH', 'POST'].includes(ruta.request().method())) return ruta.fallback()
    await espera
    await ruta.fulfill({
      status: 400, headers: { 'access-control-allow-origin': '*' },
      json: { code: 'P0001', message: 'fallo de prueba', details: null, hint: null },
    })
  })
  return fallar
}

test('si falla el guardado con otra ficha ya abierta, el error sale en la fila que falló, no en la otra', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await entrar(page)
  const fallar = await guardadoQueFalla(page)
  const empresa = lista(page).getByRole('listitem').filter({ has: fila(page, 'Calor Ficticio SL') })
  const guarda = lista(page).getByRole('listitem').filter({ has: fila(page, 'Guarda de Ejemplo') })
  page.on('dialog', d => void d.accept())

  await fila(page, 'Calor Ficticio SL').click()
  await empresa.getByLabel('Teléfono (opcional)').fill('600 000 010')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await fila(page, 'Guarda de Ejemplo').click()
  fallar()

  await expect(empresa.getByRole('alert')).toHaveText('No se ha podido guardar: fallo de prueba')
  await expect(guarda.getByRole('alert')).toHaveCount(0)
  // La otra sigue abierta, y se puede usar.
  await expect(fila(page, 'Guarda de Ejemplo')).toHaveAttribute('aria-expanded', 'true')
  await expect(guarda.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled()

  // Al volver a abrir la que falló, se empieza de nuevo: sin el error.
  await fila(page, 'Calor Ficticio SL').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('si falla el guardado con la ficha ya cerrada, el error se dice igualmente', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await entrar(page)
  const fallar = await guardadoQueFalla(page)
  const empresa = lista(page).getByRole('listitem').filter({ has: fila(page, 'Calor Ficticio SL') })
  page.on('dialog', d => void d.accept())

  await fila(page, 'Calor Ficticio SL').click()
  await empresa.getByLabel('Teléfono (opcional)').fill('600 000 010')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await fila(page, 'Calor Ficticio SL').click()
  await expect(fila(page, 'Calor Ficticio SL')).toHaveAttribute('aria-expanded', 'false')
  fallar()
  await expect(empresa.getByRole('alert')).toHaveText('No se ha podido guardar: fallo de prueba')
})

test('si falla algo nuevo con otra ficha ya abierta, el error sale arriba de la lista', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await entrar(page)
  const fallar = await guardadoQueFalla(page)
  page.on('dialog', d => void d.accept())

  await page.getByRole('button', { name: 'Añadir empresa o persona' }).click()
  await page.getByLabel('Nombre').fill('Fontanería Ficticia SL')
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await fila(page, 'Guarda de Ejemplo').click()
  fallar()

  await expect(page.getByRole('alert')).toHaveText('No se ha podido guardar: fallo de prueba')
  await expect(lista(page).getByRole('alert')).toHaveCount(0)
})

test('la guarda no ve Empresas y personas', async ({ page, context }) => {
  supabase = new SupabaseFalso('guarda')
  await supabase.instalar(context)
  await abrir(page)
  await expect(page.getByRole('button', { name: 'Registrar parte' })).toBeVisible()
  await expect((await abrirMenu(page)).getByRole('button', { name: 'Configuración' })).toHaveCount(0)
})
