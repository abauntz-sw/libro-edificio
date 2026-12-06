// Las cuentas de Supabase Auth: con ellas se entra en la aplicación.
//
// Es lo único que necesita la clave secreta. Antes de usarla, peticion.ts comprueba que quien llama
// es de la administración.

import { createClient } from '@supabase/supabase-js'
import { ErrorHttp } from '../archivos/ficha.ts'

/** Las cuentas. Los tests usan unas de mentira. */
export interface Cuentas {
  /** Crea la cuenta y devuelve su identificador, o null si ya hay una con ese correo. */
  crear(correo: string): Promise<string | null>
  /** La cuenta que ya tiene ese correo, y si alguien del Libro la usa. */
  buscar(correo: string): Promise<{ id: string; enUso: boolean } | null>
  borrar(id: string): Promise<void>
  /** Une una ficha de `usuarios` que no tenía cuenta con la suya. */
  enlazar(usuario: string, cuenta: string): Promise<void>
  /** Envía el mismo correo que la pantalla de entrada: un código y un enlace que vuelve a `web`. */
  enviarCodigo(correo: string, web: string | null): Promise<void>
}

const POR_PAGINA = 1000

export function crearCuentas(url: string, claveSecreta: string): Cuentas {
  const cliente = createClient(url, claveSecreta, { auth: { persistSession: false, autoRefreshToken: false } })

  return {
    async crear(correo) {
      // Con el correo ya confirmado, como «Auto Confirm» en el panel: solo falta pedir el código.
      const { data, error } = await cliente.auth.admin.createUser({ email: correo, email_confirm: true })
      if (error?.code === 'email_exists') return null
      if (error?.code === 'validation_failed' || error?.code === 'email_address_invalid') {
        throw new ErrorHttp(400, 'Ese correo no parece válido.')
      }
      if (error) throw new Error(`No se puede crear la cuenta: ${error.message}`)
      return data.user.id
    },

    async buscar(correo) {
      // Auth no deja buscar por correo: se recorren las cuentas, que son pocas.
      for (let page = 1; ; page++) {
        const { data, error } = await cliente.auth.admin.listUsers({ page, perPage: POR_PAGINA })
        if (error) throw new Error(`No se pueden leer las cuentas: ${error.message}`)
        const cuenta = data.users.find(u => u.email?.toLowerCase() === correo)
        if (cuenta) {
          const ficha = await cliente.from('usuarios').select('id').eq('auth_id', cuenta.id).maybeSingle()
          if (ficha.error) throw new Error(`No se puede leer la ficha de la cuenta: ${ficha.error.message}`)
          return { id: cuenta.id, enUso: ficha.data !== null }
        }
        if (data.users.length < POR_PAGINA) return null
      }
    },

    async borrar(id) {
      const { error } = await cliente.auth.admin.deleteUser(id)
      if (error) throw new Error(`No se puede borrar la cuenta ${id}: ${error.message}`)
    },

    async enlazar(usuario, cuenta) {
      const { data, error } = await cliente
        .from('usuarios').update({ auth_id: cuenta }).eq('id', usuario).is('auth_id', null).select('id')
      if (error) throw new Error(`No se puede enlazar la cuenta: ${error.message}`)
      if (data.length === 0) throw new ErrorHttp(409, 'Otra persona acaba de enviarle la invitación.')
    },

    async enviarCodigo(correo, web) {
      const { error } = await cliente.auth.signInWithOtp({
        email: correo,
        // Supabase solo acepta las direcciones de su lista. Si `web` no está, el enlace va a la principal.
        options: { shouldCreateUser: false, emailRedirectTo: web ?? undefined },
      })
      if (error?.status === 429) {
        throw new ErrorHttp(429, 'Se han enviado demasiados correos seguidos. Espera unos minutos y vuelve a probar.')
      }
      if (error) {
        console.error('No sale el correo de invitación:', error)
        throw new ErrorHttp(502, 'No se ha podido enviar el correo. Vuelve a intentarlo.')
      }
    },
  }
}
