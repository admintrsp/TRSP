const project = 'prj_O0C3CuMsu7zn0TFCGb9vwnxnqdmH'
const production = 'https://xfwbthdvgdmoovhsobex.supabase.co/functions/v1/application-intake'
const sandbox = 'https://sjsvmfiftyxjedmrnezh.supabase.co/functions/v1/application-intake'

export function intakeCaller(env, headers) {
  let url, secret, identity
  if (!env.VERCEL_ENV && !env.VERCEL && !env.VERCEL_TARGET_ENV && ['current', 'recovery'].includes(env.TRSP_STAGING_PAIR)) {
    url = sandbox
    secret = env.SANDBOX_APPLICATION_CALLER_SECRET
    identity = env.VERCEL_OIDC_TOKEN
  } else {
    if (env.VERCEL_PROJECT_ID !== project || (env.VERCEL_TARGET_ENV && env.VERCEL_TARGET_ENV !== env.VERCEL_ENV)) return null
    if (env.VERCEL_ENV === 'production') {
      url = production
      secret = env.PRODUCTION_APPLICATION_CALLER_SECRET
    } else if (env.VERCEL_ENV === 'preview') {
      url = sandbox
      secret = env.SANDBOX_APPLICATION_CALLER_SECRET
    } else return null
    identity = headers?.['x-vercel-oidc-token']
  }
  if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret) || typeof identity !== 'string' || !identity) return null
  return {url, headers: {'x-trsp-intake-secret': secret, 'x-trsp-caller-identity': identity}}
}
