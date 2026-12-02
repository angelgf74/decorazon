/** La respuesta de una herramienta: el dato como texto JSON, que es lo que lee el modelo. */
export function respuestaJson(dato: unknown): { content: { type: 'text'; text: string }[] } {
  return { content: [{ type: 'text', text: JSON.stringify(dato) }] }
}

/** Una respuesta que ya es texto, sin envolver en JSON. */
export function respuestaDeTexto(texto: string): { content: { type: 'text'; text: string }[] } {
  return { content: [{ type: 'text', text: texto }] }
}
