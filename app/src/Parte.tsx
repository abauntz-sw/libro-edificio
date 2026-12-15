import type { SupabaseClient } from '@supabase/supabase-js'
import { type ChangeEvent, type RefObject, useEffect, useRef, useState } from 'react'
import type { Acceso } from './acceso.ts'
import { Accion, AccionArchivo, Acciones, useConBarra } from './Acciones.tsx'
import type { Cola, Pendiente } from './cola.ts'
import { comprimirFoto, MAX_FOTOS } from './fotos.ts'
import {
  type Borrador, borradorDeFila, borradorNuevo, type Campo, type Certificado, type DatosParte, empresaDelParte, empresaElegida, faltaEnParte,
  filaParte, type Foto, hoyLocal, leerCertificado, leerDatosParte, loQueLleva, mueveRevision, NOMBRE_TIPO, puedeAdjuntarCertificado,
  revisionesDe, sumarMeses, tiposDe, tituloCertificado,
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
 * La administración dice, si quiere, de qué empresa es el trabajo (#151): empieza con la de la instalación,
 * o con ninguna en una comprobación o una incidencia.
 * Todos pueden añadir fotos, que se comprimen en el móvil. La administración y las empresas, además,
 * un certificado en PDF.
 * Funciona sin cobertura: el parte, con lo que lleva, se guarda en el móvil y la cola lo envía cuando hay red.
 * En el móvil, «Foto», «Certificado» y «Enviar parte» van en la barra de abajo (#131).
 * Con `rechazado`, corrige un parte que la base de datos no aceptó (#97): ver Pendientes.tsx.
 */
export function Parte({ supabase, authId, acceso, cola, instalacionInicial = '', proteger, rechazado, alCorregido, abierto }: {
  supabase: SupabaseClient
  authId: string
  acceso: Acceso
  cola: Cola
  /** La instalación del QR escaneado, o '' si se entra desde el inicio (tarea 2.2). */
  instalacionInicial?: string
  /** Avisa de si salir con «atrás» perdería algo, y con qué pregunta. `null`: se puede salir sin preguntar. */
  proteger?: (pregunta: string | null) => void
  /** Un parte rechazado que se va a corregir. El formulario empieza con todo lo que llevaba. */
  rechazado?: Pendiente
  /** El parte corregido ha llegado, o ha quedado guardado en el móvil en lugar del rechazado. */
  alCorregido?: () => void
  /** Avisa de qué parte está abierto: si se ha rechazado, se corrige aquí y Inicio no lo repite en su aviso. */
  abierto?: (id: string) => void
}) {
  const [datos, setDatos] = useState<DatosParte | null>(null)
  const [deMemoria, setDeMemoria] = useState(false)
  const [errorDatos, setErrorDatos] = useState('')
  // Al corregir un parte rechazado, el formulario empieza con lo que llevaba, y con su mismo identificador.
  const [b, setB] = useState<Borrador>(() => rechazado ? borradorDeFila(rechazado.fila) : borradorNuevo())
  // El identificador se crea al empezar el parte. Si el envío falla y se repite, es el mismo: no se duplica.
  const [id, setId] = useState(() => rechazado?.id ?? crypto.randomUUID())
  const [aviso, setAviso] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [enviado, setEnviado] = useState('')
  const [intento, setIntento] = useState(0)
  const [cert, setCert] = useState<Elegido | null>(() => rechazado?.certificado
    ? { id: rechazado.certificado.id, nombre: rechazado.certificado.nombre, copia: rechazado.certificado.archivo }
    : null)
  const [fotos, setFotos] = useState<Foto[]>(() => rechazado?.fotos ?? [])
  // Al corregir: por qué se rechazó y, si el certificado llegó antes del rechazo, cuál es. Ese ya está en el Archivo
  // y se queda con la fecha y la instalación con que llegó (#90). Después de enviar, el formulario vuelve a ser uno nuevo.
  const [corrigiendo, setCorrigiendo] = useState(() => rechazado
    ? { motivo: rechazado.rechazo ?? '', certificadoArchivado: rechazado.certificado ? null : rechazado.fila.certificado_id }
    : null)
  // Lo que había al abrirlo, para saber si se ha cambiado algo.
  const [original, setOriginal] = useState(() => ({ b, fotos, cert }))
  useEffect(() => { abierto?.(id) }, [id, abierto])
  // Cuántas fotos se están comprimiendo. Mientras tanto no se envía, para no dejar ninguna fuera.
  const [preparando, setPreparando] = useState(0)
  const conBarra = useConBarra()

  useEffect(() => {
    let vigente = true
    conRecuerdo(CLAVE.parte(authId), () => leerDatosParte(supabase, acceso.perfil)).then(
      r => { if (vigente) { setDatos(r.datos); setDeMemoria(r.deMemoria) } },
      (e: Error) => vigente && setErrorDatos(navigator.onLine ? e.message : 'No hay conexión, y este móvil todavía no tiene guardadas tus instalaciones. Ábrelo una vez con cobertura.'),
    )
    return () => { vigente = false }
  }, [supabase, authId, acceso.perfil, intento])

  // Con las instalaciones ya leídas, se elige la del QR. Solo una vez: si la persona cambia, manda su elección.
  const [qrAplicado, setQrAplicado] = useState(false)
  useEffect(() => {
    if (!datos || qrAplicado || !instalacionInicial) return
    setQrAplicado(true)
    if (datos.instalaciones.some(i => i.id === instalacionInicial)) setB(previo => ({ ...previo, instalacion: instalacionInicial }))
    else setAviso('El código QR es de una instalación que no tienes a tu cargo. Elige una de la lista.')
  }, [datos, qrAplicado, instalacionInicial])

  // Al corregir, con las instalaciones ya leídas: si la del parte o su revisión ya no están a cargo de la persona,
  // se vacían y se dice. Si no, al enviar la revisión se quitaría sin avisar.
  const [comprobado, setComprobado] = useState(false)
  useEffect(() => {
    if (!datos || comprobado || !corrigiendo) return
    setComprobado(true)
    // Si lleva la empresa que sale sola, cuenta como no elegida: así cambia con la instalación y el tipo. No es un cambio de la persona.
    if (b.empresa !== null && empresaElegida(b, b.empresa, datos.instalaciones) === null) {
      const sinElegir = { ...b, empresa: null }
      setB(sinElegir)
      setOriginal(previo => ({ ...previo, b: sinElegir }))
    }
    if (!datos.instalaciones.some(i => i.id === b.instalacion)) {
      setB(previo => ({ ...previo, instalacion: '', revision: '', proxima: '', empresa: null }))
      setAviso('La instalación de este parte ya no está a tu cargo. Elige otra.')
    } else if (b.revision) {
      const suyas = revisionesDe(datos.revisiones, b.instalacion, acceso.perfil, acceso.contactoId)
      if (suyas.some(r => r.id === b.revision)) return
      setB(previo => ({ ...previo, revision: '', proxima: '' }))
      setAviso('La revisión de este parte ya no está a tu cargo: se enviará como otra intervención, o elige otra.')
    }
  }, [datos, comprobado, corrigiendo, b, acceso])

  const hoy = hoyLocal()

  // Con algo escrito o adjuntado, «atrás» pregunta antes de salir. La instalación sola no cuenta: la pone el QR.
  // Al corregir, solo si se ha cambiado algo: sin cambios no se pierde nada, porque el parte sigue rechazado en Inicio.
  const empezado = corrigiendo
    ? b !== original.b || fotos !== original.fotos || cert !== original.cert
    : Boolean(
      b.tipo || b.descripcion.trim() || b.revision || fotos.length > 0 || cert
      || b.fecha !== hoy || b.empresa !== null || b.tecnico.trim() || b.horas.trim() || b.materiales.trim(),
    )
  const pregunta = !empezado
    ? null
    : corrigiendo
      ? 'Los cambios no se han enviado. Si sales, se pierden, y el parte sigue rechazado en Inicio. ¿Salir igualmente?'
      : 'El parte no se ha enviado. Si sales, se pierde lo que has escrito. ¿Salir igualmente?'
  useEffect(() => {
    proteger?.(pregunta)
    return () => proteger?.(null)
  }, [pregunta, proteger])

  const tipos = tiposDe(acceso.perfil)
  const revs = datos && b.instalacion ? revisionesDe(datos.revisiones, b.instalacion, acceso.perfil, acceso.contactoId) : []
  const revision = revs.find(r => r.id === b.revision)
  // Un parte con fecha anterior a la última vez que se hizo la revisión no la mueve: la base de datos no la hace retroceder.
  const mueve = revision !== undefined && mueveRevision(revision, b.fecha)
  const empresa = acceso.perfil === 'empresa'
  // La administración dice de qué empresa es el trabajo (#151). Los demás no lo eligen: no ven el campo.
  const empresas = acceso.perfil === 'admin' ? datos?.empresas ?? [] : []
  const empresaId = empresaDelParte(b, datos?.instalaciones ?? [], empresas)
  const diceEmpresa = empresas.length > 0 && b.instalacion !== ''
  const deQuien = useRef<HTMLParagraphElement>(null)
  // Con una empresa, interesa saber quién lo hizo: el técnico sale de lo plegado.
  const tecnicoALaVista = empresa || empresaId !== ''
  // Un certificado que ya está en el Archivo no se cambia ni se añade otro: el parte lo sigue apuntando.
  const adjunta = puedeAdjuntarCertificado(acceso.perfil) && !corrigiendo?.certificadoArchivado

  // Los campos que se pueden señalar al enviar. El técnico, si el parte no es de una empresa, y las horas están plegados.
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

  /**
   * Con el tipo puede cambiar la empresa, que está más arriba y quizá no se ve. Por eso se dice también bajo los tipos,
   * y la pantalla baja lo justo si lo tapa la barra. Un parte no se puede corregir: hay que verlo antes de enviar.
   */
  function elegirTipo(tipo: Borrador['tipo']) {
    cambiar({ tipo })
    requestAnimationFrame(() => deQuien.current?.scrollIntoView({ block: 'nearest' }))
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
    const certificadoId = certificado?.id ?? corrigiendo?.certificadoArchivado ?? null
    const resultado = await cola.registrar(authId, filaParte(id, b, revision, certificadoId, empresaId), certificado, fotos)
    setEnviando(false)
    // Rechazado: se queda en el formulario para corregirlo. Con el mismo identificador, no se duplica.
    if (resultado.tipo === 'rechazado') { setAviso(resultado.motivo); return }
    // Corregido: ha llegado, o ha quedado guardado en lugar del rechazado. El formulario vuelve a ser uno nuevo.
    if (corrigiendo) {
      setCorrigiendo(null)
      alCorregido?.()
    }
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
      <h1>{corrigiendo ? 'Corregir parte' : 'Registrar parte'}</h1>
      {corrigiendo && (
        <>
          <p className="error">{corrigiendo.motivo}</p>
          <p className="suave">Cambia lo que haga falta y vuelve a enviarlo. Si sales sin enviarlo, sigue en Inicio.</p>
        </>
      )}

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

          {/* Junto a la instalación y no más abajo: ya viene puesta, y hay que verla antes de enviar. Un parte no se puede cambiar. */}
          {diceEmpresa && (
            <label className="campo">Empresa que ha hecho el trabajo
              <select name="empresa" value={empresaId} onChange={e => cambiar({ empresa: empresaElegida(b, e.target.value, datos.instalaciones) })}>
                <option value="">Ninguna</option>
                {empresas.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
              </select>
            </label>
          )}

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
                <button key={t} className="btn" aria-pressed={b.tipo === t} onClick={() => elegirTipo(t)}>{NOMBRE_TIPO[t]}</button>
              ))}
            </div>
            {/* Está desde antes de elegir el tipo, vacía: un lector de pantalla solo lee lo que cambia en algo que ya estaba. */}
            {diceEmpresa && (
              <p ref={deQuien} className="suave peq de-quien" role="status">
                {b.tipo && (empresaId
                  ? `Constará como trabajo de ${empresas.find(e => e.id === empresaId)?.nombre}.`
                  : 'No constará como trabajo de ninguna empresa.')}
              </p>
            )}
          </section>

          <div className="pila" style={{ gap: 4 }}>
            <label className="campo">Cuéntalo en una frase
              <textarea value={b.descripcion} aria-describedby={b.tipo === 'elemento-nuevo' ? 'ayuda-elemento' : undefined}
                onChange={e => cambiar({ descripcion: e.target.value })} />
            </label>
            {/* Se pide, pero no es obligatorio: no todo lo que se instala tiene placa (#150). */}
            {b.tipo === 'elemento-nuevo' && (
              <p id="ayuda-elemento" className="suave peq">
                Pon la marca, el modelo y el número de serie, y añade una foto de la placa de características.
              </p>
            )}
          </div>

          {/* Las empresas comparten código: el técnico, a la vista y obligatorio. Si la administración dice que es de una empresa,
              a la vista, pero no obligatorio: de un informe en papel puede no saberse. Para los demás, plegado con lo opcional. */}
          {tecnicoALaVista && (
            <CampoTecnico campo={campos.tecnico} valor={b.tecnico} obligatorio={empresa} cambiar={tecnico => cambiar({ tecnico })} />
          )}
          <details ref={masDatos} className="mas-datos">
            <summary>{tecnicoALaVista ? 'Horas y materiales' : 'Técnico, horas y materiales'}</summary>
            <div className="pila">
              {!tecnicoALaVista && <CampoTecnico campo={campos.tecnico} valor={b.tecnico} cambiar={tecnico => cambiar({ tecnico })} />}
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
              {adjunta && (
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
            {corrigiendo?.certificadoArchivado && (
              <p className="suave peq">El certificado ya está en el Archivo. Se queda con la fecha y la instalación con que llegó.</p>
            )}
          </div>

          {aviso && <p className="error" role="alert">{aviso}</p>}
          {!conBarra && (
            <button className="btn prim grande" onClick={enviar} disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar parte'}</button>
          )}

          {/* «Certificado» se queda marcado mientras el parte lleva uno. Al pulsarlo otra vez, se elige otro.
              Se quita solo con «Quitar», junto a su nombre: así no se pierde sin querer. */}
          <Acciones>
            <AccionArchivo icono="foto" nombre="Foto" accept="image/*" multiple alElegir={elegirFotos}
              disabled={enviando || fotos.length + preparando >= MAX_FOTOS} />
            {adjunta && (
              <AccionArchivo icono="certificado" nombre="Certificado" accept="application/pdf,.pdf" marcado={cert !== null}
                disabled={enviando} alElegir={elegirCertificado} />
            )}
            <Accion icono="enviar" nombre={enviando ? 'Enviando…' : 'Enviar parte'} principal disabled={enviando} onClick={enviar} />
          </Acciones>
        </>
      )}
    </div>
  )
}
