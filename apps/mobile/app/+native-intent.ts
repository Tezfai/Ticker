// The session gate handles email URLs and WebBrowser handles provider callbacks.
// Do not pass a one-time code to the router or its history.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  const base = path.split(/[?#]/, 1)[0]
  return base === 'ticker://auth/callback' ||
    base === 'ticker://auth/email' ||
    base.endsWith('/--/auth/email') ||
    base === '/auth/email'
    ? '/'
    : path
}
