import type { McpServer } from '@modelcontextprotocol/server'
import type { Contexto } from '../contexto'
import { registrarCatalogo } from './catalogo'
import { registrarCompartir } from './compartir'
import { registrarCuenta } from './cuenta'
import { registrarDisenos } from './disenos'
import { registrarElementos } from './elementos'
import { registrarSugerencias } from './sugerencias'

/** Todas las herramientas del servidor. */
export function registrarTodas(servidor: McpServer, contexto: Contexto): void {
  registrarCuenta(servidor, contexto)
  registrarDisenos(servidor, contexto)
  registrarCompartir(servidor, contexto)
  registrarCatalogo(servidor)
  registrarElementos(servidor, contexto)
  registrarSugerencias(servidor, contexto)
}
