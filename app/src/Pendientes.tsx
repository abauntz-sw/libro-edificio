import { useState } from 'react'
import type { Cola, Pendiente, Recuento } from './cola.ts'

const fecha = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })

/** Lo que lleva el parte, además de la frase: «, con el certificado «x» y 2 fotos». */
function lleva(p: Pendiente): string {
  const cosas: string[] = []
  if (p.certificado) cosas.push(`el certificado «${p.certificado.nombre}»`)
  const n = p.fotos?.length ?? 0
  if (n > 0) cosas.push(n === 1 ? '1 foto' : `${n} fotos`)
  return cosas.length > 0 ? `, con ${cosas.join(' y ')}` : ''
}

/**
 * Cuántos partes quedan en este móvil sin llegar, y los que la base de datos ha rechazado, con su motivo.
 * Un parte rechazado que no ha llegado se puede corregir: se abre en el formulario con todo lo que llevaba.
 * No enseña nada si no queda ninguno.
 */
export function Pendientes({ cola, authId, recuento, corregir, enFormulario }: {
  cola: Cola
  authId: string
  recuento: Recuento
  /** Abre un parte rechazado en el formulario. */
  corregir?: (p: Pendiente) => void
  /** El parte abierto en el formulario, si se está en él. No se enseña: se está viendo debajo. */
  enFormulario?: string
}) {
  const [enviando, setEnviando] = useState(false)
  const { pendientes } = recuento
  const rechazados = recuento.rechazados.filter(p => p.id !== enFormulario)
  if (pendientes === 0 && rechazados.length === 0) return null

  async function enviarAhora() {
    setEnviando(true)
    await cola.reintentar(authId)
    setEnviando(false)
  }

  return (
    // id y tabIndex: las cifras de Inicio de lo que hay en este móvil llevan aquí (#125).
    <section id="en-este-movil" tabIndex={-1} className="aviso-cola pila" aria-live="polite">
      {pendientes > 0 && (
        <div className="fila" style={{ justifyContent: 'space-between' }}>
          <span>
            <b>{pendientes === 1 ? '1 parte sin enviar' : `${pendientes} partes sin enviar`}.</b>{' '}
            <span className="suave">Está guardado en este móvil. Se enviará solo cuando haya conexión.</span>
          </span>
          <button className="btn" onClick={enviarAhora} disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar ahora'}</button>
        </div>
      )}
      {rechazados.map(p => (
        <div key={p.id} className="pila" style={{ gap: 4 }}>
          <b className="error">
            {p.parteLlegado ? `Parte del ${fecha(p.fila.fecha)}: faltan fotos` : `Parte del ${fecha(p.fila.fecha)} no aceptado`}
          </b>
          <span className="peq">«{p.fila.descripcion}»{lleva(p)}</span>
          <span className="peq">{p.rechazo}</span>
          <div className="fila">
            {/* Si el parte ya llegó y solo faltan fotos, no se corrige: los partes no se cambian. */}
            {corregir && !p.parteLlegado && <button className="btn prim" onClick={() => corregir(p)}>Corregir</button>}
            <button className="btn" onClick={() => {
              const pregunta = p.parteLlegado
                ? '¿Borrar del móvil las fotos que no han llegado? El parte ya está guardado. Las fotos no se podrán recuperar.'
                : '¿Borrar este parte del móvil? No se podrá recuperar.'
              if (confirm(pregunta)) cola.descartar(p.id)
            }}>Descartar</button>
          </div>
        </div>
      ))}
    </section>
  )
}
