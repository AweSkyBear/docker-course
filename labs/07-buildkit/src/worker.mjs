import { describe, onStop } from './shared.mjs'

console.log(JSON.stringify(describe('worker')))
const timer = setInterval(() => console.log(JSON.stringify(describe('worker'))), 5000)
onStop(() => clearInterval(timer))
