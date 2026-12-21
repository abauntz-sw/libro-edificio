// Comprueba el esquema y los permisos en un PostgreSQL en memoria, sin Docker ni cuenta.
//   npm install --no-save @electric-sql/pglite
//   node supabase/tests/comprobar.mjs
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const base = join(dirname(fileURLToPath(import.meta.url)), '..')
const db = new PGlite()
let fallos = 0, total = 0
const fallidas = []

function ok(cond, texto) {
  total++
  if (!cond) { fallos++; fallidas.push(texto) }
  console.log(`${cond ? 'ok   ' : 'FALLO'} ${texto}`)
  // En GitHub Actions, la línea ::error:: aparece destacada en el resumen del PR.
  if (!cond && process.env.GITHUB_ACTIONS) console.log(`::error title=Comprobación fallida::${texto}`)
}

// Lo que Supabase ya trae de serie.
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on routines to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`)

for (const f of readdirSync(join(base, 'migrations')).sort()) {
  await db.exec(readFileSync(join(base, 'migrations', f), 'utf8'))
}
await db.exec(readFileSync(join(base, 'seed.sql'), 'utf8'))

const cuentas = {
  admin: '11111111-1111-4111-8111-111111111111',
  consulta: '22222222-2222-4222-8222-222222222222',
  guarda: '33333333-3333-4333-8333-333333333333',
  calor: '44444444-4444-4444-8444-444444444444',
  extintores: '55555555-5555-4555-8555-555555555555',
  aguas: '66666666-6666-4666-8666-666666666666',
  otro: '77777777-7777-4777-8777-777777777777',
}
for (const id of Object.values(cuentas)) await db.query('insert into auth.users values ($1)', [id])
const enlazar = (nombre, id) => db.query('update public.usuarios set auth_id = $1 where nombre = $2', [id, nombre])
await enlazar('Administración de Ejemplo', cuentas.admin)
await enlazar('Vocal de Ejemplo', cuentas.consulta)
await enlazar('Guarda de Ejemplo', cuentas.guarda)
await enlazar('Calor Ficticio SL', cuentas.calor)
await enlazar('Extintores Ficticios SL', cuentas.extintores)
await enlazar('Aguas Ficticias SL', cuentas.aguas)

// Ejecuta como una persona conectada y deshace al terminar, salvo que se pida guardar.
async function como(cuenta, fn, { guardar = false } = {}) {
  await db.exec('begin')
  try {
    if (cuenta === 'anon') await db.exec('set local role anon')
    else {
      const claims = JSON.stringify({ sub: cuentas[cuenta], role: 'authenticated' }).replace(/'/g, "''")
      await db.exec(`set local request.jwt.claims = '${claims}'; set local role authenticated`)
    }
    return await fn()
  } finally {
    await db.exec(guardar ? 'commit' : 'rollback')
  }
}
const filas = async (sql, p) => (await db.query(sql, p)).rows
const cuenta = async (sql, p) => Number((await filas(`select count(*) as n from (${sql}) x`, p))[0].n)
// Un error aborta la transacción: el punto de guardado evita que los siguientes
// «fallen» solo por eso y den una comprobación por buena sin serlo.
async function falla(fn) {
  await db.exec('savepoint prueba')
  try { await fn(); await db.exec('release savepoint prueba'); return false }
  catch { await db.exec('rollback to savepoint prueba'); return true }
}

// Fechas relativas a hoy, como en seed.sql, para que las comprobaciones valgan cualquier día.
const dia = async (desde_hoy = '0 days') =>
  (await filas('select (current_date + $1::interval)::date::text as d', [desde_hoy]))[0].d
const hoy = await dia()

const id = async (tabla, campo, valor) => (await filas(`select id from public.${tabla} where ${campo} = $1`, [valor]))[0].id
const calefaccion = await id('instalaciones', 'tipo_id', 'calefaccion-acs')
const extintores = await id('instalaciones', 'tipo_id', 'contraincendios')
const revGuarda = await id('revisiones', 'descripcion', 'Revisión de extintores y equipos por el titular')
const revAnual = await id('revisiones', 'descripcion', 'Revisión anual por empresa mantenedora')
const revCaldera = await id('revisiones', 'descripcion', 'Mantenimiento de generadores y equipos')
const edificio = (await filas('select id from public.edificios'))[0].id
const parte = (cols, vals, p) => db.query(
  `insert into public.partes (edificio_id, instalacion_id, fecha, tipo, descripcion, ${cols.join(',')})
   values ($1, $2, $3, $4, $5, ${vals})`, p)
const parteSimple = (inst, tipo, fecha = hoy, rev = null, prox = null) => db.query(
  `insert into public.partes (edificio_id, instalacion_id, fecha, tipo, descripcion, revision_id, proxima_revision)
   values ($1, $2, $3, $4, 'Prueba', $5, $6)`, [edificio, inst, fecha, tipo, rev, prox])
// Una empresa tiene que decir qué técnico ha hecho el trabajo (#97).
const parteConTecnico = (inst, tipo, tecnico = 'Técnico de Prueba') => db.query(
  `insert into public.partes (edificio_id, instalacion_id, fecha, tipo, descripcion, tecnico)
   values ($1, $2, $3, $4, 'Prueba', $5)`, [edificio, inst, hoy, tipo, tecnico])

console.log('\nCarga')
ok(await cuenta('select 1 from public.instalaciones') === 6, '6 instalaciones')
ok(await cuenta('select 1 from public.documentos') === 12, '12 documentos')
// Las fechas del ejemplo cuentan desde hoy: un año escrito a mano dejaría de cuadrar con ellas.
ok(await cuenta(`select 1 from public.documentos
  where titulo ~ '\\m(19|20)\\d\\d\\M' or nombre_original ~ '\\m(19|20)\\d\\d\\M'`) === 0,
  'ningún título ni nombre de archivo del ejemplo lleva un año')
ok(await cuenta('select 1 from public.partes') === 20, '20 partes')
ok(await cuenta('select 1 from public.revisiones') === 4, '4 revisiones')
ok((await filas(`select count(*) n from public.plantilla_revisiones where verificado`))[0].n == 0, 'ninguna periodicidad figura como verificada')
ok(await cuenta(`select 1 from public.revisiones r
  where r.ultima = (select max(p.fecha) from public.partes p where p.revision_id = r.id)`) === 4,
  'cada revisión toma la fecha de su último parte')
ok(await cuenta(`select 1 from public.revisiones r join public.partes p on p.revision_id = r.id
  where r.id = $1 and r.proxima = (p.fecha + interval '12 months')::date`, [revAnual]) === 1,
  'la revisión anual vence un año después de su parte')
const sinRls = await filas(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`)
ok(sinRls.length === 0, 'todas las tablas tienen seguridad por filas')
ok(await cuenta(`select 1 from public.plantilla_revisiones where btrim(fuente) = ''`) === 0, 'toda periodicidad lleva su fuente')
ok(await cuenta(`select 1 from public.plantilla_revisiones where fuente like '%425/2009%'`) === 0, 'ninguna fuente cita la Orden Foral 425/2009, que está derogada')
ok(await cuenta(`select 1 from public.plantilla_revisiones where tipo_instalacion_id = 'gas' and periodicidad_meses = 60 and fuente like '%apartados 4.1 y 4.2%' and not verificado`) === 1, 'la revisión de gas cita sus apartados y sigue sin verificar')

console.log('\nSin sesión')
// Supabase da permiso a anon sobre cada tabla y función nueva. La primera migración se los quita,
// pero solo a lo que había entonces. Esto avisa si una migración futura deja algo abierto.
const abiertoAAnon = (await filas(`
  select c.relname as nombre from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
    and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
      or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete'))
  union all
  select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'interno') and has_function_privilege('anon', p.oid, 'execute')`)).map(f => f.nombre)
