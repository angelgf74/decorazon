/** «Toca el suelo para moverte» sale la primera vez que se entra «Desde dentro», una por carga de la página. */
let vista = false

/** Si toca enseñarla; con eso ya cuenta como vista. */
export function tocaPista(): boolean {
  const primera = !vista
  vista = true
  return primera
}

/** Solo para los tests. */
export function reiniciarPista(): void {
  vista = false
}
