// Issue #125: arriba de Inicio, unas cifras según el perfil. Cada una cuenta lo mismo que la lista a la que lleva.
// Las cuentas, una a una, las prueban tests/panel.test.ts; aquí, que se ven y que cada cifra lleva a su lista.
import { expect, type Page, test } from '@playwright/test'
import { abrir, barra, irA, rellenarParte, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

const cifras = (page: Page) => page.getByRole('list', { name: 'De un vistazo' }).getByRole('listitem')
/** La cifra que se toca, por lo que cuenta: «Documento caducado». */
const cifra = (page: Page, nombre: string | RegExp) =>
  page.getByRole('list', { name: 'De un vistazo' }).getByRole('button', { name: nombre })

async function entrarComo(page: Page, context: Parameters<SupabaseFalso['instalar']>[0], perfil: ConstructorParameters<typeof SupabaseFalso>[0]) {
  supabase = new SupabaseFalso(perfil)
  await supabase.instalar(context)
  await abrir(page)
  await page.getByRole('list', { name: 'De un vistazo' }).waitFor()
}

test('la administración ve sus cifras, y cada una lleva a su lista', async ({ page, context }) => {
  await entrarComo(page, context, 'admin')
  // El contrato caducó hace 30 días; el certificado caduca en 40, dentro de los 90 del Archivo.
  // Faltan 3 de los 5 documentos que pide la plantilla: un 40 %.
  await expect(cifras(page)).toHaveText([
    /^1Documento caducadoUrgente$/, /^1Caduca en 90 díasPronto$/, /^0Revisiones vencidasNinguna$/,
    /^0Partes rechazados en este móvilNinguno$/, /^40 %Documentación completaFaltan 3$/,
  ])
  // Sin partes rechazados, no hay nada que ver: esa cifra no se toca.
  await expect(page.getByRole('list', { name: 'De un vistazo' }).getByRole('button')).toHaveCount(4)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  // Los documentos llevan al Archivo, con «Caducados» ya elegido: los mismos dos.
  await cifra(page, /Caduca en 90 días/).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Archivo' })).toBeVisible()
  await expect(barra(page).getByRole('button', { name: 'Caducados' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('list', { name: 'Documentos' }).getByRole('listitem')).toHaveCount(2)

  // Al volver al Archivo desde el menú, ya no: está como siempre.
  await irA(page, 'Inicio')
  await irA(page, 'Archivo')
  await expect(barra(page).getByRole('button', { name: 'Caducados' })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('list', { name: 'Documentos' }).getByRole('listitem')).toHaveCount(4)

  // Las revisiones vencidas llevan a los avisos, más abajo en Inicio.
  await irA(page, 'Inicio')
  await cifra(page, /Revisiones vencidas/).click()
  await expect(page.getByRole('heading', { name: 'Avisos' })).toBeFocused()

  // Lo que falta, a Faltan.
  await cifra(page, /Documentación completa/).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Documentos que faltan' })).toBeVisible()
})

test('la guarda ve las revisiones de la semana, lo que espera en su móvil y los avisos', async ({ page, context }) => {
  await entrarComo(page, context, 'guarda')
  // La revisión de extintores vence en 6 días. Los avisos: el contrato caducado y esa revisión.
  await expect(cifras(page)).toHaveText([
    /^1Revisión esta semanaEn 7 días$/, /^0Partes sin enviar en este móvilTodo enviado$/, /^2AvisosUrgente$/,
  ])
  await cifra(page, /Revisión esta semana/).click()
  await expect(page.getByRole('heading', { name: 'Próximas revisiones' })).toBeFocused()

  // Sin cobertura, el parte se queda en el móvil, y la cifra lleva a su aviso.
  await irA(page, 'Registrar parte')
  await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
  await supabase.red(false)
  await rellenarParte(page, 'Extintores en su sitio y con presión.')
  await page.getByRole('button', { name: 'Enviar parte' }).click()
  await expect(page.getByText(/Sin cobertura\. El parte queda guardado en este móvil/)).toBeVisible()
  await irA(page, 'Inicio')
  await cifra(page, /Parte sin enviar en este móvil/).click()
  await expect(page.locator('#en-este-movil')).toBeFocused()
  await expect(page.locator('#en-este-movil')).toContainText('1 parte sin enviar.')
})

test('una empresa ve lo suyo: sus revisiones, sus documentos que caducan y sus partes', async ({ page, context }) => {
  await entrarComo(page, context, 'empresa')
  // El contrato caducado lo subió su cuenta. Los partes de este año dependen del día: solo se mira el nombre.
  await expect(cifras(page)).toHaveText([
    /^1Revisión en 30 díasPronto$/, /^1Documento tuyo que caducaUrgente$/, /Partes? enviados? este año/,
  ])
  await cifra(page, /Documento tuyo que caduca/).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Tus documentos' })).toBeVisible()
  await expect(barra(page).getByRole('button', { name: 'Caducados' })).toHaveAttribute('aria-pressed', 'true')

  await irA(page, 'Inicio')
  await cifra(page, /este año/).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Partes' })).toBeVisible()
})

test('la consulta ve si el edificio está al día', async ({ page, context }) => {
  await entrarComo(page, context, 'consulta')
  // 3 de los 4 documentos siguen en vigor; las 2 revisiones, al día.
  await expect(cifras(page)).toHaveText([
    /^75 %Documentos en vigor1 caducado$/, /^2 de 2Revisiones al díaAl día$/, /^40 %Documentación completaFaltan 3$/,
  ])
  await cifra(page, /Revisiones al día/).click()
  await expect(page.getByRole('heading', { name: 'Avisos' })).toBeFocused()
})
