import { describe, expect, it } from 'vitest'
import { enUso, faltaEnNombre, resumen, type TipoDocumento } from '../src/tipos-documento.ts'

const tipo = (cambios: Partial<TipoDocumento> = {}): TipoDocumento => ({
  id: 't1', nombre: 'Registro de legionela', deSerie: false, documentos: 0, ...cambios,
})

describe('la lista', () => {
  it('dice cuántos documentos tiene', () => {
    expect(resumen(tipo({ documentos: 2 }))).toBe('2 documentos')
    expect(resumen(tipo({ documentos: 1 }))).toBe('1 documento')
    expect(resumen(tipo())).toBe('Sin documentos')
  })
})

describe('en uso', () => {
  it('con documentos no se puede borrar', () => expect(enUso(tipo({ documentos: 3 }))).toBe('En uso: 3 documentos.'))
  it('sin documentos, sí', () => expect(enUso(tipo())).toBe(''))
})

describe('el nombre', () => {
  const tipos = [tipo({ id: 'certificado', nombre: 'Certificado', deSerie: true }), tipo({ id: 'propio', nombre: 'Libro de visitas' })]

  it('no puede quedar vacío', () => expect(faltaEnNombre('   ', tipos)).toBe('Escribe un nombre.'))
  it('no repite el de otro tipo, tampoco uno de serie, aunque cambien tildes o mayúsculas', () => {
    expect(faltaEnNombre(' certificado ', tipos)).toBe('Ya hay un tipo que se llama «Certificado».')
    expect(faltaEnNombre('Libro de visitás', tipos)).toBe('Ya hay un tipo que se llama «Libro de visitas».')
  })
  it('tampoco si solo cambian los espacios o los signos, como en la base de datos', () => {
    expect(faltaEnNombre('Libro  de-visitas.', tipos)).toBe('Ya hay un tipo que se llama «Libro de visitas».')
  })
  it('tiene que llevar letras o números', () => expect(faltaEnNombre('¿?', tipos)).toBe('Escribe un nombre con letras o números.'))
  it('al renombrar un tipo, puede quedarse con su nombre', () => expect(faltaEnNombre('libro de visitas', tipos, 'propio')).toBe(''))
  it('un nombre nuevo vale', () => expect(faltaEnNombre('Registro de legionela', tipos)).toBe(''))
})
