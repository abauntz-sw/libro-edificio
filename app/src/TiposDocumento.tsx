import type { SupabaseClient } from '@supabase/supabase-js'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Anadir } from './Acciones.tsx'
import { mensajeError, SIN_RED } from './archivo.ts'
import { borrar, type Datos, enUso, faltaEnNombre, guardar, leerTipos, resumen, type TipoDocumento } from './tipos-documento.ts'

type Carga = { paso: 'cargando' } | { paso: 'listo'; datos: Datos } | { paso: 'error'; mensaje: string }

/** Configuración › Tipos de documento: los que se eligen al subir un archivo. Solo la ve la administración. */
export function TiposDocumento({ supabase }: { supabase: SupabaseClient }) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  // El formulario sustituye a la lista: en el móvil, así no se abre fuera de la pantalla.
  const [abierto, setAbierto] = useState<TipoDocumento | 'nuevo' | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let vigente = true
    leerTipos(supabase).then(
      datos => vigente && setCarga({ paso: 'listo', datos }),
      (e: Error) => vigente && setCarga({ paso: 'error', mensaje: mensajeError(e) }),
    )
    return () => { vigente = false }
  }, [supabase, intento])

  function abrir(cual: TipoDocumento | 'nuevo' | null) {
    setAviso('')
    setError('')
    setAbierto(cual)
  }

  /** Hace un cambio. Si sale bien, vuelve a la lista al día. Si falla, deja el formulario como estaba. */
  async function hacer(cambio: () => Promise<void>, hecho: string) {
    setOcupado(true)
    setError('')
    try {
      await cambio()
      abrir(null)
      setAviso(hecho)
      setIntento(n => n + 1)
    } catch (e) {
      setError(mensajeError(e as Error, SIN_RED))
    } finally {
      setOcupado(false)
    }
  }

  const datos = carga.paso === 'listo' ? carga.datos : null

  return (
    <>
      {abierto !== null && (
        <div><button className="btn" onClick={() => abrir(null)} disabled={ocupado}>← Tipos de documento</button></div>
      )}

      {aviso && <p className="hecho" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {carga.paso === 'cargando' && <p className="suave">Cargando los tipos de documento…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn prim" onClick={() => { setCarga({ paso: 'cargando' }); setIntento(n => n + 1) }}>Reintentar</button></div>
        </>
      )}

      {datos && abierto === null && (
        <>
          <p className="suave">
            Las clases de documento que se eligen al subir un archivo. Las de serie sirven para cualquier edificio y se pueden añadir otras.
          </p>
          <Anadir nombre="Añadir tipo" onClick={() => abrir('nuevo')} />
          <ul className="lista" aria-label="Tipos de documento">
            {datos.tipos.map(t => (
              <li key={t.id} className="item est">
                <div>
                  <b>{t.nombre}</b>
                  <span className="suave peq">{resumen(t)}</span>
                </div>
                {t.deSerie
                  ? <span className="chip">De serie</span>
                  : <button className="btn" onClick={() => abrir(t)} aria-label={`Editar ${t.nombre}`}>Editar</button>}
              </li>
            ))}
          </ul>
        </>
      )}

      {datos && abierto !== null && (
        <Formulario
          tipo={abierto === 'nuevo' ? null : abierto} tipos={datos.tipos} ocupado={ocupado}
          alGuardar={nombre => abierto === 'nuevo'
            ? hacer(() => guardar(supabase, datos.edificio, nombre), `Añadido: ${nombre.trim()}.`)
            : hacer(() => guardar(supabase, datos.edificio, nombre, abierto.id), `Guardado: ${nombre.trim()}.`)}
        />
      )}

      {datos && abierto !== null && abierto !== 'nuevo' && (
        enUso(abierto)
          ? <p className="suave peq">{enUso(abierto)} Mientras tenga documentos, no se puede borrar.</p>
          : (
            <div>
              <button className="btn peligro" disabled={ocupado}
                onClick={() => confirm(`¿Borrar el tipo «${abierto.nombre}»?`) && hacer(() => borrar(supabase, abierto.id), `Borrado: ${abierto.nombre}.`)}>
                Borrar
              </button>
            </div>
          )
      )}
    </>
  )
}

/** El nombre de un tipo propio. Sin `tipo`, es uno nuevo. */
function Formulario({ tipo, tipos, ocupado, alGuardar }: {
  tipo: TipoDocumento | null
  tipos: TipoDocumento[]
  ocupado: boolean
  alGuardar: (nombre: string) => void
}) {
  const [nombre, setNombre] = useState(tipo?.nombre ?? '')
  // El botón que abrió el formulario ya no está: el foco pasa al título, para quien usa teclado o lector.
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => titulo.current?.focus(), [])
  const campo = useRef<HTMLInputElement>(null)

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    // Lo que no vale se dice junto al campo, como el año en Instalaciones.
    const falta = faltaEnNombre(nombre, tipos, tipo?.id)
    campo.current?.setCustomValidity(falta)
    if (falta) return void campo.current?.reportValidity()
    alGuardar(nombre)
  }

  return (
    <form className="ficha" onSubmit={enviar} aria-labelledby="titulo-tipo">
      <h2 id="titulo-tipo" ref={titulo} tabIndex={-1}>{tipo ? tipo.nombre : 'Añadir tipo'}</h2>
      <label className="campo">
        Nombre del tipo
        <input ref={campo} name="nombre" required maxLength={100} value={nombre}
          onChange={e => { e.target.setCustomValidity(''); setNombre(e.target.value) }} />
      </label>
      <div>
        <button className="btn prim" disabled={ocupado}>
          {ocupado ? 'Guardando…' : tipo ? 'Guardar cambios' : 'Añadir'}
        </button>
      </div>
    </form>
  )
}
