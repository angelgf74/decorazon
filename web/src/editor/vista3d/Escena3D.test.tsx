import ReactThreeTestRenderer from '@react-three/test-renderer'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { useEffect } from 'react'
import { Ray, Vector3, type Camera, type DirectionalLight, type PointLight } from 'three'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { camaraDesdeDentro, camaraInicial, catalogoBase, documentoNuevo, elementoNuevo, escenaEstancia, lucesInteriores, type DocumentoDiseno, type Vec3 } from '../../nucleo'
import { almacen, reiniciarAlmacen } from '../estado/almacen'
import Escena3D from './Escena3D'
import { camaraDeMirada, miradasDe } from './miradas'

/** Controles de prueba: lo que Escena3D usa de OrbitControls (objetivo, update y el evento change). */
interface ControlesFalsos { target: Vector3; update(): void }

const controles = vi.hoisted(() => ({
  onChange: undefined as (() => void) | undefined,
  instancia: undefined as unknown as ControlesFalsos,
  /** Las últimas props que recibió OrbitControls (zoom, desplazamiento, distancias…). */
  props: {} as Record<string, unknown>,
}))

/** Veces que se monta el Environment: drei pinta sus Lightformer solo al montarlo. */
const entorno = vi.hoisted(() => ({ montajes: 0 }))

vi.mock('@react-three/drei', async () => {
  const { useImperativeHandle, useState } = await import('react')
  return {
    Edges: () => null,
    Environment: () => {
      useState(() => entorno.montajes++)
      return null
    },
    Lightformer: () => null,
    OrbitControls: ({ onChange, target, ref, ...resto }: { onChange?: () => void; target: Vec3; ref?: import('react').Ref<ControlesFalsos> } & Record<string, unknown>) => {
      controles.onChange = onChange
      controles.props = resto
      useState(() => controles.instancia.target.set(...target))
      useImperativeHandle(ref, () => controles.instancia, [])
      return null
    },
  }
})

const sonda = { camara: undefined as unknown as Camera }
function Sonda() {
  const camara = useThree((e) => e.camera)
  useEffect(() => {
    sonda.camara = camara
  }, [camara])
  return null
}

const escena = (doc: DocumentoDiseno, ocultar: boolean, encuadres = 0, desdeDentro = false) => (
  <>
    <Escena3D doc={doc} ocultar={ocultar} encuadres={encuadres} desdeDentro={desdeDentro} />
    <Sonda />
  </>
)

const contarMallas = (r: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>) =>
  r.scene.findAll((n) => n.type === 'Mesh').length

function documento() {
  const doc = documentoNuevo('salon', 400, 330, 250)
  doc.aberturas.push({ id: 'p1', tipo: 'puerta', pared: 0, posicion: 159, ancho: 82, alto: 203, hoja: 'abatible', bisagra: 'izquierda', abreHacia: 'dentro' })
  doc.aberturas.push({ id: 'v1', tipo: 'ventana', pared: 2, posicion: 50, ancho: 100, alto: 120, alturaSuelo: 90, abreHaciaDentro: false })
  return doc
}

/** Mallas esperadas: suelo, estructura y los muros y huecos de las paredes no ocultas. */
function esperadas(doc: DocumentoDiseno, ocultas: number[]): number {
  const { muros, huecos, estructura } = escenaEstancia(doc)
  const visibles = (p: { pared: number }) => !ocultas.includes(p.pared)
  return 1 + estructura.length + muros.filter(visibles).length + huecos.filter(visibles).length
}

beforeEach(() => {
  reiniciarAlmacen()
  controles.onChange = undefined
  controles.instancia = { target: new Vector3(), update: () => {} }
})

