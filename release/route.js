export const hqProject = 'prj_nPzafPDyCJOA2exOV4A3wTxASBAI'
export const publicProject = 'prj_O0C3CuMsu7zn0TFCGb9vwnxnqdmH'
export const team = 'team_96Y1JwNFPN6ZaGxkVo8XuoXx'
const path = '/api/applications/public-intake'
const immutableHost = /^trsp-headquarters-[a-z0-9]+-scott-anderson-s-projects\.vercel\.app$/

export function reviewedPair(deployment, environment, id, commit) {
  const target = environment === 'production' ? 'production' : null
  if (!['production', 'preview'].includes(environment) || !/^dpl_[a-zA-Z0-9]+$/.test(id) ||
      !/^[a-f0-9]{40}$/.test(commit) || deployment.id !== id || deployment.projectId !== hqProject ||
      (deployment.team?.id ?? deployment.ownerId) !== team || deployment.readyState !== 'READY' ||
      deployment.target !== target || deployment.customEnvironmentId ||
      (deployment.gitSource?.sha ?? deployment.meta?.githubCommitSha) !== commit ||
      !immutableHost.test(deployment.url)) throw new Error('HQ deployment does not match the approved release.')
  return { environment, id, commit, host: deployment.url }
}

export function intakeDestination(env, pair) {
  let destination
  if (env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview') {
    if ((env.VERCEL_TARGET_ENV && env.VERCEL_TARGET_ENV !== env.VERCEL_ENV) ||
        env.VERCEL_PROJECT_ID !== publicProject || !pair || env.VERCEL_ENV !== pair.environment ||
        !immutableHost.test(pair.host)) return null
    destination = 'https://' + pair.host + path
  } else {
    if (env.VERCEL || env.VERCEL_ENV || !['current', 'recovery'].includes(env.TRSP_STAGING_PAIR)) return null
    const port = env.TRSP_STAGING_PAIR === 'current' ? '58431' : '58432'
    destination = 'http://127.0.0.1:' + port + path
  }
  return env.HEADQUARTERS_INTAKE_URL === destination ? destination : null
}
