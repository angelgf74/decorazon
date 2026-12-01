import { describe, expect, it } from 'vitest'
import { catalogoBase, elementoNuevo } from '../../web/src/nucleo/index'
import { ErrorDeHerramienta } from './api'
import { comprobarCambios, comprobarVariantesDelElemento, fichaDeTipo, normalizar, tipoDelCatalogo } from './tipos'

const tipo = (id: string) => catalogoBase.get(id)!

function errorDe(accion: () => unknown): ErrorDeHerramienta {
  let error: unknown
  try {
    accion()
  } catch (e) {
    error = e
  }
  expect(error).toBeInstanceOf(ErrorDeHerramienta)
  return error as ErrorDeHerramienta
}

describe('normalizar', () => {
  it('quita tildes y mayúsculas', () => {
    expect(normalizar('SOFÁ Bañera Cómoda')).toBe('sofa banera comoda')
  })
})

describe('tipoDelCatalogo', () => {
  it('devuelve la definición del tipo con ese id', () => {
    expect(tipoDelCatalogo('sofa')).toBe(tipo('sofa'))
  })

  it('con un id que no existe, lanza con hasta cinco parecidos', () => {
    const error = errorDe(() => tipoDelCatalogo('Sofá'))

    expect(error.message).toMatch(/No existe el tipo «Sofá»/)
    expect(error.message).toMatch(/sofa\b/)
    expect(error.message).toMatch(/sofa-cama/)
    expect(error.message).toMatch(/sofa-rinconera/)
    expect(error.message).toMatch(/buscar_en_catalogo/)
  })

  it('el parecido exacto va primero y no da más de cinco', () => {
    const { message } = errorDe(() => tipoDelCatalogo('Mesa'))
    const ids = /Parecidos: (.*?)\. Los ids/.exec(message)![1].split(', ').map((s) => s.split(' ')[0])

    expect(ids[0]).toBe('mesa')
    expect(ids.length).toBeLessThanOrEqual(5)
  })

  it('una errata también encuentra el tipo', () => {
    expect(errorDe(() => tipoDelCatalogo('armaro')).message).toMatch(/armario\b/)
  })

  it('sin nada parecido, remite a buscar_en_catalogo', () => {
    const { message } = errorDe(() => tipoDelCatalogo('xyzzy'))

    expect(message).toMatch(/buscar_en_catalogo/)
    expect(message).not.toMatch(/Parecidos/)
  })
})

describe('fichaDeTipo', () => {
  it('trae id, nombre, categoría, estancias, rangos, variantes con etiquetas y zonas con materiales', () => {
    const ficha = fichaDeTipo(tipo('sofa'))

    expect(ficha).toEqual({
      id: 'sofa', nombre: 'Sofá', categoria: 'mueble', estancias: ['salon'],
      medidas: { ancho: { min: 140, max: 320, defecto: 200 }, fondo: { min: 80, max: 110, defecto: 90 }, alto: { min: 70, max: 100, defecto: 85 } },
      alturaSuelo: { defecto: 0, editable: false },
      sePuedeVoltear: true,
      variantes: [
        { clave: 'plazas', etiqueta: 'Plazas', defecto: 3, valores: [{ valor: 2, etiqueta: '2' }, { valor: 3, etiqueta: '3' }] },
        {
          clave: 'chaise', etiqueta: 'Chaise longue', defecto: 'no',
          valores: [{ valor: 'no', etiqueta: 'No' }, { valor: 'izquierda', etiqueta: 'Izquierda' }, { valor: 'derecha', etiqueta: 'Derecha' }],
        },
      ],
      zonasColor: [
        { clave: 'tapizado', etiqueta: 'Tapizado', colorPorDefecto: '#7d8a7a', material: 'tela' },
        { clave: 'patas', etiqueta: 'Patas', colorPorDefecto: '#5b4636', material: 'madera', materiales: ['madera', 'metal', 'lacado'] },
      ],
    })
  })

  it('las etiquetas propias de los valores, sí/no en los booleanos y la marca de las variantes que dependen del mueble', () => {
    const { variantes } = fichaDeTipo(tipo('cama'))

    expect(variantes.find((v) => v.clave === 'cabecero')!.valores).toEqual([{ valor: true, etiqueta: 'Sí' }, { valor: false, etiqueta: 'No' }])
    const base = variantes.find((v) => v.clave === 'base')!
    expect(base.valores).toContainEqual({ valor: 'nido', etiqueta: 'Cama nido' })
    expect(base.dependeDelMueble).toBe(true)
    expect(variantes.find((v) => v.clave === 'cabecero')).not.toHaveProperty('dependeDelMueble')
  })

  it('la altura desde el suelo es editable donde el tipo lo deja', () => {
    expect(fichaDeTipo(tipo('cuadro')).alturaSuelo.editable).toBe(true)
  })
})

describe('comprobarCambios', () => {
  const sofa = tipo('sofa')

  it('deja pasar lo que el tipo ofrece', () => {
    expect(() => comprobarCambios(sofa, {
      medidas: { ancho: 320, fondo: 80 }, variantes: { plazas: 2, chaise: 'izquierda' }, colores: { tapizado: '#112233' }, materiales: { patas: 'metal' },
    })).not.toThrow()
  })

  it.each([
    ['una medida por encima del rango', { medidas: { ancho: 400 } }, /ancho.*140 a 320 cm/],
    ['una medida por debajo del rango', { medidas: { fondo: 10 } }, /fondo.*80 a 110 cm/],
    ['una variante que el tipo no tiene', { variantes: { color: 'rojo' } }, /no tiene la variante «color».*plazas, chaise/],
    ['un valor que la variante no admite', { variantes: { chaise: 'arriba' } }, /«chaise».*"no", "izquierda" o "derecha"/],
    ['un número como texto', { variantes: { plazas: '3' } }, /«plazas».*2 o 3/],
    ['una zona de color que el tipo no tiene', { colores: { cojines: '#112233' } }, /no tiene la zona de color «cojines».*tapizado, patas/],
    ['un material en una zona sin elección', { materiales: { tapizado: 'madera' } }, /«tapizado».*no deja elegir/],
    ['un material que la zona no ofrece', { materiales: { patas: 'vidrio' } }, /«patas».*madera, metal o lacado/],
    ['un material en una zona que no existe', { materiales: { cojines: 'tela' } }, /no tiene la zona de color «cojines»/],
    ['la altura desde el suelo en un tipo que no la deja cambiar', { alturaSuelo: 20 }, /altura desde el suelo/],
  ] as const)('rechaza %s, diciendo qué vale', (_caso, cambios, motivo) => {
    expect(errorDe(() => comprobarCambios(sofa, cambios as Parameters<typeof comprobarCambios>[1])).message).toMatch(motivo)
  })
})

describe('comprobarVariantesDelElemento', () => {
  const cama = tipo('cama')

  it('rechaza un valor que el mueble, con sus medidas, no admite, y dice cuáles sí', () => {
    const baja = { ...elementoNuevo(cama, { x: 0, y: 0 }), medidas: { ancho: 150, fondo: 200, alto: 30 } }

    expect(errorDe(() => comprobarVariantesDelElemento(cama, baja, { base: 'canape' })).message).toMatch(/«base».*"patas"/)
  })

  it('deja pasar los valores que admite', () => {
    const alta = { ...elementoNuevo(cama, { x: 0, y: 0 }), variantes: { base: 'nido' } }

    expect(() => comprobarVariantesDelElemento(cama, alta, { base: 'nido', lado: 'izquierda' })).not.toThrow()
  })
})