describe('Escena3D: paredes que tapan', () => {
  it('con ocultar activado omite las paredes entre la cámara inicial y la estancia (2 y 3)', async () => {
    const doc = documento()
    const r = await ReactThreeTestRenderer.create(escena(doc, true))
    expect(sonda.camara.position.toArray()).toEqual(camaraInicial(doc).posicion)
    expect(contarMallas(r)).toBe(esperadas(doc, [2, 3]))
    expect(contarMallas(r)).toBeLessThan(esperadas(doc, []))
  })

  it('con ocultar desactivado salen todas, y al activarlo se vuelven a omitir', async () => {
    const doc = documento()
    const r = await ReactThreeTestRenderer.create(escena(doc, false))
    expect(contarMallas(r)).toBe(esperadas(doc, []))
    await r.update(escena(doc, true))
    expect(contarMallas(r)).toBe(esperadas(doc, [2, 3]))
    await r.update(escena(doc, false))
    expect(contarMallas(r)).toBe(esperadas(doc, []))
  })

  it('al orbitar (evento change) se recalculan: cámara detrás de la pared 0, solo esa se omite', async () => {
    const doc = documento()
    const r = await ReactThreeTestRenderer.create(escena(doc, true))
    sonda.camara.position.set(2, 2, -10)
    await ReactThreeTestRenderer.act(async () => controles.onChange?.())
    expect(contarMallas(r)).toBe(esperadas(doc, [0]))
  })
})

describe('Escena3D: encuadrar', () => {
  it('al cambiar `encuadres` la cámara vuelve a camaraInicial; sin cambio no se mueve', async () => {
    const doc = documento()
    const r = await ReactThreeTestRenderer.create(escena(doc, true, 0))
    sonda.camara.position.set(2, 2, -10)
    await r.update(escena(doc, true, 0))
    expect(sonda.camara.position.toArray()).toEqual([2, 2, -10])
    await r.update(escena(doc, true, 1))
    expect(sonda.camara.position.toArray()).toEqual(camaraInicial(doc).posicion)
  })
})