ok(abiertoAAnon.length === 0, `anon no tiene permiso sobre ninguna tabla ni función${abiertoAAnon.length ? `: ${abiertoAAnon.join(', ')}` : ''}`)
// Lo que cree una migración futura nace cerrado, aunque olvide su `revoke`. Se crea y se deshace.
await db.exec('begin')
try {
  await db.exec(`
    create table public.prueba_nueva (id int);
    create view public.prueba_vista as select 1 as x;
    create sequence public.prueba_contador;
    create function public.prueba_funcion() returns int language sql as 'select 1';
    create function interno.prueba_interna() returns int language sql as 'select 1';`)
  const [n] = await filas(`select
    has_table_privilege('anon', 'public.prueba_nueva', 'select, insert, update, delete') as tabla,
    has_table_privilege('anon', 'public.prueba_vista', 'select') as vista,
    has_sequence_privilege('anon', 'public.prueba_contador', 'usage, select, update') as secuencia,
    has_function_privilege('anon', 'public.prueba_funcion()', 'execute') as funcion,
    has_function_privilege('anon', 'interno.prueba_interna()', 'execute') as interna`)
  ok(!n.tabla && !n.vista, 'una tabla o vista nueva nace cerrada para anon')
  ok(!n.secuencia, 'una secuencia nueva nace cerrada para anon')
  ok(!n.funcion && !n.interna, 'una función nueva nace cerrada para anon, en public y en interno')
} finally {
  await db.exec('rollback')
}
await como('anon', async () => {
  for (const t of ['edificios', 'usuarios', 'documentos', 'partes', 'codigos_acceso', 'avisos']) {
    ok(await falla(() => filas(`select * from public.${t}`)), `anon no puede leer ${t}`)
  }
  ok(await falla(() => filas(`select public.registrar_documento(gen_random_uuid(),'otro','x','2026-01-01','','r','n',repeat('a',64),'{}')`)), 'anon no puede archivar')
})

console.log('\nCuenta sin ficha en el edificio')
await como('otro', async () => {
  ok(await cuenta('select 1 from public.documentos') === 0, 'no ve documentos')
  ok(await cuenta('select 1 from public.tipos_documento') === 0, 'no ve tipos')
})

console.log('\nLectura por perfil')
await como('admin', async () => {
  ok(await cuenta('select 1 from public.documentos') === 12, 'admin ve 12 documentos')
  ok(await cuenta('select 1 from public.usuarios') === 6, 'admin ve 6 usuarios')
  ok(await cuenta('select 1 from public.actividad') > 0, 'admin ve la actividad')
})
await como('consulta', async () => {
  ok(await cuenta('select 1 from public.documentos') === 12, 'consulta ve 12 documentos')
  ok(await cuenta('select 1 from public.usuarios') === 1, 'consulta solo ve su ficha')
  ok(await cuenta('select 1 from public.actividad') === 0, 'consulta no ve la actividad')
  ok(await falla(() => db.query(`update public.instalaciones set nombre = 'x'`)) === false
     && await cuenta(`select 1 from public.instalaciones where nombre = 'x'`) === 0, 'consulta no cambia instalaciones')
  ok(await falla(() => parteSimple(calefaccion, 'preventivo')), 'consulta no registra partes')
})
await como('guarda', async () => {
  ok(await cuenta('select 1 from public.documentos') === 12, 'guarda ve 12 documentos')
  ok(await cuenta('select 1 from public.contactos') === 5, 'guarda ve los contactos')
  ok(await falla(() => filas('select * from public.codigos_acceso')), 'guarda no lee códigos')
})
await como('calor', async () => {
  ok(await cuenta('select 1 from public.instalaciones') === 1, 'empresa ve solo su instalación')
  const docs = await cuenta('select 1 from public.documentos')
  ok(docs > 0 && docs < 12, `empresa ve solo sus documentos (${docs})`)
  ok(await cuenta('select 1 from public.contactos') === 1, 'empresa no ve otros contactos')
  ok(await cuenta('select 1 from public.partes where instalacion_id <> $1', [calefaccion]) === 0, 'empresa no ve partes ajenos')
  ok(await cuenta('select 1 from public.avisos where clase = $1 and referencia_id <> $2', ['revision', revCaldera]) === 0, 'avisos filtrados para la empresa')
})
// La función de archivos hace esta consulta antes de entregar un documento.
const docCalefaccion = 'e4996b97-8d6e-5a5a-892c-2239c6bd3c94'
const veDocumento = () => cuenta('select ruta from public.documentos where id = $1', [docCalefaccion])
await como('calor', async () => ok(await veDocumento() === 1, 'empresa ve por su identificador un documento de su instalación'))
await como('aguas', async () => ok(await veDocumento() === 0, 'empresa no ve un documento ajeno aunque conozca su identificador'))

console.log('\nAccesos cerrados')
await como('extintores', async () => ok(await cuenta('select 1 from public.instalaciones') === 0, 'código caducado no ve nada'))
await como('aguas', async () => ok(await cuenta('select 1 from public.instalaciones') === 0, 'usuario desactivado no ve nada'))

console.log('\nPartes')
await como('calor', async () => {
  await parteConTecnico(calefaccion, 'preventivo')
  const p = (await filas(`select autor_rol, autor_id, empresa_id from public.partes where descripcion = 'Prueba'`))[0]
  ok(p.autor_rol === 'tecnico' && p.autor_id && p.empresa_id, 'autor y empresa los pone la base de datos')
  ok(await falla(() => parteConTecnico(extintores, 'preventivo')), 'empresa no registra en una instalación ajena')
})
await como('calor', async () => ok(await falla(() => parteConTecnico(calefaccion, 'comprobacion')), 'empresa no registra comprobaciones'))
// Las empresas comparten código de acceso: su parte dice qué técnico lo ha hecho (#97).
await como('calor', async () => {
  let motivo = ''
  await db.exec('savepoint prueba')
  try { await parteSimple(calefaccion, 'preventivo') } catch (e) { motivo = e.message }
  await db.exec('rollback to savepoint prueba')
  ok(/Falta el nombre del técnico/.test(motivo), 'un parte de empresa sin técnico se rechaza, con un motivo que se entiende')
  ok(await falla(() => parteConTecnico(calefaccion, 'preventivo', '   ')), 'un técnico en blanco tampoco vale')
  const ayer = await dia('-1 day')
  await db.query(`insert into public.partes (edificio_id, instalacion_id, fecha, tipo, descripcion, tecnico, horas, materiales)
    values ($1, $2, $3, 'correctivo', 'Con todo', 'Técnico de Prueba', 1.5, '{Válvula de purga,Junta}')`, [edificio, calefaccion, ayer])
  const p = (await filas(`select fecha::text as fecha, tecnico, horas::text as horas, array_to_string(materiales, '|') as materiales
    from public.partes where descripcion = 'Con todo'`))[0]
  ok(p.fecha === ayer && p.tecnico === 'Técnico de Prueba' && p.horas === '1.50' && p.materiales === 'Válvula de purga|Junta',
    'un parte de empresa llega con fecha de ayer, técnico, horas y materiales')
  ok(await falla(() => db.query(`insert into public.partes (edificio_id, instalacion_id, fecha, tipo, descripcion, tecnico, horas)
    values ($1, $2, $3, 'correctivo', 'Prueba', 'Técnico de Prueba', -1)`, [edificio, calefaccion, hoy])), 'las horas no pueden ser negativas')
})
await como('admin', async () => ok(!await falla(() => parteSimple(extintores, 'preventivo')), 'la administración no necesita poner técnico'))
await como('guarda', async () => ok(!await falla(() => parteSimple(extintores, 'comprobacion')), 'la guarda no necesita poner técnico'))
{
  // Los partes históricos (#81) se cargan sin usuario, y los de empresa pueden no tener técnico.
  await db.exec('begin')
  let cargado = true
  try {
    await db.query(`insert into public.partes (edificio_id, instalacion_id, fecha, tipo, autor_rol, descripcion)
      values ($1, $2, $3, 'preventivo', 'tecnico', 'Histórico sin técnico')`, [edificio, calefaccion, await dia('-2 years')])
  } catch { cargado = false }
  await db.exec('rollback')
  ok(cargado, 'un parte histórico de empresa, cargado sin usuario, no necesita técnico')
}
await como('guarda', async () => ok(await falla(() => parteSimple(extintores, 'preventivo')), 'guarda no registra preventivos'))
// «Elemento nuevo» (#150): lo que se instala. Lo registran la administración y las empresas.
await como('calor', async () => {
  ok(!await falla(() => parteConTecnico(calefaccion, 'elemento-nuevo')), 'empresa registra un elemento nuevo en su instalación')
  ok(await falla(() => parteSimple(calefaccion, 'elemento-nuevo')), 'también con técnico: sin él, no')
})
await como('admin', async () => ok(!await falla(() => parteSimple(extintores, 'elemento-nuevo')), 'la administración registra un elemento nuevo'))
await como('guarda', async () => ok(await falla(() => parteSimple(extintores, 'elemento-nuevo')), 'guarda no registra elementos nuevos'))
await como('consulta', async () => ok(await falla(() => parteSimple(extintores, 'elemento-nuevo')), 'consulta tampoco'))
await como('admin', async () => ok(await falla(() => parteSimple(extintores, 'elemento')), 'un tipo que no está en la lista no entra, ni de la administración'))
// De qué empresa es un parte (#151): solo lo dice la administración. A una empresa se le pone la suya.
const contacto = nombre => id('contactos', 'nombre', nombre)
const deCalor = await contacto('Calor Ficticio SL'), deExtintores = await contacto('Extintores Ficticios SL'), deGuarda = await contacto('Guarda de Ejemplo')
const parteDeEmpresa = (inst, tipo, empresa) => db.query(
  `insert into public.partes (edificio_id, instalacion_id, fecha, tipo, descripcion, tecnico, empresa_id)
   values ($1, $2, $3, $4, 'De empresa', 'Técnico de Prueba', $5)`, [edificio, inst, hoy, tipo, empresa])
