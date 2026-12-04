// Run in an isolated public-site packaging checkout. Never deploy the operator token.
import { writeFile } from 'node:fs/promises'
import { reviewedPair, team } from '../release/route.js'
const [environment, id, commit] = process.argv.slice(2)
if (!process.env.VERCEL_TOKEN || !/^dpl_[a-zA-Z0-9]+$/.test(id)) throw new Error('Supply the operator token and an exact deployment ID.')
const response = await fetch('https://api.vercel.com/v13/deployments/' + id + '?teamId=' + team, {
  headers: { Authorization: 'Bearer ' + process.env.VERCEL_TOKEN }, redirect: 'error',
})
if (!response.ok) throw new Error('Deployment metadata unavailable (' + response.status + ').')
const pair = reviewedPair(await response.json(), environment, id, commit)
await writeFile(new URL('../release/intake-pair.js', import.meta.url), 'export default ' + JSON.stringify(pair, null, 2) + '\n')
console.log('Pinned', pair.id, pair.host, pair.environment, pair.commit)
