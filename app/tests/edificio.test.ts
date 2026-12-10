import { describe, expect, it } from 'vitest'
import { type Borrador, borradorDe, type Edificio, faltas, filaDe } from '../src/edificio.ts'

const edificio: Edificio = {
  id: 'e1', nombre: 'Albergue de Ejemplo (ficticio)', tipo: 'alojamiento-colectivo', via: 'Paraje Ficticio, s/n',
  municipio: 'Villaficticia', provincia: 'Ejemplo', codigo_postal: null, referencia_catastral: null,
  ano_construccion: 1975, ano_ultima_reforma: 2021, capacidad_personas: 40, propiedad: null, gestion: null,
  temporada_apertura: 'abril', temporada_cierre: 'noviembre', notas: null,
}
const borrador = (cambios: Partial<Borrador> = {}): Borrador => ({ ...borradorDe(edificio), ...cambios })

describe('el formulario', () => {
  it('empieza con los datos del edificio, como texto, y lo que falta vacío', () => {
    expect(borradorDe(edificio)).toMatchObject({ ano_construccion: '1975', capacidad_personas: '40', codigo_postal: '', notas: '' })
  })
})

describe('lo que no vale', () => {
  it('con los datos de ahora, nada', () => expect(faltas(borrador(), 2026)).toEqual({}))
  it('el nombre, el municipio y la provincia no se dejan vacíos', () => {
    expect(faltas(borrador({ nombre: ' ', municipio: '', provincia: '' }), 2026))
      .toEqual({ nombre: 'Escribe el nombre del edificio.', municipio: 'Escribe el municipio.', provincia: 'Escribe la provincia.' })
  })
  it('el código postal tiene 5 cifras', () => {
    expect(faltas(borrador({ codigo_postal: '3141' }), 2026)).toEqual({ codigo_postal: 'El código postal tiene 5 cifras.' })
    expect(faltas(borrador({ codigo_postal: ' 31415 ' }), 2026)).toEqual({})
  })
  it('los años tienen 4 cifras y no son del futuro', () => {
    expect(faltas(borrador({ ano_construccion: '75' }), 2026)).toEqual({ ano_construccion: 'Escribe un año de 4 cifras, como mucho 2026.' })
    expect(faltas(borrador({ ano_ultima_reforma: '2027' }), 2026)).toEqual({ ano_ultima_reforma: 'Escribe un año de 4 cifras, como mucho 2026.' })
  })
  it('la última reforma no es anterior a la construcción', () => {
    expect(faltas(borrador({ ano_ultima_reforma: '1960' }), 2026))
      .toEqual({ ano_ultima_reforma: 'La última reforma no puede ser anterior a la construcción.' })
  })
  it('la capacidad es un número de personas, sin decimales ni signo', () => {
    for (const capacidad of ['40,5', '-1', 'cuarenta']) {
      expect(faltas(borrador({ capacidad_personas: capacidad }), 2026)).toEqual({ capacidad_personas: 'Escribe cuántas personas caben, sin decimales.' })
    }
  })
})

describe('lo que se guarda', () => {
  it('lo vacío va como null, sin espacios de sobra, y los números como números', () => {
    expect(filaDe(borrador({ nombre: ' Albergue Renombrado ', via: '  ', ano_ultima_reforma: '', capacidad_personas: '42' })))
      .toMatchObject({ nombre: 'Albergue Renombrado', via: null, ano_construccion: 1975, ano_ultima_reforma: null, capacidad_personas: 42 })
  })
  it('no lleva el identificador ni el repositorio: no se cambian', () => {
    const fila = filaDe(borrador())
    expect(fila).not.toHaveProperty('id')
    expect(fila).not.toHaveProperty('repositorio')
  })
})
