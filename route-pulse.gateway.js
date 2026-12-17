// Only the usage observer is exported. No request, response, or routing hooks.
const routes = new Map()
const MAX_GROUPS = 32
const MAX_ROWS = 512
let lastReport = null
let evictedGroups = 0

function integer(value, min, max, fallback) {
  return Number.isInteger(value) ? Math.max(min, Math.min(max, value)) : fallback
}
function label(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_./:@+ -]{0,119}$/.test(value) ? value : 'unknown'
}
function positive(n) {
  return typeof n === 'number' && Number.isFinite(n) && n > 0
}
function percentile(values, p) {
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted.length ? Math.round(sorted[Math.ceil(sorted.length * p) - 1]) : null
}
function summarize(group, min) {
  const rows = group.rows
  if (!rows.length) return null
  const successes = rows.filter(r => r.ok)
  const ttft = successes.filter(r => r.first !== null).map(r => r.first)
  const duration = successes.filter(r => r.ms !== null).map(r => r.ms)
  const speed = successes.filter(r => r.rate !== null).map(r => r.rate)
  return {
    provider: group.provider, model: group.model, n: rows.length,
    ok: successes.length, rateLimited: rows.filter(r => r.limited).length,
    failedOther: rows.filter(r => r.failedOther).length,
    unknownStatus: rows.filter(r => r.unknown).length,
    multiTry: rows.filter(r => r.multiTry).length,
    firstMsN: ttft.length, firstMsP50: ttft.length >= min ? percentile(ttft, .5) : null,
    firstMsP95: ttft.length >= Math.max(min, 20) ? percentile(ttft, .95) : null,
    totalMsN: duration.length, totalMsP50: duration.length >= min ? percentile(duration, .5) : null,
    outputRateN: speed.length, approxOutputTokensPerSecP50: speed.length >= min ? percentile(speed, .5) : null,
    cappedInWindow: group.lastCutAt !== null
  }
}
export function onUsage(row, options) {
  if (!row || row.rejected || !row.provider || !row.model) return
  // Known non-generation operations do not belong in the comparison.
  if (typeof row.operation === 'string' && /embed|image|audio|video|rerank|moderation/i.test(row.operation)) return
  const now = Date.now()
  const cutoff = now - 60000 * integer(options?.windowMinutes, 1, 1440, 60)
  const ttl = 1000 * integer(options?.emitSeconds, 30, 3600, 120)
  const min = integer(options?.minSamples, 1, 100, 5)
  const provider = label(row.provider)
  const model = label(row.served || row.model)
  if (provider === 'unknown' || model === 'unknown') return
  const t = positive(row.time) ? Math.min(row.time, now) : now
  if (t < cutoff) return
  const key = JSON.stringify([provider,model])
  let group = routes.get(key)
  if (!group) {
    if (routes.size === MAX_GROUPS) {
      routes.delete(routes.keys().next().value)
      evictedGroups++
    }
    group = {provider, model, rows: [], lastCutAt: null}
  } else routes.delete(key)
  const status = Number.isInteger(row.status) && row.status >= 100 && row.status <= 599 ? row.status : null
  const limited = status === 429
  const ok = status !== null && status >= 200 && status < 300 && !row.errType
  const failedOther = !limited && (!!row.errType || (status !== null && status >= 400))
  const ms = positive(row.ms) ? row.ms : null
  const first = positive(row.ttftMs) && (ms === null || row.ttftMs <= ms) ? row.ttftMs : null
  const rate = ok && positive(row.output) && first !== null && ms !== null && ms - first >= 100 ? 1000 * row.output / (ms - first) : null
  if (group.rows.length === MAX_ROWS) {
    const dropped = group.rows.shift()
    if (group.lastCutAt === null || dropped.t > group.lastCutAt) group.lastCutAt = dropped.t
  }
  group.rows.push({t, ok, limited, failedOther, unknown: !ok && !limited && !failedOther, ms, first, rate, multiTry: Number.isInteger(row.tries) && row.tries > 1})
  routes.set(key, group)
  if (lastReport === null) { lastReport = now; return }
  if (now - lastReport < ttl && now >= lastReport) return
  lastReport = now
  const all = []
  for (const [id, entry] of routes) {
    entry.rows = entry.rows.filter(r => r.t >= cutoff)
    if (!entry.rows.length) { routes.delete(id); continue }
    if (entry.lastCutAt !== null && entry.lastCutAt < cutoff) entry.lastCutAt = null
    all.push(summarize(entry, min))
  }
  all.sort((a,b) => b.n - a.n)
  console.log('[magpie-route-pulse] ' + JSON.stringify({windowMinutes: integer(options?.windowMinutes,1,1440,60), routes: all.slice(0,8), omittedRoutes: Math.max(0,all.length-8), evictedGroupsSinceLoad: evictedGroups}))
}
