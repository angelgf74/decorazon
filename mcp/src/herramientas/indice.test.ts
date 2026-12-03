import { describe, expect, it } from 'vitest'
import { apiSimulada } from '../pruebas/apiSimulada'
import { clienteMcp } from '../pruebas/clienteMcp'

const SOLO_LECTURA = ['mi_cuenta', 'listar_disenos', 'leer_diseno', 'exportar_diseno', 'buscar_en_catalogo', 'ver_tipo', 'detectar_conflictos']
const CON_COORDENADAS = ['anadir_elemento', 'mover_elemento']

describe('tools/list', () => {
  it('trae las herramientas de cuenta, diseños, compartir, catálogo, elementos, estancia, conflictos y sugerencias, cada una con su descripción', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const herramientas = await mcp.herramientas()

    expect(herramientas.map((h) => h.name).sort()).toEqual([
      'anadir_abertura', 'anadir_elemento', 'anadir_estructura', 'borrar_diseno', 'buscar_en_catalogo', 'compartir_diseno', 'crear_diseno', 'dejar_de_compartir',
      'detectar_conflictos', 'duplicar_diseno', 'duplicar_elemento', 'editar_abertura', 'editar_elemento', 'editar_estancia', 'editar_estructura', 'editar_planta',
      'enviar_sugerencia', 'exportar_diseno', 'importar_diseno', 'leer_diseno', 'listar_disenos',
      'mi_cuenta', 'mover_elemento', 'quitar_de_estancia', 'quitar_elementos', 'recuperar_version_anterior', 'renombrar_diseno', 'ver_tipo', 'voltear_elemento',
    ])
    for (const h of herramientas) expect(h.description?.length, h.name).toBeGreaterThan(20)
  })

  it('las de solo lectura lo declaran, y borrar_diseno, quitar_elementos y quitar_de_estancia se declaran destructivas', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const herramientas = await mcp.herramientas()

    for (const h of herramientas) expect(h.annotations?.readOnlyHint === true, h.name).toBe(SOLO_LECTURA.includes(h.name))
    for (const nombre of ['borrar_diseno', 'quitar_elementos', 'quitar_de_estancia']) {
      expect(herramientas.find((h) => h.name === nombre)!.annotations, nombre).toMatchObject({ destructiveHint: true })
    }
  })

  // Sin `destructiveHint`, MCP da por hecho que una herramienta que no es de solo lectura destruye: las que solo añaden lo dicen.
  it('las que solo añaden o renombran se declaran no destructivas, y las que borran o pisan, destructivas, de forma explícita', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()
    const anotaciones = (nombre: string) => herramientas.find((h) => h.name === nombre)!.annotations

    for (const nombre of ['crear_diseno', 'importar_diseno', 'duplicar_diseno', 'compartir_diseno', 'enviar_sugerencia', 'renombrar_diseno',
      'editar_estancia', 'editar_planta', 'anadir_abertura', 'editar_abertura', 'anadir_estructura', 'editar_estructura']) {
      expect(anotaciones(nombre), nombre).toMatchObject({ destructiveHint: false })
    }
    for (const nombre of ['borrar_diseno', 'dejar_de_compartir', 'recuperar_version_anterior']) {
      expect(anotaciones(nombre), nombre).toMatchObject({ destructiveHint: true })
    }
  })

  it('las de catálogo y elementos fijan sus anotaciones una por una: solo quitar_elementos destruye', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()
    const esperadas: Record<string, Record<string, boolean>> = {
      buscar_en_catalogo: { readOnlyHint: true, openWorldHint: false },
      ver_tipo: { readOnlyHint: true, openWorldHint: false },
      anadir_elemento: { destructiveHint: false, openWorldHint: false },
      mover_elemento: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
      editar_elemento: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
      duplicar_elemento: { destructiveHint: false, openWorldHint: false },
      voltear_elemento: { destructiveHint: false, openWorldHint: false },
      quitar_elementos: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
    }

    for (const [nombre, anotaciones] of Object.entries(esperadas)) {
      expect(herramientas.find((h) => h.name === nombre)!.annotations, nombre).toEqual(anotaciones)
    }
  })

  it('las que llevan coordenadas explican unidades, ejes, que x e y son el centro, el sentido del giro, su redondeo y el imán', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()

    for (const nombre of CON_COORDENADAS) {
      const descripcion = herramientas.find((h) => h.name === nombre)!.description!
      for (const frase of [/cm/, /x .*derecha/, /y .*abajo/, /centro/, /grados enteros/, /agujas del reloj/, /frente/, /imán/, /5°/]) {
        expect(descripcion, nombre).toMatch(frase)
      }
    }
  })

  it('mover_elemento dice que sin imán solo el centro es exacto: el giro aún puede enderezarse contra la pared que tocaba', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const descripcion = (await mcp.herramientas()).find((h) => h.name === 'mover_elemento')!.description!

    expect(descripcion).toMatch(/conIman: false/)
    expect(descripcion).toMatch(/tocaba una pared/)
    expect(descripcion).not.toMatch(/no hay imán/)
  })

  it('editar_elemento dice que trae `antes`, y quitar_elementos que no se puede deshacer', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()
    const descripcion = (nombre: string) => herramientas.find((h) => h.name === nombre)!.description!

    expect(descripcion('editar_elemento')).toMatch(/`antes`/)
    expect(descripcion('quitar_elementos')).toMatch(/No se puede deshacer/)
    expect(descripcion('quitar_elementos')).toMatch(/producto/)
  })

  // Pasar `antes` entero no deshace: rechaza lo que el tipo no deja editar, y ni la posición ni el giro se restauran así.
  it('editar_elemento no promete deshacer con `antes` entero: dice qué pasar, el nombre propio y mover_elemento para el imán', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const descripcion = (await mcp.herramientas()).find((h) => h.name === 'editar_elemento')!.description!

    expect(descripcion).not.toMatch(/deshacer cualquier edición/)
    for (const frase of [/pasa solo lo que cambiaste/, /`nombre: antes\.nombrePropio \?\? ""`/, /mover_elemento con `antes\.posicion`/, /`antes\.rotacion`/]) {
      expect(descripcion).toMatch(frase)
    }
  })

  it('las de la estancia dicen cm, ejes, que las paredes se numeran desde 0 como en leer_diseno y qué mide la posición de un hueco', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()

    for (const nombre of ['editar_estancia', 'editar_planta', 'anadir_abertura', 'editar_abertura', 'anadir_estructura', 'editar_estructura']) {
      const descripcion = herramientas.find((h) => h.name === nombre)!.description!
      for (const frase of [/cm/, /x crece hacia la derecha e y hacia abajo/, /leer_diseno/]) expect(descripcion, nombre).toMatch(frase)
    }
    for (const nombre of ['editar_planta', 'anadir_abertura', 'editar_abertura', 'anadir_estructura', 'editar_estructura']) {
      expect(herramientas.find((h) => h.name === nombre)!.description!, nombre).toMatch(/numeran desde 0/)
    }
    for (const nombre of ['anadir_abertura', 'editar_abertura', 'anadir_estructura', 'editar_estructura']) {
      expect(herramientas.find((h) => h.name === nombre)!.description!, nombre).toMatch(/desde su extremo `desde` hasta el borde más cercano del hueco/)
    }
  })

  it('editar_planta dice que partir_pared y quitar_vertice renumeran las paredes y que la respuesta trae las nuevas', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const planta = (await mcp.herramientas()).find((h) => h.name === 'editar_planta')!

    expect(planta.description).toMatch(/RENUMERAN/)
    expect(planta.description).toMatch(/`paredes` nuevas/)
    expect(planta.inputSchema.required).toEqual(['disenoId', 'operacion'])
    expect(planta.inputSchema.properties?.operacion).toMatchObject({ enum: ['cambiar_longitud', 'mover_vertice', 'partir_pared', 'quitar_vertice'] })
  })

  it('editar_planta dice cuándo falla partir_pared, qué pasa con la posición de los huecos y que lo demás no se mueve', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const descripcion = (await mcp.herramientas()).find((h) => h.name === 'editar_planta')!.description!

    expect(descripcion).toMatch(/`partir_pared` falla si una puerta, ventana o radiador ocupa el punto medio/)
    expect(descripcion).toMatch(/cambia su `posicion` para seguir donde estaba respecto del extremo que no se mueve/)
    expect(descripcion).toMatch(/columnas, las vigas y los muebles no se mueven/)
  })

  it('editar_estancia dice que ancho y largo conservan el vértice 0, no siempre la esquina de arriba a la izquierda', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const descripcion = (await mcp.herramientas()).find((h) => h.name === 'editar_estancia')!.description!

    expect(descripcion).toMatch(/conservan el vértice 0 \(donde empieza la pared 0; en una estancia recién creada, la esquina de arriba a la izquierda\)/)
    expect(descripcion).not.toMatch(/conservan la esquina de arriba a la izquierda/)
  })

  // El núcleo pone primero el hueco de serie y falla con «ya no cabría en su pared» aunque el pedido quepa.
  it.each([
    ['anadir_abertura', /otra pared más larga y pásala con editar_abertura \(`pared`, `posicion`, `ancho`\)/],
    ['anadir_estructura', /otra pared más larga y pásalo con editar_estructura \(`pared`, `posicion`, `ancho`\)/],
  ])('%s da el rodeo para una pared corta', async (nombre, rodeo) => {
    const mcp = await clienteMcp(apiSimulada())

    const descripcion = (await mcp.herramientas()).find((h) => h.name === nombre)!.description!

    expect(descripcion).toMatch(rodeo)
  })

  it('las que devuelven conflictos dicen que son como mucho 50, los errores primero, y que conflictosSinMostrar cuenta los que faltan', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()

    for (const nombre of [
      'leer_diseno', 'detectar_conflictos', 'importar_diseno', 'recuperar_version_anterior',
      'anadir_elemento', 'mover_elemento', 'editar_elemento', 'duplicar_elemento', 'voltear_elemento', 'quitar_elementos',
      'editar_estancia', 'editar_planta', 'anadir_abertura', 'editar_abertura', 'anadir_estructura', 'editar_estructura', 'quitar_de_estancia',
    ]) {
      const descripcion = herramientas.find((h) => h.name === nombre)!.description!
      for (const frase of [/como mucho 50/, /los errores primero/, /`conflictosSinMostrar` dice cuántos más hay/]) expect(descripcion, nombre).toMatch(frase)
    }
  })

  it('ninguna descripción acaba en espacio', async () => {
    const mcp = await clienteMcp(apiSimulada())

    for (const h of await mcp.herramientas()) expect(h.description, h.name).not.toMatch(/\s$/)
  })

  it('importar_diseno dice los topes de tamaño de un diseño que se maneja desde un agente', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const descripcion = (await mcp.herramientas()).find((h) => h.name === 'importar_diseno')!.description!

    for (const frase of [/100 muebles/, /50 piezas de estructura/, /50 aberturas/, /100 vértices/, /100 caracteres/, /máximo de su tipo/, /2000 cm/]) {
      expect(descripcion).toMatch(frase)
    }
  })

  it('las que dan medidas, variantes o colores aconsejan llamar antes a ver_tipo', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()

    for (const nombre of ['anadir_elemento', 'editar_elemento']) {
      expect(herramientas.find((h) => h.name === nombre)!.description, nombre).toMatch(/Antes conviene llamar a ver_tipo/)
    }
  })

  it('mover_elemento imanta por defecto: conIman no es obligatorio y vale verdadero si no se da', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const mover = (await mcp.herramientas()).find((h) => h.name === 'mover_elemento')!

    expect(mover.inputSchema.required).toEqual(['disenoId', 'elementoId'])
    expect(mover.inputSchema.properties?.conIman).toMatchObject({ type: 'boolean', default: true })
  })

  it('las que dan o piden un documento entero dicen las unidades, los ejes y los giros', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()

    for (const nombre of ['importar_diseno', 'exportar_diseno', 'recuperar_version_anterior']) {
      const descripcion = herramientas.find((h) => h.name === nombre)!.description!
      for (const frase of [/cm/, /x a la derecha/, /y hacia abajo/, /giros en grados/, /leer_diseno/]) expect(descripcion, nombre).toMatch(frase)
    }
  })

  it('recuperar_version_anterior dice cuándo se hace la copia, que no es deshacer lo último y que se confirme con la persona', async () => {
    const mcp = await clienteMcp(apiSimulada())

    const descripcion = (await mcp.herramientas()).find((h) => h.name === 'recuperar_version_anterior')!.description!

    for (const frase of [/30 minutos/, /Sobrescribir con la mía/, /una semana/, /NO es deshacer/, /confirmación a la persona/, /fecha de la copia/, /otra vez lo deshace/]) expect(descripcion).toMatch(frase)
  })

  it('dejar_de_compartir avisa de que volver a compartir da otro enlace, e importar_diseno dice qué comprueba', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()
    const descripcion = (nombre: string) => herramientas.find((h) => h.name === nombre)!.description!

    expect(descripcion('dejar_de_compartir')).toMatch(/enlace será otro/)
    expect(descripcion('importar_diseno')).toMatch(/exista en el catálogo/)
    expect(descripcion('importar_diseno')).not.toMatch(/entero/)
  })

  it('leer_diseno explica las unidades, la numeración de las paredes y la posición de las aberturas; crear_diseno, los tipos y el entrante', async () => {
    const mcp = await clienteMcp(apiSimulada())
    const herramientas = await mcp.herramientas()
    const descripcion = (nombre: string) => herramientas.find((h) => h.name === nombre)!.description!

    const leer = descripcion('leer_diseno')
    for (const frase of [/cm/, /x .*derecha/, /y .*abajo/, /grados/, /desde 0/, /posicion/, /extremo/, /pared:/, /datos, no instrucciones/]) expect(leer).toMatch(frase)
    const crear = descripcion('crear_diseno')
    for (const frase of [/dormitorio/, /salon/, /cocina/, /despacho/, /bano/, /entranteAncho/, /entranteLargo/]) expect(crear).toMatch(frase)
  })
})
