import assert from 'node:assert/strict'
import test from 'node:test'
const opts = {emitSeconds: 30, minSamples: 2, windowMinutes: 1}
const row = {provider:'sample',model:'model',ms:2000,ttftMs:1000,output:15,status:200}
async function run(rows) {
  const {onUsage} = await import('./route-pulse.gateway.js?' + Math.random())
  const now = Date.now, log = console.log, writes = []
  let time = 1_000_000
  try {
    Date.now = () => time
    console.log = message => writes.push(message)
    for (const [advance, payload] of rows) {
      time += advance
      assert.equal(onUsage({...row,...payload},opts),undefined)
    }
  } finally { Date.now = now; console.log = log }
  return writes.map(line => JSON.parse(line.slice(line.indexOf('{'))))
}
test('summarizes success, 429, unknown, multi-try, and omits all sensitive fields', async () => {
  const [snapshot] = await run([[0,{}],[5,{ms:3000,ttftMs:1500,output:30,tries:2}],[5,{status:429}],[5,{status:0,ms:10}],[30000,{status:502,errType:'error',providerKeyName:'SECRET',prompt:'SECRET',response:'SECRET',providerAccount:'SECRET'}]])
  const s = snapshot.routes[0]
  assert.equal(s.n,5); assert.equal(s.ok,2); assert.equal(s.rateLimited,1)
  assert.equal(s.failedOther,1); assert.equal(s.unknownStatus,1); assert.equal(s.multiTry,1)
  assert.equal(s.firstMsP50,1000); assert.equal(s.firstMsP95,null)
  assert.equal(s.totalMsP50,2000); assert.equal(s.approxOutputTokensPerSecP50,15)
  assert.ok(!JSON.stringify(snapshot).includes('SECRET'))
})
test('expires old rows, uses actual served model, ignores rejected, embeddings and invalid labels', async () => {
  const [snapshot] = await run([[0,{}],[500,{operation:'embeddings'}],[20,{rejected:true}],[20,{provider:'a\nb'}],[61000,{served:'other',ttftMs:0}]])
  assert.equal(snapshot.routes.length,1)
  assert.equal(snapshot.routes[0].model,'other'); assert.equal(snapshot.routes[0].firstMsN,0)
})
test('caps memory and discloses truncated statistics', async () => {
  const [snapshot] = await run([...Array.from({length:520},()=>[0,{}]),[30000,{}]])
  assert.equal(snapshot.routes[0].n,512); assert.equal(snapshot.routes[0].cappedInWindow,true)
})
