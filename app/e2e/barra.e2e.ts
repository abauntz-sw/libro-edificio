// #131: en el móvil, una barra abajo con lo que se puede hacer en cada pantalla, y lo secundario en una hoja.
// En el ordenador no hay barra: lo prueban los demás recorridos, que siguen como antes.
import { type BrowserContext, expect, type Page, test } from '@playwright/test'
import { abrir, barra, instalacionElegida, irA, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

async function entrarComo(page: Page, context: BrowserContext, perfil: ConstructorParameters<typeof SupabaseFalso>[0], antes?: () => void) {
  supabase = new SupabaseFalso(perfil)
  antes?.()
  await supabase.instalar(context)
  await abrir(page)
}

/** Los botones de la barra, también los que abren el selector de archivos, que son un <label>. */
const acciones = (page: Page) => barra(page).locator('.accion')
const hoja = (page: Page, titulo: string) => page.getByRole('dialog', { name: titulo })
const documentos = (page: Page) => page.getByRole('list', { name: 'Documentos' }).getByRole('listitem')
const partes = (page: Page) => page.getByRole('list', { name: 'Partes' }).getByRole('listitem')
const pdf = (nombre: string) => ({ name: nombre, mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.7 ${nombre}`) })

/** Va a cada pantalla del menú y comprueba los botones de su barra, en orden. */
async function comprobarBarras(page: Page, pantallas: [opcion: string, grupo: string, botones: string[]][]) {
  for (const [opcion, grupo, botones] of pantallas) {
    await irA(page, opcion)
    await expect(page.getByRole('group', { name: grupo })).toBeVisible()
    await expect(acciones(page)).toHaveText(botones)
  }
}

test('arriba solo queda ☰, y cada pantalla de la administración tiene abajo sus acciones', async ({ page, context }) => {
  await entrarComo(page, context, 'admin')
  // El «+» de arriba ya no está: «Registrar parte» va abajo.
  await expect(page.getByRole('banner').getByRole('button')).toHaveCount(1)
  await expect(page.getByRole('banner').getByRole('button')).toHaveAccessibleName('Abrir el menú')

  await comprobarBarras(page, [
    ['Inicio', 'Acciones de Inicio', ['Buscar', 'Registrar parte']],
    ['Archivo', 'Acciones de Archivo', ['Buscar', 'Organizar', 'Caducados', 'Papelera']],
    ['Partes', 'Acciones de Partes', ['Instalación', 'Registrar parte']],
    ['Subir', 'Acciones de Subir documentos', ['Elegir PDF', 'Guardar']],
    ['Faltan', 'Acciones de Documentos que faltan', ['Descargar CSV', 'Subir documento']],
    ['Registrar parte', 'Acciones de Registrar parte', ['Foto', 'Certificado', 'Enviar parte']],
    ['Configuración', 'Acciones de Configuración', ['Sección', 'Añadir instalación']],
  ])
  // La principal, a la derecha.
  const seccion = await barra(page).getByRole('button', { name: 'Sección' }).boundingBox()
  const anadir = await barra(page).getByRole('button', { name: 'Añadir instalación' }).boundingBox()
  expect(anadir!.x).toBeGreaterThan(seccion!.x)
  // Cada botón mide al menos 44 px de alto, para el dedo.
  expect(seccion!.height).toBeGreaterThanOrEqual(44)
})

test('la guarda solo ve en la barra lo que puede hacer', async ({ page, context }) => {
  await entrarComo(page, context, 'guarda')
  await comprobarBarras(page, [
    ['Inicio', 'Acciones de Inicio', ['Buscar', 'Registrar parte']],
    ['Archivo', 'Acciones de Archivo', ['Buscar', 'Organizar', 'Caducados']],
    ['Faltan', 'Acciones de Documentos que faltan', ['Descargar CSV']],
    ['Registrar parte', 'Acciones de Registrar parte', ['Foto', 'Enviar parte']],
  ])
  // Sin «Subir documento», la descarga es la principal.
  await irA(page, 'Faltan')
  await expect(barra(page).getByRole('button', { name: 'Descargar CSV' })).toHaveClass(/principal/)
})

test('la consulta solo busca y elige instalación', async ({ page, context }) => {
  await entrarComo(page, context, 'consulta')
  await comprobarBarras(page, [
    ['Inicio', 'Acciones de Inicio', ['Buscar']],
    ['Partes', 'Acciones de Partes', ['Instalación']],
  ])
})

test('en el Archivo, Caducados filtra, Organizar abre una hoja y la ficha tiene sus acciones abajo', async ({ page, context }) => {
  await entrarComo(page, context, 'admin')
  await irA(page, 'Archivo')
  await expect(documentos(page)).toHaveCount(4)
  // Lo que pasa a la barra no se repite en la pantalla.
  await expect(page.getByRole('group', { name: 'Organizar por' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Caducados o por caducar' })).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Qué ver' })).toHaveCount(0)

  // «Caducados» se queda marcado mientras filtra, y arriba se dice qué se está viendo.
  const caducados = barra(page).getByRole('button', { name: 'Caducados' })
  const viendo = page.getByRole('paragraph').filter({ hasText: 'Viendo:' })
  await caducados.click()
  await expect(caducados).toHaveAttribute('aria-pressed', 'true')
  await expect(documentos(page)).toHaveCount(2)
  await expect(viendo).toContainText('caducados o por caducar')
  await caducados.click()
  await expect(caducados).toHaveAttribute('aria-pressed', 'false')
  await expect(documentos(page)).toHaveCount(4)

  // «Organizar» abre una hoja. Se cierra con Escape, con «Listo» y tocando fuera.
  const organizar = barra(page).getByRole('button', { name: 'Organizar' })
  await organizar.click()
  await expect(hoja(page, 'Organizar')).toBeVisible()
  await expect(hoja(page, 'Organizar').getByRole('button', { name: 'Listo' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(hoja(page, 'Organizar')).toBeHidden()
  await organizar.click()
  await hoja(page, 'Organizar').getByRole('button', { name: 'Listo' }).click()
  await expect(hoja(page, 'Organizar')).toBeHidden()
  await organizar.click()
  await page.mouse.click(195, 40)
  await expect(hoja(page, 'Organizar')).toBeHidden()

  // Al elegir un grupo, se cierra y se ve la lista.
  await organizar.click()
  await hoja(page, 'Organizar').getByRole('group', { name: 'Organizar por' }).getByRole('button', { name: 'Tipo' }).click()
  await hoja(page, 'Organizar').getByRole('button', { name: /^Certificado/ }).click()
  await expect(hoja(page, 'Organizar')).toBeHidden()
  await expect(documentos(page)).toHaveCount(2)
  await expect(viendo).toContainText('Certificado')
  await viendo.getByRole('button', { name: 'Quitar' }).click()
  await expect(documentos(page)).toHaveCount(4)
  await expect(viendo).toHaveCount(0)

  // Con una ficha abierta, la barra es la de la ficha.
  await page.getByRole('list', { name: 'Documentos' }).getByRole('button', { name: /Revisión de la caldera/ }).click()
  const ficha = page.getByRole('article', { name: 'Ficha de Revisión de la caldera' })
  await expect(acciones(page)).toHaveText(['Cerrar', 'Eliminar', 'Descargar'])
  await expect(ficha.getByRole('button')).toHaveCount(0)
  const [descarga] = await Promise.all([page.waitForEvent('download'), barra(page).getByRole('button', { name: 'Descargar' }).click()])
  expect(descarga.suggestedFilename()).toBe('scan0015.pdf')

  // Eliminar sigue preguntando. El foco va a «No», que no quita nada.
  await barra(page).getByRole('button', { name: 'Eliminar' }).click()
  await expect(ficha).toContainText('¿Enviar a la papelera?')
  await expect(acciones(page)).toHaveText(['No', 'Sí, a la papelera'])
  await expect(barra(page).getByRole('button', { name: 'No' })).toBeFocused()
  await barra(page).getByRole('button', { name: 'No' }).click()
  expect(supabase.documentos.find(d => d.id === 'd-caldera')?.eliminado_en).toBeNull()
  await barra(page).getByRole('button', { name: 'Cerrar' }).click()
  await expect(ficha).toBeHidden()
  await expect(acciones(page)).toHaveText(['Buscar', 'Organizar', 'Caducados', 'Papelera'])

  // La Papelera, y vuelta a Documentos.
  await barra(page).getByRole('button', { name: 'Papelera' }).click()
  await expect(page.getByRole('heading', { name: 'Papelera', level: 1 })).toBeVisible()
  await expect(acciones(page)).toHaveText(['Documentos'])
  await barra(page).getByRole('button', { name: 'Documentos' }).click()
  await expect(page.getByRole('heading', { name: 'Archivo', level: 1 })).toBeVisible()
})

test('en Partes, la barra no tapa nada, la instalación se elige en una hoja y «Registrar parte» la lleva al formulario', async ({ page, context }) => {
  await entrarComo(page, context, 'admin', () => supabase.anadirPartesViejos(25))
  await irA(page, 'Partes')
  await expect(partes(page)).toHaveCount(20)
  await expect(page.getByText('Los 20 más recientes · todas las instalaciones')).toBeVisible()
  await expect(page.getByRole('combobox')).toHaveCount(0)

  // Arriba del todo, la barra ya se ve abajo. Al final de la página, lo último se ve entero, encima de ella.
  await expect(barra(page)).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const ultimo = await page.getByRole('button', { name: 'Ver más partes' }).boundingBox()
  const deLaBarra = await barra(page).boundingBox()
  expect(ultimo!.y + ultimo!.height).toBeLessThanOrEqual(deLaBarra!.y)
  expect(Math.round(deLaBarra!.y + deLaBarra!.height)).toBe(844)

  await barra(page).getByRole('button', { name: 'Instalación' }).click()
  await hoja(page, 'Instalación').getByRole('button', { name: 'Protección contra incendios' }).click()
  await expect(hoja(page, 'Instalación')).toBeHidden()
  await expect(page.getByText('3 partes · Protección contra incendios')).toBeVisible()
  await expect(partes(page)).toHaveCount(3)
  await barra(page).getByRole('button', { name: 'Instalación' }).click()
  await expect(hoja(page, 'Instalación').getByRole('button', { name: 'Protección contra incendios' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')

  // Con su ficha abierta: Cerrar y, si lo lleva, el certificado.
  await partes(page).filter({ hasText: 'Revisión anual de extintores.' }).getByRole('button').first().click()
  await expect(acciones(page)).toHaveText(['Cerrar'])
  await barra(page).getByRole('button', { name: 'Cerrar' }).click()
  await expect(acciones(page)).toHaveText(['Instalación', 'Registrar parte'])

  await barra(page).getByRole('button', { name: 'Registrar parte' }).click()
  await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
  await expect(instalacionElegida(page)).toHaveText('Protección contra incendios')
})

test('en Registrar parte, «Certificado» se queda marcado mientras lo lleva: al pulsarlo se cambia, y solo se quita con «Quitar»', async ({ page, context }) => {
  await entrarComo(page, context, 'admin')
  await irA(page, 'Registrar parte')
  await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
  // Lo que pasa a la barra no se repite en el formulario.
  await expect(page.getByRole('button', { name: 'Enviar parte' })).toHaveCount(1)
  await expect(page.getByText('Añadir foto')).toHaveCount(0)
  await expect(page.getByText('Añadir certificado')).toHaveCount(0)

  await page.locator('input[accept="application/pdf,.pdf"]').setInputFiles(pdf('certificado caldera.pdf'))
  const certificado = acciones(page).filter({ hasText: 'Certificado' })
  await expect(certificado).toHaveClass(/marcado/)
  await expect(page.getByText('Certificado: certificado caldera.pdf')).toBeVisible()

  // Pulsarlo otra vez abre el selector, y el certificado sigue ahí.
  const selector = page.waitForEvent('filechooser')
  await certificado.click()
  const elegir = await selector
  await expect(page.getByText('Certificado: certificado caldera.pdf')).toBeVisible()
  // Si se elige otro, lo cambia.
  await elegir.setFiles(pdf('certificado corregido.pdf'))
  await expect(page.getByText('Certificado: certificado corregido.pdf')).toBeVisible()
  await expect(page.getByText('Certificado: certificado caldera.pdf')).toHaveCount(0)

  // Solo se quita con «Quitar».
  await page.getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(page.getByText('Certificado: certificado corregido.pdf')).toHaveCount(0)
  await expect(certificado).not.toHaveClass(/marcado/)
  await expect(acciones(page)).toHaveText(['Foto', 'Certificado', 'Enviar parte'])
})

test('en Subir, «Guardar» está apagado hasta que se elige un PDF', async ({ page, context }) => {
  await entrarComo(page, context, 'admin')
  await irA(page, 'Subir')
  const guardar = barra(page).getByRole('button', { name: 'Guardar' })
  await expect(guardar).toBeDisabled()
  await expect(page.getByText('Elegir archivos')).toHaveCount(0)

  await page.locator('input[accept="application/pdf,.pdf"]').setInputFiles(pdf('contrato.pdf'))
  await expect(page.getByText('contrato.pdf', { exact: true })).toBeVisible()
  await expect(guardar).toBeEnabled()
})
