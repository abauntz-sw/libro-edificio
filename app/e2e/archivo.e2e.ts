// Tarea 1.9 (issue #78): el Archivo y la Papelera.
import { readFile } from 'node:fs/promises'
import { type BrowserContext, expect, type Page, test } from '@playwright/test'
import { abrir, barra, irA, menu, SUPABASE, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

const lista = (page: Page) => page.getByRole('list', { name: 'Documentos' })
const titulos = (page: Page) => lista(page).locator('b').allInnerTexts()
const cuenta = (page: Page) => page.getByRole('status').filter({ hasText: /documentos?$/ })

test('la administración busca, organiza, descarga y manda a la papelera, y lo recupera', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await abrir(page)
  await page.getByRole('button', { name: 'Archivo' }).click()
  await page.getByRole('heading', { name: 'Archivo' }).waitFor()
  await expect(cuenta(page)).toHaveText('4 documentos')
  // Del más nuevo al más antiguo.
  expect(await titulos(page)).toEqual(['Revisión de la caldera', 'Revisión anual de extintores', 'Contrato de calefacción', 'Licencia de actividad'])

  // Sin acentos ni mayúsculas, y también por la instalación: la caldera es de «Calefacción y agua caliente».
  await page.getByLabel('Buscar documentos').fill('CALEFACCION')
  await expect(cuenta(page)).toHaveText('2 documentos')
  expect(await titulos(page)).toEqual(['Revisión de la caldera', 'Contrato de calefacción'])
  await page.getByLabel('Buscar documentos').fill('')

  // Por instalación, con «Edificio en general» para la licencia; por tipo; por año.
  const grupos = page.getByRole('group', { name: 'Grupos' })
  await expect(grupos.getByRole('button')).toHaveText([/^Todos\s*4$/, /^Calefacción y agua caliente\s*2$/, /^Protección contra incendios\s*1$/, /^Edificio en general\s*1$/])
  await grupos.getByRole('button', { name: /Edificio en general/ }).click()
  expect(await titulos(page)).toEqual(['Licencia de actividad'])
  await page.getByRole('group', { name: 'Organizar por' }).getByRole('button', { name: 'Tipo' }).click()
  await expect(grupos.getByRole('button')).toHaveText([/^Todos/, /^Certificado\s*2$/, /^Contrato de mantenimiento\s*1$/, /^Licencia\s*1$/])
  await page.getByRole('group', { name: 'Organizar por' }).getByRole('button', { name: 'Año' }).click()
  await expect(grupos.getByRole('button').last()).toHaveText(/^2021\s*1$/)
  await page.getByRole('group', { name: 'Organizar por' }).getByRole('button', { name: 'Instalación' }).click()

  // Los caducados y los que caducan en menos de 90 días, señalados.
  await page.getByRole('button', { name: 'Caducados o por caducar' }).click()
  expect(await titulos(page)).toEqual(['Revisión anual de extintores', 'Contrato de calefacción'])
  await expect(lista(page).getByText('Caduca en 40 días')).toBeVisible()
  await expect(lista(page).getByText('Caducado')).toBeVisible()
  await page.getByRole('button', { name: 'Todos', exact: true }).last().click()

  // La ficha y la descarga, con el nombre con el que se recibió.
  await lista(page).getByRole('button', { name: /Revisión de la caldera/ }).click()
  const ficha = page.getByRole('article', { name: 'Ficha de Revisión de la caldera' })
  await expect(ficha).toContainText('Calefacción y agua caliente')
  await expect(ficha).toContainText('Vigente')
  const [descarga] = await Promise.all([page.waitForEvent('download'), ficha.getByRole('button', { name: 'Descargar' }).click()])
  expect(descarga.suggestedFilename()).toBe('scan0015.pdf')
  expect((await readFile(await descarga.path())).toString()).toBe('%PDF-1.7 Revisión de la caldera')

  // A la papelera, con confirmación. Primero se arrepiente.
  await ficha.getByRole('button', { name: 'Eliminar' }).click()
  await ficha.getByRole('button', { name: 'No' }).click()
  expect(supabase.documentos.find(d => d.id === 'd-caldera')?.eliminado_en).toBeNull()
  await ficha.getByRole('button', { name: 'Eliminar' }).click()
  await ficha.getByRole('button', { name: 'Sí, a la papelera' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'está en la papelera' })).toBeVisible()
  await expect(cuenta(page)).toHaveText('3 documentos')
  await expect(ficha).toBeHidden()
  const borrado = supabase.documentos.find(d => d.id === 'd-caldera')!
  expect(borrado.eliminado_por).toBe('u-admin')
  expect(Date.parse(borrado.eliminado_en ?? '')).not.toBeNaN()

  // En la papelera, que es un apartado del Archivo, y se recupera.
  await page.getByRole('button', { name: 'Papelera', exact: true }).click()
  await page.getByRole('heading', { name: 'Papelera' }).waitFor()
  await expect(page.getByRole('button', { name: 'Papelera', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(menu(page).getByRole('button', { name: 'Archivo' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('list', { name: 'Documentos en la papelera' })).toContainText(/En la papelera desde el/)
  await page.getByRole('button', { name: 'Recuperar «Revisión de la caldera»' }).click()
  await expect(page.getByRole('status')).toHaveText('«Revisión de la caldera» vuelve a estar en el Archivo.')
  expect(borrado).toMatchObject({ eliminado_en: null, eliminado_por: null })

  await page.getByRole('button', { name: 'Documentos', exact: true }).click()
  await page.getByRole('button', { name: 'Papelera', exact: true }).click()
  await expect(page.getByText('La papelera está vacía.')).toBeVisible()
  await page.getByRole('button', { name: 'Documentos', exact: true }).click()
  await expect(cuenta(page)).toHaveText('4 documentos')
})

test('la guarda ve el Archivo y descarga, pero no manda nada a la papelera ni la ve', async ({ page, context }) => {
  supabase = new SupabaseFalso('guarda')
  await supabase.instalar(context)
  await abrir(page)
  await page.getByRole('button', { name: 'Archivo' }).click()
  await page.getByRole('heading', { name: 'Archivo' }).waitFor()
  await expect(page.getByRole('button', { name: 'Papelera', exact: true })).toHaveCount(0)
  await lista(page).getByRole('button', { name: /Licencia de actividad/ }).click()
  const ficha = page.getByRole('article', { name: 'Ficha de Licencia de actividad' })
  await expect(ficha).toContainText('Todo el edificio')
  await expect(ficha).toContainText('No caduca')
  await expect(ficha.getByRole('button', { name: 'Descargar' })).toBeVisible()
  await expect(ficha.getByRole('button', { name: 'Eliminar' })).toHaveCount(0)
})

test('en el móvil, con muchas instalaciones, al pulsar un documento se ve su ficha', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  // Con las dos que ya hay, 12. Antes, en el móvil, los grupos ocupaban más de una pantalla y la ficha iba debajo.
  // Ahora los grupos van en la hoja «Organizar», pero la ficha tiene que seguir viéndose al pulsar.
  for (let n = 1; n <= 10; n++) supabase.instalaciones.push({ id: `i-${n}`, nombre: `Instalación ficticia ${n}` })
  await supabase.instalar(context)
  await page.setViewportSize({ width: 390, height: 844 })
  await abrir(page)
  await irA(page, 'Archivo')

  const documento = lista(page).getByRole('button', { name: /Revisión de la caldera/ })
  const ficha = page.getByRole('article', { name: 'Ficha de Revisión de la caldera' })
  await documento.click()
  await expect(ficha).toBeInViewport({ ratio: 1 })

  // La ficha va debajo de su fila, en la lista (#122), y la fila se ve abierta.
  const suFila = lista(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: /Revisión de la caldera/ }) })
  await expect(suFila.getByRole('article', { name: 'Ficha de Revisión de la caldera' })).toHaveCount(1)
  await expect(documento).toHaveAttribute('aria-expanded', 'true')

  // Pulsar el documento abierto cierra su ficha. Si baja a la lista y lo pulsa otra vez, vuelve a verla.
  await documento.click()
  await expect(ficha).toHaveCount(0)
  await expect(documento).toHaveAttribute('aria-expanded', 'false')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await documento.click()
  await expect(ficha).toBeInViewport({ ratio: 1 })

  // Al eliminarlo desde la barra, el aviso también se ve sin mover la pantalla.
  await barra(page).getByRole('button', { name: 'Eliminar' }).click()
  await barra(page).getByRole('button', { name: 'Sí, a la papelera' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'está en la papelera' })).toBeInViewport({ ratio: 1 })
})

