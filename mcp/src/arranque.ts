import { crearServidorHttp } from './servidor'

const entorno = process.env
const puerto = Number(entorno.PORT ?? 5323)
const host = entorno.HOST ?? '127.0.0.1'
const urlDeApi = entorno.DECORAZON_API_URL ?? 'https://decorazon-api.angelgf.com.es'
const urlDeWeb = entorno.DECORAZON_WEB_URL ?? 'https://decorazon.angelgf.com.es'
const hosts = (entorno.DECORAZON_MCP_HOSTS ?? 'decorazon-mcp.angelgf.com.es,localhost,127.0.0.1')
  .split(',')
  .map((h) => h.trim())
  .filter((h) => h !== '')

crearServidorHttp({ urlDeApi, urlDeWeb, hosts }).listen(puerto, host, () => {
  console.log(`MCP de Decorazon en http://${host}:${puerto}/mcp (API: ${urlDeApi}; hosts: ${hosts.join(', ')})`)
})
