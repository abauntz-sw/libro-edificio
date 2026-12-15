import { expect, test } from 'vitest'
import type { Fila } from '../src/csv.ts'
import { buscarTipo, contarTiposNuevos, noValeComoTipo, parecidos, resumenTipos, type TipoDocumento } from '../src/tipos.ts'

// Los de serie (datos_comunes.sql) y, detrás, dos propios del edificio ficticio.
const tipos: TipoDocumento[] = [
  { id: 'acta-inspeccion', nombre: 'Acta de inspección' },
  { id: 'boletin', nombre: 'Boletín' },
  { id: 'certificado', nombre: 'Certificado' },
  { id: 'certificado-final-obra', nombre: 'Final de obra' },
  { id: 'contrato-mantenimiento', nombre: 'Contrato de mantenimiento' },
  { id: 'factura', nombre: 'Factura' },
  { id: 'informe', nombre: 'Informe' },
  { id: 'licencia', nombre: 'Licencia' },
  { id: 'manual', nombre: 'Manual' },
  { id: 'otro', nombre: 'Otro' },
  { id: 'plano', nombre: 'Plano' },
  { id: 'poliza-seguro', nombre: 'Póliza de seguro' },
  { id: 'proyecto', nombre: 'Proyecto' },
  { id: '5b0c7a52-3f0e-4c55-9a43-0d6f3c1b2a10', nombre: 'Libro de visitas' },
  { id: 'memoria-tecnica', nombre: 'Memoria de la obra' },
]
const idDe = (texto: string) => buscarTipo(texto, tipos)?.id

test('un tipo se encuentra por su identificador', () => {
  expect(idDe('contrato-mantenimiento')).toBe('contrato-mantenimiento')
  expect(idDe(' Contrato-Mantenimiento ')).toBe('contrato-mantenimiento')
  expect(idDe('5b0c7a52-3f0e-4c55-9a43-0d6f3c1b2a10')).toBe('5b0c7a52-3f0e-4c55-9a43-0d6f3c1b2a10')
})

test('o por su nombre, sin distinguir mayúsculas, tildes, espacios ni signos, como tipo_documento_para', () => {
  expect(idDe('Contrato de mantenimiento')).toBe('contrato-mantenimiento')
  expect(idDe(' POLIZA  de seguro ')).toBe('poliza-seguro')
  expect(idDe('libro de visitas')).toBe('5b0c7a52-3f0e-4c55-9a43-0d6f3c1b2a10')
})

test('si hay dos con el mismo nombre, vale el primero: el de serie', () => {
  expect(buscarTipo('CERTIFICADO', [...tipos, { id: 'x', nombre: 'Certificado' }])?.id).toBe('certificado')
})

test('un nombre que no está no es de ninguno, aunque se parezca a un identificador', () => {
  expect(idDe('Contrato')).toBeUndefined()
  // Ese tipo cambió de nombre. La base de datos tampoco lo encontraría: crearía memoria-tecnica-2.
  expect(idDe('Memoria técnica')).toBeUndefined()
})

test('una columna vacía no es de ningún tipo, aunque haya uno sin letras en el nombre', () => {
  expect(buscarTipo('', [{ id: 'x', nombre: '¿?' }])).toBeUndefined()
})

test('dice por qué un texto no vale como nombre de un tipo nuevo', () => {
  expect(noValeComoTipo('Memoria técnica')).toBe('')
  expect(noValeComoTipo('a'.repeat(100))).toBe('')
  expect(noValeComoTipo('  ')).toBe('falta el tipo')
  expect(noValeComoTipo('¿?')).toBe('el tipo «¿?» no vale: no tiene letras ni números')
  expect(noValeComoTipo('a'.repeat(101))).toBe('el nombre del tipo es demasiado largo: 100 caracteres como mucho')
})

test('propone el tipo que se parece: erratas, plurales y palabras de menos o de más', () => {
  expect(parecidos('Certificao', tipos)).toEqual(['Certificado'])
  expect(parecidos('cetrificado', tipos)).toEqual(['Certificado'])
  expect(parecidos('Actas de inspección', tipos)).toEqual(['Acta de inspección'])
  expect(parecidos('Boletines', tipos)).toEqual(['Boletín'])
  expect(parecidos('contrato mantenimiento', tipos)).toEqual(['Contrato de mantenimiento'])
  expect(parecidos('Póliza', tipos)).toEqual(['Póliza de seguro'])
  expect(parecidos('Boletín eléctrico', tipos)).toEqual(['Boletín'])
  // Por el identificador, aunque el nombre sea otro.
  expect(parecidos('Certificado de final de obra', tipos)).toEqual(['Final de obra'])
})

test('no propone nada si el parecido es solo de una palabra corta o de una entre varias', () => {
  for (const nombre of ['Plan de emergencia', 'Revisión anual', 'Acta de la junta', 'Contrato de alquiler', 'Fotografía', 'De la']) {
    expect(parecidos(nombre, tipos), nombre).toEqual([])
  }
})

test('enseña los tipos nuevos, con sus documentos, sus filas y el que se les parece', () => {
  expect(contarTiposNuevos([
    { nombre: 'Memoria técnica', filas: [3, 4, 5, 8, 9, 11, 12], parecidos: [] },
    { nombre: 'Boletin electrico', filas: [14], parecidos: ['Boletín'] },
    { nombre: 'Obra', filas: [20, 21], parecidos: ['Final de obra', 'Memoria de la obra'] },
  ])).toEqual([
    'Boletin electrico: 1 documento (fila 14). ¿Querías decir «Boletín»?',
    'Memoria técnica: 7 documentos (filas 3, 4, 5, 8, 9 y 2 más)',
    'Obra: 2 documentos (filas 20, 21). ¿Querías decir «Final de obra» o «Memoria de la obra»?',
  ])
})

test('el resumen cuenta los documentos de cada tipo, de más a menos, y al final los que no tienen', () => {
  const filas = (tipo: string, cuantas: number): Fila[] => Array.from({ length: cuantas }, () => ({ tipo }))
  expect(resumenTipos([...filas('', 4), ...filas('informe', 2), ...filas('certificado', 2), ...filas(' Certificado ', 1), ...filas('acta', 2)]))
    .toBe('certificado 3 · acta 2 · informe 2 · sin tipo 4')
  expect(resumenTipos(filas('informe', 1))).toBe('informe 1')
  expect(resumenTipos(filas('', 2))).toBe('sin tipo 2')
  expect(resumenTipos([])).toBe('')
})
