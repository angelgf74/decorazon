/** Un paso de menos de esto es estrecho (decisión de este plan: 60 cm). También es el fondo libre delante de una puerta. */
export const PASO_MINIMO_CM = 60
/** Un hueco de menos de esto no se usa como paso, así que no se avisa (con 20, un armario a un palmo de la pared avisaba). */
export const HUECO_IGNORADO_CM = 30
/** Un mueble a menos de esto de una ventana, y a su altura, se avisa (plan 40); pegado a ella (10 cm) es un error. */
export const CERCA_DE_VENTANA_CM = 30