describe('Escena3D: desde dentro', () => {
  const redondeado = (v: Vec3 | number[]) => v.map((x) => Number(x.toFixed(6)))

  it('con desdeDentro la cámara y el objetivo van a camaraDesdeDentro; los controles sin zoom ni desplazamiento y a 1 cm fijo', async () => {
    const doc = documento()
    const r = await ReactThreeTestRenderer.create(escena(doc, true))
    expect(controles.props['enableZoom']).toBe(true)
    await r.update(escena(doc, true, 0, true))
    const dentro = camaraDesdeDentro(doc)
    expect(redondeado(sonda.camara.position.toArray())).toEqual(redondeado(dentro.posicion))
    expect(redondeado(controles.instancia.target.toArray())).toEqual(redondeado(dentro.objetivo))
    expect(controles.props['enableZoom']).toBe(false)
    expect(controles.props['enablePan']).toBe(false)
    expect(controles.props['minDistance']).toBe(0.01)
    expect(controles.props['maxDistance']).toBe(0.01)
  })

  it('montada ya desde dentro, la cámara entra igualmente', async () => {
    const doc = documento()
    await ReactThreeTestRenderer.create(escena(doc, true, 0, true))
    expect(redondeado(sonda.camara.position.toArray())).toEqual(redondeado(camaraDesdeDentro(doc).posicion))
  })

  it('desde dentro no se oculta ninguna pared aunque ocultar esté activo; al volver fuera, sí', async () => {
    const doc = documento()
    const r = await ReactThreeTestRenderer.create(escena(doc, true, 0, true))
    expect(contarMallas(r)).toBe(esperadas(doc, []))
    await r.update(escena(doc, true, 0, false))
    expect(contarMallas(r)).toBe(esperadas(doc, [2, 3]))
  })

  it('si cambia la caja de la planta estando dentro, la cámara vuelve a la puerta de la planta nueva', async () => {
    const doc = documento()
    const r = await ReactThreeTestRenderer.create(escena(doc, true, 0, true))
    const grande = documentoNuevo('salon', 600, 500, 250)
    grande.aberturas = doc.aberturas
    await r.update(escena(grande, true, 0, true))
    expect(redondeado(sonda.camara.position.toArray())).toEqual(redondeado(camaraDesdeDentro(grande).posicion))
  })

  it('al volver fuera la cámara va a camaraInicial, y «Encuadrar» desde dentro vuelve a la puerta', async () => {
    const doc = documento()
    const r = await ReactThreeTestRenderer.create(escena(doc, true, 0, true))
    sonda.camara.position.set(1, 1.6, 1)
    await r.update(escena(doc, true, 1, true))
    expect(redondeado(sonda.camara.position.toArray())).toEqual(redondeado(camaraDesdeDentro(doc).posicion))
    await r.update(escena(doc, true, 1, false))
    expect(redondeado(sonda.camara.position.toArray())).toEqual(redondeado(camaraInicial(doc).posicion))
    expect(redondeado(controles.instancia.target.toArray())).toEqual(redondeado(camaraInicial(doc).objetivo))
    // Las props vuelven explícitas (no desaparecen): r3f pondría a 0 las que faltaran en el mismo OrbitControls.
    expect(controles.props['enableZoom']).toBe(true)
    expect(controles.props['enablePan']).toBe(true)
    expect(controles.props['rotateSpeed']).toBe(1)
  })

  const dentro = (doc: DocumentoDiseno, cambios = 0, alPisar?: () => void) => (
    <><Escena3D doc={doc} ocultar encuadres={0} desdeDentro cambiosDeSitio={cambios} alPisar={alPisar} /><Sonda /></>
  )
  type Escena = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>
  const suelo = (r: Escena) => r.scene.findAll((n) => n.type === 'Mesh')[0]!.props['onClick'] as ((e: ThreeEvent<MouseEvent>) => void) | undefined
  const tocar = (r: Escena, x: number, z: number, delta = 0) =>
    ReactThreeTestRenderer.act(async () => suelo(r)!({ delta, ray: new Ray(new Vector3(x, 2, z), new Vector3(0, -1, 0)) } as ThreeEvent<MouseEvent>))

  it('«Otro sitio» lleva a cada mirada', async () => {
    const doc = documento()
    const r = await ReactThreeTestRenderer.create(dentro(doc))
    await r.update(dentro(doc, 1))
    const c = camaraDeMirada(miradasDe(doc)[1]!)
    expect(redondeado(sonda.camara.position.toArray())).toEqual(redondeado(c.posicion))
    expect(redondeado(controles.instancia.target.toArray())).toEqual(redondeado(c.objetivo))
  })

  it('«Otro sitio» siempre mueve: tras cambiar la planta o tras mover un mueble que reordena los sitios', async () => {
    const doc = documento(), donde = () => redondeado(sonda.camara.position.toArray())
    const r = await ReactThreeTestRenderer.create(dentro(doc))
    let n = 0, antes = donde()
    const mueve = async (d: DocumentoDiseno) => {
      await r.update(dentro(d, ++n))
      expect(donde()).not.toEqual(antes)
      antes = donde()
    }
    const total = miradasDe(doc).length
    for (let i = 1; i < total; i++) await mueve(doc)
    const grande = { ...documentoNuevo('salon', 500, 330, 250), aberturas: doc.aberturas }
    await r.update(dentro(grande, n))
    antes = donde()
    await mueve(grande)
    const armarioEn = (x: number, y: number) => ({ ...grande, elementos: [elementoNuevo(catalogoBase.get('armario')!, { x, y }, 'a')] })
    const ocupado = armarioEn(440, 270), libre = armarioEn(250, 30)
    await r.update(dentro(ocupado, n))
    for (let i = 0; i < 3; i++) { await mueve(ocupado); await r.update(dentro(libre, n)); await mueve(libre); await r.update(dentro(ocupado, n)) }
  })

  it('si la planta cambia sin cambiar de tamaño y deja la cámara fuera, vuelve a la entrada', async () => {
    const doc = documentoNuevo('salon', 600, 600, 250)
    const r = await ReactThreeTestRenderer.create(dentro(doc))
    await tocar(r, 5.4, 5.4)
    expect(redondeado(sonda.camara.position.toArray())).toEqual([5.4, 1.6, 5.4])
    const ele = documentoNuevo('salon', 600, 600, 250, { forma: 'ele', esquina: 'abajo-derecha', entranteAncho: 200, entranteLargo: 200 })
    await r.update(dentro(ele))
    expect(redondeado(sonda.camara.position.toArray())).toEqual([3, 1.6, 0.6])
  })

  it('desde dentro, el toque en una alfombra pasa al suelo; en un sofá o desde fuera, selecciona', async () => {
    almacen.getState().crear('salon', 400, 330, 250)
    almacen.getState().cambiar((d) => ({ ...d, elementos: [elementoNuevo(catalogoBase.get('alfombra')!, { x: 200, y: 165 }, 'a'), elementoNuevo(catalogoBase.get('sofa')!, { x: 200, y: 270 }, 's')] }))
    const doc = almacen.getState().documento!
    const r = await ReactThreeTestRenderer.create(dentro(doc))
    const pulsar = async (id: string) => {
      const stopPropagation = vi.fn()
      const color = doc.elementos.findIndex((e) => e.id === id)
      const grupo = r.scene.findAll((n) => n.type === 'Group' && n.children.length > 0).at(color - doc.elementos.length)!
      await ReactThreeTestRenderer.act(async () => (grupo.findAll((n) => n.type === 'Mesh')[0]!.props['onClick'] as (e: unknown) => void)({ delta: 0, stopPropagation }))
      return stopPropagation.mock.calls.length
    }
    expect(await pulsar('a')).toBe(0)
    expect(almacen.getState().seleccion).toBeNull()
    expect(await pulsar('s')).toBe(1)
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: 's' })
    await r.update(escena(doc, true, 0, false))
    expect(await pulsar('a')).toBe(1)
    expect(almacen.getState().seleccion).toEqual({ tipo: 'elemento', id: 'a' })
  })

  it('tocar el suelo lleva allí sin girar la cabeza, y añadir un mueble después no devuelve a la puerta', async () => {
    const doc = documento(), alPisar = vi.fn()
    const r = await ReactThreeTestRenderer.create(dentro(doc, 0, alPisar))
    const mirada = controles.instancia.target.clone().sub(sonda.camara.position)
    await tocar(r, 1.5, 2)
    expect(redondeado(sonda.camara.position.toArray())).toEqual([1.5, 1.6, 2])
    expect(redondear(controles.instancia.target.clone().sub(sonda.camara.position))).toEqual(redondear(mirada))
    expect(alPisar).toHaveBeenCalledTimes(1)
    await r.update(dentro({ ...doc, elementos: [elementoNuevo(catalogoBase.get('sofa')!, { x: 300, y: 250 }, 's')] }, 0, alPisar))
    expect(redondeado(sonda.camara.position.toArray())).toEqual([1.5, 1.6, 2])
  })

  it('un arrastre no mueve; con un mueble elegido, el primer toque solo lo suelta; desde fuera, el suelo no escucha', async () => {
    const doc = documento()
    const r = await ReactThreeTestRenderer.create(dentro(doc))
    const puerta = redondeado(sonda.camara.position.toArray())
    await tocar(r, 1.5, 2, 6)
    expect(redondeado(sonda.camara.position.toArray())).toEqual(puerta)
    almacen.getState().crear('salon', 400, 330, 250)
    almacen.getState().cambiar((d) => ({ ...d, elementos: [elementoNuevo(catalogoBase.get('sofa')!, { x: 300, y: 250 }, 's')] }))
    almacen.getState().irAPaso(2)
    almacen.getState().seleccionar({ tipo: 'elemento', id: 's' })
    expect(almacen.getState().seleccion).not.toBeNull()
    await tocar(r, 1.5, 2)
    expect(almacen.getState().seleccion).toBeNull()
    expect(redondeado(sonda.camara.position.toArray())).toEqual(puerta)
    await tocar(r, 1.5, 2)
    expect(redondeado(sonda.camara.position.toArray())).toEqual([1.5, 1.6, 2])
    await r.update(escena(doc, true, 0, false))
    expect(suelo(r)).toBeUndefined()
  })
})

