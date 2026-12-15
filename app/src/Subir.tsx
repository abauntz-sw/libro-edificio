import type { SupabaseClient } from '@supabase/supabase-js'
import { type ChangeEvent, type DragEvent, useEffect, useId, useState } from 'react'
import { limpiar } from '../../supabase/functions/_compartido/nombres.ts'
import { Accion, AccionArchivo, Acciones, useConBarra } from './Acciones.tsx'
import {
  buscarDuplicados, contarPorTipo, faltaEnFicha, type Fila, filaQueNombra, leerOpciones, marcarDuplicados, ordenarTipos, prepararFila,
  SIN_RED_AL_GUARDAR, subir, type TipoNuevo, tipoConNombre,
} from './subida.ts'
import { crearTipo } from './tipos-documento.ts'

type Opciones = Awaited<ReturnType<typeof leerOpciones>>

/** La opción «Nuevo tipo…» de la lista de tipos. No puede ser un identificador. */
const NUEVO = ':nuevo'

/**
 * Subir documentos: se eligen o se arrastran PDF, se rellena la ficha de cada uno y se guardan.
 * Cada archivo se sube por separado. Si uno falla, los demás siguen, y se puede repetir sin duplicar.
 *
 * La administración puede escribir un tipo de documento que no está en la lista (#137). Se crea al guardar su primer
 * documento. Las filas no cambian de sitio al elegir el tipo: lo que agrupa por tipo es el resumen de arriba.
 *
 * En el móvil, «Elegir PDF» y «Guardar» van en la barra de abajo (#131).
 */
