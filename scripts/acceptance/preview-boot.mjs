import process from 'node:process'
import { pathToFileURL } from 'node:url'
const entry = 'D:/Code/Nuxt/my-digital-garden/.output/server/index.mjs'
globalThis._importMeta_ = { url: pathToFileURL(entry).href, env: process.env }
await import(pathToFileURL(entry).href)