/** Retiene las peticiones que cumplan la condición hasta que se llame a lo que devuelve. */
async function retener(context: BrowserContext, cuales: (url: URL, metodo: string) => boolean) {
  let soltar = () => {}
  const espera = new Promise<void>(seguir => { soltar = seguir })
  await context.route(`${SUPABASE}/**`, async ruta => {
    if (cuales(new URL(ruta.request().url()), ruta.request().method())) await espera
    await ruta.fallback()
  })
  return soltar
}

test('mientras siguen llegando documentos no se puede eliminar ninguno', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  // 504 documentos: dos tandas. La segunda se retiene.
  for (let n = 1; n <= 500; n++) supabase.documentos.push({ ...supabase.documentos[0], id: `d-${n}`, titulo: `Documento ficticio ${n}`, fecha: '2020-01-01' })
  await supabase.instalar(context)
  const soltar = await retener(context, url => url.pathname.endsWith('/documentos') && url.searchParams.get('offset') === '500')
  await abrir(page)
  await page.getByRole('button', { name: 'Archivo' }).click()
  await lista(page).getByRole('button', { name: /Revisión de la caldera/ }).click()
  const eliminar = page.getByRole('article').getByRole('button', { name: 'Eliminar' })
  await expect(eliminar).toBeDisabled()
  soltar()
  await expect(cuenta(page)).toHaveText('504 documentos')
  await expect(eliminar).toBeEnabled()
})

