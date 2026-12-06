// Atiende cada petición: invitar a una persona o reenviarle la invitación.
//
// La cuenta está en Supabase Auth y la ficha en la base de datos, así que no caben en una sola
// transacción. En su lugar, cada paso apunta cómo deshacerse. Si uno falla, se deshacen los anteriores.

import { ErrorHttp, esFecha, esUuid } from '../archivos/ficha.ts'
import type { Cuentas } from './cuentas.ts'
import type { Alta, Libro, Perfil } from './libro.ts'

export interface Piezas {
  /** Abre la base de datos con la sesión de quien llama. */
  libro(autorizacion: string): Libro
  /** Se pide después de comprobar que quien llama es de la administración. */
  cuentas(): Cuentas
}

// Vale cualquier origen porque aquí no hay cookies: sin la sesión en la cabecera no se hace nada.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (estado: number, cuerpo: unknown) => Response.json(cuerpo, { status: estado, headers: CORS })

const PERFILES: readonly string[] = ['admin', 'consulta', 'guarda', 'empresa'] satisfies Perfil[]

/** La fecha de hoy como la ve la base de datos, que va en hora universal. */
const hoy = () => new Date().toISOString().slice(0, 10)

/** Comprueba los datos de una persona nueva. */
function leerAlta(datos: Record<string, unknown>): Alta {
  const texto = (campo: string) => typeof datos[campo] === 'string' ? (datos[campo] as string).trim() : ''
  const nombre = texto('nombre')
  const correo = texto('correo').toLowerCase()
  const perfil = texto('perfil')
  const caduca = texto('caduca') || null
  if (!nombre || nombre.length > 200) throw new ErrorHttp(400, 'Escribe el nombre.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) throw new ErrorHttp(400, 'Ese correo no parece válido.')
  if (!PERFILES.includes(perfil)) throw new ErrorHttp(400, 'Elige el perfil.')
  if (caduca && (!esFecha(caduca) || caduca < hoy())) {
    throw new ErrorHttp(400, 'La fecha de caducidad tiene que ser de hoy en adelante.')
  }
  // La administración y la consulta no llevan ficha de contacto.
  const contacto = perfil === 'guarda' || perfil === 'empresa' ? texto('contacto') : null
  if (contacto !== null && contacto !== 'nuevo' && !esUuid(contacto)) {
    throw new ErrorHttp(400, 'Elige a quién corresponde este acceso.')
  }
  return { nombre, correo, perfil: perfil as Perfil, contacto, caduca }
}

/**
 * Crea la cuenta para un correo.
 * Si ya hay una que nadie usa, la cambia por otra nueva. Puede ser de alguien que se registró por su
 * cuenta con una contraseña: si se aprovechara, entraría con ella en el Libro sin abrir este correo.
 */
async function cuentaNueva(correo: string, cuentas: Cuentas): Promise<string> {
  let id = await cuentas.crear(correo)
  if (id === null) {
    const previa = await cuentas.buscar(correo)
    if (previa?.enUso) throw new ErrorHttp(409, 'Ese correo ya lo usa otra persona del Libro.')
    if (previa) await cuentas.borrar(previa.id)
    id = await cuentas.crear(correo)
  }
  if (id === null) throw new ErrorHttp(409, 'Ese correo ya tiene una cuenta. Vuelve a intentarlo.')
  return id
}

/** Hace unos pasos. Si uno falla, deshace los anteriores, del último al primero, y deja pasar el error. */
async function todoONada<T>(pasos: (alFallar: (deshacer: () => Promise<void>) => void) => Promise<T>): Promise<T> {
  const deshacer: (() => Promise<void>)[] = []
  try {
    return await pasos(paso => deshacer.unshift(paso))
  } catch (error) {
    for (const paso of deshacer) await paso().catch(otro => console.error('No se ha podido deshacer un paso:', otro))
    throw error
  }
}

function invitar(alta: Alta, edificio: string, libro: Libro, cuentas: Cuentas, web: string | null): Promise<Response> {
  return todoONada(async alFallar => {
    const cuenta = await cuentaNueva(alta.correo, cuentas)
    alFallar(() => cuentas.borrar(cuenta))

    let contacto = alta.contacto
    if (contacto === 'nuevo') {
      const creado = await libro.crearContacto(edificio, alta)
      alFallar(() => libro.borrarContacto(creado))
      contacto = creado
    }

    const id = await libro.crearUsuario(edificio, alta, contacto, cuenta)
    alFallar(() => libro.borrarUsuario(id))

    await cuentas.enviarCodigo(alta.correo, web)
    return json(201, { id })
  })
}

async function reenviar(id: unknown, libro: Libro, cuentas: Cuentas, web: string | null): Promise<Response> {
  const usuario = typeof id === 'string' && esUuid(id) ? await libro.usuario(id) : null
  if (!usuario) throw new ErrorHttp(404, 'No se encuentra a esa persona.')
  const { correo } = usuario
  if (!correo) throw new ErrorHttp(409, 'Esta persona no tiene correo en su ficha.')
  if (!usuario.activo || (usuario.caduca !== null && usuario.caduca < hoy())) {
    throw new ErrorHttp(409, 'Su acceso está de baja o ha caducado. Cámbialo antes de enviarle la invitación.')
  }
  return await todoONada(async alFallar => {
    // Las fichas creadas a mano pueden no tener cuenta todavía.
    if (usuario.cuenta === null) {
      const cuenta = await cuentaNueva(correo, cuentas)
      // Al borrar la cuenta, la ficha se queda otra vez sin ella.
      alFallar(() => cuentas.borrar(cuenta))
      await cuentas.enlazar(id as string, cuenta)
    }
    await cuentas.enviarCodigo(correo, web)
    return json(200, { id })
  })
}

export async function atender(peticion: Request, piezas: Piezas): Promise<Response> {
  try {
    if (peticion.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
    if (peticion.method !== 'POST') throw new ErrorHttp(405, 'Usa POST.')

    const autorizacion = peticion.headers.get('authorization') ?? ''
    if (!/^Bearer \S+$/i.test(autorizacion)) throw new ErrorHttp(401, 'Hace falta iniciar sesión.')
    const libro = piezas.libro(autorizacion)
    const quien = await libro.quienLlama()
    if (quien?.perfil !== 'admin') throw new ErrorHttp(403, 'Solo la administración puede dar de alta a otras personas.')

    const datos = await peticion.json().catch(() => null) as Record<string, unknown> | null
    // La dirección de la web desde la que se invita: el enlace del correo vuelve a ella.
    const web = peticion.headers.get('origin')
    if (datos?.accion === 'invitar') return await invitar(leerAlta(datos), quien.edificio, libro, piezas.cuentas(), web)
    if (datos?.accion === 'reenviar') return await reenviar(datos.id, libro, piezas.cuentas(), web)
    throw new ErrorHttp(400, 'No se entiende la petición.')
  } catch (error) {
    if (error instanceof ErrorHttp) return json(error.estado, { error: error.message })
    // El detalle va al registro de la función, no a quien llama.
    console.error(error)
    return json(500, { error: 'Algo ha fallado en el servidor. Vuelve a intentarlo más tarde.' })
  }
}
