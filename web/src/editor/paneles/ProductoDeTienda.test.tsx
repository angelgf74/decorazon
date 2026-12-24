// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { evento } from '../../analitica'
import { anadirElemento, cambiarTipo, catalogoBase, vincularTienda, type OrigenTienda } from '../../nucleo'
import { textos } from '../../textos'
import { hoy } from '../comunes/formatos'
import { almacen, reiniciarAlmacen } from '../estado/almacen'
import { guardarProducto, leerProductos, reiniciarMisProductos } from './misProductos'
import PanelPropiedades from './PanelPropiedades'

vi.mock('../../analitica', () => ({ evento: vi.fn() }))

const t = textos.tienda
let id = ''

beforeEach(() => {
  reiniciarAlmacen()
  almacen.getState().crear('dormitorio', 400, 330, 250)
  almacen.getState().irAPaso(2)
  almacen.getState().cambiar((d) => {
    const r = anadirElemento(d, catalogoBase, 'armario', { x: 200, y: 165 })
    id = r.id
    return r.documento
  })
  almacen.getState().seleccionar({ tipo: 'elemento', id })
})

const elemento = () => almacen.getState().documento!.elementos[0]!

async function rellenar(etiqueta: string, valor: string) {
  const campo = screen.getByLabelText(etiqueta)
  // Referencia, precio y fecha van plegados.
  if (campo.closest('[hidden]')) await userEvent.click(screen.getByRole('button', { name: t.masDatos }))
  await userEvent.clear(campo)
  if (valor) await userEvent.type(campo, valor)
}

function vincular(origen: OrigenTienda, medidas = { ancho: 100, fondo: 58, alto: 201 }) {
  almacen.getState().cambiar((d) => vincularTienda(d, catalogoBase, id, origen, medidas))
}