const empresaGuardada = async () => (await filas(`select autor_rol, empresa_id from public.partes where descripcion = 'De empresa'`))[0]
await como('admin', async () => {
  // Ni siquiera tiene que ser la empresa de la instalación: el mantenedor puede trabajar en cualquiera.
  await parteDeEmpresa(extintores, 'preventivo', deCalor)
  const p = await empresaGuardada()
  ok(p.empresa_id === deCalor && p.autor_rol === 'administrador', 'la administración dice de qué empresa es el parte, y consta que lo registró ella')
})
await como('admin', async () => {
  await parteDeEmpresa(extintores, 'preventivo', null)
  ok((await empresaGuardada()).empresa_id === null, 'la administración puede no poner empresa')
  ok(await falla(() => parteDeEmpresa(extintores, 'preventivo', cuentas.otro)), 'una empresa que no es de este edificio no entra')
})
await como('guarda', async () => {
  ok(await falla(() => parteDeEmpresa(extintores, 'comprobacion', deExtintores)), 'la guarda no puede decir que un parte es de una empresa')
  ok(await falla(() => parteDeEmpresa(extintores, 'comprobacion', deGuarda)), 'tampoco poner su propia ficha de contacto')
  ok(!await falla(() => parteDeEmpresa(extintores, 'comprobacion', null)), 'sin empresa, la guarda registra su parte como siempre')
})
await como('calor', async () => {
  await parteDeEmpresa(calefaccion, 'preventivo', deExtintores)
  ok((await empresaGuardada()).empresa_id === deCalor, 'si una empresa manda otra, queda la suya')
})
await como('guarda', async () => {
  await parteSimple(extintores, 'comprobacion', hoy, revGuarda)
})
await como('guarda', async () => ok(await falla(() => parteSimple(extintores, 'comprobacion', hoy, revAnual)), 'guarda no cierra revisiones de otro responsable'))
await como('guarda', async () => ok(await falla(() => parteSimple(calefaccion, 'comprobacion', hoy, revGuarda)), 'la revisión debe ser de esa instalación'))
await como('admin', async () => {
  const proxima = async rev => (await filas('select proxima::text as d from public.revisiones where id = $1', [rev]))[0].d
  const enUnAno = await dia('12 months')
  await parteSimple(extintores, 'preventivo', hoy, revAnual)
  const p1 = await proxima(revAnual)
  ok(p1 === enUnAno, `una revisión periódica pasa a ${p1}`)
  await parteSimple(extintores, 'preventivo', await dia('-1 month'), revAnual)
  ok(await proxima(revAnual) === enUnAno, 'un parte atrasado no retrocede la revisión')
  const indicada = await dia('11 months')
  await parteSimple(calefaccion, 'preventivo', hoy, revCaldera, indicada)
  ok(await proxima(revCaldera) === indicada, 'sin periodicidad usa la fecha indicada')
})
// Un móvil con el reloj mal no puede dejar una revisión parada en el futuro (#94).
await como('guarda', async () => {
  // Si se rechaza, la revisión no se mueve: el parte no llega a existir.
  let motivo = ''
  await db.exec('savepoint prueba')
  try { await parteSimple(extintores, 'comprobacion', await dia('1 year'), revGuarda) } catch (e) { motivo = e.message }
  await db.exec('rollback to savepoint prueba')
  ok(/posterior a hoy\. Revisa la fecha del móvil/.test(motivo), 'un parte con fecha futura se rechaza, con un motivo que se entiende')
  const pasadoManana = await dia('2 days'), manana = await dia('1 day')
  ok(await falla(() => parteSimple(extintores, 'comprobacion', pasadoManana)), 'pasado mañana tampoco vale')
  // Mañana sí: la base de datos va en hora universal, y en España ya es mañana desde las 23:00 o las 22:00.
  ok(!await falla(() => parteSimple(extintores, 'comprobacion', manana)), 'un parte con fecha de mañana se admite, por la diferencia de hora')
})
await como('guarda', async () => {
  const ident = '88888888-8888-4888-8888-888888888888'
  const envio = `insert into public.partes (id, edificio_id, instalacion_id, fecha, tipo, descripcion)
    values ('${ident}', '${edificio}', '${extintores}', '${hoy}', 'comprobacion', 'Reenvío') on conflict (id) do nothing`
  await db.query(envio); await db.query(envio)
  ok(await cuenta(`select 1 from public.partes where id = '${ident}'`) === 1, 'reenviar un parte no lo duplica')
  ok(await falla(() => db.query(`update public.partes set descripcion = 'x'`)), 'un parte no se cambia')
  ok(await falla(() => db.query(`delete from public.partes`)), 'un parte no se borra')
})

console.log('\nDocumentos')
const archivar = (i, inst) => filas(`select public.registrar_documento(
  $1, 'certificado', 'Prueba', '2026-11-06', 'Emisor', $2, 'a.pdf', repeat('a', 64), $3::uuid[]) as id`,
  [i, `documentos/2026/${i}.pdf`, inst])
