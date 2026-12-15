// Issue #97: el formulario de parte recoge la fecha, el técnico, las horas y los materiales, sin dejar de ser rápido.
// Que una empresa no pueda registrar un parte sin técnico lo comprueba también la base de datos (comprobar.mjs).
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test'
import { fechaCorta } from '../src/archivo.ts'
import { hoyLocal, sumarMeses } from '../src/parte.ts'
import { abrir, barra, elegirDonde, instalacionElegida, irA, rellenarParte, SupabaseFalso } from './supabase-falso.ts'

let supabase: SupabaseFalso

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(() => {
  expect(supabase.desconocidas, 'peticiones que el Supabase de mentira no sabe contestar').toEqual([])
})

/** Un día contado desde hoy, en la hora del aparato, como lo cuenta la aplicación. */
function dia(desdeHoy: number) {
  const d = new Date()
  d.setDate(d.getDate() + desdeHoy)
  return hoyLocal(d)
}
const hoy = dia(0), ayer = dia(-1), manana = dia(1)
/** Como escribe las fechas el formulario: «15 de noviembre de 2026». */
const larga = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })

const fecha = (page: Page) => page.getByLabel('Fecha', { exact: true })
const tecnico = (page: Page) => page.getByLabel('Técnico que ha hecho el trabajo')
const horas = (page: Page) => page.getByLabel('Horas', { exact: true })
const enviar = (page: Page) => page.getByRole('button', { name: 'Enviar parte' }).click()
const fotosDelParte = (page: Page) => page.getByRole('list', { name: 'Fotos del parte' }).getByRole('listitem')