describe('ProductoDeTienda', () => {
  it('«Es de una tienda» abre el formulario con las medidas del mueble; guardar lo vincula en un solo paso de deshacer', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    expect((screen.getByLabelText(t.campos.ancho) as HTMLInputElement).value).toBe(String(elemento().medidas.ancho))
    await rellenar(t.campos.proveedor, 'IKEA')
    await rellenar(t.campos.nombre, 'PAX')
    await rellenar(t.campos.referencia, '805.483.84')
    await rellenar(t.campos.url, 'www.ikea.com/es/es/p/pax-80548384/?utm_source=x')
    await rellenar(t.campos.precio, '199,99')
    await rellenar(t.campos.ancho, '100')
    await rellenar(t.campos.fondo, '58')
    await rellenar(t.campos.alto, '201')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))

    expect(elemento().origen).toEqual({
      tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX', referencia: '805.483.84',
      url: 'https://www.ikea.com/es/es/p/pax-80548384/', precio: 199.99, fechaPrecio: hoy(),
    })
    expect(elemento().medidas).toEqual({ ancho: 100, fondo: 58, alto: 201 })
    expect(screen.getByRole('heading', { name: 'PAX' })).toBeInTheDocument()
    almacen.getState().deshacer()
    expect(elemento().origen).toEqual({ tipo: 'generico' })
  })

  it('sin tienda ni nombre, o con una dirección que no es web, no guarda y lo dice en cada campo', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await rellenar(t.campos.url, 'javascript:alert(1)')
    await rellenar(t.campos.precio, '12,345')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(elemento().origen).toEqual({ tipo: 'generico' })
    expect(screen.getByLabelText(t.campos.proveedor)).toHaveAccessibleDescription(t.errores.proveedor)
    expect(screen.getByLabelText(t.campos.nombre)).toHaveAccessibleDescription(t.errores.nombre)
    expect(screen.getByLabelText(t.campos.url)).toHaveAccessibleDescription(t.errores.url)
    expect(screen.getByLabelText(t.campos.precio)).toHaveAccessibleDescription(t.errores.precio)
    expect(screen.getByLabelText(t.campos.url)).toHaveFocus()
  })

  it('una medida fuera del rango del tipo no se recorta en silencio: se avisa y no se guarda', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await rellenar(t.campos.proveedor, 'IKEA')
    await rellenar(t.campos.nombre, 'PAX')
    await rellenar(t.campos.ancho, '500')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(elemento().origen).toEqual({ tipo: 'generico' })
    expect(screen.getByLabelText(t.campos.ancho)).toHaveAccessibleDescription(t.errores.medida(40, 400))
  })

  it('al escribir el precio se pone la fecha de hoy, y se puede corregir', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    const fecha = screen.getByLabelText(t.campos.fechaPrecio) as HTMLInputElement
    expect(fecha.value).toBe('')
    await rellenar(t.campos.precio, '50')
    expect(fecha.value).toBe(hoy())
    await rellenar(t.campos.proveedor, 'IKEA')
    await rellenar(t.campos.nombre, 'MALM')
    await rellenar(t.campos.fechaPrecio, '2026-10-01')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(elemento().origen).toMatchObject({ precio: 50, fechaPrecio: '2026-10-01' })
  })

  it('cancelar no cambia nada', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await rellenar(t.campos.proveedor, 'IKEA')
    await userEvent.click(screen.getByRole('button', { name: t.cancelar }))
    expect(elemento().origen).toEqual({ tipo: 'generico' })
    expect(screen.getByRole('button', { name: t.esDeTienda })).toBeInTheDocument()
  })

  it('vinculado: ficha de solo lectura, medidas sin campos, enlace seguro, nota de marcas y lo paramétrico sigue editable', () => {
    vincular({ tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX', referencia: '805.483.84', url: 'https://www.ikea.com/es/es/p/pax/', precio: 199, fechaPrecio: '2026-11-03' })
    render(<PanelPropiedades />)
    expect(screen.getByRole('heading', { name: 'PAX' })).toBeInTheDocument()
    expect(screen.getByText(t.deTienda('Armario', 'IKEA'))).toBeInTheDocument()
    const ficha = screen.getByRole('region', { name: t.titulo })
    expect(within(ficha).getByText('805.483.84')).toBeInTheDocument()
    expect(within(ficha).getByText(/199,00\s€ \(anotado el 03\/11\/2026\)/)).toBeInTheDocument()
    expect(within(ficha).getByText('100 × 58 × 201 cm')).toBeInTheDocument()
    const enlace = within(ficha).getByRole('link', { name: t.verEnTienda })
    expect(enlace).toHaveAttribute('href', 'https://www.ikea.com/es/es/p/pax/')
    expect(enlace).toHaveAttribute('target', '_blank')
    expect(enlace).toHaveAttribute('rel', 'noopener noreferrer nofollow')
    expect(screen.getByText(t.marcas)).toBeInTheDocument()
    expect(screen.queryByLabelText(textos.propiedades.ancho)).toBeNull()
    expect(screen.getByLabelText(textos.propiedades.giro)).toBeInTheDocument()
  })

  it('«Editar producto» abre el formulario con sus datos; «Desvincular» lo vuelve genérico con las mismas medidas', async () => {
    vincular({ tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX', precio: 199, fechaPrecio: '2026-11-03' })
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.editar }))
    expect((screen.getByLabelText(t.campos.nombre) as HTMLInputElement).value).toBe('PAX')
    expect((screen.getByLabelText(t.campos.precio) as HTMLInputElement).value).toBe('199')
    expect((screen.getByLabelText(t.campos.fechaPrecio) as HTMLInputElement).value).toBe('2026-11-03')
    await rellenar(t.campos.ancho, '150')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(elemento().medidas.ancho).toBe(150)
    // Sin tocar el precio, la fecha se queda la que era.
    expect(elemento().origen).toMatchObject({ fechaPrecio: '2026-11-03' })

    await userEvent.click(screen.getByRole('button', { name: t.desvincular }))
    expect(elemento().origen).toEqual({ tipo: 'generico' })
    expect(elemento().medidas.ancho).toBe(150)
    expect(screen.getByLabelText(textos.propiedades.ancho)).toBeInTheDocument()
  })

  it('un precio borrado se guarda sin precio ni fecha', async () => {
    vincular({ tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX', precio: 199, fechaPrecio: '2026-11-03' })
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.editar }))
    await rellenar(t.campos.precio, '')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(elemento().origen).toEqual({ tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX' })
  })

  it('al cambiar de mueble seleccionado se cierra el formulario', async () => {
    const { rerender } = render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    let otro = ''
    almacen.getState().cambiar((d) => {
      const r = anadirElemento(d, catalogoBase, 'cama', { x: 200, y: 250 })
      otro = r.id
      return r.documento
    })
    almacen.getState().seleccionar({ tipo: 'elemento', id: otro })
    rerender(<PanelPropiedades />)
    expect(screen.queryByLabelText(t.campos.proveedor)).toBeNull()
  })
})