export function Subir({ supabase, esEmpresa, verPorTipo, proteger }: {
  supabase: SupabaseClient
  esEmpresa: boolean
  /** Ir al Archivo, organizado por tipo. */
  verPorTipo: () => void
  /** Avisa de si salir con «atrás» dejaría algo a medias. `null`: se puede salir sin preguntar. */
  proteger?: (pregunta: string | null) => void
}) {
  const [opciones, setOpciones] = useState<Opciones | null>(null)
  const [errorOpciones, setErrorOpciones] = useState('')
  const [filas, setFilas] = useState<Fila[]>([])
  // Los tipos nuevos que se han escrito. Los que ya no lleva ninguna fila se quedan aquí, pero no salen ni se crean.
  const [nuevos, setNuevos] = useState<TipoNuevo[]>([])
  // Lo que ya está en el Libro, por huella. Se guarda para volver a marcar al quitar un archivo.
  const [enElLibro, setEnElLibro] = useState(new Map<string, string>())
  const [aviso, setAviso] = useState('')
  const [guardando, setGuardando] = useState(false)
  useEffect(() => {
    proteger?.(guardando ? 'Se están guardando los documentos. Si sales ahora, puede quedar a medias. ¿Salir igualmente?' : null)
    return () => proteger?.(null)
  }, [guardando, proteger])
  const [encima, setEncima] = useState(false)
  const conBarra = useConBarra()

  useEffect(() => {
    let vigente = true
    leerOpciones(supabase).then(o => vigente && setOpciones(o), (e: Error) => vigente && setErrorOpciones(e.message))
    return () => { vigente = false }
  }, [supabase])

  /** Añade los archivos elegidos: comprueba cada uno, calcula su huella y busca duplicados. */
  async function anadir(archivos: File[]) {
    setAviso('')
    const nuevas = await Promise.all(archivos.map(a => prepararFila(a, crypto.randomUUID())))
    let encontrados = enElLibro
    try {
      const halladas = await buscarDuplicados(supabase, nuevas.flatMap(f => f.huella ? [f.huella] : []))
      encontrados = new Map([...enElLibro, ...halladas])
      setEnElLibro(encontrados)
    } catch (error) {
      setAviso((error as Error).message)
    }
    setFilas(previas => marcarDuplicados([...previas, ...nuevas], encontrados))
  }

  function cambiar(id: string, cambios: Partial<Fila>) {
    setFilas(previas => previas.map(f => f.id === id ? { ...f, ...cambios } : f))
  }

  /** Elige el tipo de una fila. Con «Nuevo tipo…», empieza uno sin nombre, que se escribe en esa fila. */
  function elegirTipo(id: string, valor: string) {
    if (valor !== NUEVO) return cambiar(id, { tipo: valor })
    const clave = `nuevo:${crypto.randomUUID()}`
    setNuevos(previos => [...previos, { clave, nombre: '', fila: id }])
    cambiar(id, { tipo: clave })
  }

  function quitar(id: string) {
    setFilas(previas => marcarDuplicados(previas.filter(f => f.id !== id), enElLibro))
  }

  const pendientes = filas.filter(f => !f.rechazo && f.estado !== 'hecha')

  /** Crea un tipo nuevo y lo pone en todas las filas que lo llevaban. Desde ahora es uno más de la lista. */
  async function crear(nuevo: TipoNuevo): Promise<string> {
    const id = await crearTipo(supabase, nuevo.nombre)
    setOpciones(o => !o || o.tipos.some(t => t.id === id) ? o : {
      ...o, tipos: [...o.tipos, { id, nombre: nuevo.nombre.trim() }].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    })
    setFilas(previas => previas.map(f => f.tipo === nuevo.clave ? { ...f, tipo: id } : f))
    return id
  }

  /**
   * Sube una a una las que faltan. Antes mira que todas tengan la ficha completa.
   * Un tipo nuevo se crea justo antes de subir su primer documento. Si no se puede, esa fila dice por qué y las demás siguen.
   */
  async function guardar() {
    const incompleta = pendientes.find(f => faltaEnFicha(f, esEmpresa, nuevos).length > 0)
    if (incompleta) {
      setAviso(`A «${incompleta.archivo.name}» le falta ${faltaEnFicha(incompleta, esEmpresa, nuevos).join(', ')}.`)
      return
    }
    setAviso('')
    setGuardando(true)
    // Los que se van creando en esta vuelta, por su clave: las filas de `pendientes` aún la llevan.
    const creados = new Map<string, string>()
    for (const fila of pendientes) {
      cambiar(fila.id, { estado: 'subiendo', mensaje: undefined })
      const nuevo = nuevos.find(n => n.clave === fila.tipo)
      let error: string | undefined
      try {
        if (nuevo && !creados.has(nuevo.clave)) creados.set(nuevo.clave, await crear(nuevo))
        error = await subir(supabase, { ...fila, tipo: creados.get(fila.tipo) ?? fila.tipo })
      } catch (e) {
        error = navigator.onLine ? (e as Error).message : SIN_RED_AL_GUARDAR
      }
      cambiar(fila.id, error ? { estado: 'error', mensaje: error } : { estado: 'hecha' })
    }
    setGuardando(false)
  }

  function soltar(evento: DragEvent) {
    evento.preventDefault()
    setEncima(false)
    if (!guardando) anadir([...evento.dataTransfer.files])
  }

  const hechas = filas.filter(f => f.estado === 'hecha')
  const conError = filas.filter(f => f.estado === 'error').length

  /** Los PDF elegidos en el móvil. Si ya está todo guardado, empiezan otra tanda, como «Subir más». */
  function elegirEnElMovil(e: ChangeEvent<HTMLInputElement>) {
    const archivos = [...(e.target.files ?? [])]
    e.target.value = ''
    if (archivos.length === 0) return
    if (pendientes.length === 0) setFilas([])
    anadir(archivos)
  }

  return (
    <>
      <h1>Subir documentos</h1>
      <p className="suave">Elige o arrastra los PDF. Rellena la ficha de cada uno; el resto lo hace la aplicación.</p>

      {errorOpciones && <p className="error" role="alert">{errorOpciones}</p>}

      {conBarra
        ? (
          <div className="zona">
            <b>Elige los PDF con «Elegir PDF», abajo</b>
            <span className="suave peq">Como mucho 25 MB cada uno.</span>
          </div>
        )
        : (
          <div
            className={`zona${encima ? ' encima' : ''}`}
            onDragOver={e => { e.preventDefault(); setEncima(true) }}
            onDragLeave={() => setEncima(false)}
            onDrop={soltar}
          >
            <b>Arrastra aquí los PDF</b>
            <span className="suave peq">o elígelos desde tu equipo. Como mucho 25 MB cada uno.</span>
            <label className={`btn prim${guardando || !opciones ? ' apagado' : ''}`}>
              Elegir archivos
              <input
                type="file" accept="application/pdf,.pdf" multiple hidden disabled={guardando || !opciones}
                onChange={e => { anadir([...(e.target.files ?? [])]); e.target.value = '' }}
              />
            </label>
          </div>
        )}

      {/* «Guardar» se queda apagado hasta que haya algún PDF por guardar. */}
      <Acciones>
        <AccionArchivo icono="elegir" nombre="Elegir PDF" accept="application/pdf,.pdf" multiple disabled={guardando || !opciones}
          alElegir={elegirEnElMovil} />
        <Accion icono="guardar" nombre={guardando ? 'Guardando…' : 'Guardar'} principal disabled={guardando || pendientes.length === 0}
          onClick={guardar} />
      </Acciones>

      {filas.length > 0 && opciones && (
        <section className="pila">
          <div>
            <h2>{filas.length} {filas.length === 1 ? 'archivo' : 'archivos'}</h2>
            {/* Con uno solo, sobra. Al acabar, lo dice el mensaje de abajo. */}
            {filas.length > 1 && pendientes.length > 0 && (
              <p className="suave peq">{contarPorTipo(filas.filter(f => !f.rechazo), opciones.tipos, nuevos)}</p>
            )}
          </div>
          {filas.map(f => (
            <Ficha
              key={f.id} fila={f} opciones={opciones} esEmpresa={esEmpresa} bloqueada={guardando}
              nuevos={nuevos.filter(n => n.clave === f.tipo || (limpiar(n.nombre) !== '' && filas.some(x => x.tipo === n.clave)))}
              nombra={nuevos.find(n => n.clave === f.tipo && filaQueNombra(n, filas) === f.id)}
              nombrar={(clave, nombre) => setNuevos(previos => previos.map(n => n.clave === clave ? { ...n, nombre } : n))}
              elegirTipo={valor => elegirTipo(f.id, valor)} cambiar={cambios => cambiar(f.id, cambios)} quitar={() => quitar(f.id)}
            />
          ))}

          {aviso && <p className="error" role="alert">{aviso}</p>}
          {!guardando && hechas.length > 0 && pendientes.length === 0 && (
            <>
              <p role="status">
                <b>{hechas.length === 1 ? 'Documento guardado' : `${hechas.length} documentos guardados`}</b> en el Libro y en el repositorio
                del edificio. Por tipo: {contarPorTipo(hechas, opciones.tipos)}.
              </p>
              <div><button className="btn" onClick={verPorTipo}>Ver en {esEmpresa ? 'tus documentos' : 'el Archivo'}, por tipo</button></div>
            </>
          )}
          {!guardando && conError > 0 && (
            <p className="error" role="alert">
              {conError === 1 ? 'Un documento no se ha guardado' : `${conError} documentos no se han guardado`}.
              Revisa el motivo y pulsa Guardar otra vez: los que ya están no se duplican.
            </p>
          )}

          {!conBarra && <div className="fila">
            {/* Cuando ya no queda nada por guardar, el botón sobra: solo queda empezar otra tanda. */}
            {(guardando || pendientes.length > 0) && (
              <button className="btn prim" onClick={guardar} disabled={guardando}>
                {guardando ? 'Guardando…' : pendientes.length === 1 ? 'Guardar 1 documento' : `Guardar ${pendientes.length} documentos`}
              </button>
            )}
            {!guardando && pendientes.length === 0 && <button className="btn prim" onClick={() => setFilas([])}>Subir más</button>}
          </div>}
        </section>
      )}
    </>
  )
}

