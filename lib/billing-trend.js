// Only the three plotted numbers travel with the chart. Rates, identities and
// call metadata stay on the paged detail endpoint.
export function billingTrend(calls) {
  const cost = [], tokens = [], cache = []
  for (const call of calls) {
    let inputs = 0, reads = 0, output = 0
    for (const row of call.rows) {
      if (row.bucket === 'output') output += row.tokens
      if (row.bucket === 'cacheRead') reads += row.tokens
      if (row.bucket === 'input' || row.bucket === 'cacheRead' || row.bucket === 'cacheWrite') inputs += row.tokens
    }
    cost.push(call.priced ? call.cost : null)
    tokens.push(inputs + output)
    cache.push(inputs ? reads / inputs * 100 : null)
  }
  return { cost, tokens, cache }
}
