// Las cifras de arriba de Inicio (#125): unas pocas, según el perfil, que se pueden tocar.
// Cada una lleva a la lista que cuenta, y cuenta con la misma ventana de días que esa lista:
// los documentos por caducar, a 90 días, como el filtro del Archivo; las revisiones, a 30, como Avisos.
//
// Todo sale de lo que ya lee Inicio (resumen.ts), más lo de este móvil: los partes sin enviar y los rechazados.
// Lo que depende del día se calcula aquí, al pintar, como los avisos.

import type { Perfil } from './acceso.ts'
import { DIAS_AVISO, diasEntre } from './archivo.ts'
import { avisosDeHoy, DIAS_AVISO_INICIO, type Resumen } from './resumen.ts'

/**
 * Adónde lleva una cifra. `caducados`: el Archivo con «Caducados o por caducar». `avisos` y `proximas`: esas listas,
 * más abajo en Inicio. `en-este-movil`: el aviso de los partes de este móvil, arriba. `huecos`: Faltan. `partes`: Partes.
 */
export type Destino = 'caducados' | 'avisos' | 'proximas' | 'en-este-movil' | 'huecos' | 'partes'

export interface Cifra {
  clave: string
  /** Lo que se ve en grande: «2», «82 %», «11 de 12». */
  valor: string
  /** Qué cuenta: «Documentos caducados». */
  nombre: string
  /** Una palabra que dice cómo está, para que no dependa solo del color: «Urgente», «Pronto», «Al día». */
  marca: { clase: 'crit' | 'aviso' | 'ok' | ''; texto: string }
  /** Sin destino, la cifra no se toca: no hay nada que ver. */
  destino?: Destino
}

/** Lo que solo sabe este móvil: los partes que esperan la red y los que la base de datos ha rechazado. */
export interface EnEsteMovil {
  pendientes: number
  rechazados: number
}

/** «1 documento caducado», «2 documentos caducados»: el singular o el plural, según el número. */
const segun = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios)

/** Un porcentaje hacia abajo: con algo pendiente, nunca sale «100 %». */
const porciento = (parte: number, total: number) => `${Math.floor((100 * parte) / total)} %`