test('lo que pasa con un documento no afecta a la ficha de otro', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  const soltarDescarga = await retener(context, url => url.pathname === '/functions/v1/archivos')
  const soltarPapelera = await retener(context, (_url, metodo) => metodo === 'PATCH')
  await abrir(page)
  await page.getByRole('button', { name: 'Archivo' }).click()
  const ficha = page.getByRole('article')

  // Descarga la licencia y, sin esperar, abre la caldera: se puede descargar, no espera a la otra.
  await lista(page).getByRole('button', { name: /Licencia de actividad/ }).click()
  await ficha.getByRole('button', { name: 'Descargar' }).click()
  await lista(page).getByRole('button', { name: /Revisión de la caldera/ }).click()
  await expect(ficha.getByRole('button', { name: 'Descargar' })).toBeEnabled()
  soltarDescarga()

  // Elimina la caldera y, sin esperar, abre los extintores: su ficha sigue abierta.
  await ficha.getByRole('button', { name: 'Eliminar' }).click()
  await ficha.getByRole('button', { name: 'Sí, a la papelera' }).click()
  await lista(page).getByRole('button', { name: /Revisión anual de extintores/ }).click()
  soltarPapelera()
  await expect(page.getByRole('status').filter({ hasText: '«Revisión de la caldera» está en la papelera' })).toBeVisible()
  await expect(page.getByRole('article', { name: 'Ficha de Revisión anual de extintores' })).toBeVisible()
})

/** Deja en espera lo que cumpla la condición. Al llamar a lo que devuelve, falla: así da tiempo a abrir otra ficha. */
async function loQueFalla(context: BrowserContext, cuales: (url: URL, metodo: string) => boolean, json: object) {
  let fallar = () => {}
  const espera = new Promise<void>(seguir => { fallar = seguir })
  await context.route(`${SUPABASE}/**`, async ruta => {
    if (!cuales(new URL(ruta.request().url()), ruta.request().method())) return ruta.fallback()
    await espera
    await ruta.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, json })
  })
  return fallar
}
const papeleraQueFalla = (context: BrowserContext) =>
  loQueFalla(context, (_url, metodo) => metodo === 'PATCH', { code: 'P0001', message: 'fallo de prueba', details: null, hint: null })
const NO_ENVIADO = 'No se ha podido enviar a la papelera el documento: fallo de prueba'

/** La fila de un documento, con lo que tiene debajo: su aviso y su ficha. */
const suFila = (page: Page, titulo: string) =>
  lista(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: new RegExp(titulo) }) })

async function enviarALaPapelera(page: Page, titulo: string) {
  await lista(page).getByRole('button', { name: new RegExp(titulo) }).click()
  await page.getByRole('article').getByRole('button', { name: 'Eliminar' }).click()
  await page.getByRole('article').getByRole('button', { name: 'Sí, a la papelera' }).click()
}