const d1 = '99999999-9999-4999-8999-999999999991'
await como('calor', async () => {
  await archivar(d1, [calefaccion])
  ok(await cuenta('select 1 from public.documentos where id = $1', [d1]) === 1, 'empresa archiva en su instalación')
  await archivar(d1, [calefaccion])
  ok(await cuenta('select 1 from public.documento_instalaciones where documento_id = $1', [d1]) === 1, 'repetir no duplica los enlaces')
  // El mismo identificador con otra huella es otro archivo: no se da por bueno.
  ok(await falla(() => filas(`select public.registrar_documento(
    $1, 'certificado', 'Otra', '2026-11-06', 'Emisor', $2, 'b.pdf', repeat('b', 64), $3::uuid[])`,
    [d1, `documentos/2026/${d1}.pdf`, [calefaccion]])), 'un identificador repetido con otra huella no vale')
  ok((await filas('select titulo from public.documentos where id = $1', [d1]))[0].titulo === 'Prueba', 'la ficha de antes no cambia')
  ok(await falla(() => archivar('99999999-9999-4999-8999-999999999992', [extintores])), 'empresa no archiva en otra instalación')
})
await como('calor', async () => ok(await falla(() => archivar('99999999-9999-4999-8999-999999999993', [])), 'empresa no archiva sin instalación'))
await como('calor', async () => ok(await falla(() => archivar('99999999-9999-4999-8999-999999999995', null)), 'empresa no archiva con la lista vacía'))
await como('guarda', async () => ok(await falla(() => archivar('99999999-9999-4999-8999-999999999994', [extintores])), 'guarda no archiva'))
await como('guarda', async () => ok(await falla(() => db.query(`insert into public.documentos (edificio_id,tipo_id,titulo,fecha,ruta,nombre_original,sha256) values ('${edificio}','otro','x','2026-01-01','r','n',repeat('a',64))`)), 'nadie inserta documentos directamente'))
// Una ficha solo apunta a su propio documento. Si no, la función de archivos entregaría otro archivo del repositorio.
const d6 = '99999999-9999-4999-8999-999999999996'
const archivarEn = ruta => filas(`select public.registrar_documento(
  $1, 'certificado', 'Prueba', '2026-11-06', 'Emisor', $2, 'a.pdf', repeat('a', 64), $3::uuid[]) as id`,
  [d6, ruta, [calefaccion]])
for (const ruta of [
  'indice/documentos.csv', 'README.md', `fotos/2026/${d6}.jpg`, `documentos/2026/${d1}.pdf`, `documentos/2026/../../indice/${d6}.pdf`,
  // Con el nombre legible (#77): lo de delante del identificador tiene una forma fija.
  `documentos/2026/2026-11-06_certificado_${d1}.pdf`, `documentos/2026/certificado_${d6}.pdf`,
  `documentos/2026/2026-11-06_Certificado_${d6}.pdf`, `documentos/2026/2026-11-06_certificado_../../indice_${d6}.pdf`,
  `documentos/2026/2026-11-06_a_b_c_${d6}.pdf`,
]) {
  await como('calor', async () => ok(await falla(() => archivarEn(ruta)), `empresa no archiva una ficha con la ruta ${ruta}`))
}
await como('calor', async () => {
  await archivarEn(`documentos/2026/${d6}.docx`)
  ok(await cuenta('select 1 from public.documentos where id = $1', [d6]) === 1, 'se archiva un documento que no es PDF')
})
// El nombre legible (#77), con y sin descripción. Cada uno con su identificador: si uno fallara, no arrastraría al otro.
for (const [d, nombre] of [
  ['99999999-9999-4999-8999-999999999997', 'certificado_revision-de-la-caldera_'],
  ['99999999-9999-4999-8999-999999999998', 'certificado_'],
]) {
  await como('calor', async () => {
    await filas(`select public.registrar_documento(
      $1, 'certificado', 'Prueba', '2026-11-06', 'Emisor', $2, 'a.pdf', repeat('a', 64), $3::uuid[]) as id`,
      [d, `documentos/2026/2026-11-06_${nombre}${d}.pdf`, [calefaccion]])
    ok(await cuenta('select 1 from public.documentos where id = $1', [d]) === 1, `se archiva con el nombre legible 2026-11-06_${nombre}<id>.pdf`)
  })
}
const doc = await id('documentos', 'titulo', 'Revisión anual de extintores')
await como('admin', async () => {
  await db.query('update public.documentos set eliminado_en = now() where id = $1', [doc])
  ok(await cuenta('select 1 from public.documentos where eliminado_en is not null') === 1, 'admin ve la papelera')
  ok(await cuenta(`select 1 from public.actividad where accion = 'papelera'`) === 1, 'la papelera queda anotada')
  ok(await falla(() => db.query(`update public.documentos set ruta = 'otra' where id = $1`, [doc])), 'la ruta no se cambia')
  ok(await falla(() => db.query('delete from public.documentos where id = $1', [doc])), 'un documento no se borra desde la aplicación')
}, { guardar: true })
await como('guarda', async () => ok(await cuenta('select 1 from public.documentos') === 11, 'lo eliminado desaparece para el resto'))
await como('admin', async () => { await db.query('update public.documentos set eliminado_en = null where id = $1', [doc]) }, { guardar: true })

await como('admin', async () => {
  ok(await falla(() => db.query(`update public.edificios set repositorio = 'otra/org'`)), 'el repositorio no se cambia')
  await parteSimple(extintores, 'preventivo', hoy, revAnual)
  await db.query('delete from public.revisiones where id = $1', [revAnual])
  ok(await cuenta(`select 1 from public.partes where descripcion = 'Prueba' and revision_id is null`) === 1, 'borrar una revisión conserva sus partes')
})

console.log('\nInstalaciones desde la aplicación')
// Sin `returning id`, como la aplicación: devolver la fila nueva exige poder leerla, y veo_instalacion
// la busca en la tabla, donde dentro de la misma orden todavía no está.
const nuevaInstalacion = async nombre => {
  const id = crypto.randomUUID()
  await db.query(`insert into public.instalaciones (id, edificio_id, nombre, tipo_id, estado)
    values ($1, $2, $3, 'electricidad', 'activa')`, [id, edificio, nombre])
  return id
}
for (const quien of ['consulta', 'guarda', 'calor']) {
  await como(quien, async () => ok(await falla(() => nuevaInstalacion('Grupo electrógeno')), `${quien} no da de alta instalaciones`))
}
await como('admin', async () => {
  const id = await nuevaInstalacion('Grupo electrógeno')
  await db.query(`insert into public.revisiones (edificio_id, instalacion_id, descripcion, periodicidad_meses) values ($1, $2, 'Prueba', 12)`, [edificio, id])
  ok(!await falla(() => db.query('update public.instalaciones set estado = $1, marca = $2 where id = $3', ['fuera-de-servicio', 'Marca Ficticia', id])),
    'la administración cambia una instalación')
  ok(await falla(() => nuevaInstalacion('Grupo electrógeno')), 'no se repite el nombre de una instalación')
  await db.query('delete from public.instalaciones where id = $1', [id])
  ok(await cuenta('select 1 from public.revisiones where instalacion_id = $1', [id]) === 0,
    'borrar una instalación sin documentos ni partes borra también sus revisiones previstas')
})
await como('admin', async () => {
  ok(await falla(() => db.query('delete from public.instalaciones where id = $1', [extintores])), 'una instalación con partes no se borra')
  const id = await nuevaInstalacion('Cuadro secundario')
  const documento = (await filas('select id from public.documentos limit 1'))[0].id
  await db.query('insert into public.documento_instalaciones (edificio_id, documento_id, instalacion_id) values ($1, $2, $3)', [edificio, documento, id])
  ok(await falla(() => db.query('delete from public.instalaciones where id = $1', [id])), 'una instalación con documentos no se borra')
})

console.log('\nRevisiones desde la aplicación')
// Como la aplicación: sin `returning`, y con la próxima fecha ya calculada.
const nuevaRevision = (instalacion, descripcion, proxima) => db.query(
  `insert into public.revisiones (edificio_id, instalacion_id, descripcion, periodicidad_meses, proxima)
    values ($1, $2, $3, 12, $4)`, [edificio, instalacion, descripcion, proxima])
