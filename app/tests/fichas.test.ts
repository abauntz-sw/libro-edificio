import { describe, expect, it } from 'vitest'
import { enSuSitio } from '../src/fichas.ts'

describe('enSuSitio', () => {
  const ids = ['a', 'b', 'c']

  it('el aviso de una fila borrada va debajo de la anterior', () => {
    expect(enSuSitio(ids, 'b')).toEqual({ fila: 'a' })
    expect(enSuSitio(ids, 'c')).toEqual({ fila: 'b' })
  })

  it('si era la primera, va encima de la siguiente', () => {
    expect(enSuSitio(ids, 'a')).toEqual({ fila: 'b', antes: true })
  })

  it('si era la única, o ya no está en la lista, va arriba de la lista', () => {
    expect(enSuSitio(['a'], 'a')).toEqual({})
    expect(enSuSitio(ids, 'z')).toEqual({})
    expect(enSuSitio([], 'a')).toEqual({})
  })
})
