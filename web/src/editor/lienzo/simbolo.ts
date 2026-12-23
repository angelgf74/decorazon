import { cajaDePieza, type CajaLocal, type DefinicionTipo, type Elemento, type PiezaLocal } from '../../nucleo'

/** Un trazado del símbolo, en cm y en el sistema local del mueble (centro en 0,0, sin girar). */
export interface Trazo {
  d: string
  color: string
  opacidad: number
  /** Solo en tubos: ancho del trazo en cm; sin relleno. */
  grosor?: number
}

/** Lo más fino que se dibuja: un tirador o un grifo, vistos desde arriba, son ruido. */
const FINO_CM = 3
const OPACIDAD_MAMPARA = 0.35
/** Con 4 lados, una revolución es una pirámide de caras alineadas con los ejes: desde arriba, un rectángulo. */
const LADOS_PIRAMIDE = 4

/** Tipos cuyo dibujo no llena su caja: ni fondo de color ni contorno marcado. Uno nuevo la llena mientras no se apunte aquí. */
const NO_LLENAN = new Set(['cortina', 'perchero', 'lampara-pie', 'planta', 'bide', 'inodoro', 'silla-oficina'])
export const llenaSuHuella = (def: DefinicionTipo): boolean => !NO_LLENAN.has(def.id)

const n = (x: number) => Math.round(x * 10) / 10
const linea = (ps: readonly (readonly number[])[]) => `M${ps.map(([x, y]) => `${n(x!)} ${n(y!)}`).join('L')}`

function elipse(cx: number, cy: number, rx: number, ry: number): string {
  const arco = (dx: number) => `a${n(rx)} ${n(ry)} 0 1 0 ${n(dx)} 0`
  return `M${n(cx - rx)} ${n(cy)}${arco(2 * rx)}${arco(-2 * rx)}Z`
}

function rectanguloRedondo({ x0, y0, x1, y1 }: CajaLocal, radio: number): string {
  const r = n(Math.min(radio, (x1 - x0) / 2, (y1 - y0) / 2))
  if (r === 0) return `M${n(x0)} ${n(y0)}H${n(x1)}V${n(y1)}H${n(x0)}Z`
  const esquina = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`
  return `M${n(x0 + r)} ${n(y0)}H${n(x1 - r)}${esquina(r, r)}V${n(y1 - r)}${esquina(-r, r)}H${n(x0 + r)}${esquina(-r, -r)}V${n(y0 + r)}${esquina(r, -r)}Z`
}

/**
 * Una revolución desde arriba: su radio mayor y, si es hueca, el borde interior de lo más alto. Sin fondo (la pantalla de una
 * lámpara) ese borde es un agujero; con él (una taza, un seno: el perfil llega al eje) va en un trazado aparte, con su relleno.
 */
function revolucion(p: Extract<PiezaLocal, { forma: 'revolucion' }>): string[] {
  const k = p.escalaY ?? 1
  const mayor = Math.max(...p.perfil.map(([r]) => r))
  const alto = Math.max(...p.perfil.map(([, z]) => z))
  const interior = Math.min(...p.perfil.filter(([, z]) => z > alto - 0.5).map(([r]) => r))
  const hueca = interior > 3 && interior < mayor - 1
  const fuera = elipse(p.cx, p.cy, mayor, mayor * k)
  if (!hueca) return [fuera]
  const dentro = elipse(p.cx, p.cy, interior, interior * k)
  return p.perfil.some(([r]) => r === 0) ? [fuera, dentro] : [fuera + dentro]
}

interface Proyectada { trazos: Trazo[]; caja: CajaLocal; tapa: boolean }

function proyectar(p: PiezaLocal, def: DefinicionTipo, e: Elemento): Proyectada {
  const caja = cajaDePieza(p)
  const color = p.color ?? e.colores[p.zona] ?? def.zonasColor.find((z) => z.clave === p.zona)?.defecto ?? '#cccccc'
  const opacidad = p.material === 'mampara' ? OPACIDAD_MAMPARA : 1
  const con = (ds: string | string[], tapa = false, grosor?: number): Proyectada =>
    ({ caja, tapa: tapa && opacidad === 1, trazos: [ds].flat().map((d) => ({ d, color, opacidad, ...(grosor === undefined ? {} : { grosor }) })) })
  if (p.forma === 'cilindro') return con(elipse(p.cx, p.cy, p.r, p.r))
  if (p.forma === 'tubo') return con(linea(p.puntos) + (p.cerrado ? 'Z' : ''), false, 2 * p.r)
  if (p.forma === 'extrusion' && p.plano === 'planta') return con([p.contorno, ...(p.huecos ?? [])].map((c) => `${linea(c)}Z`).join(''))
  if (p.forma === 'revolucion' && p.lados !== LADOS_PIRAMIDE) return con(revolucion(p))
  return con(rectanguloRedondo(caja, p.forma === 'caja' ? (p.radio ?? 0) : 0), true)
}

const fina = ({ trazos, caja }: Proyectada) => (trazos[0]?.grosor ?? Math.min(caja.x1 - caja.x0, caja.y1 - caja.y0)) < FINO_CM

/**
 * Un documento importado puede traer cualquier medida entera, y hay modelos que hacen una pieza cada tantos centímetros: una
 * cortina de 5 km desbordaba la pila y se llevaba el plano por delante. El editor no deja pasar del máximo del tipo.
 */
const desmedido = (def: DefinicionTipo, { medidas }: Elemento) =>
  medidas.ancho > def.medidas.ancho.max || medidas.fondo > def.medidas.fondo.max || medidas.alto > def.medidas.alto.max

/** `a` queda entera bajo `b`, con la holgura del redondeo de sus cantos. */
function tapada(a: CajaLocal, b: CajaLocal): boolean {
  const h = 0.6
  return b.x0 <= a.x0 + h && b.y0 <= a.y0 + h && b.x1 >= a.x1 - h && b.y1 >= a.y1 - h
}

/**
 * El símbolo de planta de un mueble: su modelo 3D visto desde arriba, de la pieza más baja a la más alta. Sale solo para
 * cualquier tipo y sigue sus medidas, variantes y colores. Sin las piezas finas (salvo que no haya otras) ni las tapadas.
 * Vacío si el tipo no tiene modelo o las medidas pasan de su máximo: queda la huella.
 */
export function simboloDe(def: DefinicionTipo, e: Elemento): Trazo[] {
  if (desmedido(def, e)) return []
  const todas = (def.modelo3d?.(e) ?? []).map((p) => proyectar(p, def, e))
  const gruesas = todas.filter((p) => !fina(p))
  const piezas = (gruesas.length > 0 ? gruesas : todas).sort((a, b) => a.caja.z1 - b.caja.z1)
  return piezas.filter((p, i) => !piezas.some((q, j) => j > i && q.tapa && tapada(p.caja, q.caja))).flatMap((p) => p.trazos)
}