test('si falla el envío a la papelera con otra ficha ya abierta, el error sale en la fila que falló, no en la otra (#152)', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  const fallar = await papeleraQueFalla(context)
  await abrir(page)
  await page.getByRole('button', { name: 'Archivo' }).click()
  const caldera = suFila(page, 'Revisión de la caldera'), extintores = suFila(page, 'Revisión anual de extintores')

  await enviarALaPapelera(page, 'Revisión de la caldera')
  await lista(page).getByRole('button', { name: /Revisión anual de extintores/ }).click()
  // Mientras se envía uno no se puede eliminar otro, pero sí descargarlo.
  await expect(extintores.getByRole('button', { name: 'Eliminar' })).toBeDisabled()
  await expect(extintores.getByRole('button', { name: 'Descargar' })).toBeEnabled()
  fallar()

  await expect(caldera.getByRole('alert')).toHaveText(NO_ENVIADO)
  await expect(extintores.getByRole('alert')).toHaveCount(0)
  await expect(cuenta(page)).toHaveText('4 documentos')
  // La otra sigue abierta, y descargar su archivo no se lleva por delante el error de la primera.
  await expect(extintores.getByRole('button', { name: 'Eliminar' })).toBeEnabled()
  await Promise.all([page.waitForEvent('download'), extintores.getByRole('button', { name: 'Descargar' }).click()])
  await expect(caldera.getByRole('alert')).toHaveText(NO_ENVIADO)

  // Al volver a abrir la que falló, se empieza de nuevo: sin el error.
  await lista(page).getByRole('button', { name: /Revisión de la caldera/ }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('si el documento que falla ya no está en la lista que se ve, el error sale arriba y dice cuál es (#152)', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  const fallar = await papeleraQueFalla(context)
  await abrir(page)
  await page.getByRole('button', { name: 'Archivo' }).click()

  await enviarALaPapelera(page, 'Licencia de actividad')
  await lista(page).getByRole('button', { name: /Licencia de actividad/ }).click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await page.getByLabel('Buscar documentos').fill('caldera')
  await expect(cuenta(page)).toHaveText('1 documento')
  fallar()
  await expect(page.getByRole('alert')).toHaveText(`«Licencia de actividad»: ${NO_ENVIADO}`)
  // Al quitar la búsqueda, junto a su fila, donde ya no hace falta decir cuál es.
  await page.getByLabel('Buscar documentos').fill('')
  await expect(suFila(page, 'Licencia de actividad').getByRole('alert')).toHaveText(NO_ENVIADO)
  await expect(page.getByRole('alert')).toHaveCount(1)
})

test('si la descarga falla con la ficha ya cerrada, también se dice (#152)', async ({ page, context }) => {
  supabase = new SupabaseFalso('guarda')
  await supabase.instalar(context)
  const fallar = await loQueFalla(context, url => url.pathname === '/functions/v1/archivos', { error: 'No se encuentra ese documento.' })
  await abrir(page)
  await page.getByRole('button', { name: 'Archivo' }).click()
  const licencia = suFila(page, 'Licencia de actividad')
  await lista(page).getByRole('button', { name: /Licencia de actividad/ }).click()
  await licencia.getByRole('button', { name: 'Descargar' }).click()
  await licencia.getByRole('button', { name: 'Cerrar' }).click()
  await expect(page.getByRole('article')).toHaveCount(0)
  fallar()
  await expect(licencia.getByRole('alert')).toHaveText('No se encuentra ese documento.')
})

test('sin red, al eliminar o recuperar pide probar otra vez, sin hablar de un botón que no está', async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  supabase.documentos.find(d => d.id === 'd-licencia')!.eliminado_en = new Date().toISOString()
  await supabase.instalar(context)
  await abrir(page)
  const sinRed = 'No hay conexión. Prueba otra vez cuando haya cobertura.'

  await page.getByRole('button', { name: 'Archivo' }).click()
  await lista(page).getByRole('button', { name: /Revisión de la caldera/ }).click()
  await supabase.red(false)
  await page.getByRole('article').getByRole('button', { name: 'Eliminar' }).click()
  await page.getByRole('article').getByRole('button', { name: 'Sí, a la papelera' }).click()
  await expect(page.getByRole('alert')).toHaveText(sinRed)

  await supabase.red(true)
  await page.getByRole('button', { name: 'Papelera', exact: true }).click()
  const recuperar = page.getByRole('button', { name: 'Recuperar «Licencia de actividad»' })
  await recuperar.waitFor()
  await supabase.red(false)
  await recuperar.click()
  await expect(page.getByRole('alert')).toHaveText(sinRed)
})

test('si el documento ya no se puede bajar, lo dice y no descarga nada',async ({ page, context }) => {
  supabase = new SupabaseFalso('admin')
  await supabase.instalar(context)
  await abrir(page)
  await page.getByRole('button', { name: 'Archivo' }).click()
  await lista(page).getByRole('button', { name: /Licencia de actividad/ }).click()
  // Mientras tanto, alguien lo ha mandado a la papelera: la función responde 404.
  supabase.documentos.find(d => d.id === 'd-licencia')!.eliminado_en = new Date().toISOString()
  await page.getByRole('article').getByRole('button', { name: 'Descargar' }).click()
  await expect(page.getByRole('alert')).toHaveText('No se encuentra ese documento.')
  expect(supabase.bajados).toEqual(['d-licencia'])
})