// Cada cuenta prueba con una revisión que sí ve: la empresa, con la de su propia instalación.
for (const [quien, instalacion, revision] of [['consulta', extintores, revGuarda], ['guarda', extintores, revGuarda], ['calor', calefaccion, revCaldera]]) {
  await como(quien, async () => {
    ok(await falla(() => nuevaRevision(instalacion, 'Prueba', hoy)), `${quien} no da de alta revisiones`)
    ok((await filas(`update public.revisiones set descripcion = 'x' where id = $1 returning id`, [revision])).length === 0,
      `${quien} no cambia revisiones`)
    ok((await filas('delete from public.revisiones where id = $1 returning id', [revision])).length === 0, `${quien} no borra revisiones`)
  })
}
await como('admin', async () => {
  await nuevaRevision(calefaccion, 'Revisión de prueba', await dia('10 days'))
  const nueva = await id('revisiones', 'descripcion', 'Revisión de prueba')
  ok(await cuenta('select 1 from public.avisos where referencia_id = $1', [nueva]) === 1,
    'una revisión nueva que vence en 10 días sale en los avisos de Inicio')
  ok((await filas(`update public.revisiones set fuente = 'Norma ficticia', verificado = true where id = $1 returning id`, [nueva])).length === 1,
    'la administración cambia una revisión')
  const partes = await cuenta('select 1 from public.partes')
  const suyos = (await filas('select id from public.partes where revision_id = $1', [revGuarda])).map(p => p.id)
  ok((await filas('delete from public.revisiones where id = $1 returning id', [revGuarda])).length === 1, 'la administración borra una revisión')
  ok(suyos.length > 0 && await cuenta('select 1 from public.partes') === partes
    && await cuenta('select 1 from public.partes where id = any($1) and revision_id is null', [suyos]) === suyos.length,
    'al borrar una revisión, sus partes se quedan, sin el enlace a ella')
})
// Una instalación fuera de servicio no avisa de sus revisiones; al volver a «Activa», sí (#116).
await como('admin', async () => {
  const deLaCalefaccion = () => cuenta(`select 1 from public.avisos where clase = 'revision' and instalacion_id = $1`, [calefaccion])
  ok(await deLaCalefaccion() > 0, 'la calefacción, activa, avisa de sus revisiones')
  await db.query('update public.instalaciones set estado = $1 where id = $2', ['fuera-de-servicio', calefaccion])
  ok(await deLaCalefaccion() === 0, 'fuera de servicio, no avisa de sus revisiones')
  await db.query('update public.instalaciones set estado = $1 where id = $2', ['activa', calefaccion])
  ok(await deLaCalefaccion() > 0, 'al volver a «Activa», avisa otra vez')
})

console.log('\nEmpresas y personas desde la aplicación')
// Como la aplicación: sin `returning`.
const nuevoContacto = nombre => db.query(`insert into public.contactos (edificio_id, tipo, nombre, rol) values ($1, 'empresa', $2, 'mantenedora')`,
  [edificio, nombre])
const calor = await id('contactos', 'nombre', 'Calor Ficticio SL')
const guardaContacto = await id('contactos', 'nombre', 'Guarda de Ejemplo')
// Cada cuenta prueba con un contacto que sí ve: la empresa, consigo misma.
for (const [quien, contacto] of [['consulta', calor], ['guarda', guardaContacto], ['calor', calor]]) {
  await como(quien, async () => {
    ok(await falla(() => nuevoContacto('Pinturas Ficticias SL')), `${quien} no da de alta empresas ni personas`)
    ok((await filas(`update public.contactos set telefono = '600 000 000' where id = $1 returning id`, [contacto])).length === 0,
      `${quien} no cambia empresas ni personas`)
    ok((await filas('delete from public.contactos where id = $1 returning id', [contacto])).length === 0, `${quien} no borra empresas ni personas`)
  })
}
await como('admin', async () => {
  await nuevoContacto('Pinturas Ficticias SL')
  const nuevo = await id('contactos', 'nombre', 'Pinturas Ficticias SL')
  ok((await filas(`update public.contactos set rol = 'otro', email = 'pinturas@example.com' where id = $1 returning id`, [nuevo])).length === 1,
    'la administración cambia una empresa')
  ok((await filas('delete from public.contactos where id = $1 returning id', [nuevo])).length === 1, 'la administración borra una empresa sin uso')
  ok(await falla(() => db.query('delete from public.contactos where id = $1', [calor])), 'una empresa que mantiene una instalación no se borra')
  ok(await falla(() => db.query('delete from public.contactos where id = $1', [guardaContacto])), 'un contacto con una cuenta para entrar no se borra')
})

console.log('\nTipos de documento desde la aplicación')
// Como la aplicación: sin `returning`, y el identificador lo pone la base de datos.
const nuevoTipo = nombre => db.query('insert into public.tipos_documento (edificio_id, nombre) values ($1, $2)', [edificio, nombre])
await como('admin', () => nuevoTipo('Registro de legionela'), { guardar: true })
const propio = await id('tipos_documento', 'nombre', 'Registro de legionela')
for (const quien of ['consulta', 'guarda', 'calor']) {
  await como(quien, async () => {
    ok(await falla(() => nuevoTipo('Libro de visitas')), `${quien} no añade tipos de documento`)
    ok((await filas(`update public.tipos_documento set nombre = 'x' where id = $1 returning id`, [propio])).length === 0,
      `${quien} no cambia tipos de documento`)
    ok((await filas('delete from public.tipos_documento where id = $1 returning id', [propio])).length === 0, `${quien} no borra tipos de documento`)
  })
}
await como('admin', async () => {
  ok(await falla(() => nuevoTipo('Registro de legionela')), 'no hay dos tipos propios con el mismo nombre')
  ok((await filas(`update public.tipos_documento set nombre = 'Registro de legionela y ACS' where id = $1 returning id`, [propio])).length === 1,
    'la administración renombra un tipo propio')
  ok((await filas(`update public.tipos_documento set nombre = 'x' where id = 'certificado' returning id`)).length === 0, 'un tipo de serie no se cambia')
  ok((await filas(`delete from public.tipos_documento where id = 'factura' returning id`)).length === 0, 'un tipo de serie no se borra')
  await db.query('update public.documentos set tipo_id = $1 where id = $2', [propio, doc])
  ok(await cuenta('select 1 from public.documentos where tipo_id = $1', [propio]) === 1
    && await falla(() => db.query('delete from public.tipos_documento where id = $1', [propio])), 'un tipo con documentos no se borra')
})
await como('admin', async () => {
  ok((await filas('delete from public.tipos_documento where id = $1 returning id', [propio])).length === 1, 'la administración borra un tipo propio sin documentos')
}, { guardar: true })

console.log('\nTipo de documento por su nombre')
// tipo_documento_para (#137): el tipo que se llama así y, si no está, uno nuevo del edificio.
const tipoPara = async nombre => (await filas('select public.tipo_documento_para($1) as id', [nombre]))[0].id
const cuantosTipos = () => cuenta('select 1 from public.tipos_documento')
/** El código del error, o '' si no falla. Así se sabe que falla por lo que se comprueba y no por otra cosa. */
async function codigo(fn) {
  await db.exec('savepoint prueba_codigo')
  try { await fn(); await db.exec('release savepoint prueba_codigo'); return '' }
  catch (e) { await db.exec('rollback to savepoint prueba_codigo'); return e.code }
}
await como('admin', async () => {
  const antes = await cuantosTipos()
  ok(await tipoPara('CERTIFICADO') === 'certificado' && await tipoPara(' poliza  de seguro ') === 'poliza-seguro',
    'un tipo de serie se encuentra sin distinguir mayúsculas, tildes ni espacios')
  ok(await cuantosTipos() === antes, 'y no se crea otro')
  ok(await tipoPara(' Memoria  técnica ') === 'memoria-tecnica', 'un tipo que falta se crea, con identificador legible')
  ok(await cuenta(`select 1 from public.tipos_documento where id = 'memoria-tecnica' and nombre = 'Memoria técnica' and edificio_id = $1`, [edificio]) === 1,
    'es del edificio, y su nombre se guarda como se escribió, sin espacios de más')
  ok(await tipoPara('MEMORIA TECNICA') === 'memoria-tecnica' && await cuantosTipos() === antes + 1, 'el mismo nombre dos veces da el mismo tipo')
}, { guardar: true })
await como('admin', async () => {
  // Como los que ya se han creado en Configuración: su identificador es un UUID.
  await nuevoTipo('Libro de visitas')
  ok(await tipoPara('libro de visitas') === await id('tipos_documento', 'nombre', 'Libro de visitas'), 'encuentra un tipo propio creado en Configuración')
  // Al cambiar el nombre de un tipo, su identificador no cambia: sigue ocupado.
  await db.query(`update public.tipos_documento set nombre = 'Memoria de la obra' where id = 'memoria-tecnica'`)
  ok(await tipoPara('Memoria técnica') === 'memoria-tecnica-2', 'si el identificador ya está ocupado, lleva un número')
  // Las mismas reglas que limpiar() en functions/_compartido/nombres.ts, que pone nombre a los archivos.
  ok(await tipoPara('Revisión nº 3 (caldera)') === 'revision-no-3-caldera', 'el identificador solo lleva a-z, 0-9 y guiones')
  const largo = await tipoPara('Certificado de la instalación de protección contra el rayo')
  ok(largo === 'certificado-de-la-instalacion-de', `un nombre largo da un identificador de 40 caracteres como mucho, sin partir palabras (${largo})`)
  await db.query(`select public.registrar_documento('88888888-8888-4888-8888-888888888841', 'memoria-tecnica-2', 'Memoria ficticia', $1, '',
    'documentos/2026/2026-01-01_memoria-tecnica-2_ficticia_88888888-8888-4888-8888-888888888841.pdf', 'memoria.pdf', repeat('d', 64), '{}'::uuid[])`, [hoy])
  ok(await cuenta(`select 1 from public.documentos where tipo_id = 'memoria-tecnica-2'`) === 1, 'un documento se registra con el tipo nuevo')
})
await como('admin', async () => {
  for (const [nombre, que] of [[null, 'sin nombre'], ['   ', 'con el nombre en blanco'], ['¿?', 'sin letras ni números'], ['a'.repeat(101), 'de más de 100 caracteres']]) {
    ok(await codigo(() => tipoPara(nombre)) === '22023', `no se crea un tipo ${que}`)
  }
})
// Ni para crear uno ni para buscar uno que ya está.
for (const quien of ['consulta', 'guarda', 'calor', 'otro', 'anon']) {
  await como(quien, async () => {
    ok(await codigo(() => tipoPara('Acta de la junta')) === '42501' && await codigo(() => tipoPara('Certificado')) === '42501',
      `${quien} no usa tipo_documento_para`)
  })
}

