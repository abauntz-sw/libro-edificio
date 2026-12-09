import { describe, expect, it } from 'vitest'
import { borradorDe, cuenta, enlaceQR, faltaEnAno, filaDe, type Instalacion, porTipo } from '../src/instalaciones.ts'

const instalacion = (id: string, nombre: string, tipo: string): Instalacion => ({
  id, nombre, tipo, estado: 'activa', ubicacion: null, marca: null, modelo: null, numeroSerie: null, ano: null,
  empresa: null, notas: null, documentos: 0, partes: 0, revisiones: 0,
})

describe('porTipo', () => {
  const tipos = [{ id: 'electricidad', nombre: 'Electricidad' }, { id: 'agua', nombre: 'Agua de consumo' }, { id: 'gas', nombre: 'Gas' }]
  it('agrupa por tipo, por orden alfabético, y deja fuera los tipos sin instalaciones', () => {
    const grupos = porTipo([
      instalacion('1', 'Cuadro general', 'electricidad'), instalacion('2', 'Depósito', 'agua'), instalacion('3', 'Alumbrado', 'electricidad'),
    ], tipos)
    expect(grupos.map(g => [g.nombre, g.instalaciones.map(i => i.nombre)])).toEqual([
      ['Agua de consumo', ['Depósito']], ['Electricidad', ['Alumbrado', 'Cuadro general']],
    ])
  })
  it('un tipo que no está en la lista sale con su identificador', () => {
    expect(porTipo([instalacion('1', 'Algo', 'raro')], tipos)[0].nombre).toBe('raro')
  })
})

describe('el año de instalación', () => {
  it('puede ir vacío', () => expect(faltaEnAno('  ', 2026)).toBeUndefined())
  it('cuatro cifras, entre 1800 y este año', () => {
    expect(['2019', '1800', '2026'].map(a => faltaEnAno(a, 2026))).toEqual([undefined, undefined, undefined])
    expect(['2027', '1799', '19', '20x9'].every(a => faltaEnAno(a, 2026))).toBe(true)
  })
})

describe('lo que se guarda', () => {
  it('lo vacío va como null, sin espacios de sobra, y el año como número', () => {
    const b = { ...borradorDe(), nombre: ' Grupo electrógeno ', tipo: 'electricidad', marca: '  ', ano: '2019' }
    expect(filaDe(b, 'c1')).toEqual({
      nombre: 'Grupo electrógeno', tipo_id: 'electricidad', estado: 'activa', ubicacion: null, marca: null, modelo: null,
      numero_serie: null, ano_instalacion: 2019, empresa_id: 'c1', notas: null,
    })
  })
  it('al editar, el borrador parte de lo que hay', () => {
    const b = borradorDe({ ...instalacion('1', 'Caldera', 'gas'), ano: 2021, empresa: 'c1' })
    expect([b.nombre, b.ano, b.empresa]).toEqual(['Caldera', '2021', 'c1'])
  })
})

it('el enlace del QR abre el parte con la instalación', () => {
  expect(enlaceQR('abc', 'https://libro.example.com')).toBe('https://libro.example.com/?instalacion=abc')
})

it('cuenta en palabras', () => {
  expect([cuenta(0, 'parte', 'partes'), cuenta(1, 'parte', 'partes'), cuenta(3, 'parte', 'partes')]).toEqual(['sin partes', '1 parte', '3 partes'])
})