describe('ProductoDeTienda: foco y medidas', () => {
  it('al abrir, el foco va al enlace; al guardar, a «Editar producto»; al desvincular, a «Es de una tienda»; al cancelar, también', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    expect(screen.getByLabelText(t.campos.url)).toHaveFocus()
    await rellenar(t.campos.proveedor, 'IKEA')
    await rellenar(t.campos.nombre, 'PAX')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(screen.getByRole('button', { name: t.editar })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: t.desvincular }))
    expect(screen.getByRole('button', { name: t.esDeTienda })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await userEvent.click(screen.getByRole('button', { name: t.cancelar }))
    expect(screen.getByRole('button', { name: t.esDeTienda })).toHaveFocus()
  })

  it('al seleccionar un mueble de tienda, el foco no se mueve', () => {
    vincular({ tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX' })
    render(<PanelPropiedades />)
    expect(screen.getByRole('button', { name: t.editar })).not.toHaveFocus()
  })

  it('una medida con decimales lo dice; al corregir el campo, el error se va sin esperar a guardar', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await rellenar(t.campos.ancho, '100,5')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(screen.getByLabelText(t.campos.ancho)).toHaveAccessibleDescription(t.errores.medidaEntera)
    await rellenar(t.campos.ancho, '100')
    expect(screen.getByLabelText(t.campos.ancho)).not.toHaveAccessibleDescription(t.errores.medidaEntera)
  })

  it('inodoro con la cisterna empotrada: no se pide el alto (es el de la taza) y la ficha enseña ese', async () => {
    let inodoro = ''
    almacen.getState().cambiar((d) => {
      const r = anadirElemento(d, catalogoBase, 'inodoro', { x: 100, y: 100 })
      inodoro = r.id
      return { ...r.documento, elementos: r.documento.elementos.map((x) => (x.id === inodoro ? { ...x, variantes: { ...x.variantes, cisterna: false } } : x)) }
    })
    almacen.getState().seleccionar({ tipo: 'elemento', id: inodoro })
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    expect(screen.queryByLabelText(t.campos.alto)).toBeNull()
    await rellenar(t.campos.proveedor, 'Roca')
    await rellenar(t.campos.nombre, 'Meridian')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    const e = almacen.getState().documento!.elementos.find((x) => x.id === inodoro)!
    expect(within(screen.getByRole('region', { name: t.titulo })).getByText(`${e.medidas.ancho} × ${e.medidas.fondo} × 40 cm`)).toBeInTheDocument()
  })
})

