// Lo que la función hace en la base de datos con la sesión de quien llama.
//
// Las fichas se crean con su sesión, no con la clave secreta. Así es la base de datos la que decide
// si puede, y en la actividad queda apuntado quién dio el alta.

import { createClient } from '@supabase/supabase-js'
import { ErrorHttp } from '../archivos/ficha.ts'

export type Perfil = 'admin' | 'consulta' | 'guarda' | 'empresa'

/** Los datos de una persona nueva, ya comprobados. */
export interface Alta {
  nombre: string
  correo: string
  perfil: Perfil
  /** Su ficha de contacto. Solo la llevan la guarda y las empresas. `nuevo`: hay que crearla. */
  contacto: string | 'nuevo' | null
  /** Último día de acceso, como 2026-03-10. */
  caduca: string | null
}

export interface Usuario {
  correo: string | null
  /** Su cuenta de Supabase Auth, o null si aún no tiene. */
  cuenta: string | null
  activo: boolean
  caduca: string | null
}

/** La base de datos, vista por quien llama. Los tests usan una de mentira. */
export interface Libro {
  /** Quién llama, o null si su cuenta no tiene acceso a ningún edificio. */
  quienLlama(): Promise<{ edificio: string; perfil: Perfil } | null>
  /** Una persona del edificio, o null si no existe o es de otro. */
  usuario(id: string): Promise<Usuario | null>
  crearContacto(edificio: string, alta: Alta): Promise<string>
  borrarContacto(id: string): Promise<void>
  crearUsuario(edificio: string, alta: Alta, contacto: string | null, cuenta: string): Promise<string>
  borrarUsuario(id: string): Promise<void>
}

export function crearLibro(url: string, clavePublica: string, autorizacion: string): Libro {
  const cliente = createClient(url, clavePublica, {
    global: { headers: { Authorization: autorizacion } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  /** Convierte un fallo de la base de datos en un error con su código HTTP. */
  function fallo(error: { code?: string; message: string }, estado: number): never {
    if (estado === 401 || error.code === 'PGRST301' || error.code === 'PGRST303') {
      throw new ErrorHttp(401, 'La sesión ha caducado. Vuelve a entrar.')
    }
    if (error.code === '42501') throw new ErrorHttp(403, 'Solo la administración puede dar de alta a otras personas.')
    // 23505: el correo no se repite dentro de un edificio.
    if (error.code === '23505') throw new ErrorHttp(409, 'Ya hay una persona con ese correo en la lista.')
    // 23503: el contacto tiene que ser del mismo edificio.
    if (error.code === '23503') throw new ErrorHttp(400, 'Esa ficha de contacto no es de este edificio.')
    throw new Error(`La base de datos ha fallado (${error.code ?? estado}): ${error.message}`)
  }

  async function borrar(tabla: 'usuarios' | 'contactos', id: string) {
    const { error, status } = await cliente.from(tabla).delete().eq('id', id)
    if (error) fallo(error, status)
  }

  return {
    async quienLlama() {
      const { data: sesion, error: sinSesion } = await cliente.auth.getUser(autorizacion.replace(/^Bearer /i, ''))
      if (sinSesion) throw new ErrorHttp(401, 'La sesión ha caducado. Vuelve a entrar.')
      // Si está de baja o caducada, la base de datos no le enseña ni su propia ficha.
      const { data, error, status } = await cliente
        .from('usuarios').select('edificio_id, perfil').eq('auth_id', sesion.user.id).maybeSingle()
      if (error) fallo(error, status)
      return data && { edificio: data.edificio_id, perfil: data.perfil }
    },

    async usuario(id) {
      const { data, error, status } = await cliente
        .from('usuarios').select('email, auth_id, activo, acceso_caduca').eq('id', id).maybeSingle()
      if (error) fallo(error, status)
      return data && { correo: data.email, cuenta: data.auth_id, activo: data.activo, caduca: data.acceso_caduca }
    },

    async crearContacto(edificio, alta) {
      const { data, error, status } = await cliente.from('contactos').insert({
        edificio_id: edificio,
        tipo: alta.perfil === 'empresa' ? 'empresa' : 'persona',
        rol: alta.perfil === 'empresa' ? 'mantenedora' : 'guarda',
        nombre: alta.nombre,
        email: alta.correo,
      }).select('id').single()
      if (error) fallo(error, status)
      return data.id
    },

    borrarContacto: id => borrar('contactos', id),

    async crearUsuario(edificio, alta, contacto, cuenta) {
      const { data, error, status } = await cliente.from('usuarios').insert({
        edificio_id: edificio,
        auth_id: cuenta,
        nombre: alta.nombre,
        email: alta.correo,
        perfil: alta.perfil,
        contacto_id: contacto,
        acceso_caduca: alta.caduca,
      }).select('id').single()
      if (error) fallo(error, status)
      return data.id
    },

    borrarUsuario: id => borrar('usuarios', id),
  }
}
