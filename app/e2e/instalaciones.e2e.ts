// Issue #102: la administración da de alta, cambia y borra instalaciones desde el móvil.
import { expect, type Page, test } from '@playwright/test'
import { abrir, abrirConfiguracion, abrirMenu, donde, fila, irA, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

const grupo = (page: Page, tipo: string) => page.getByRole('list', { name: tipo })

async function entrar(page: Page) {
  await abrirConfiguracion(page, 'Instalaciones')
}

test('añade una instalación con una empresa nueva, y sale en el formulario de parte', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await entrar(page)
  await expect(grupo(page, 'Calefacción y agua caliente')).toContainText('Calor Ficticio SL')

  await page.getByRole('button', { name: 'Añadir instalación' }).click()
  await page.getByLabel('Nombre', { exact: true }).fill('Grupo electrógeno')
  await page.locator('select[name=tipo]').selectOption('Electricidad')
  await page.locator('select[name=empresa]').selectOption('nueva')
  await page.getByLabel('Nombre de la empresa').fill('Electricidad Ficticia SL')
  await page.getByLabel('Año de instalación (opcional)').fill('20x9')
  await page.getByRole('button', { name: 'Añadir instalación' }).click()
  // El año no vale: no se guarda nada, tampoco la empresa.
  const empresa = () => supabase.contactos.find(c => c.nombre === 'Electricidad Ficticia SL')
  expect(empresa()).toBeUndefined()
  await page.getByLabel('Año de instalación (opcional)').fill('2019')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Añadir instalación' }).click()

  await expect(page.getByRole('status')).toHaveText('Añadida: Grupo electrógeno.')
  await expect(grupo(page, 'Electricidad')).toContainText('Electricidad Ficticia SL')
  const nueva = supabase.instalaciones.find(i => i.nombre === 'Grupo electrógeno')
  expect(nueva).toMatchObject({ tipo_id: 'electricidad', estado: 'activa', ano_instalacion: 2019, empresa_id: empresa()?.id })
  expect(empresa()).toMatchObject({ rol: 'mantenedora' })

  await irA(page, 'Inicio')
  await irA(page, 'Registrar parte')
  await expect(donde(page)).toContainText('Grupo electrógeno')
})

test('una instalación con documentos no se borra: se marca fuera de servicio', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await entrar(page)

  await fila(page, 'Protección contra incendios').click()
  await expect(page.getByText(/no se puede borrar/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Borrar instalación' })).toHaveCount(0)
  await expect(page.getByText('?instalacion=i-incendios')).toBeVisible()
  await page.locator('select[name=estado]').selectOption('Fuera de servicio')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(grupo(page, 'Contraincendios')).toContainText('Fuera de servicio')

  // Un nombre que ya existe: se dice y no se pierde lo escrito.
  await fila(page, 'Protección contra incendios').click()
  await page.getByLabel('Nombre', { exact: true }).fill('Calefacción y agua caliente')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByRole('alert')).toHaveText('Ya hay una instalación con ese nombre. Elige otro.')
  await expect(page.getByLabel('Nombre', { exact: true })).toHaveValue('Calefacción y agua caliente')
})

test('una instalación sin documentos ni partes se borra, con sus revisiones previstas', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  supabase.instalaciones.push({ id: 'i-vacia', nombre: 'Antena', tipo_id: 'electricidad', estado: 'por-confirmar' })
  supabase.revisionesPrevistas.push(
    { id: 'r-antena-1', instalacion_id: 'i-vacia', descripcion: 'Revisión de la antena', periodicidad_meses: 12, proxima: '2027-05-01' },
    { id: 'r-antena-2', instalacion_id: 'i-vacia', descripcion: 'Revisión del pararrayos', periodicidad_meses: 48, proxima: '2028-05-01' },
  )
  await supabase.instalar(context)
  await entrar(page)
  await expect(grupo(page, 'Electricidad')).toContainText('Por confirmar')

  let pregunta = ''
  page.on('dialog', d => { pregunta = d.message(); void d.accept() })
  await fila(page, 'Antena').click()
  await page.getByRole('button', { name: 'Borrar instalación' }).click()
  await expect(page.getByRole('status')).toHaveText('Borrada: Antena.')
  expect(pregunta).toBe('¿Borrar «Antena»? También se borrarán sus 2 revisiones previstas.')
  expect(supabase.revisionesPrevistas.filter(r => r.instalacion_id === 'i-vacia')).toEqual([])
  await expect(grupo(page, 'Electricidad')).toHaveCount(0)
})

test('si la empresa elegida ya no existe, lo dice, deja de salir y se puede guardar con lo escrito (#153)', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  supabase.contactos.push({ id: 'c-nueva', nombre: 'Pinturas Ficticias SL', tipo: 'empresa', rol: 'mantenedora' })
  await supabase.instalar(context)
  await entrar(page)

  await fila(page, 'Calefacción y agua caliente').click()
  const empresa = page.locator('select[name=empresa]')
  await empresa.selectOption('Pinturas Ficticias SL')
  await page.getByLabel('Marca (opcional)').fill('Marca Ficticia')
  // Mientras tanto, otra persona borra esa empresa.
  supabase.contactos = supabase.contactos.filter(c => c.id !== 'c-nueva')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByRole('alert')).toHaveText('La empresa elegida ya no existe. Elige otra, o déjala sin empresa.')
  await expect(empresa.getByRole('option', { name: 'Pinturas Ficticias SL' })).toHaveCount(0)
  await expect(empresa).toHaveValue('')
  await expect(page.getByLabel('Marca (opcional)')).toHaveValue('Marca Ficticia')

  // Se guarda lo que se ve: sin empresa, y no la de antes.
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByRole('status')).toHaveText('Guardado: Calefacción y agua caliente.')
  expect(supabase.instalaciones.find(i => i.id === 'i-calor')).toMatchObject({ empresa_id: null, marca: 'Marca Ficticia' })
})

test('si entretanto le han añadido un documento, no se borra y la ficha dice qué tiene (#153)', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  supabase.instalaciones.push({ id: 'i-antena', nombre: 'Antena' } as never)
  await supabase.instalar(context)
  await entrar(page)

  await fila(page, 'Antena').click()
  supabase.documentos[0].documento_instalaciones.push({ instalacion_id: 'i-antena' })
  page.on('dialog', d => void d.accept())
  await page.getByRole('button', { name: 'Borrar instalación' }).click()
  await expect(page.getByRole('alert')).toContainText('Tiene documentos o partes, así que no se puede borrar.')
  await expect(page.getByText('Tiene 1 documento, así que no se puede borrar.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Borrar instalación' })).toHaveCount(0)
})

test('la guarda no ve las instalaciones de Configuración', async ({ page, context }) => {
  supabase = new SupabaseFalso('guarda')
  await supabase.instalar(context)
  await abrir(page)
  await expect(page.getByRole('button', { name: 'Registrar parte' })).toBeVisible()
  await expect((await abrirMenu(page)).getByRole('button', { name: 'Configuración' })).toHaveCount(0)
})