describe('ProductoDeTienda: el enlace primero', () => {
  const PAX = 'https://www.ikea.com/es/es/p/pax-grimo-armario-esquinero-blanco-blanco-s29502652'
  const valor = (etiqueta: string) => (screen.getByLabelText(etiqueta) as HTMLInputElement).value

  async function pegar(etiqueta: string, texto: string) {
    await userEvent.click(screen.getByLabelText(etiqueta))
    await userEvent.paste(texto)
  }

  it('el enlace es el primer campo del formulario', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    const formulario = screen.getByRole('form', { name: t.titulo })
    expect(within(formulario).getAllByRole('textbox')[0]).toBe(screen.getByLabelText(t.campos.url))
  })

  it('pegar el enlace de ejemplo rellena tienda, nombre y referencia, avisa de que es un esquinero y lo dice', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await pegar(t.campos.url, PAX)
    expect(valor(t.campos.proveedor)).toBe('IKEA')
    expect(valor(t.campos.nombre)).toBe('PAX / GRIMO')
    expect(valor(t.campos.referencia)).toBe('295.026.52')
    expect(screen.getByText(t.rellenado)).toBeInTheDocument()
    expect(screen.getByText(t.pareceOtroTipo('un armario esquinero'))).toBeInTheDocument()
    // Medidas y precio no salen del enlace.
    expect(valor(t.campos.precio)).toBe('')
  })

  it('no pisa lo que ya estaba escrito; al salir del campo, rellena lo que falte', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await rellenar(t.campos.nombre, 'Mi armario')
    await rellenar(t.campos.url, PAX)
    await userEvent.tab()
    expect(valor(t.campos.nombre)).toBe('Mi armario')
    expect(valor(t.campos.proveedor)).toBe('IKEA')
  })

  it('«Cambiar a armario esquinero» convierte el mueble (un solo deshacer) y el formulario sigue con lo escrito', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await pegar(t.campos.url, PAX)
    await userEvent.click(screen.getByRole('button', { name: t.cambiarA('armario esquinero') }))
    expect(elemento().tipo).toBe('armario-esquinero')
    expect(elemento().id).toBe(id)
    expect(screen.queryByText(t.pareceOtroTipo('un armario esquinero'))).toBeNull()
    expect(valor(t.campos.nombre)).toBe('PAX / GRIMO')
    // Lo escrito se queda, también las medidas; el foco, en el enlace (no en la página, donde Supr borraría el mueble).
    expect(valor(t.campos.fondo)).toBe('60')
    expect(screen.getByLabelText(t.campos.url)).toHaveFocus()
    almacen.getState().deshacer()
    expect(elemento().tipo).toBe('armario')
  })

  it('pegar las medidas de la ficha rellena ancho, fondo y alto; guardar aplica el color del enlace a la primera zona', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await pegar(t.campos.url, PAX)
    await userEvent.click(screen.getByRole('button', { name: t.cambiarA('armario esquinero') }))
    await pegar(t.medidasPegadas, '110/110x201 cm')
    expect([valor(t.campos.ancho), valor(t.campos.fondo), valor(t.campos.alto)]).toEqual(['110', '110', '201'])
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(elemento()).toMatchObject({
      tipo: 'armario-esquinero',
      medidas: { ancho: 110, fondo: 110, alto: 201 },
      origen: { tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX / GRIMO', referencia: '295.026.52', url: PAX },
      colores: { cuerpo: '#f2f2f0' },
    })
  })

  it('un enlace que no se lee no rellena nada ni enseña la nota', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await pegar(t.campos.url, 'esto no es un enlace')
    expect(valor(t.campos.proveedor)).toBe('')
    expect(screen.queryByText(t.rellenado)).toBeNull()
  })
})

describe('ProductoDeTienda: lo leído sigue al enlace', () => {
  const PAX = 'https://www.ikea.com/es/es/p/pax-grimo-armario-esquinero-blanco-blanco-s29502652'
  const MALM = 'https://www.ikea.com/es/es/p/malm-comoda-de-6-cajones-roble-80403586/'
  const valor = (etiqueta: string) => (screen.getByLabelText(etiqueta) as HTMLInputElement).value

  async function pegarEnlace(texto: string) {
    const campo = screen.getByLabelText(t.campos.url)
    await userEvent.clear(campo)
    await userEvent.click(campo)
    await userEvent.paste(texto)
  }

  it('un segundo enlace sustituye lo que rellenó el primero, pero no lo que tecleó el usuario', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await pegarEnlace(PAX)
    await rellenar(t.campos.referencia, 'mi-ref')
    await pegarEnlace(MALM)
    expect(valor(t.campos.nombre)).toBe('MALM')
    expect(valor(t.campos.referencia)).toBe('mi-ref')
    expect(screen.getByText(t.pareceOtroTipo('una cómoda'))).toBeInTheDocument()
    expect(screen.queryByText(t.pareceOtroTipo('un armario esquinero'))).toBeNull()
  })

  it('al borrar el enlace se van el aviso de tipo y la nota, y al guardar no se pinta su color', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await pegarEnlace(PAX)
    await userEvent.clear(screen.getByLabelText(t.campos.url))
    expect(screen.queryByText(t.pareceOtroTipo('un armario esquinero'))).toBeNull()
    expect(screen.queryByText(t.rellenado)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(elemento().colores.cuerpo).not.toBe('#f2f2f0')
    expect(elemento().origen).toMatchObject({ tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX / GRIMO' })
  })

  it('al volver a «Editar producto» no se vuelve a leer el enlace guardado: ni nota, ni aviso, ni se pisa el color elegido', async () => {
    vincular({ tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX / GRIMO', url: PAX })
    almacen.getState().cambiar((d) => ({ ...d, elementos: d.elementos.map((x) => ({ ...x, colores: { cuerpo: '#123456' } })) }))
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.editar }))
    await userEvent.tab()
    expect(screen.queryByText(t.rellenado)).toBeNull()
    expect(screen.queryByText(t.pareceOtroTipo('un armario esquinero'))).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(elemento().colores.cuerpo).toBe('#123456')
  })
})