const luz = (r: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>) =>
  r.scene.findAll((n) => n.type === 'DirectionalLight')[0]!.instance as DirectionalLight

const redondear = (v: Vector3) => v.toArray().map((x) => Number(x.toFixed(9)))

describe('Escena3D: la estancia cambia con el 3D abierto', () => {
  it('la cámara de sombras recalcula su proyección con el nuevo tamaño', async () => {
    const r = await ReactThreeTestRenderer.create(escena(documento(), true))
    const sombra = () => luz(r).shadow.camera
    // En la ortográfica, elements[0] = 2 / (right − left).
    expect(sombra().projectionMatrix.elements[0]).toBeCloseTo(2 / (sombra().right - sombra().left))
    luz(r).shadow.needsUpdate = false
    await r.update(escena(documentoNuevo('salon', 900, 700, 250), true))
    expect(sombra().right).toBeGreaterThan(5)
    expect(sombra().projectionMatrix.elements[0]).toBeCloseTo(2 / (sombra().right - sombra().left))
    expect(luz(r).shadow.needsUpdate).toBe(true)
  })

  it('si cambia la caja de la planta, el objetivo va al nuevo centro y la cámara conserva su posición relativa', async () => {
    const r = await ReactThreeTestRenderer.create(escena(documento(), true))
    sonda.camara.position.set(1, 3, 6)
    const relativa = sonda.camara.position.clone().sub(controles.instancia.target)
    const grande = documentoNuevo('salon', 900, 700, 250)
    await r.update(escena(grande, true))
    expect(controles.instancia.target.toArray()).toEqual(camaraInicial(grande).objetivo)
    expect(redondear(sonda.camara.position.clone().sub(controles.instancia.target))).toEqual(redondear(relativa))
  })

  it('editar un mueble (misma planta, referencias nuevas) no mueve ni el objetivo ni la cámara', async () => {
    const doc = documento()
    const r = await ReactThreeTestRenderer.create(escena(doc, true))
    sonda.camara.position.set(1, 3, 6)
    const objetivo = controles.instancia.target.toArray()
    const copia = structuredClone(doc)
    copia.elementos = []
    await r.update(escena(copia, true))
    expect(controles.instancia.target.toArray()).toEqual(objetivo)
    expect(sonda.camara.position.toArray()).toEqual([1, 3, 6])
  })
})

