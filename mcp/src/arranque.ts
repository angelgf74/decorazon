import { crearServidorHttp } from './servidor'

const entorno = process.env
const lista = (valor: string) => valor.split(',').map((v) => v.trim()).filter((v) => v !== '')
const puerto = Number(entorno.PORT ?? 5323)
const host = entorno.HOST ?? '127.0.0.1'
const urlDeApi = entorno.DECORAZON_API_URL ?? 'https://decorazon-api.angelgf.com.es'
const urlDeWeb = entorno.DECORAZON_WEB_URL ?? 'https://decorazon.angelgf.com.es'
const hosts = lista(entorno.DECORAZON_MCP_HOSTS ?? 'decorazon-mcp.angelgf.com.es,localhost,127.0.0.1')
// Los valores de `Origin` que se admiten (`https://claude.ai`); sin ninguno, cualquier petición con `Origin` se rechaza.
const origenes = lista(entorno.DECORAZON_MCP_ORIGENES ?? '')

crearServidorHttp({ urlDeApi, urlDeWeb, hosts, origenes }).listen(puerto, host, () => {
  const conOrigenes = origenes.length > 0 ? `; orígenes: ${origenes.join(', ')}` : ''
  console.log(`MCP de Decorazon en http://${host}:${puerto}/mcp (API: ${urlDeApi}; hosts: ${hosts.join(', ')}${conOrigenes})`)
})
