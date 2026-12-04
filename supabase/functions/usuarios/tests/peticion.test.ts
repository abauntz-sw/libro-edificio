import { assertEquals } from '@std/assert'
import { ErrorHttp } from '../../archivos/ficha.ts'
import type { Cuentas } from '../cuentas.ts'
import type { Libro, Perfil, Usuario } from '../libro.ts'
import { atender } from '../peticion.ts'

const CONTACTO = 'aaaaaaaa-0000-4000-8000-000000000001'
const SIN_CUENTA = 'bbbbbbbb-0000-4000-8000-000000000001'
const DE_BAJA = 'bbbbbbbb-0000-4000-8000-000000000002'

type Paso = 'crearContacto' | 'crearUsuario' | 'enlazar' | 'enviarCodigo'

/** Un edificio de mentira, con sus fichas, sus contactos, sus cuentas y los correos que salen. */
function edificioDeMentira({ perfil = 'admin' as Perfil | null, falla = null as Paso | null } = {}) {
  const usuarios = new Map<string, Usuario>([
    [SIN_CUENTA, { correo: 'guarda@example.com', cuenta: null, activo: true, caduca: null }],
    [DE_BAJA, { correo: 'baja@example.com', cuenta: null, activo: false, caduca: null }],
  ])
  const contactos = new Map<string, string>()
  const cuentas = new Map<string, string>()
  const correos: string[] = []
  let contador = 0
  const nuevo = (que: string) => `${que}-${++contador}`
  const puedeFallar = (paso: Paso) => {
    if (falla === paso) throw new ErrorHttp(502, `Falla ${paso}`)
  }

  const libro: Libro = {
    quienLlama: () => Promise.resolve(perfil && { edificio: 'edificio', perfil }),
    usuario: id => Promise.resolve(usuarios.get(id) ?? null),
    crearContacto: async (_edificio, alta) => {
      await puedeFallar('crearContacto')
      const id = nuevo('contacto')
      contactos.set(id, alta.nombre)
      return id
    },
    borrarContacto: id => Promise.resolve(void contactos.delete(id)),
    crearUsuario: async (_edificio, alta, _contacto, cuenta) => {
      await puedeFallar('crearUsuario')
      const id = nuevo('usuario')
      usuarios.set(id, { correo: alta.correo, cuenta, activo: true, caduca: alta.caduca })
      return id
    },
    borrarUsuario: id => Promise.resolve(void usuarios.delete(id)),
  }
  const deAuth: Cuentas = {
    crear: correo => {
      if ([...cuentas.values()].includes(correo)) return Promise.resolve(null)
      const id = nuevo('cuenta')
      cuentas.set(id, correo)
      return Promise.resolve(id)
    },
    buscar: correo => {
      const id = [...cuentas].find(([, c]) => c === correo)?.[0]
      return Promise.resolve(id ? { id, enUso: [...usuarios.values()].some(u => u.cuenta === id) } : null)
    },
    borrar: id => {
      cuentas.delete(id)
      // Como la base de datos: al borrar la cuenta, la ficha se queda sin ella.
      for (const u of usuarios.values()) if (u.cuenta === id) u.cuenta = null
      return Promise.resolve()
    },
    enlazar: async (usuario, cuenta) => {
      await puedeFallar('enlazar')
      usuarios.get(usuario)!.cuenta = cuenta
    },
    enviarCodigo: async correo => {
      await puedeFallar('enviarCodigo')
      correos.push(correo)
    },
  }

  const pedir = async (cuerpo: unknown, cabeceras: Record<string, string> = { Authorization: 'Bearer sesion' }) => {
    const respuesta = await atender(
      new Request('http://funcion/usuarios', { method: 'POST', headers: cabeceras, body: JSON.stringify(cuerpo) }),
      { libro: () => libro, cuentas: () => deAuth },
    )
    return { estado: respuesta.status, cuerpo: await respuesta.json() }
  }
  return { pedir, usuarios, contactos, cuentas, correos }
}

const vocal = { accion: 'invitar', nombre: 'Vocal Ficticia', correo: ' Vocal@Example.com ', perfil: 'consulta' }
const guardaNueva = { accion: 'invitar', nombre: 'Guarda Ficticia', correo: 'nueva@example.com', perfil: 'guarda', contacto: 'nuevo' }

Deno.test('invitar crea la cuenta y la ficha, y envía el correo', async () => {
  const e = edificioDeMentira()
  const { estado, cuerpo } = await e.pedir(vocal)
  assertEquals(estado, 201)
  assertEquals([...e.cuentas.values()], ['vocal@example.com'])
  assertEquals(e.usuarios.get(cuerpo.id)?.cuenta, [...e.cuentas.keys()][0])
  assertEquals(e.correos, ['vocal@example.com'])
  assertEquals(e.contactos.size, 0)
})

