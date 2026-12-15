// escanear: lista carpetas y archivos en una hoja de cálculo para clasificarlos a mano.
// Uso: npm run escanear -- --salida listado.csv <ruta1> <ruta2>
// No cambia ni mueve ningún archivo original.

import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { escribirCsv, leerCsv } from './csv.ts'
import { destinoEnElLibro, estaEnElLibro } from './en-el-libro.ts'
import { COLUMNAS, combinar, escanear } from './listado.ts'
import { buscarPreparados, buscarTipos, marcarPreparados, ponerTipos } from './preparados.ts'
import { avisoUnidadDeRed, unidadesDeRed } from './red.ts'
import { resumenTipos } from './tipos.ts'

const USO = 'Uso: npm run escanear -- --salida listado.csv <carpeta o archivo> [más carpetas o archivos]'

async function principal(): Promise<void> {
  const { values, positionals: rutas } = parseArgs({
    options: { salida: { type: 'string' } },
    allowPositionals: true,
  })
  const salida = values.salida
  if (!salida || rutas.length === 0) throw new Error(USO)

  for (const ruta of rutas) {
    if (!existsSync(ruta)) throw new Error(`No existe la ruta: ${ruta}`)
  }
  // El listado guarda la ruta completa: con una letra de unidad de red, puede no valer en otro equipo.
  const unidades = await unidadesDeRed()
  for (const ruta of rutas) {
    const aviso = avisoUnidadDeRed(resolve(ruta), unidades)
    if (aviso) console.log(`Aviso: ${aviso}`)
  }

  // Si el listado ya existe, se conserva lo que haya rellenado la persona.
  let anteriores: Record<string, string>[] = []
  let columnas = COLUMNAS
  if (existsSync(salida)) {
    const leido = leerCsv(await readFile(salida, 'utf8'))
    const faltan = COLUMNAS.filter(col => !leido.columnas.includes(col))
    if (faltan.length > 0) {
      throw new Error(`${salida} ya existe y no parece un listado: le faltan las columnas ${faltan.join(', ')}`)
    }
    anteriores = leido.filas
    columnas = leido.columnas   // respeta columnas añadidas a mano
  }

  // Lo que `importar` apartó a `[en-el-libro]` ya está cargado. `escanear` no entra en esas carpetas,
  // así que esas filas no se dan por desaparecidas. Si `importar` no pudo poner al día el listado
  // (por ejemplo, porque estaba abierto en Excel), aquí se corrige su ruta.
  const carpetaListado = dirname(resolve(salida))
  const cargadas = new Set<string>()
  let recolocadas = 0
  for (const fila of anteriores) {
    const ruta = resolve(carpetaListado, fila.ruta_original)
    if (estaEnElLibro(ruta)) {
      if (existsSync(ruta)) cargadas.add(fila.ruta_original)
    } else if (!existsSync(ruta) && existsSync(destinoEnElLibro(ruta))) {
      fila.ruta_original = destinoEnElLibro(ruta)
      cargadas.add(fila.ruta_original)
      recolocadas++
    }
  }

  const escaneadas = await escanear(rutas, [salida])
  ponerTipos(escaneadas, await buscarTipos(rutas))
  const { filas, nuevas, desaparecidas, movidas, cambiadas } = combinar(anteriores, escaneadas, process.platform, cargadas)
  const preparados = marcarPreparados(filas, await buscarPreparados(rutas))
  await writeFile(salida, escribirCsv(columnas, filas), 'utf8')

  const duplicados = filas.filter(f => f.duplicado_de !== '').length
  const conAviso = filas.filter(f => f.aviso !== '').length
  console.log(`${salida}: ${filas.length} archivos (${nuevas} nuevos, ${duplicados} duplicados, ${conAviso} con aviso, ${cargadas.size} ya en el Libro)`)
  if (recolocadas > 0) console.log(`${recolocadas} filas apuntan ahora a su archivo en [en-el-libro].`)
  // Las de un listado antiguo, con rutas relativas, no se han movido: solo pasan a ruta completa.
  const aCompleta = movidas.filter(m => !isAbsolute(m.de))
  if (aCompleta.length > 0) console.log(`${aCompleta.length} filas de un listado antiguo pasan de ruta relativa a ruta completa.`)
  for (const { de, a } of movidas.filter(m => isAbsolute(m.de))) console.log(`Movido o renombrado, se conserva su fila: ${de} → ${a}`)
  for (const ruta of cambiadas) console.log(`Aviso: ha cambiado desde el escaneo anterior, revisa su ficha: ${ruta}`)
  if (preparados > 0) console.log(`Aviso: ${preparados} archivos ya pasaron por preparar. Carga los PDF que salieron, no estos: lo dice su columna aviso.`)
  for (const ruta of desaparecidas) {
    console.log(`Aviso: sigue en el listado pero ya no está en las carpetas: ${ruta}`)
  }
  if (filas.length > 0) console.log(`Por tipo: ${resumenTipos(filas)}`)
}

principal().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