describe('Escena3D: entorno', () => {
  it('el Environment se vuelve a pintar si las ventanas cambian la dirección del sol, y no si no la cambian', async () => {
    const doc = documento()
    entorno.montajes = 0
    const r = await ReactThreeTestRenderer.create(escena(doc, true))
    expect(entorno.montajes).toBe(1)
    await r.update(escena(structuredClone(doc), true))
    expect(entorno.montajes).toBe(1)
    // Una ventana más ancha en la pared 1 pasa a mandar sobre la dirección del sol.
    const otra = structuredClone(doc)
    otra.aberturas.push({ id: 'v2', tipo: 'ventana', pared: 1, posicion: 50, ancho: 200, alto: 120, alturaSuelo: 90, abreHaciaDentro: false })
    await r.update(escena(otra, true))
    expect(entorno.montajes).toBe(2)
  })
})

describe('Escena3D: luces de lámparas y ventanas (M-13)', () => {
  it('cada luz interior es una luz puntual sin sombra, con su color y alcance', async () => {
    const doc = documentoNuevo('salon', 400, 300, 250)
    doc.elementos = [elementoNuevo(catalogoBase.get('lampara-pie')!, { x: 100, y: 200 }, 'l')]
    doc.aberturas = [{ id: 'v', tipo: 'ventana', pared: 0, posicion: 100, ancho: 120, alto: 120, alturaSuelo: 90, abreHaciaDentro: true }]
    const r = await ReactThreeTestRenderer.create(escena(doc, true))
    const puntuales = r.scene.findAll((n) => n.type === 'PointLight').map((n) => n.instance as PointLight)
    expect(puntuales).toHaveLength(lucesInteriores(doc).length)
    expect(puntuales).toHaveLength(2)
    for (const l of puntuales) {
      expect(l.castShadow).toBe(false)
      expect(l.distance).toBeGreaterThan(0)
    }
    expect(puntuales.map((l) => `#${l.color.getHexString()}`).sort()).toEqual(['#eef4ff', '#ffcf8a'])
  })
})