Deno.test('una guarda nueva lleva su ficha de contacto', async () => {
  const e = edificioDeMentira()
  assertEquals((await e.pedir(guardaNueva)).estado, 201)
  assertEquals([...e.contactos.values()], ['Guarda Ficticia'])
})

for (const falla of ['crearContacto', 'crearUsuario', 'enviarCodigo'] as const) {
  Deno.test(`si falla ${falla}, no queda nada a medias`, async () => {
    const e = edificioDeMentira({ falla })
    assertEquals((await e.pedir(guardaNueva)).estado, 502)
    assertEquals([e.usuarios.size, e.contactos.size, e.cuentas.size, e.correos.length], [2, 0, 0, 0])
  })
}

Deno.test('solo invita la administración, y sin sesión nadie', async () => {
  for (const perfil of ['consulta', 'guarda', 'empresa', null] as const) {
    const e = edificioDeMentira({ perfil })
    assertEquals((await e.pedir(vocal)).estado, 403)
    assertEquals((await e.pedir({ accion: 'reenviar', id: SIN_CUENTA })).estado, 403)
    assertEquals([e.cuentas.size, e.correos.length], [0, 0])
  }
  assertEquals((await edificioDeMentira().pedir(vocal, {})).estado, 401)
})

Deno.test('un correo que ya usa otra persona no se toca', async () => {
  const e = edificioDeMentira()
  await e.pedir(vocal)
  const antes = [...e.cuentas]
  assertEquals((await e.pedir({ ...vocal, perfil: 'admin' })).estado, 409)
  assertEquals([...e.cuentas], antes)
  assertEquals(e.usuarios.size, 3)
})

Deno.test('una cuenta que no usa nadie se cambia por otra nueva', async () => {
  const e = edificioDeMentira()
  e.cuentas.set('registrada-por-su-cuenta', 'vocal@example.com')
  assertEquals((await e.pedir(vocal)).estado, 201)
  assertEquals(e.cuentas.has('registrada-por-su-cuenta'), false)
  assertEquals(e.cuentas.size, 1)
})

Deno.test('los datos que faltan o no valen se dicen antes de crear nada', async () => {
  const e = edificioDeMentira()
  const malos = [
    { nombre: ' ' }, { correo: 'sin-arroba' }, { perfil: 'jefa' }, { caduca: '2020-01-01' }, { caduca: 'mañana' },
    { perfil: 'guarda' }, { perfil: 'empresa', contacto: 'otra cosa' },
  ]
  for (const malo of malos) assertEquals((await e.pedir({ ...vocal, ...malo })).estado, 400, JSON.stringify(malo))
  assertEquals((await e.pedir({ accion: 'borrar' })).estado, 400)
  assertEquals(e.cuentas.size, 0)
})

Deno.test('una empresa que ya tiene ficha de contacto usa la suya', async () => {
  const e = edificioDeMentira()
  const { estado } = await e.pedir({ ...guardaNueva, perfil: 'empresa', contacto: CONTACTO })
  assertEquals([estado, e.contactos.size], [201, 0])
})

Deno.test('reenviar crea la cuenta si faltaba, y la segunda vez solo envía el correo', async () => {
  const e = edificioDeMentira()
  assertEquals((await e.pedir({ accion: 'reenviar', id: SIN_CUENTA })).estado, 200)
  const cuenta = e.usuarios.get(SIN_CUENTA)?.cuenta
  assertEquals(e.cuentas.get(cuenta!), 'guarda@example.com')
  assertEquals((await e.pedir({ accion: 'reenviar', id: SIN_CUENTA })).estado, 200)
  assertEquals([e.usuarios.get(SIN_CUENTA)?.cuenta, e.cuentas.size, e.correos.length], [cuenta, 1, 2])
})

Deno.test('si reenviar falla, la ficha sigue como estaba', async () => {
  for (const falla of ['enlazar', 'enviarCodigo'] as const) {
    const e = edificioDeMentira({ falla })
    assertEquals((await e.pedir({ accion: 'reenviar', id: SIN_CUENTA })).estado, 502)
    assertEquals([e.usuarios.get(SIN_CUENTA)?.cuenta, e.cuentas.size], [null, 0])
  }
})

Deno.test('no se reenvía a quien está de baja ni a quien no existe', async () => {
  const e = edificioDeMentira()
  assertEquals((await e.pedir({ accion: 'reenviar', id: DE_BAJA })).estado, 409)
  assertEquals((await e.pedir({ accion: 'reenviar', id: CONTACTO })).estado, 404)
  assertEquals((await e.pedir({ accion: 'reenviar' })).estado, 404)
  assertEquals(e.correos, [])
})