describe('medidas extra del armario esquinero', () => {
  let esquinero = ''
  const elEsquinero = () => almacen.getState().documento!.elementos.find((x) => x.id === esquinero)!

  beforeEach(() => {
    almacen.getState().cambiar((d) => {
      const r = anadirElemento(d, catalogoBase, 'armario-esquinero', { x: 300, y: 60 })
      esquinero = r.id
      return r.documento
    })
    almacen.getState().seleccionar({ tipo: 'elemento', id: esquinero })
  })

  it('en Propiedades, un campo por medida extra; cambiar el hueco lo guarda', async () => {
    render(<PanelPropiedades />)
    for (const etiqueta of ['Profundidad del fondo', 'Ancho del ala', 'Hueco: ancho', 'Hueco: fondo']) expect(screen.getByLabelText(etiqueta)).toBeInTheDocument()
    await rellenar('Hueco: ancho', '11{Enter}')
    await rellenar('Hueco: fondo', '58{Enter}')
    expect(elEsquinero().medidasExtra).toMatchObject({ huecoAncho: 11, huecoFondo: 58 })
  })

  it('el formulario del producto las pide como medidas fijas y las guarda con el producto', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    const formulario = screen.getByRole('form', { name: t.titulo })
    expect((within(formulario).getByLabelText(t.campoExtra('Profundidad del fondo')) as HTMLInputElement).value).toBe('58')
    await rellenar(t.campos.proveedor, 'IKEA')
    await rellenar(t.campos.nombre, 'PAX / GRIMO')
    await rellenar(t.campos.ancho, '111')
    await rellenar(t.campos.fondo, '111')
    await rellenar(t.campoExtra('Hueco: ancho'), '11')
    await rellenar(t.campoExtra('Hueco: fondo'), '58')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(elEsquinero()).toMatchObject({ medidas: { ancho: 111, fondo: 111 }, medidasExtra: { huecoAncho: 11, huecoFondo: 58 } })
    // Vinculado: las medidas extra salen en la ficha y no como campos sueltos.
    const ficha = screen.getByRole('region', { name: t.titulo })
    expect(within(ficha).getByText('Hueco del rincón: 11 × 58 cm')).toBeInTheDocument()
    expect(screen.queryByLabelText('Hueco: ancho')).toBeNull()
  })

  it('una medida extra fuera de su rango no se recorta en silencio', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    const formulario = screen.getByRole('form', { name: t.titulo })
    await rellenar(t.campos.proveedor, 'IKEA')
    await rellenar(t.campos.nombre, 'PAX')
    await rellenar(t.campoExtra('Ancho del ala'), '30')
    await rellenar(t.campoExtra('Hueco: ancho'), '25')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(elEsquinero().origen).toEqual({ tipo: 'generico' })
    // Con un ala de 30, el hueco llega como mucho a 20 (los cuerpos tienen que seguir unidos): se avisa, no se recorta.
    expect(within(formulario).getByLabelText(t.campoExtra('Hueco: ancho'))).toHaveAccessibleDescription(t.errores.medida(0, 20))
  })
})

