import { describe, expect, it } from 'vitest'
import { iniciales, opcionDe, opcionesDe, tituloDe } from '../src/menu.ts'

const nombres = (perfil: Parameters<typeof opcionesDe>[0]) => {
  const { lista, abajo } = opcionesDe(perfil)
  return { lista: lista.map(o => o.nombre), abajo: abajo.map(o => o.nombre) }
}

describe('opcionesDe', () => {
  it('la administración lo tiene todo, con Configuración abajo', () => {
    expect(nombres('admin')).toEqual({
      lista: ['Inicio', 'Archivo', 'Partes', 'Subir', 'Faltan', 'Registrar parte'], abajo: ['Configuración'],
    })
  })

  it('la guarda no sube documentos ni configura', () => {
    expect(nombres('guarda')).toEqual({ lista: ['Inicio', 'Archivo', 'Partes', 'Faltan', 'Registrar parte'], abajo: [] })
  })

  it('una empresa ve «Tus documentos» y no lo que falta', () => {
    expect(nombres('empresa')).toEqual({ lista: ['Inicio', 'Tus documentos', 'Partes', 'Subir', 'Registrar parte'], abajo: [] })
  })

  it('la consulta no registra partes', () => {
    expect(nombres('consulta')).toEqual({ lista: ['Inicio', 'Archivo', 'Partes', 'Faltan'], abajo: [] })
  })

  it('todos consultan los partes, justo después del Archivo', () => {
    for (const perfil of ['admin', 'guarda', 'empresa', 'consulta'] as const) {
      const lista = opcionesDe(perfil).lista.map(o => o.pantalla)
      expect(lista.indexOf('partes')).toBe(lista.indexOf('archivo') + 1)
    }
  })

  it('«Registrar parte» es siempre la última de la lista', () => {
    for (const perfil of ['admin', 'guarda', 'empresa'] as const) expect(opcionesDe(perfil).lista.at(-1)?.pantalla).toBe('parte')
  })
})

describe('opcionDe', () => {
  it('la Papelera marca el Archivo, porque es un apartado suyo', () => {
    expect(opcionDe('papelera')).toBe('archivo')
    expect(opcionDe('huecos')).toBe('huecos')
  })
})

describe('tituloDe', () => {
  it('dice dónde se está, y a una empresa el Archivo le dice «Tus documentos»', () => {
    expect(tituloDe('huecos', 'guarda')).toBe('Documentos que faltan')
    expect(tituloDe('archivo', 'admin')).toBe('Archivo')
    expect(tituloDe('archivo', 'empresa')).toBe('Tus documentos')
  })
})

describe('iniciales', () => {
  it('toma la primera letra de las dos primeras palabras que cuentan', () => {
    expect(iniciales('Guarda de Ejemplo')).toBe('GE')
    expect(iniciales('técnico de la empresa')).toBe('TE')
    expect(iniciales('  Ana  ')).toBe('A')
    expect(iniciales('')).toBe('')
  })
})