const ESTADO: Record<Fila['estado'], string> = {
  lista: '', subiendo: 'Subiendo…', hecha: 'Guardado', error: 'No se ha guardado',
}

/** La ficha de un archivo: título, tipo, fechas e instalaciones. */
function Ficha({ fila: f, opciones, esEmpresa, bloqueada, nuevos, nombra, nombrar, elegirTipo, cambiar, quitar }: {
  fila: Fila
  opciones: Opciones
  esEmpresa: boolean
  bloqueada: boolean
  /** Los tipos nuevos de la tanda que se pueden elegir aquí. */
  nuevos: TipoNuevo[]
  /** El tipo nuevo al que se le da nombre en esta ficha, si hay alguno. */
  nombra?: TipoNuevo
  nombrar: (clave: string, nombre: string) => void
  elegirTipo: (valor: string) => void
  cambiar: (cambios: Partial<Fila>) => void
  quitar: () => void
}) {
  const cerrada = bloqueada || f.estado === 'hecha' || Boolean(f.rechazo)
  const ayuda = useId()
  const tipos = ordenarTipos(opciones.tipos, opciones.faltan, f.instalaciones)
  const yaEsta = nombra && tipoConNombre(nombra.nombre, opciones.tipos)
  const marcar = (id: string, si: boolean) =>
    cambiar({ instalaciones: si ? [...f.instalaciones, id] : f.instalaciones.filter(x => x !== id) })

  return (
    <div className={`tarjeta ancha pila est-${f.rechazo ? 'rechazada' : f.estado}`}>
      <div className="fila" style={{ justifyContent: 'space-between' }}>
        <b className="nombre">{f.archivo.name}</b>
        <span className="fila">
          {ESTADO[f.estado] && <span className="peq">{ESTADO[f.estado]}</span>}
          {f.estado !== 'hecha' && <button className="btn" onClick={quitar} disabled={bloqueada}>Quitar</button>}
        </span>
      </div>

      {f.rechazo && <p className="error">{f.rechazo}</p>}
      {f.duplicado && f.estado !== 'hecha' && <p className="nota">{f.duplicado} Puedes quitarlo o guardarlo igualmente.</p>}
      {f.mensaje && <p className="error" role="alert">{f.mensaje}</p>}

      {!f.rechazo && (
        <>
          <div className="campos">
            <label className="campo">Título
              <input value={f.titulo} maxLength={200} disabled={cerrada} onChange={e => cambiar({ titulo: e.target.value })} />
            </label>
            <label className="campo">Tipo
              <select value={f.tipo} disabled={cerrada} onChange={e => elegirTipo(e.target.value)}>
                <option value="">Elige uno</option>
                {tipos.faltan.length > 0
                  ? (
                    <>
                      <optgroup label="Lo que falta">{tipos.faltan.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}</optgroup>
                      <optgroup label="Los demás">{tipos.demas.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}</optgroup>
                    </>
                  )
                  : tipos.demas.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                {nuevos.length > 0 && (
                  <optgroup label="Nuevos">
                    {nuevos.map(n => <option key={n.clave} value={n.clave}>{n.nombre.trim() || 'Tipo nuevo'}</option>)}
                  </optgroup>
                )}
                {/* Una empresa usa «Otro» (#137). La base de datos lo comprueba igualmente. */}
                {!esEmpresa && <option value={NUEVO}>Nuevo tipo…</option>}
              </select>
            </label>
            {nombra && (
              <div className="campo">
                <label htmlFor={`${ayuda}-nombre`}>Nombre del tipo nuevo</label>
                {/* El foco va aquí al elegir «Nuevo tipo…». Si ya tiene nombre, el campo viene de otra ficha, y el foco no se mueve. */}
                <input id={`${ayuda}-nombre`} value={nombra.nombre} maxLength={100} required autoFocus={nombra.nombre === ''} disabled={cerrada}
                  aria-describedby={ayuda} onChange={e => nombrar(nombra.clave, e.target.value)} />
                <span id={ayuda} className="ayuda suave peq" aria-live="polite">
                  {yaEsta ? `Ya hay un tipo «${yaEsta.nombre}»: se usará ese.` : 'Se crea al guardar.'}
                </span>
              </div>
            )}
            <label className="campo">Fecha del documento
              <input type="date" value={f.fecha} disabled={cerrada} onChange={e => cambiar({ fecha: e.target.value })} />
            </label>
            <label className="campo">Caduca (si caduca)
              <input type="date" value={f.caduca} min={f.fecha || undefined} disabled={cerrada} onChange={e => cambiar({ caduca: e.target.value })} />
            </label>
          </div>
          <fieldset className="pila" style={{ gap: 4 }} disabled={cerrada}>
            <legend className="suave peq">
              {esEmpresa ? '¿De qué instalación es? Marca al menos una.' : '¿De qué instalación es? Déjalo sin marcar si afecta a todo el edificio.'}
            </legend>
            <div className="marcas">
              {opciones.instalaciones.map(i => (
                <label key={i.id}>
                  <input type="checkbox" checked={f.instalaciones.includes(i.id)} onChange={e => marcar(i.id, e.target.checked)} />
                  {i.nombre}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}
    </div>
  )
}
