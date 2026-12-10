import { describe, expect, it } from 'vitest'
import {
  borradorDe, cadaCuanto, faltaEnRevision, filaDe, ordenar, preguntaBorrar, proximaDe, resumen, type Revision,
} from '../src/revisiones.ts'

const revision = (cambios: Partial<Revision> = {}): Revision => ({
  id: 'r1', descripcion: 'Revisión de extintores', meses: 3, responsable: null, fuente: null, verificado: false,
  ultima: null, proxima: '2026-12-15', partes: 0, ...cambios,
})

const HOY = '2026-12-10'

describe('cada cuánto', () => {
  it('dice los meses, y los años cuando son años enteros', () => {
    expect([1, 3, 12, 18, 24, 60].map(cadaCuanto)).toEqual(['Cada mes', 'Cada 3 meses', 'Cada año', 'Cada 18 meses', 'Cada 2 años', 'Cada 5 años'])
  })
  it('sin periodicidad, lo dice', () => expect(cadaCuanto(null)).toBe('Sin periodicidad'))
})

describe('la lista', () => {
  it('primero la que toca antes, y las que no tienen fecha al final', () => {
    const lista = ordenar([
      revision({ id: 'a', proxima: null }), revision({ id: 'b', proxima: '2027-03-01' }), revision({ id: 'c', proxima: '2026-12-01' }),
    ])
    expect(lista.map(r => r.id)).toEqual(['c', 'b', 'a'])
  })
  it('cada línea dice cada cuánto, quién y cuándo', () => {
    const contactos = [{ id: 'c1', nombre: 'Extintores Ficticios SL' }]
    expect(resumen(revision({ responsable: 'c1' }), contactos)).toBe('Cada 3 meses · Extintores Ficticios SL · Próxima: 15 dic 2026')
    expect(resumen(revision({ meses: null, proxima: null }), contactos)).toBe('Sin periodicidad · Sin responsable · Sin próxima fecha')
  })
})

describe('la próxima fecha', () => {
  const b = { ...borradorDe(), descripcion: 'Revisión anual', meses: '12', ultima: '2026-03-15' }
  it('si se deja vacía, es la última vez más los meses', () => expect(proximaDe(b)).toBe('2027-03-15'))
  it('cuenta los meses como la base de datos: del 31 de enero, un mes después es el 28 de febrero', () => {
    expect(proximaDe({ ...b, meses: '1', ultima: '2027-01-31' })).toBe('2027-02-28')
  })
  it('si se escribe, manda la escrita', () => expect(proximaDe({ ...b, proxima: '2027-01-10' })).toBe('2027-01-10'))
  it('sin última vez o sin meses no se puede calcular', () => {
    expect(proximaDe({ ...b, ultima: '' })).toBe('')
    expect(proximaDe({ ...b, meses: '' })).toBe('')
  })
})

describe('lo que no deja guardar', () => {
  const bien = { ...borradorDe(), descripcion: 'Revisión anual', meses: '12', ultima: '2026-03-15' }
  it('una revisión con su próxima fecha se guarda', () => expect(faltaEnRevision(bien, HOY)).toBeUndefined())
  it('los meses, un número entero de 1 en adelante', () => {
    expect(['0', '-3', '1,5', 'doce'].map(meses => faltaEnRevision({ ...bien, meses }, HOY)?.campo)).toEqual(['meses', 'meses', 'meses', 'meses'])
  })
  it('la última vez no puede ser después de hoy', () => {
    expect(faltaEnRevision({ ...bien, ultima: '2026-12-11' }, HOY)?.campo).toBe('ultima')
    expect(faltaEnRevision({ ...bien, ultima: HOY }, HOY)).toBeUndefined()
  })
  it('sin próxima fecha no avisaría nunca: la pide', () => {
    expect(faltaEnRevision({ ...bien, meses: '' }, HOY)?.campo).toBe('proxima')
    expect(faltaEnRevision({ ...bien, meses: '', proxima: '2027-01-10' }, HOY)).toBeUndefined()
  })
  it('una revisión vencida sí se guarda: la próxima puede haber pasado', () => {
    expect(faltaEnRevision({ ...bien, ultima: '', proxima: '2026-11-01' }, HOY)).toBeUndefined()
  })
  it('la próxima, después de la última vez', () => {
    expect(faltaEnRevision({ ...bien, proxima: '2026-03-15' }, HOY)?.campo).toBe('proxima')
  })
  it('para darla por confirmada pide la fuente', () => {
    expect(faltaEnRevision({ ...bien, verificado: true, fuente: '  ' }, HOY)).toEqual({
      campo: 'verificado', mensaje: 'Para darla por confirmada, escribe antes de qué norma o documento sale.',
    })
    expect(faltaEnRevision({ ...bien, verificado: true, fuente: 'Norma ficticia, anexo 1' }, HOY)).toBeUndefined()
  })
})

describe('lo que se guarda', () => {
  it('lo vacío va como null, la fuente vacía como «pendiente» y la próxima, calculada', () => {
    const b = { ...borradorDe(), descripcion: ' Revisión anual ', meses: '12', ultima: '2026-03-15' }
    expect(filaDe(b)).toEqual({
      descripcion: 'Revisión anual', periodicidad_meses: 12, responsable_id: null, fuente: 'pendiente', verificado: false,
      ultima: '2026-03-15', proxima: '2027-03-15',
    })
  })
  it('al editar, el borrador parte de lo que hay, y una fuente sin decir sale vacía', () => {
    const r = revision({ responsable: 'c1', ultima: '2026-09-15' })
    expect(borradorDe(r)).toEqual({
      descripcion: 'Revisión de extintores', meses: '3', responsable: 'c1', fuente: '', verificado: false, ultima: '2026-09-15', proxima: '2026-12-15',
    })
    expect(filaDe(borradorDe(r))).toMatchObject({ periodicidad_meses: 3, responsable_id: 'c1', fuente: 'pendiente', proxima: '2026-12-15' })
  })
})

describe('antes de borrar', () => {
  it('dice que dejará de avisar', () => {
    expect(preguntaBorrar(revision())).toBe('¿Borrar «Revisión de extintores»? Dejará de avisar en Inicio.')
  })
  it('y que sus partes se quedan, pero sin el enlace a ella', () => {
    expect(preguntaBorrar(revision({ partes: 1 }))).toBe(
      '¿Borrar «Revisión de extintores»? Dejará de avisar en Inicio. Su parte se conserva, pero dejará de estar enlazado a esta revisión.')
    expect(preguntaBorrar(revision({ partes: 3 }))).toBe(
      '¿Borrar «Revisión de extintores»? Dejará de avisar en Inicio. Sus 3 partes se conservan, pero dejarán de estar enlazados a esta revisión.')
  })
})
