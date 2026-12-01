import type { McpServer } from '@modelcontextprotocol/server'
import type { Contexto } from '../contexto'
import { registrarCompartir } from './compartir'
import { registrarCuenta } from './cuenta'
import { registrarDisenos } from './disenos'
import { registrarSugerencias } from './sugerencias'

/** Todas las herramientas del servidor. */
export function registrarTodas(servidor: McpServer, contexto: Contexto): void {
  registrarCuenta(servidor, contexto)
  registrarDisenos(servidor, contexto)
  registrarCompartir(servidor, contexto)
  registrarSugerencias(servidor, contexto)
}
