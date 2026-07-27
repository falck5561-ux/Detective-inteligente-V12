import http from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const port = Number(process.env.PORT || 5173)
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
}

const server = http.createServer((request, response) => {
  const rawPath = decodeURIComponent((request.url || '/').split('?')[0])
  const relativePath = rawPath === '/' ? 'index.html' : rawPath.replace(/^\/+/, '')
  const safePath = normalize(relativePath).replace(/^(\.\.[/\\])+/, '')
  let filePath = join(root, safePath)

  if (!existsSync(filePath) || statSync(filePath).isDirectory()) filePath = join(root, 'index.html')

  response.writeHead(200, {
    'Content-Type': mime[extname(filePath).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': filePath.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600',
    'Cross-Origin-Resource-Policy': 'same-origin',
  })
  createReadStream(filePath).pipe(response)
})

server.listen(port, '0.0.0.0', () => {
  console.log(`Clue Notes V14 disponible en http://localhost:${port}`)
  console.log('Para abrirlo en celular, usa la IP de esta computadora con el mismo puerto.')
})