describe('ProductoDeTienda: mis productos (M-17)', () => {
  beforeEach(() => {
    localStorage.removeItem('decorazon.tienda.productos')
    reiniciarMisProductos()
  })

  it('guardar el formulario apunta el producto en mis productos', async () => {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
    await rellenar(t.campos.proveedor, 'IKEA')
    await rellenar(t.campos.nombre, 'PAX')
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(leerProductos()).toMatchObject([{ tipo: 'armario', origen: { proveedor: 'IKEA', nombre: 'PAX' } }])
  })

  it('un mueble genérico del mismo tipo ofrece los guardados; «Usar» lo vincula con sus medidas en un solo paso de deshacer', async () => {
    guardarProducto({ tipo: 'armario', origen: { tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX', precio: 179, fechaPrecio: '2026-11-07' }, medidas: { ancho: 150, fondo: 58, alto: 236 } })
    render(<PanelPropiedades />)
    const lista = screen.getByRole('list', { name: t.misProductos })
    const pasos = almacen.getState().pasado.length
    await userEvent.click(within(lista).getByRole('button', { name: t.usarProducto('PAX', 'IKEA') }))
    expect(elemento().origen).toMatchObject({ tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX', precio: 179 })
    expect(elemento().medidas).toEqual({ ancho: 150, fondo: 58, alto: 236 })
    expect(almacen.getState().pasado.length).toBe(pasos + 1)
    // Ni la tienda ni el producto: solo si hay sesión.
    expect(evento).toHaveBeenCalledWith('producto-usado', { sesion: false })
    // Ya vinculado, se ve su ficha y el foco no cae en la página.
    expect(screen.getByRole('button', { name: t.editar })).toHaveFocus()
  })

  it('los de otro tipo no se ofrecen, y sin guardados no hay lista', () => {
    guardarProducto({ tipo: 'cama', origen: { tipo: 'tienda', proveedor: 'IKEA', nombre: 'MALM' }, medidas: { ancho: 160, fondo: 209, alto: 38 } })
    render(<PanelPropiedades />)
    expect(screen.queryByRole('list', { name: t.misProductos })).toBeNull()
  })

  it('«Quitar» lo borra de mis productos sin tocar el mueble', async () => {
    guardarProducto({ tipo: 'armario', origen: { tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX' }, medidas: { ancho: 100, fondo: 58, alto: 201 } })
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.olvidarProducto('PAX', 'IKEA') }))
    expect(leerProductos()).toEqual([])
    expect(elemento().origen.tipo).toBe('generico')
    expect(screen.queryByRole('list', { name: t.misProductos })).toBeNull()
  })
})

describe('ProductoDeTienda: formulario corto (M-54)', () => {
  const boton = () => screen.getByRole('button', { name: t.masDatos })
  const valor = (etiqueta: string) => (screen.getByLabelText(etiqueta) as HTMLInputElement).value
  async function abrir() {
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.esDeTienda }))
  }
  async function pegarEnlace(texto: string) {
    await userEvent.clear(screen.getByLabelText(t.campos.url))
    await userEvent.click(screen.getByLabelText(t.campos.url))
    await userEvent.paste(texto)
  }

  it('a la vista, enlace, nombre, tienda y medidas; referencia, precio y fecha, plegados', async () => {
    await abrir()
    const { url, nombre, proveedor, ancho, fondo, alto, referencia, precio, fechaPrecio } = t.campos
    const formulario = screen.getByRole('form', { name: t.titulo })
    const visibles = within(formulario).getAllByRole('textbox').concat(within(formulario).getAllByRole('combobox'))
    for (const c of [url, nombre, proveedor, ancho, fondo, alto]) expect(visibles).toContain(screen.getByLabelText(c))
    for (const c of [referencia, precio, fechaPrecio]) expect(screen.getByLabelText(c)).not.toBeVisible()
    expect(boton()).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(boton())
    for (const c of [referencia, precio, fechaPrecio]) expect(screen.getByLabelText(c)).toBeVisible()
    expect(boton()).toHaveAttribute('aria-expanded', 'true')
  })

  it('de una tienda que no se conoce pone su dominio; otro enlace lo cambia y lo tecleado no', async () => {
    await abrir()
    await pegarEnlace('https://www.mueblesgarcia.es/123')
    expect(valor(t.campos.proveedor)).toBe('mueblesgarcia.es')
    expect(screen.getByText(t.rellenado)).toBeInTheDocument()
    await pegarEnlace('https://www.ikea.com/es/es/p/malm-comoda-de-6-cajones-roble-80403586/')
    expect(valor(t.campos.proveedor)).toBe('IKEA')
    await rellenar(t.campos.proveedor, 'Mi tienda')
    await pegarEnlace('https://otra.example/mesa-de-roble')
    expect(valor(t.campos.proveedor)).toBe('Mi tienda')
  })

  it('un dominio larguísimo se recorta a lo que admite la tienda', async () => {
    await abrir()
    await pegarEnlace(`https://${'a'.repeat(50)}.${'b'.repeat(50)}.es/x`)
    expect(valor(t.campos.proveedor)).toHaveLength(60)
  })

  it('un error en lo plegado lo abre y recibe el foco; antes van los de arriba, medidas extra incluidas', async () => {
    almacen.getState().cambiar((d) => cambiarTipo(d, catalogoBase, id, 'armario-esquinero'))
    await abrir()
    await rellenar(t.campos.proveedor, 'IKEA')
    await rellenar(t.campos.nombre, 'PAX')
    await userEvent.click(boton())
    await rellenar(t.campos.precio, 'mucho')
    await userEvent.click(boton())
    const extra = screen.getByLabelText(t.campoExtra(catalogoBase.get('armario-esquinero')!.medidasExtra![0]!.etiqueta))
    await userEvent.clear(extra)
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(extra).toHaveFocus()
    expect(screen.getByLabelText(t.campos.precio)).toBeVisible()

    await userEvent.type(extra, '60')
    await userEvent.click(boton())
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(screen.getByLabelText(t.campos.precio)).toBeVisible()
    expect(screen.getByLabelText(t.campos.precio)).toHaveFocus()
  })

  it('con precio o referencia, «Editar producto» lo abre desplegado; plegarlo y guardar no pierde nada', async () => {
    const origen: OrigenTienda = { tipo: 'tienda', proveedor: 'IKEA', nombre: 'PAX', referencia: '805', precio: 50, fechaPrecio: '2026-10-01' }
    vincular(origen)
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.editar }))
    expect(boton()).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(boton())
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(elemento().origen).toEqual(origen)
  })

  it('Intro en el enlace lo lee antes de guardar', async () => {
    await abrir()
    await rellenar(t.campos.nombre, 'Mesa Roma')
    await userEvent.type(screen.getByLabelText(t.campos.url), 'https://www.mueblesgarcia.es/123{Enter}')
    expect(elemento().origen).toMatchObject({ tipo: 'tienda', proveedor: 'mueblesgarcia.es', nombre: 'Mesa Roma' })
  })

  it('lo que rellena el enlace deja de estar marcado como error', async () => {
    await abrir()
    await userEvent.click(screen.getByRole('button', { name: t.guardar }))
    expect(screen.getByLabelText(t.campos.proveedor)).toHaveAttribute('aria-invalid', 'true')
    await pegarEnlace('https://www.mueblesgarcia.es/123')
    expect(screen.getByLabelText(t.campos.proveedor)).not.toHaveAttribute('aria-invalid')
    expect(screen.getByLabelText(t.campos.nombre)).toHaveAttribute('aria-invalid', 'true')
  })

  it('otro enlace, aunque solo diga la tienda, se lleva el nombre y la referencia del primero: son de otro producto', async () => {
    await abrir()
    await pegarEnlace('https://www.ikea.com/es/es/p/malm-comoda-de-6-cajones-roble-80403586/')
    expect(valor(t.campos.referencia)).not.toBe('')
    await pegarEnlace('https://www.mueblesgarcia.es/123')
    expect([valor(t.campos.proveedor), valor(t.campos.nombre), valor(t.campos.referencia)]).toEqual(['mueblesgarcia.es', '', ''])
  })

  it.each(['https://www.muebleslagaviña.es/1', 'ana@correo.es', 'https://192.168.1.1/x', 'http://localhost/x'])('de «%s» no sale una tienda', async (enlace) => {
    await abrir()
    await pegarEnlace(enlace)
    expect(valor(t.campos.proveedor)).toBe('')
    expect(screen.queryByText(t.rellenado)).toBeNull()
  })

  it('cambiar el enlace por otro de la misma tienda no dice que haya rellenado nada', async () => {
    vincular({ tipo: 'tienda', proveedor: 'mueblesgarcia.es', nombre: 'Mesa', url: 'https://www.mueblesgarcia.es/1' })
    render(<PanelPropiedades />)
    await userEvent.click(screen.getByRole('button', { name: t.editar }))
    await pegarEnlace('https://www.mueblesgarcia.es/2')
    expect(screen.queryByText(t.rellenado)).toBeNull()
  })
})