/** Las cifras de Inicio de cada perfil. Las que necesitan algo que no se ha leído (lo guardado por una versión anterior) no salen. */
export function cifrasDe(datos: Resumen, perfil: Perfil, dia: string, movil: EnEsteMovil): Cifra[] {
  const documentos = datos.avisos.filter(a => a.clase === 'documento')
  const caducados = documentos.filter(a => a.fecha < dia).length
  const porCaducar = documentos.filter(a => a.fecha >= dia && diasEntre(dia, a.fecha) < DIAS_AVISO).length
  const revisionesVencidas = datos.avisos.filter(a => a.clase === 'revision' && a.fecha < dia).length
  const enDias = (dias: number) => datos.proximas.filter(p => p.fecha >= dia && diasEntre(dia, p.fecha) < dias)

  const completa = (): Cifra | null => {
    if (!datos.esperados) return null
    const faltan = datos.faltan.documentos
    return {
      clave: 'completa', valor: porciento(Math.max(datos.esperados - faltan, 0), datos.esperados), nombre: 'Documentación completa',
      marca: faltan > 0 ? { clase: 'aviso', texto: `${segun(faltan, 'Falta', 'Faltan')} ${faltan}` } : { clase: 'ok', texto: 'Completa' },
      destino: 'huecos',
    }
  }

  const cifras: (Cifra | null)[] = []
  if (perfil === 'admin') {
    cifras.push(
      {
        clave: 'caducados', valor: String(caducados), nombre: segun(caducados, 'Documento caducado', 'Documentos caducados'),
        marca: caducados > 0 ? { clase: 'crit', texto: 'Urgente' } : { clase: 'ok', texto: 'Ninguno' }, destino: 'caducados',
      },
      {
        clave: 'por-caducar', valor: String(porCaducar), nombre: `${segun(porCaducar, 'Caduca', 'Caducan')} en ${DIAS_AVISO} días`,
        marca: porCaducar > 0 ? { clase: 'aviso', texto: 'Pronto' } : { clase: 'ok', texto: 'Ninguno' }, destino: 'caducados',
      },
      {
        clave: 'revisiones-vencidas', valor: String(revisionesVencidas), nombre: segun(revisionesVencidas, 'Revisión vencida', 'Revisiones vencidas'),
        marca: revisionesVencidas > 0 ? { clase: 'crit', texto: 'Urgente' } : { clase: 'ok', texto: 'Ninguna' }, destino: 'avisos',
      },
      {
        clave: 'rechazados', valor: String(movil.rechazados),
        nombre: segun(movil.rechazados, 'Parte rechazado en este móvil', 'Partes rechazados en este móvil'),
        marca: movil.rechazados > 0 ? { clase: 'crit', texto: 'Revisar' } : { clase: 'ok', texto: 'Ninguno' },
        destino: movil.rechazados > 0 ? 'en-este-movil' : undefined,
      },
      completa(),
    )
  }

  if (perfil === 'guarda') {
    const semana = enDias(7).length
    const avisos = avisosDeHoy(datos.avisos, dia)
    const urgentes = avisos.filter(a => a.fecha < dia).length
    cifras.push(
      {
        clave: 'semana', valor: String(semana), nombre: segun(semana, 'Revisión esta semana', 'Revisiones esta semana'),
        marca: semana > 0 ? { clase: 'aviso', texto: 'En 7 días' } : { clase: 'ok', texto: 'Ninguna' }, destino: 'proximas',
      },
      {
        clave: 'sin-enviar', valor: String(movil.pendientes),
        nombre: segun(movil.pendientes, 'Parte sin enviar en este móvil', 'Partes sin enviar en este móvil'),
        marca: movil.pendientes > 0
          ? { clase: 'aviso', texto: segun(movil.pendientes, 'Se enviará con red', 'Se enviarán con red') }
          : { clase: 'ok', texto: 'Todo enviado' },
        destino: movil.pendientes > 0 ? 'en-este-movil' : undefined,
      },
      {
        clave: 'avisos', valor: String(avisos.length), nombre: segun(avisos.length, 'Aviso', 'Avisos'),
        marca: urgentes > 0 ? { clase: 'crit', texto: 'Urgente' } : avisos.length > 0 ? { clase: 'aviso', texto: 'Pronto' } : { clase: 'ok', texto: 'Ninguno' },
        destino: 'avisos',
      },
    )
  }

  if (perfil === 'empresa') {
    const proximas = enDias(DIAS_AVISO_INICIO)
    cifras.push({
      clave: 'revisiones', valor: String(proximas.length), nombre: `${segun(proximas.length, 'Revisión', 'Revisiones')} en ${DIAS_AVISO_INICIO} días`,
      marca: proximas.length > 0 ? { clase: 'aviso', texto: 'Pronto' } : { clase: 'ok', texto: 'Ninguna' },
      destino: 'proximas',
    })
    // Los documentos que subió su cuenta y piden atención: caducados o que caducan en 90 días, como en el Archivo.
    if (datos.misDocumentos) {
      const suyos = datos.misDocumentos.filter(caduca => diasEntre(dia, caduca) < DIAS_AVISO)
      const yaCaducados = suyos.filter(caduca => caduca < dia).length
      cifras.push({
        clave: 'mis-documentos', valor: String(suyos.length), nombre: segun(suyos.length, 'Documento tuyo que caduca', 'Documentos tuyos que caducan'),
        marca: yaCaducados > 0 ? { clase: 'crit', texto: 'Urgente' } : suyos.length > 0 ? { clase: 'aviso', texto: 'Pronto' } : { clase: 'ok', texto: 'Ninguno' },
        destino: 'caducados',
      })
    }
    if (datos.misPartes) {
      const ano = dia.slice(0, 4)
      const partes = datos.misPartes.filter(fecha => fecha.startsWith(ano)).length
      cifras.push({
        clave: 'mis-partes', valor: String(partes), nombre: segun(partes, 'Parte enviado este año', 'Partes enviados este año'),
        marca: { clase: '', texto: partes > 0 ? 'En el Libro' : 'Ninguno' }, destino: 'partes',
      })
    }
  }

  if (perfil === 'consulta') {
    if (datos.documentos) {
      cifras.push({
        clave: 'en-vigor', valor: porciento(Math.max(datos.documentos - caducados, 0), datos.documentos), nombre: 'Documentos en vigor',
        marca: caducados > 0 ? { clase: 'crit', texto: `${caducados} ${segun(caducados, 'caducado', 'caducados')}` } : { clase: 'ok', texto: 'Al día' },
        destino: 'caducados',
      })
    }
    if (datos.revisiones && datos.revisionesSinFecha !== undefined) {
      // Sin fecha no se sabe si toca hacerla: no está vencida, pero tampoco al día.
      const sinFecha = datos.revisionesSinFecha
      cifras.push({
        clave: 'al-dia', valor: `${Math.max(datos.revisiones - revisionesVencidas - sinFecha, 0)} de ${datos.revisiones}`, nombre: 'Revisiones al día',
        marca: revisionesVencidas > 0 ? { clase: 'crit', texto: `${revisionesVencidas} ${segun(revisionesVencidas, 'vencida', 'vencidas')}` }
          : sinFecha > 0 ? { clase: 'aviso', texto: `${sinFecha} sin fecha` }
          : { clase: 'ok', texto: 'Al día' },
        destino: 'avisos',
      })
    }
    cifras.push(completa())
  }

  return cifras.filter((c): c is Cifra => c !== null)
}
