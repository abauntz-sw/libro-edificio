// Issue #97: el formulario de parte recoge la fecha, el técnico, las horas y los materiales, sin dejar de ser rápido.
// Que una empresa no pueda registrar un parte sin técnico lo comprueba también la base de datos (comprobar.mjs).
import { type BrowserContext, expect, type Page, test } from '@playwright/test'
import { hoyLocal, sumarMeses } from '../src/parte.ts'
import { abrir, irA, rellenarParte, SupabaseFalso } from './supabase-falso.ts'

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
  await page.getByRole('button', { name: 'Calefacción y agua caliente' }).click()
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
