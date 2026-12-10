import { describe, expect, it } from 'vitest'
import { borradorDe, type Contacto, enUso, filaDe, papelFijo, resumen } from '../src/contactos.ts'

const contacto = (cambios: Partial<Contacto> = {}): Contacto => ({
  id: 'c1', nombre: 'Calor Ficticio SL', tipo: 'empresa', rol: 'mantenedora', telefono: null, email: null,
  mantiene: [], revisiones: 0, partes: 0, usuarios: 0, ...cambios,
})

describe('la lista', () => {
  it('dice su papel, su teléfono y lo que mantiene', () => {
    expect(resumen(contacto({ telefono: '600 000 003', mantiene: ['Agua de consumo', 'Saneamiento'] })))
      .toBe('Empresa mantenedora · 600 000 003 · Mantiene: Agua de consumo, Saneamiento')
  })
  it('sin teléfono ni instalaciones, solo el papel', () => expect(resumen(contacto({ rol: 'guarda' }))).toBe('Guarda'))
})

describe('en uso', () => {
  it('cuenta dónde se usa, en el orden del prototipo', () => {
    expect(enUso(contacto({ mantiene: ['Calefacción'], partes: 2, revisiones: 1 }))).toBe('En uso: 1 instalación, 2 partes, 1 revisión.')
    expect(enUso(contacto({ usuarios: 1 }))).toBe('En uso: 1 cuenta para entrar.')
  })
  it('si no se usa en ningún sitio, nada: se puede borrar', () => expect(enUso(contacto())).toBe(''))
})

describe('el papel', () => {
  it('no se cambia si mantiene instalaciones o tiene una cuenta para entrar', () => {
    expect(papelFijo(contacto({ mantiene: ['Calefacción'] }))).toBe(true)
    expect(papelFijo(contacto({ usuarios: 1 }))).toBe(true)
  })
  it('sí, si solo tiene partes o revisiones: no dependen del papel', () => {
    expect(papelFijo(contacto({ partes: 3, revisiones: 1 }))).toBe(false)
  })
})

describe('lo que se guarda', () => {
  it('uno nuevo es, por defecto, una empresa mantenedora', () => {
    expect(borradorDe()).toEqual({ nombre: '', tipo: 'empresa', rol: 'mantenedora', telefono: '', email: '' })
  })
  it('lo vacío va como null, sin espacios de sobra', () => {
    expect(filaDe({ nombre: ' Fontanería Ficticia SL ', tipo: 'empresa', rol: 'mantenedora', telefono: '  ', email: ' f@example.com ' }))
      .toEqual({ nombre: 'Fontanería Ficticia SL', tipo: 'empresa', rol: 'mantenedora', telefono: null, email: 'f@example.com' })
  })
  it('al editar, el borrador parte de lo que hay', () => {
    expect(borradorDe(contacto({ rol: 'guarda', tipo: 'persona', telefono: '600 000 005' })))
      .toEqual({ nombre: 'Calor Ficticio SL', tipo: 'persona', rol: 'guarda', telefono: '600 000 005', email: '' })
  })
})