console.log('\nFicha del edificio desde la aplicación')
for (const quien of ['consulta', 'guarda', 'calor']) {
  await como(quien, async () => {
    ok((await filas(`update public.edificios set notas = 'x' where id = $1 returning id`, [edificio])).length === 0, `${quien} no cambia la ficha del edificio`)
  })
}
await como('admin', async () => {
  ok((await filas(`update public.edificios set nombre = 'Albergue Renombrado (ficticio)', capacidad_personas = 42, temporada_apertura = null
    where id = $1 returning id`, [edificio])).length === 1, 'la administración cambia la ficha del edificio')
  ok(await falla(() => db.query(`update public.edificios set codigo_postal = '3100' where id = $1`, [edificio])), 'un código postal sin sus 5 cifras no se guarda')
  ok(await falla(() => db.query(`update public.edificios set capacidad_personas = -1 where id = $1`, [edificio])), 'una capacidad negativa no se guarda')
  ok(await falla(() => db.query(`update public.edificios set municipio = null where id = $1`, [edificio])), 'el municipio no se deja vacío')
})

console.log('\nUsuarios')
await como('admin', async () => {
  ok(await falla(() => db.query(`update public.usuarios set activo = false where perfil = 'admin'`)), 'no se puede dejar el edificio sin administración')
})
// Una caducidad pasada deja sin acceso igual que desactivar la cuenta.
await como('admin', async () => {
  ok(await falla(() => db.query(`update public.usuarios set acceso_caduca = current_date - 1 where perfil = 'admin'`)),
    'la última persona administradora no se queda con el acceso caducado')
})
await como('admin', async () => {
  await db.query(`insert into public.usuarios (edificio_id, nombre, perfil, acceso_caduca)
    values ($1, 'Administración caducada', 'admin', current_date - 1)`, [edificio])
  ok(await falla(() => db.query(`update public.usuarios set activo = false where nombre = 'Administración de Ejemplo'`)),
    'una administradora con el acceso caducado no cuenta como otra')
})
await como('admin', async () => {
  await db.query(`insert into public.usuarios (edificio_id, nombre, perfil) values ($1, 'Otra administración', 'admin')`, [edificio])
  ok(!await falla(() => db.query(`update public.usuarios set acceso_caduca = current_date - 1 where nombre = 'Administración de Ejemplo'`)),
    'con otra administradora en vigor, sí se puede poner caducidad')
})
await como('admin', async () => ok(await falla(() => db.query(`update public.usuarios set auth_id = null where perfil = 'guarda'`)), 'no se cambia el enlace de la sesión'))
// En esto se apoya la función «usuarios»: la ficha se crea con la sesión de quien invita.
const nueva = '88888888-8888-4888-8888-888888888888'
await db.query('insert into auth.users values ($1)', [nueva])
const invitar = () => db.query(`insert into public.usuarios (edificio_id, auth_id, nombre, email, perfil)
  values ($1, $2, 'Persona invitada', 'invitada@example.com', 'consulta')`, [edificio, nueva])
await como('admin', async () => ok(!await falla(invitar), 'la administración da de alta a una persona con su cuenta'))
for (const quien of ['consulta', 'guarda', 'calor', 'otro', 'anon']) {
  await como(quien, async () => ok(await falla(invitar), `${quien} no da de alta a nadie`))
}
await como('guarda', async () => {
  await db.query(`update public.usuarios set perfil = 'admin' where perfil = 'guarda'`).catch(() => {})
  ok(await cuenta(`select 1 from public.usuarios where perfil = 'admin'`) === 0, 'guarda no se hace administrador')
})

