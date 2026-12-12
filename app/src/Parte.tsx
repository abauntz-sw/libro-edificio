import type { SupabaseClient } from '@supabase/supabase-js'
import { type ChangeEvent, type RefObject, useEffect, useRef, useState } from 'react'
import type { Acceso } from './acceso.ts'
import { Accion, AccionArchivo, Acciones, useConBarra } from './Acciones.tsx'
import type { Cola } from './cola.ts'
import { comprimirFoto, MAX_FOTOS } from './fotos.ts'
import {
  type Borrador, borradorNuevo, type Campo, type Certificado, faltaEnParte, filaParte, type Foto, hoyLocal, type Instalacion,
  leerCertificado, leerDatosParte, loQueLleva, mueveRevision, NOMBRE_TIPO, puedeAdjuntarCertificado, type Revision, revisionesDe,
  sumarMeses, tiposDe, tituloCertificado,
} from './parte.ts'
import { CLAVE, conRecuerdo } from './recuerdo.ts'

const fecha = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })

/** El certificado elegido: su copia, o por qué no vale. */
interface Elegido {
  id: string
  nombre: string
  copia?: Blob
  error?: string
}

/** La miniatura de una foto elegida. La dirección de la imagen se libera al quitarla. */
function Miniatura({ foto }: { foto: Blob }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const u = URL.createObjectURL(foto)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [foto])
  return url ? <img src={url} alt="" /> : null
}

/** El técnico que ha hecho el trabajo. Para las empresas es obligatorio, y se dice por qué. */
function CampoTecnico({ campo, valor, obligatorio = false, cambiar }: {
  campo: RefObject<HTMLInputElement | null>
  valor: string
  obligatorio?: boolean
  cambiar: (tecnico: string) => void
}) {
  return (
    <div className="pila" style={{ gap: 4 }}>
      <label className="campo">
        Técnico que ha hecho el trabajo
        <input ref={campo} name="tecnico" type="text" autoComplete="name" maxLength={200} required={obligatorio} value={valor}
          aria-describedby={obligatorio ? 'ayuda-tecnico' : undefined} onChange={e => cambiar(e.target.value)} />
      </label>
      {obligatorio && (
        <p id="ayuda-tecnico" className="suave peq">Obligatorio: tu empresa comparte el acceso, y así consta quién lo ha hecho.</p>
      )}
    </div>
  )
}

/**
 * Registrar parte: el día, dónde, si cierra una revisión, qué se ha hecho y una frase. Pensado para el móvil.
 * El técnico, las horas y los materiales van después, plegados para que el formulario siga siendo rápido.
 * Las empresas, que comparten código, tienen el técnico a la vista: para ellas es obligatorio.
 * Todos pueden añadir fotos, que se comprimen en el móvil. La administración y las empresas, además,
 * un certificado en PDF.
 * Funciona sin cobertura: el parte, con lo que lleva, se guarda en el móvil y la cola lo envía cuando hay red.
 * En el móvil, «Foto», «Certificado» y «Enviar parte» van en la barra de abajo (#131).
 */