/** Una foto pequeña, hecha en el navegador: el formulario la comprime como una de verdad. */
async function foto(page: Page) {
  const base64 = await page.evaluate(() => {
    const lienzo = document.createElement('canvas')
    lienzo.width = 64
    lienzo.height = 48
    lienzo.getContext('2d')!.fillRect(0, 0, 64, 48)
    return lienzo.toDataURL('image/jpeg').split(',')[1]
  })
  return { name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') }
}

async function registrarComo(page: Page, context: BrowserContext, perfil: ConstructorParameters<typeof SupabaseFalso>[0], antes?: () => void) {
  supabase = new SupabaseFalso(perfil)
  antes?.()
  await supabase.instalar(context)
  await abrir(page)
  await irA(page, 'Registrar parte')
  await page.getByRole('heading', { name: '¿Dónde?' }).waitFor()
}

test('sin cobertura, un parte de ayer con técnico, horas y materiales se guarda en el móvil y llega completo', async ({ page, context }) => {
  await registrarComo(page, context, 'guarda')
  // La fecha va arriba y empieza siendo hoy.
  await expect(fecha(page)).toHaveValue(hoy)
  await fecha(page).fill(ayer)
  await rellenarParte(page, 'Extintores revisados ayer por la tarde.')
  // La próxima revisión se cuenta desde el día del parte, no desde hoy.
  await expect(page.getByText(`La próxima revisión pasará al ${larga(sumarMeses(ayer, 3))}.`)).toBeVisible()

  // Lo opcional está plegado: se abre al tocarlo.
  await expect(horas(page)).toBeHidden()
  await page.getByText('Técnico, horas y materiales').click()
  await tecnico(page).fill('Técnico de Ejemplo')
  await horas(page).fill('1,5')
  await page.getByLabel('Materiales', { exact: true }).fill('Válvula de purga\n\nJunta de goma ')

  await supabase.red(false)
  await enviar(page)
  await expect(page.getByText(/Sin cobertura\. El parte queda guardado en este móvil/)).toBeVisible()
  // El formulario vuelve a empezar, otra vez con la fecha de hoy.
  await expect(fecha(page)).toHaveValue(hoy)
  expect(supabase.envios).toEqual([])

  await supabase.red(true)
  await expect.poll(() => supabase.partes.size).toBe(1)
  expect([...supabase.partes.values()][0]).toMatchObject({
    fecha: ayer, tecnico: 'Técnico de Ejemplo', horas: 1.5, materiales: ['Válvula de purga', 'Junta de goma'],
    revision_id: 'r-extintores', descripcion: 'Extintores revisados ayer por la tarde.',
  })
})

test('con un parte de ayer, la revisión queda hecha ayer', async ({ page, context }) => {
  await registrarComo(page, context, 'guarda')
  await fecha(page).fill(ayer)
  await rellenarParte(page, 'Extintores en su sitio.')
  await enviar(page)
  await expect(page.getByText(`Parte enviado. La revisión «Revisión de extintores y equipos por el titular» queda hecha el ${larga(ayer)}.`))
    .toBeVisible()
})

test('si la revisión ya consta hecha después, un parte de ayer no la cambia, y se dice antes de enviar', async ({ page, context }) => {
  await registrarComo(page, context, 'guarda', () => {
    const extintores = supabase.revisionesPrevistas.find(r => r.id === 'r-extintores')!
    extintores.ultima = hoy
  })
  await fecha(page).fill(ayer)
  await rellenarParte(page, 'Extintores en su sitio.')
  await expect(page.getByText(`Esta revisión ya consta hecha el ${larga(hoy)}. Con un parte de un día anterior, no cambia.`)).toBeVisible()
  await expect(page.getByText(/La próxima revisión pasará/)).toBeHidden()
  await enviar(page)
  await expect(page.getByText('Parte enviado.', { exact: true })).toBeVisible()
})

test('una empresa no puede enviar un parte sin técnico: se le dice y se le lleva al campo', async ({ page, context }) => {
  await registrarComo(page, context, 'empresa')
  // Para las empresas, el técnico está a la vista; lo plegado son solo las horas y los materiales.
  await expect(tecnico(page)).toBeVisible()
  await expect(page.getByText('Horas y materiales', { exact: true })).toBeVisible()
  await elegirDonde(page, 'Calefacción y agua caliente')
  await page.getByRole('button', { name: 'Reparación' }).click()
  await page.getByLabel('Cuéntalo en una frase').fill('Purga del circuito y ajuste de presión.')

  await enviar(page)
  await expect(page.getByRole('alert')).toHaveText('Escribe el nombre del técnico que ha hecho el trabajo.')
  await expect(tecnico(page)).toBeFocused()
  expect(supabase.envios).toEqual([])

  await tecnico(page).fill('Técnico de Ejemplo')
  await expect(page.getByRole('alert')).toBeHidden()
  await enviar(page)
  await expect(page.getByText('Parte enviado.', { exact: true })).toBeVisible()
  expect([...supabase.partes.values()][0]).toMatchObject({ tecnico: 'Técnico de Ejemplo', horas: null, materiales: [], fecha: hoy })
})

test('una empresa registra un elemento nuevo: se le piden los datos de la placa, y sale con su nombre', async ({ page, context }) => {
  await registrarComo(page, context, 'empresa')
  await elegirDonde(page, 'Calefacción y agua caliente')
  const frase = page.getByLabel('Cuéntalo en una frase')
  await page.getByRole('button', { name: 'Reparación' }).click()
  await expect(page.getByText(/número de serie/)).toBeHidden()
  await page.getByRole('button', { name: 'Elemento nuevo' }).click()
  await expect(frase).toHaveAccessibleDescription(
    'Pon la marca, el modelo y el número de serie, y añade una foto de la placa de características.')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  await frase.fill('Bomba de circulación nueva: marca Ficticia, modelo B-1, serie 0001.')
  await tecnico(page).fill('Técnico de Ejemplo')
  await enviar(page)
  await expect(page.getByText('Parte enviado.', { exact: true })).toBeVisible()
  expect([...supabase.partes.values()][0]).toMatchObject({ tipo: 'elemento-nuevo', tecnico: 'Técnico de Ejemplo' })

  // En la lista de Partes y en su ficha.
  await irA(page, 'Partes')
  const fila = page.getByRole('list', { name: 'Partes' }).getByRole('listitem').filter({ hasText: 'Bomba de circulación nueva' })
  await expect(fila).toContainText('Elemento nuevo')
  await fila.getByRole('button').first().click()
  await expect(page.getByRole('heading', { name: `Elemento nuevo del ${fechaCorta(hoy)}` })).toBeVisible()
})

test('la guarda no puede elegir «Elemento nuevo»', async ({ page, context }) => {
  await registrarComo(page, context, 'guarda')
  await expect(page.getByRole('button', { name: 'Incidencia' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Elemento nuevo' })).toHaveCount(0)
})

const empresa = (page: Page) => page.getByLabel('Empresa que ha hecho el trabajo')
const empresaElegida = (page: Page) => empresa(page).locator('option:checked')

test('la administración registra un parte de la empresa de la instalación, y consta quién lo registró', async ({ page, context }) => {
  await registrarComo(page, context, 'admin')
  // Sale al elegir la instalación, ya con su empresa, y se ve sin bajar: la barra del móvil no la tapa.
  await expect(empresa(page)).toHaveCount(0)
  await expect(tecnico(page)).toBeHidden()
  await elegirDonde(page, 'Calefacción y agua caliente')
  await expect(empresaElegida(page)).toHaveText('Calor Ficticio SL')
  const caja = (await empresa(page).boundingBox())!
  expect(caja.y + caja.height).toBeLessThan((await barra(page).boundingBox())!.y)
  await expect(tecnico(page)).toBeVisible()
  await expect(page.getByText('Horas y materiales', { exact: true })).toBeVisible()
  // Las personas que no mantienen nada, como la guarda, no salen.
  await expect(empresa(page).getByRole('option')).toHaveText(['Ninguna', 'Calor Ficticio SL', 'Extintores Ficticios SL'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  // El técnico no es obligatorio: de un informe en papel puede no saberse.
  await page.getByRole('button', { name: 'Preventivo' }).click()
  await page.getByLabel('Cuéntalo en una frase').fill('Limpieza del quemador, según su informe.')
  await enviar(page)
  await expect(page.getByText('Parte enviado.', { exact: true })).toBeVisible()
  expect([...supabase.partes.values()][0]).toMatchObject({ empresa_id: 'c-calor', tecnico: null })

  // La lista y la ficha dicen las dos cosas. En Inicio, también.
  await irA(page, 'Inicio')
  await expect(page.getByRole('list', { name: 'Últimos partes' }).getByRole('listitem').first()).toContainText('Calor Ficticio SL · Lo registraste tú')
  await irA(page, 'Partes')
  const fila = page.getByRole('list', { name: 'Partes' }).getByRole('listitem').filter({ hasText: 'Limpieza del quemador' })
  await expect(fila).toContainText('Calor Ficticio SL · Lo registraste tú')
  await fila.getByRole('button').first().click()
  const ficha = page.getByRole('article', { name: /^Ficha del parte del / })
  await expect(ficha.getByRole('definition').nth(1)).toHaveText('Calor Ficticio SL')
  await expect(ficha.getByRole('definition').nth(2)).toHaveText('Tú')
})

test('la administración puede elegir otra empresa, que se respeta al cambiar de instalación, o ninguna', async ({ page, context }) => {
  await registrarComo(page, context, 'admin')
  await elegirDonde(page, 'Calefacción y agua caliente')
  await empresa(page).selectOption({ label: 'Extintores Ficticios SL' })
  await tecnico(page).fill('Técnico de Ejemplo')
  await elegirDonde(page, 'Protección contra incendios')
  await expect(empresaElegida(page)).toHaveText('Extintores Ficticios SL')

  // Con «Ninguna», el técnico vuelve a lo plegado, con lo que se había escrito.
  await elegirDonde(page, 'Calefacción y agua caliente')
  await empresa(page).selectOption({ label: 'Ninguna' })
  await expect(tecnico(page)).toBeHidden()
  await page.getByText('Técnico, horas y materiales').click()
  await expect(tecnico(page)).toHaveValue('Técnico de Ejemplo')
  await tecnico(page).fill('')

  await page.getByRole('button', { name: 'Inspección' }).click()
  await page.getByLabel('Cuéntalo en una frase').fill('Cuarto de calderas revisado.')
  await enviar(page)
  await expect(page.getByText('Parte enviado.', { exact: true })).toBeVisible()
  expect([...supabase.partes.values()][0]).toMatchObject({ empresa_id: null, tecnico: null })
  // El formulario vuelve a empezar: otra vez sale la empresa de la instalación.
  await elegirDonde(page, 'Calefacción y agua caliente')
  await expect(empresaElegida(page)).toHaveText('Calor Ficticio SL')
})

const tipoDeParte = (page: Page, nombre: string) => page.getByRole('button', { name: nombre, exact: true })
/** Lo que dice el formulario bajo los tipos: de quién constará el trabajo. */
const deQuien = (page: Page) => page.getByRole('status').filter({ hasText: /onstará como trabajo/ })
const DE_NINGUNA = 'No constará como trabajo de ninguna empresa.', DE_CALOR = 'Constará como trabajo de Calor Ficticio SL.'

/** Se ve sin mover la pantalla: entera, y sin que la tape la barra de abajo. */
async function seVeSobreLaBarra(page: Page, que: Locator) {
  await expect(que).toBeInViewport({ ratio: 1 })
  const caja = (await que.boundingBox())!
  expect(caja.y + caja.height).toBeLessThanOrEqual((await barra(page).boundingBox())!.y)
}

test('con una incidencia o una comprobación, la administración empieza en «Ninguna», y se ve al elegir el tipo', async ({ page, context }) => {
  await registrarComo(page, context, 'admin')
  await elegirDonde(page, 'Calefacción y agua caliente')
  await expect(empresaElegida(page)).toHaveText('Calor Ficticio SL')
  await tipoDeParte(page, 'Incidencia').click()
  await expect(empresaElegida(page)).toHaveText('Ninguna')
  await expect(tecnico(page)).toBeHidden()
  await expect(deQuien(page)).toHaveText(DE_NINGUNA)
  await page.getByLabel('Cuéntalo en una frase').fill('Gotea el vaso de expansión.')

  // Con todo relleno ya se podría enviar. Aunque el botón quede justo encima de la barra, se ve lo que ha cambiado.
  // En un móvil pequeño, donde menos cabe.
  await page.setViewportSize({ width: 360, height: 560 })
  for (const [tipo, dice] of [['Preventivo', DE_CALOR], ['Comprobación', DE_NINGUNA], ['Elemento nuevo', DE_CALOR], ['Incidencia', DE_NINGUNA]]) {
    const boton = tipoDeParte(page, tipo)
    const hastaLaBarra = async () => {
      const caja = (await boton.boundingBox())!
      return (await barra(page).boundingBox())!.y - caja.y - caja.height
    }
    await page.evaluate(y => window.scrollBy(0, -y), await hastaLaBarra())
    expect(Math.abs(await hastaLaBarra()), `«${tipo}», justo encima de la barra`).toBeLessThan(2)
    await boton.click()
    await expect(deQuien(page)).toHaveText(dice)
    await seVeSobreLaBarra(page, deQuien(page))
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await enviar(page)
  await expect(page.getByText('Parte enviado.', { exact: true })).toBeVisible()
  expect([...supabase.partes.values()][0]).toMatchObject({ tipo: 'incidencia', empresa_id: null })
})

test('en una comprobación también se puede elegir una empresa, y cambiar de tipo no toca lo elegido', async ({ page, context }) => {
  await registrarComo(page, context, 'admin')
  await elegirDonde(page, 'Calefacción y agua caliente')
  await tipoDeParte(page, 'Comprobación').click()
  await empresa(page).selectOption({ label: 'Calor Ficticio SL' })
  await expect(deQuien(page)).toHaveText(DE_CALOR)
  await tipoDeParte(page, 'Preventivo').click()
  await tipoDeParte(page, 'Incidencia').click()
  await expect(empresaElegida(page)).toHaveText('Calor Ficticio SL')

  // «Ninguna», elegida a mano en un trabajo, también se queda.
  await tipoDeParte(page, 'Reparación').click()
  await empresa(page).selectOption({ label: 'Ninguna' })
  await tipoDeParte(page, 'Comprobación').click()
  await tipoDeParte(page, 'Reparación').click()
  await expect(empresaElegida(page)).toHaveText('Ninguna')
  await expect(deQuien(page)).toHaveText(DE_NINGUNA)
})

test('al corregir un parte, la empresa que salió sola cambia con el tipo, y «atrás» no pregunta si no se ha tocado nada', async ({ page, context }) => {
  // Como un móvil con el reloj adelantado: la base de datos rechaza la fecha.
  await registrarComo(page, context, 'admin', () => { supabase.hoy = dia(-3) })
  await supabase.red(false)
  await elegirDonde(page, 'Calefacción y agua caliente')
  await tipoDeParte(page, 'Preventivo').click()
  await page.getByLabel('Cuéntalo en una frase').fill('Gotea el vaso de expansión.')
  await enviar(page)
  await expect(page.getByRole('status').filter({ hasText: 'Sin cobertura' })).toBeVisible()
  await irA(page, 'Inicio')
  await supabase.red(true)
  await expect(page.getByText(/no aceptado/)).toBeVisible()

  await page.getByRole('button', { name: 'Corregir' }).click()
  await expect(empresaElegida(page)).toHaveText('Calor Ficticio SL')
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()

  await page.getByRole('button', { name: 'Corregir' }).click()
  await tipoDeParte(page, 'Incidencia').click()
  await expect(empresaElegida(page)).toHaveText('Ninguna')
  await fecha(page).fill(dia(-3))
  await enviar(page)
  await expect(page.getByText('Parte enviado.', { exact: true })).toBeVisible()
  expect([...supabase.partes.values()][0]).toMatchObject({ tipo: 'incidencia', empresa_id: null })
})

for (const perfil of ['guarda', 'empresa'] as const) {
  test(`${perfil === 'guarda' ? 'la guarda' : 'una empresa'} no dice de qué empresa es el parte`, async ({ page, context }) => {
    await registrarComo(page, context, perfil)
    await elegirDonde(page, 'Calefacción y agua caliente')
    await expect(page.getByLabel('Cuéntalo en una frase')).toBeVisible()
    await expect(empresa(page)).toHaveCount(0)
    await page.getByRole('button', { name: perfil === 'guarda' ? 'Comprobación' : 'Preventivo' }).click()
    await expect(deQuien(page)).toHaveCount(0)
    await page.getByLabel('Cuéntalo en una frase').fill('Todo en orden.')
    if (perfil === 'empresa') await tecnico(page).fill('Técnico de Ejemplo')
    await enviar(page)
    await expect(page.getByText('Parte enviado.', { exact: true })).toBeVisible()
    expect([...supabase.partes.values()][0]).toMatchObject({ empresa_id: null })
  })
}

test('una fecha posterior a hoy o unas horas que no son un número no se envían', async ({ page, context }) => {
  await registrarComo(page, context, 'guarda')
  await expect(fecha(page)).toHaveAttribute('max', hoy)
  await rellenarParte(page, 'Todo en orden.')

  await fecha(page).fill(manana)
  await enviar(page)
  await expect(page.getByRole('alert')).toHaveText('La fecha no puede ser posterior a hoy.')
  await expect(fecha(page)).toBeFocused()

  // Las horas están plegadas. Si están mal, se despliegan solas y el foco va a ellas.
  await fecha(page).fill(hoy)
  await page.getByText('Técnico, horas y materiales').click()
  await horas(page).fill('dos')
  await page.getByText('Técnico, horas y materiales').click()
  await expect(horas(page)).toBeHidden()
  await enviar(page)
  await expect(page.getByRole('alert')).toHaveText('Escribe las horas como un número, por ejemplo 1,5.')
  await expect(horas(page)).toBeVisible()
  await expect(horas(page)).toBeFocused()
  expect(supabase.envios).toEqual([])

  // Sin scroll de lado en el móvil, con todo desplegado.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('un parte rechazado por la fecha se corrige desde Inicio y llega con su foto y el mismo identificador', async ({ page, context }) => {
  // Para este Supabase, hoy es hace tres días: como un móvil con el reloj adelantado, que pone una fecha que no admite.
  await registrarComo(page, context, 'guarda', () => { supabase.hoy = dia(-3) })
  await supabase.red(false)
  await rellenarParte(page, 'Extintor del pasillo revisado.')
  await page.locator('input[accept="image/*"]').setInputFiles(await foto(page))
  await expect(fotosDelParte(page)).toHaveCount(1)
  await enviar(page)
  await expect(page.getByRole('status').filter({ hasText: 'Sin cobertura' })).toBeVisible()

  // Al volver la red, la cola lo envía y la base de datos lo rechaza: Inicio lo dice y ofrece corregirlo.
  await irA(page, 'Inicio')
  await supabase.red(true)
  await expect(page.getByText(/no aceptado/)).toBeVisible()
  await expect(page.getByText(/es posterior a hoy/)).toBeVisible()
  const id = supabase.envios[0]

  // Sin cambiar nada, «atrás» no pregunta: el parte sigue rechazado en Inicio.
  await page.getByRole('button', { name: 'Corregir' }).click()
  await expect(page.getByRole('heading', { name: 'Corregir parte' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
  await expect(page.getByText(/no aceptado/)).toBeVisible()

  // «Corregir» lo abre con todo lo que llevaba, y el aviso de Inicio no se ve mientras tanto.
  await page.getByRole('button', { name: 'Corregir' }).click()
  await expect(page.getByRole('heading', { name: 'Corregir parte' })).toBeVisible()
  await expect(page.getByText(/no aceptado/)).toBeHidden()
  await expect(instalacionElegida(page)).toHaveText('Protección contra incendios')
  await expect(page.getByRole('button', { name: /Revisión de extintores/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Comprobación' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Cuéntalo en una frase')).toHaveValue('Extintor del pasillo revisado.')
  await expect(fotosDelParte(page)).toHaveCount(1)

  await fecha(page).fill(dia(-3))
  await enviar(page)
  await expect(page.getByRole('status').filter({ hasText: 'Parte enviado, con una foto.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Registrar parte' })).toBeVisible()

  // Llegó una vez, con el mismo identificador, la fecha corregida y su foto. En Inicio ya no queda nada.
  expect(new Set(supabase.envios)).toEqual(new Set([id]))
  expect([...supabase.partes.keys()]).toEqual([id])
  expect(supabase.partes.get(id)?.fecha).toBe(dia(-3))
  expect([...supabase.fotos.values()].map(f => f.parte)).toEqual([id])
  await irA(page, 'Inicio')
  await expect(page.getByText(/no aceptado/)).toBeHidden()
  // En el aviso del móvil: la cifra de arriba de Inicio también dice «sin enviar» (#125).
  await expect(page.locator('#en-este-movil').getByText(/sin enviar/)).toBeHidden()
})

test('si el parte ya llegó y solo faltan fotos, no se puede corregir', async ({ page, context }) => {
  await registrarComo(page, context, 'guarda', () => { supabase.modoFotos = 'fuera-de-plazo' })
  await rellenarParte(page, 'Precinto cambiado.')
  await page.locator('input[accept="image/*"]').setInputFiles(await foto(page))
  await expect(fotosDelParte(page)).toHaveCount(1)
  await enviar(page)
  await irA(page, 'Inicio')
  await expect(page.getByText(/faltan fotos/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Descartar' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Corregir' })).toHaveCount(0)
})
