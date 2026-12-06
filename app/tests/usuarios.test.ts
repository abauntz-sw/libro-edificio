import { describe, expect, it } from 'vitest'
import { contactosDe, estado, llevaContacto, type Usuario } from '../src/usuarios.ts'

const usuario = (cambios: Partial<Usuario> = {}): Usuario => ({
  id: 'u', nombre: 'Persona Ficticia', correo: 'persona@example.com', perfil: 'consulta', contacto: null,
  caduca: null, activo: true, ultimoAcceso: '2026-12-01T10:00:00Z', ...cambios,
})

describe('estado', () => {
  const dia = '2026-12-04'
  it('activo, o sin entrar si nunca ha abierto la aplicación', () => {
    expect(estado(usuario(), dia)).toBe('activo')
    expect(estado(usuario({ ultimoAcceso: null }), dia)).toBe('sin-entrar')
  })
  it('caduca al día siguiente de su último día, como en la base de datos', () => {
    expect(estado(usuario({ caduca: '2026-12-04' }), dia)).toBe('activo')
    expect(estado(usuario({ caduca: '2026-12-03' }), dia)).toBe('caducado')
  })
  it('de baja manda sobre lo demás', () => {
    expect(estado(usuario({ activo: false, caduca: '2026-12-03', ultimoAcceso: null }), dia)).toBe('baja')
  })
})

describe('contactos', () => {
  const contactos = [
    { id: 'c1', nombre: 'Guarda Ficticia', rol: 'guarda' },
    { id: 'c2', nombre: 'Calor Ficticio SL', rol: 'mantenedora' },
    { id: 'c3', nombre: 'Redactora Ficticia', rol: 'redactor' },
  ]
  it('la guarda y las empresas eligen entre los suyos', () => {
    expect(contactosDe('guarda', contactos).map(c => c.id)).toEqual(['c1'])
    expect(contactosDe('empresa', contactos).map(c => c.id)).toEqual(['c2'])
  })
  it('la administración y la consulta no llevan', () => {
    expect(['admin', 'consulta', 'guarda', 'empresa'].map(p => llevaContacto(p as never))).toEqual([false, false, true, true])
    expect(contactosDe('consulta', contactos)).toEqual([])
  })
})