export function Parte({ supabase, authId, acceso, cola, instalacionInicial = '', proteger }: {
  supabase: SupabaseClient
  authId: string
  acceso: Acceso
  cola: Cola
  /** La instalación del QR escaneado, o '' si se entra desde el inicio (tarea 2.2). */
  instalacionInicial?: string
  /** Avisa de si salir con «atrás» perdería algo, y con qué pregunta. `null`: se puede salir sin preguntar. */
  proteger?: (pregunta: string | null) => void
}) {
  const [datos, setDatos] = useState<{ instalaciones: Instalacion[]; revisiones: Revision[] } | null>(null)
  const [deMemoria, setDeMemoria] = useState(false)
  const [errorDatos, setErrorDatos] = useState('')
  const [b, setB] = useState<Borrador>(() => borradorNuevo())
  // El identificador se crea al empezar el parte. Si el envío falla y se repite, es el mismo: no se duplica.
  const [id, setId] = useState(() => crypto.randomUUID())
  const [aviso, setAviso] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [enviado, setEnviado] = useState('')
  const [intento, setIntento] = useState(0)
  const [cert, setCert] = useState<Elegido | null>(null)
  const [fotos, setFotos] = useState<Foto[]>([])
  // Cuántas fotos se están comprimiendo. Mientras tanto no se envía, para no dejar ninguna fuera.
  const [preparando, setPreparando] = useState(0)
  const conBarra = useConBarra()

  useEffect(() => {
    let vigente = true
    conRecuerdo(CLAVE.parte(authId), () => leerDatosParte(supabase)).then(
      r => { if (vigente) { setDatos(r.datos); setDeMemoria(r.deMemoria) } },
      (e: Error) => vigente && setErrorDatos(navigator.onLine ? e.message : 'No hay conexión, y este móvil todavía no tiene guardadas tus instalaciones. Ábrelo una vez con cobertura.'),
    )
    return () => { vigente = false }
  }, [supabase, authId, intento])

  // Con las instalaciones ya leídas, se elige la del QR. Solo una vez: si la persona cambia, manda su elección.
  const [qrAplicado, setQrAplicado] = useState(false)
  useEffect(() => {
    if (!datos || qrAplicado || !instalacionInicial) return
    setQrAplicado(true)
    if (datos.instalaciones.some(i => i.id === instalacionInicial)) setB(previo => ({ ...previo, instalacion: instalacionInicial }))
    else setAviso('El código QR es de una instalación que no tienes a tu cargo. Elige una de la lista.')
  }, [datos, qrAplicado, instalacionInicial])

  const hoy = hoyLocal()

  // Con algo escrito o adjuntado, «atrás» pregunta antes de salir. La instalación sola no cuenta: la pone el QR.
  const empezado = Boolean(
    b.tipo || b.descripcion.trim() || b.revision || fotos.length > 0 || cert
    || b.fecha !== hoy || b.tecnico.trim() || b.horas.trim() || b.materiales.trim(),
  )
  useEffect(() => {
    proteger?.(empezado ? 'El parte no se ha enviado. Si sales, se pierde lo que has escrito. ¿Salir igualmente?' : null)
    return () => proteger?.(null)
  }, [empezado, proteger])

  const tipos = tiposDe(acceso.perfil)
  const revs = datos && b.instalacion ? revisionesDe(datos.revisiones, b.instalacion, acceso.perfil, acceso.contactoId) : []
  const revision = revs.find(r => r.id === b.revision)
  // Un parte con fecha anterior a la última vez que se hizo la revisión no la mueve: la base de datos no la hace retroceder.
  const mueve = revision !== undefined && mueveRevision(revision, b.fecha)
  const empresa = acceso.perfil === 'empresa'

  // Los campos que se pueden señalar al enviar. El técnico (salvo para las empresas) y las horas están plegados.
  const campos: Record<Campo, RefObject<HTMLInputElement | null>> = {
    fecha: useRef<HTMLInputElement>(null), proxima: useRef<HTMLInputElement>(null),
    tecnico: useRef<HTMLInputElement>(null), horas: useRef<HTMLInputElement>(null),
  }
  const masDatos = useRef<HTMLDetailsElement>(null)

  function cambiar(cambios: Partial<Borrador>) {
    for (const campo of Object.values(campos)) campo.current?.setCustomValidity('')
    setB(previo => ({ ...previo, ...cambios }))
    setAviso('')
    setEnviado('')
  }

  /** Señala el campo que está mal: lo despliega si está plegado, lo marca y le pasa el foco. */
  function senalar(campo: Campo, motivo: string) {
    const elemento = campos[campo].current
    if (!elemento) return
    if (masDatos.current?.contains(elemento)) masDatos.current.open = true
    elemento.setCustomValidity(motivo)
    elemento.reportValidity()
  }

  async function elegirCertificado(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0]
    // Se vacía para poder volver a elegir el mismo archivo después de quitarlo.
    e.target.value = ''
    if (!archivo) return
    setAviso('')
    setEnviado('')
    const leido = await leerCertificado(archivo)
    // Un identificador nuevo para cada archivo elegido. Si el envío se repite, es el mismo: no se duplica.
    setCert({ id: crypto.randomUUID(), nombre: archivo.name, ...leido })
  }

  async function elegirFotos(e: ChangeEvent<HTMLInputElement>) {
    const archivos = [...(e.target.files ?? [])]
    e.target.value = ''
    if (archivos.length === 0) return
    setAviso('')
    setEnviado('')
    const hueco = MAX_FOTOS - fotos.length - preparando
    const elegidas = archivos.slice(0, Math.max(0, hueco))
    const fallos: string[] = []
    if (archivos.length > elegidas.length) fallos.push(`Un parte lleva ${MAX_FOTOS} fotos como mucho.`)
    setPreparando(n => n + elegidas.length)
    for (const archivo of elegidas) {
      const leida = await comprimirFoto(archivo)
      // Un identificador para cada foto. Si el envío se repite, es el mismo: no se duplica.
      if ('copia' in leida) setFotos(previas => [...previas, { id: crypto.randomUUID(), archivo: leida.copia, nombre: archivo.name }])
      else fallos.push(`«${archivo.name}»: ${leida.error}`)
      setPreparando(n => n - 1)
    }
    if (fallos.length > 0) setAviso(fallos.join(' '))
  }

  async function enviar() {
    const falta = faltaEnParte(b, revision, hoy, acceso.perfil)
    if (falta) {
      setAviso(falta.motivo)
      if (falta.campo) senalar(falta.campo, falta.motivo)
      return
    }
    if (preparando > 0) { setAviso('Espera un momento: se están preparando las fotos.'); return }
    if (cert?.error) { setAviso(`${cert.error} Quita el certificado o elige otro.`); return }
    const instalacion = datos?.instalaciones.find(i => i.id === b.instalacion)?.nombre ?? ''
    // El certificado lleva la fecha del parte: es el día en que se hizo el trabajo.
    const certificado: Certificado | undefined = cert?.copia && b.tipo
      ? { id: cert.id, archivo: cert.copia, nombre: cert.nombre, titulo: tituloCertificado(b.tipo, instalacion), fecha: b.fecha, instalacion: b.instalacion }
      : undefined
    setEnviando(true)
    const resultado = await cola.registrar(authId, filaParte(id, b, revision, certificado?.id ?? null), certificado, fotos)
    setEnviando(false)
    // Rechazado: se queda en el formulario para corregirlo. Con el mismo identificador, no se duplica.
    if (resultado.tipo === 'rechazado') { setAviso(resultado.motivo); return }
    const lleva = loQueLleva(Boolean(certificado), fotos.length)
    if (resultado.tipo === 'sin-conexion') {
      setEnviado(`Sin cobertura. El parte queda guardado en este móvil${lleva && `, con ${lleva},`} y se enviará solo cuando vuelva la conexión.`)
    } else {
      const enviadoCon = lleva && !resultado.aviso ? `Parte enviado, con ${lleva}.` : 'Parte enviado.'
      const cuando = b.fecha === hoy ? 'hoy' : `el ${fecha(b.fecha)}`
      setEnviado(revision && mueve ? `${enviadoCon} La revisión «${revision.descripcion}» queda hecha ${cuando}.` : enviadoCon)
      // El parte ha llegado, pero alguna foto no. Se dice aquí, y también queda en Inicio.
      if (resultado.aviso) setAviso(resultado.aviso)
    }
    setB(borradorNuevo())
    setCert(null)
    setFotos([])
    setId(crypto.randomUUID())
  }

  return (
    <div className="movil">
      <h1>Registrar parte</h1>

      {errorDatos && (
        <>
          <p className="error" role="alert">{errorDatos}</p>
          <div><button className="btn prim" onClick={() => { setErrorDatos(''); setIntento(n => n + 1) }}>Reintentar</button></div>
        </>
      )}
      {!datos && !errorDatos && <p className="suave">Cargando…</p>}

      {deMemoria && <p className="sin-red" role="status">Sin conexión. Las instalaciones y revisiones son las de la última vez que hubo red.</p>}
      {enviado && <p className="hecho" role="status">{enviado}</p>}

      {datos && (
        <>
          <label className="campo">
            Fecha
            <input ref={campos.fecha} name="fecha" type="date" required max={hoy} value={b.fecha}
              onChange={e => cambiar({ fecha: e.target.value })} />
          </label>

          {/* Una lista desplegable y no un botón por instalación: un edificio puede tener muchas. */}
          <section className="pila">
            <h2 id="donde">¿Dónde?</h2>
            {datos.instalaciones.length === 0
              ? <p className="suave">No tienes ninguna instalación a tu cargo.</p>
              : (
                <select className={`desplegable${b.instalacion ? '' : ' sin-elegir'}`} aria-labelledby="donde" value={b.instalacion}
                  onChange={e => cambiar({ instalacion: e.target.value, revision: '', proxima: '' })}>
                  {/* Se ve hasta elegir. Después no se puede volver a ella: se cambia por otra instalación. */}
                  <option value="" disabled>Elige la instalación</option>
                  {datos.instalaciones.map(i => <option key={i.id} value={i.id}>{i.nombre}</option>)}
                </select>
              )}
          </section>

          {revs.length > 0 && (
            <section className="pila">
              <h2>¿Corresponde a una revisión prevista?</h2>
              <div className="pila" style={{ gap: 8 }}>
                {revs.map(r => (
                  <button key={r.id} className="btn izq" aria-pressed={b.revision === r.id}
                    onClick={() => cambiar({ revision: r.id, proxima: '', tipo: b.tipo || tipos[0] })}>
                    {r.descripcion}<br />
                    <span className="peq suave">{r.proxima ? `Prevista: ${fecha(r.proxima)}` : 'Sin fecha prevista'}</span>
                  </button>
                ))}
                <button className="btn izq" aria-pressed={b.revision === ''} onClick={() => cambiar({ revision: '', proxima: '' })}>
                  No, es otra intervención
                </button>
              </div>
              {revision && !mueve && revision.ultima && (
                <p className="suave peq">
                  Esta revisión ya consta hecha el {fecha(revision.ultima)}. Con un parte de un día anterior, no cambia.
                </p>
              )}
              {revision && mueve && revision.periodicidad_meses !== null && (
                <p className="suave peq">La próxima revisión pasará al {fecha(sumarMeses(b.fecha, revision.periodicidad_meses))}.</p>
              )}
              {revision && mueve && revision.periodicidad_meses === null && (
                <label className="campo">Próxima fecha de esta revisión
                  <input ref={campos.proxima} type="date" min={hoy} value={b.proxima} onChange={e => cambiar({ proxima: e.target.value })} />
                </label>
              )}
            </section>
          )}

          <section className="pila">
            <h2>¿Qué has hecho?</h2>
            <div className="opciones">
              {tipos.map(t => (
                <button key={t} className="btn" aria-pressed={b.tipo === t} onClick={() => cambiar({ tipo: t })}>{NOMBRE_TIPO[t]}</button>
              ))}
            </div>
          </section>

          <label className="campo">Cuéntalo en una frase
            <textarea value={b.descripcion} onChange={e => cambiar({ descripcion: e.target.value })} />
          </label>

          {/* Las empresas comparten código: el técnico, a la vista y obligatorio. Para los demás, plegado con lo opcional. */}
          {empresa && <CampoTecnico campo={campos.tecnico} valor={b.tecnico} obligatorio cambiar={tecnico => cambiar({ tecnico })} />}
          <details ref={masDatos} className="mas-datos">
            <summary>{empresa ? 'Horas y materiales' : 'Técnico, horas y materiales'}</summary>
            <div className="pila">
              {!empresa && <CampoTecnico campo={campos.tecnico} valor={b.tecnico} cambiar={tecnico => cambiar({ tecnico })} />}
              <div className="pila" style={{ gap: 4 }}>
                <label className="campo">
                  Horas
                  <input ref={campos.horas} name="horas" type="text" inputMode="decimal" autoComplete="off" maxLength={8}
                    value={b.horas} aria-describedby="ayuda-horas" onChange={e => cambiar({ horas: e.target.value })} />
                </label>
                <p id="ayuda-horas" className="suave peq">Por ejemplo, 1,5.</p>
              </div>
              <div className="pila" style={{ gap: 4 }}>
                <label className="campo">
                  Materiales
                  <textarea name="materiales" value={b.materiales} aria-describedby="ayuda-materiales"
                    onChange={e => cambiar({ materiales: e.target.value })} />
                </label>
                <p id="ayuda-materiales" className="suave peq">Uno por línea.</p>
              </div>
            </div>
          </details>

          <div className="pila" style={{ gap: 4 }}>
            {/* En el móvil, «Foto» y «Certificado» están en la barra de abajo. Aquí, el certificado elegido y cómo quitarlo. */}
            {conBarra && cert && (
              <div className="fila">
                <span className="nombre">Certificado: {cert.nombre}</span>
                <button className="btn" onClick={() => setCert(null)} disabled={enviando}>Quitar</button>
              </div>
            )}
            {!conBarra && <div className="fila">
              {fotos.length + preparando < MAX_FOTOS && (
                <label className={enviando ? 'btn apagado' : 'btn'} style={{ cursor: enviando ? 'default' : 'pointer' }}>
                  {fotos.length > 0 ? 'Añadir otra foto' : 'Añadir foto'}
                  <input type="file" accept="image/*" multiple hidden onChange={elegirFotos} disabled={enviando} />
                </label>
              )}
              {puedeAdjuntarCertificado(acceso.perfil) && (
                <>
                  <label className="btn" style={{ cursor: 'pointer' }}>
                    {cert ? `Certificado: ${cert.nombre}` : 'Añadir certificado'}
                    <input type="file" accept="application/pdf,.pdf" hidden onChange={elegirCertificado} disabled={enviando} />
                  </label>
                  {cert && <button className="btn" onClick={() => setCert(null)} disabled={enviando}>Quitar</button>}
                </>
              )}
            </div>}
            {preparando > 0 && <p className="suave peq" role="status">Preparando {preparando === 1 ? 'la foto' : `${preparando} fotos`}…</p>}
            {fotos.length > 0 && (
              <ul className="fotos" aria-label="Fotos del parte">
                {fotos.map(f => (
                  <li key={f.id}>
                    <Miniatura foto={f.archivo} />
                    <button className="btn peq" aria-label={`Quitar la foto ${f.nombre}`} disabled={enviando}
                      onClick={() => setFotos(previas => previas.filter(p => p.id !== f.id))}>Quitar</button>
                  </li>
                ))}
              </ul>
            )}
            {cert?.error && <p className="error peq">{cert.error}</p>}
            {cert?.copia && <p className="suave peq">Se guardará en el Archivo como certificado de esta instalación.</p>}
          </div>

          {aviso && <p className="error" role="alert">{aviso}</p>}
          {!conBarra && (
            <button className="btn prim grande" onClick={enviar} disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar parte'}</button>
          )}

          {/* «Certificado» se queda marcado mientras el parte lleva uno. Al pulsarlo otra vez, se quita. */}
          <Acciones>
            <AccionArchivo icono="foto" nombre="Foto" accept="image/*" multiple alElegir={elegirFotos}
              disabled={enviando || fotos.length + preparando >= MAX_FOTOS} />
            {puedeAdjuntarCertificado(acceso.perfil) && (cert
              ? <Accion icono="certificado" nombre="Certificado" pulsado disabled={enviando} onClick={() => setCert(null)} />
              : <AccionArchivo icono="certificado" nombre="Certificado" accept="application/pdf,.pdf" disabled={enviando}
                alElegir={elegirCertificado} />)}
            <Accion icono="enviar" nombre={enviando ? 'Enviando…' : 'Enviar parte'} principal disabled={enviando} onClick={enviar} />
          </Acciones>
        </>
      )}
    </div>
  )
}