console.log('\nDos edificios')
await db.exec(`
  insert into public.edificios (id, nombre, tipo, municipio, provincia, repositorio)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Otro', 'otro', 'M', 'P', 'ejemplo/otro');
  insert into public.instalaciones (id, edificio_id, nombre, tipo_id, estado)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Otra', 'gas', 'activa');
  insert into public.tipos_documento (id, edificio_id, nombre)
    values ('propio-otro', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Propio');
`)
await como('admin', async () => {
  ok(await cuenta('select 1 from public.instalaciones where edificio_id = $1', ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']) === 0, 'no ve otro edificio')
  ok(await cuenta('select 1 from public.tipos_documento where id = $1', ['propio-otro']) === 0, 'no ve tipos de otro edificio')
  ok(await falla(() => parteSimple('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'preventivo')), 'no registra en otro edificio')
})
await como('admin', async () => {
  ok(await tipoPara('Propio') === 'propio', 'un nombre que solo tiene otro edificio da un tipo nuevo, no el suyo')
})
await como('otro', async () => {
  // Una administradora del otro edificio, solo para esta prueba: se deshace al terminar.
  await db.exec('reset role')
  await db.query(`insert into public.usuarios (edificio_id, auth_id, nombre, perfil)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', $1, 'Administración de Otro', 'admin')`, [cuentas.otro])
  await db.exec('set local role authenticated')
  ok(await cuenta(`select 1 from public.tipos_documento where id = 'memoria-tecnica'`) === 0, 'otro edificio no ve el tipo creado en este')
  ok(await tipoPara('Memoria técnica') === 'memoria-tecnica-2', 'y si crea uno con el mismo nombre, es suyo y lleva un número')
})
await como('admin', async () => ok(await falla(() => db.query(`update public.documentos set tipo_id = 'propio-otro' where id = $1`, [doc])), 'no usa tipos de otro edificio'))
await como('admin', async () => ok(await falla(() => db.query(`insert into public.instalaciones (edificio_id, nombre, tipo_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','x','gas')`)), 'no crea datos en otro edificio'))

console.log('\nConsultas preparadas')
await como('admin', async () => {
  const av = (await filas('select clase, estado, titulo from public.avisos'))
    .map(a => `${a.clase} ${a.estado}: ${a.titulo}`)
  const esperados = [
    'documento vencido: Contrato de calefacción',
    'documento pronto: Póliza de seguro',
    'revision vencido: Mantenimiento de generadores y equipos',
    'revision pronto: Revisión de extintores y equipos por el titular',
  ]
  for (const e of esperados) ok(av.includes(e), `aviso ${e}`)
  ok(av.length === esperados.length, `no hay más avisos que esos (${av.length})`)
})
// Cada aviso trae su instalación (#111).
await como('admin', async () => {
  const de = async titulo => (await filas('select instalacion_id, instalacion from public.avisos where titulo = $1', [titulo]))[0]
  const revision = await de('Mantenimiento de generadores y equipos')
  ok(revision.instalacion_id === calefaccion && revision.instalacion === 'Calefacción y agua caliente',
    'un aviso de revisión trae su instalación')
  const contrato = await de('Contrato de calefacción')
  ok(contrato.instalacion_id === null && contrato.instalacion === 'Calefacción y agua caliente',
    'un aviso de documento trae el nombre de su instalación, sin identificador')
  ok((await de('Póliza de seguro')).instalacion === null, 'un documento de todo el edificio no trae instalación')
})
{
  // Un documento de dos instalaciones. Va en una sola transacción, que se deshace al final:
  // lo archiva la administración y lo mira la empresa de una de las dos.
  const dosInstalaciones = '99999999-9999-4999-8999-999999999999'
  const ser = c => db.exec(`set local request.jwt.claims = '${JSON.stringify({ sub: cuentas[c], role: 'authenticated' })}'; set local role authenticated`)
  const nombres = async () => (await filas('select instalacion from public.avisos where referencia_id = $1', [dosInstalaciones]))[0]?.instalacion
  await db.exec('begin')
  try {
    await ser('admin')
    await archivar(dosInstalaciones, [calefaccion, extintores])
    await db.query('update public.documentos set caduca = current_date + 10 where id = $1', [dosInstalaciones])
    ok(await nombres() === 'Calefacción y agua caliente, Protección contra incendios',
      'un aviso de un documento de dos instalaciones trae los dos nombres')
    await ser('calor')
    ok(await nombres() === 'Calefacción y agua caliente', 'la empresa solo ve el nombre de su instalación en el aviso')
  } finally {
    await db.exec('rollback')
  }
}

console.log('\nHuecos')
const huecos = async () => (await filas('select instalacion, falta from public.huecos order by 1, 2'))
  .map(h => `${h.instalacion}: ${h.falta}`)
const huecosEsperados = [
  'Agua de consumo: Certificado',
  'Calefacción y agua caliente: Certificado',
  'Cubierta y fachada: Informe',
  'Instalación eléctrica: Contrato de mantenimiento',
  'Protección contra incendios: Acta de inspección',
  'Saneamiento: Contrato de mantenimiento',
  'Saneamiento: Informe',
]
await como('admin', async () => {
  const hu = await huecos()
  ok(hu.join('|') === huecosEsperados.join('|'), `el albergue tiene los ${huecosEsperados.length} huecos esperados (${hu.length})`)

  // Un documento en la papelera ya no cubre su hueco. Al recuperarlo, vuelve a cubrirlo.
  const inspeccion = await id('documentos', 'titulo', 'Inspección de baja tensión')
  const nuevo = 'Instalación eléctrica: Acta de inspección'
  await db.query('update public.documentos set eliminado_en = now() where id = $1', [inspeccion])
  ok((await huecos()).includes(nuevo), 'un documento en la papelera vuelve a contar como hueco')
  await db.query('update public.documentos set eliminado_en = null where id = $1', [inspeccion])
  ok(!(await huecos()).includes(nuevo), 'al recuperarlo deja de ser un hueco')
})

console.log('\nExportación del índice')
// Como la función «exportar», con la clave de servicio. Deshace al terminar.
async function comoServicio(fn) {
  await db.exec('begin')
  try { await db.exec('set local role service_role'); return await fn() }
  finally { await db.exec('rollback') }
}
const exportar = async () => Object.fromEntries((await filas('select archivo, contenido from public.exportar_indice($1)', [edificio]))
  .map(f => [f.archivo, f.contenido]))
const lineas = texto => texto.split('\r\n').slice(0, -1)

await como('admin', async () => ok(await falla(() => exportar()), 'la administración no puede llamar a exportar_indice'))
await como('anon', async () => ok(await falla(() => exportar()), 'sin sesión no se puede llamar a exportar_indice'))
await comoServicio(async () => {
  const indice = await exportar()
  ok(Object.keys(indice).sort().join() === 'indice/documentos.csv,indice/instalaciones.csv,indice/partes.csv,indice/revisiones.csv',
    'exporta los cuatro CSV a indice/')
  // La marca BOM se mira dentro de la base de datos: al pasar a JavaScript, PGlite la quita del principio.
  for (const archivo of Object.keys(indice)) {
    const plantilla = readFileSync(join(base, '..', 'plantilla-edificio', archivo), 'utf8').replace(/^﻿/, '')
    ok(indice[archivo].replace(/^﻿/, '').startsWith(plantilla), `${archivo} lleva la cabecera de la plantilla, con \\r\\n`)
  }
  ok(await cuenta(`select 1 from public.exportar_indice($1) where left(contenido, 1) = chr(65279) and right(contenido, 2) = e'\\r\\n'`, [edificio]) === 4,
    'los cuatro llevan la marca BOM, para Excel, y acaban en salto de línea')
  ok(lineas(indice['indice/documentos.csv']).length === 13, 'documentos.csv: cabecera y 12 documentos')
  ok(lineas(indice['indice/instalaciones.csv']).length === 7, 'instalaciones.csv: cabecera y 6 instalaciones')
  ok(lineas(indice['indice/revisiones.csv']).length === 5, 'revisiones.csv: cabecera y 4 revisiones')
  ok(lineas(indice['indice/partes.csv']).length === 21, 'partes.csv: cabecera y 20 partes')
  ok(!indice['indice/instalaciones.csv'].includes('\r\nOtra;'), 'no lleva las instalaciones de otro edificio')
  ok(JSON.stringify(await exportar()) === JSON.stringify(indice), 'dos exportaciones seguidas salen iguales: sin cambios, no hay commit')

  await db.query(`update public.documentos set eliminado_en = now() where id = $1`, [doc])
  ok(lineas((await exportar())['indice/documentos.csv']).length === 12, 'un documento en la papelera no sale en el índice')

  await db.query(`update public.instalaciones set notas = 'Llave en la caja; la "pequeña"' where id = $1`, [calefaccion])
  await db.query(`update public.instalaciones set marca = '=HIPERVINCULO("x")' where id = $1`, [extintores])
  const inst = (await exportar())['indice/instalaciones.csv']
  ok(inst.includes(';"Llave en la caja; la ""pequeña"""\r\n'), 'un texto con punto y coma o comillas va entre comillas')
  ok(inst.includes(`;"'=HIPERVINCULO(""x"")";`), 'un texto que empieza por = lleva un apóstrofo delante, para que Excel no lo tome por fórmula')
})
{
  // El tipo de un parte sale en minúsculas, y «elemento nuevo», sin guion (#150). El parte se guarda sin usuario, y se exporta con la clave de servicio.
  await db.exec('begin')
  try {
    await db.query(`insert into public.partes (edificio_id, instalacion_id, fecha, tipo, autor_rol, descripcion)
      values ($1, $2, $3, 'elemento-nuevo', 'tecnico', 'Batería nueva')`, [edificio, calefaccion, hoy])
    await db.exec('set local role service_role')
    const tipos = lineas((await exportar())['indice/partes.csv']).slice(1).map(l => l.split(';')[2])
    ok(tipos.filter(t => t === 'elemento nuevo').length === 1, 'un elemento nuevo sale con su nombre en partes.csv')
    ok(tipos.filter(t => ['preventivo', 'correctivo', 'inspeccion', 'urgencia', 'comprobacion'].includes(t)).length === 20, 'y los demás tipos salen como antes')
  } catch (e) { ok(false, `un elemento nuevo sale con su nombre en partes.csv: ${e.message}`) }
  await db.exec('rollback')
}

{
  // Un parte de la administración con empresa (#151) dice las dos cosas: quién lo registró y de qué empresa es.
  await db.exec('begin')
  try {
    await db.query(`insert into public.partes (edificio_id, instalacion_id, fecha, tipo, autor_rol, empresa_id, descripcion)
      values ($1, $2, $3, 'preventivo', 'administrador', $4, 'Limpieza del quemador')`, [edificio, calefaccion, hoy, deCalor])
    await db.exec('set local role service_role')
    const linea = lineas((await exportar())['indice/partes.csv']).find(l => l.includes('Limpieza del quemador'))
    ok(linea?.includes(';preventivo;administrador;Calor Ficticio SL;'), 'partes.csv dice quién lo registró y de qué empresa es')
  } catch (e) { ok(false, `partes.csv dice quién lo registró y de qué empresa es: ${e.message}`) }
  await db.exec('rollback')
}

console.log('\nFotos de los partes')
// Va al final porque guarda un parte: antes cambiaría los recuentos de la exportación.
const parteConFotos = '88888888-8888-4888-8888-888888888801'
const foto1 = '88888888-8888-4888-8888-888888888811'
const foto2 = '88888888-8888-4888-8888-888888888812'
const rutaFoto = f => `fotos/2026/${f}.jpg`
const ponerFoto = (f, ruta = rutaFoto(f), p = parteConFotos) => db.query(
  `insert into public.parte_fotos (id, edificio_id, parte_id, ruta, sha256) values ($1, $2, $3, $4, repeat('c', 64))`,
  [f, edificio, p, ruta])
const puedoAdjuntar = async (p = parteConFotos) => (await filas('select public.puedo_adjuntar_foto($1) as si', [p]))[0].si

await como('guarda', async () => {
  await db.query(`insert into public.partes (id, edificio_id, instalacion_id, fecha, tipo, descripcion)
    values ($1, $2, $3, $4, 'comprobacion', 'Con fotos')`, [parteConFotos, edificio, extintores, hoy])
  ok(await puedoAdjuntar() === true, 'quien escribió el parte puede adjuntarle fotos')
  await ponerFoto(foto1)
  ok(await cuenta('select 1 from public.parte_fotos where id = $1', [foto1]) === 1, 'y la foto queda apuntada')
  // El nombre legible (#77), con la instalación y sin ella (fotos sin parte, #82).
  for (const [f, nombre] of [['88888888-8888-4888-8888-888888888813', `${hoy}_extintores_`], ['88888888-8888-4888-8888-888888888814', `${hoy}_`]]) {
    await ponerFoto(f, `fotos/2026/${nombre}${f}.jpg`)
    ok(await cuenta('select 1 from public.parte_fotos where id = $1', [f]) === 1, `una foto se apunta con el nombre legible ${nombre.replace(hoy, '<fecha>')}<id>.jpg`)
  }
}, { guardar: true })
await como('guarda', async () => {
  // Cada caso con su propio identificador: si uno entrara por error, no haría fallar a los siguientes.
  const rutas = [
    f => rutaFoto(foto1),
    f => 'indice/partes.csv',
    f => `documentos/2026/${f}.pdf`,
    f => `fotos/2026/${f}.png`,
    f => `fotos/2026/../${f}.jpg`,
    f => `fotos/2026/2026-11-06_extintores_${foto1}.jpg`,
    f => `fotos/2026/extintores_${f}.jpg`,
    f => `fotos/2026/2026-11-06_a_b_${f}.jpg`,
  ]
  for (const [i, ruta] of rutas.entries()) {
    const f = `88888888-8888-4888-8888-88888888882${i}`
    ok(await falla(() => ponerFoto(f, ruta(f))), `una foto no apunta a ${ruta('<id>')}`)
  }
  ok(await puedoAdjuntar('88888888-8888-4888-8888-888888888899') === false, 'no se adjuntan fotos a un parte que no existe')
  ok(await falla(() => db.query('update public.parte_fotos set ruta = $1', [rutaFoto(foto2)])), 'una foto no se cambia')
  ok(await falla(() => db.query('delete from public.parte_fotos')), 'una foto no se borra')
})
for (const quien of ['admin', 'consulta', 'calor']) {
  await como(quien, async () => {
    ok(await puedoAdjuntar() === false, `${quien} no adjunta fotos a un parte que no es suyo`)
    ok(await falla(() => ponerFoto(foto2)), `${quien} no puede apuntar una foto en un parte ajeno`)
  })
}
await como('anon', async () => ok(await falla(() => puedoAdjuntar()), 'sin sesión no se puede preguntar puedo_adjuntar_foto'))

// El plazo: 7 días desde que se recibió el parte.
const parteViejo = '88888888-8888-4888-8888-888888888802'
const parteReciente = '88888888-8888-4888-8888-888888888803'
const fueraDePlazo = async p => (await filas('select public.foto_fuera_de_plazo($1) as si', [p]))[0].si
await como('guarda', async () => {
  // El móvil intenta poner su propia hora de llegada, muy lejos en el futuro.
  await db.query(`insert into public.partes (id, edificio_id, instalacion_id, fecha, tipo, descripcion, recibido_en)
    values ($1, $2, $3, $4, 'comprobacion', 'Parte que se envejece', now() + interval '1 year'),
           ($5, $2, $3, $4, 'comprobacion', 'Parte reciente', now())`, [parteViejo, edificio, extintores, hoy, parteReciente])
  ok(await cuenta(`select 1 from public.partes where id = $1 and recibido_en <= now()`, [parteViejo]) === 1,
    'recibido_en lo pone la base de datos, no el móvil')
}, { guardar: true })
// Sin sesión, como quien prepara la prueba: se cambia la hora de llegada para simular el paso del tiempo.
await db.query(`update public.partes set recibido_en = now() - interval '8 days' where id = $1`, [parteViejo])
await db.query(`update public.partes set recibido_en = now() - interval '6 days' where id = $1`, [parteReciente])
await como('guarda', async () => {
  ok(await puedoAdjuntar(parteViejo) === false, 'a un parte recibido hace 8 días no se le añaden fotos')
  ok(await falla(() => ponerFoto('88888888-8888-4888-8888-888888888831', undefined, parteViejo)),
    'y la tabla tampoco deja apuntar la foto')
  ok(await fueraDePlazo(parteViejo) === true, 'quien lo escribió sabe que es por el plazo')
  ok(await fueraDePlazo(parteReciente) === false, 'un parte en plazo no está fuera de plazo')
  ok(await puedoAdjuntar(parteReciente) === true, 'a uno recibido hace 6 días, sí')
  ok(!(await falla(() => ponerFoto('88888888-8888-4888-8888-888888888832', undefined, parteReciente))),
    'y la foto queda apuntada')
})
for (const quien of ['admin', 'consulta', 'calor']) {
  await como(quien, async () => ok(await fueraDePlazo(parteViejo) === false, `a ${quien} no se le dice nada del plazo de un parte ajeno`))
}
await como('anon', async () => ok(await falla(() => fueraDePlazo(parteViejo)), 'sin sesión no se puede preguntar foto_fuera_de_plazo'))
await como('admin', async () => {
  // La administración tampoco puede alargar el plazo: no tiene permiso para cambiar partes.
  ok(await falla(() => db.query(`update public.partes set recibido_en = now() where id = $1`, [parteViejo])),
    'nadie con sesión cambia la hora de llegada de un parte')
})
await como('admin', async () => ok(await cuenta('select 1 from public.parte_fotos where id = $1', [foto1]) === 1, 'la administración ve la foto'))
await como('calor', async () => ok(await cuenta('select 1 from public.parte_fotos where id = $1', [foto1]) === 0, 'una empresa no ve la foto de una instalación ajena'))

console.log(`\n${total - fallos} de ${total} comprobaciones correctas`)
if (fallos) console.log(`\nHan fallado:\n${fallidas.map(t => `- ${t}`).join('\n')}`)
await db.close()
process.exit(fallos ? 1 : 0)
