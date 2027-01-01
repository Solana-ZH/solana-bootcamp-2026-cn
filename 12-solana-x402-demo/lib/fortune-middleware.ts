import type { NextRequest, NextResponse } from 'next/server'

export const FORTUNE_ACCESS_COOKIE = 'x402_fortune_access'
const FORTUNE_PROTECTED_PATHS = new Set(['/fortune', '/api/devine'])
const DEFAULT_TTL_SECONDS = 600

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

async function signPayload(payload: string, secret: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload))
  return toHex(new Uint8Array(sig))
}

export async function createFortuneAccessToken(
  secret: string,
  ttlSeconds = DEFAULT_TTL_SECONDS,
  nowMs = Date.now(),
): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + ttlSeconds
  const nonceBytes = new Uint8Array(16)
  crypto.getRandomValues(nonceBytes)
  const payload = `${exp}.${toHex(nonceBytes)}`
  const sig = await signPayload(payload, secret)
  return `${payload}.${sig}`
}

export async function verifyFortuneAccessToken(
  token: string | undefined,
  secret: string | undefined,
  nowMs = Date.now(),
): Promise<boolean> {
  if (!token || !secret) return false
  const parts = token.split('.')
  if (parts.length !== 3) return false
  const [expStr, nonce, sig] = parts
  if (!/^\d+$/.test(expStr) || !nonce || !sig) return false
  const exp = Number(expStr)
  if (!Number.isFinite(exp) || exp <= Math.floor(nowMs / 1000)) return false
  const expected = await signPayload(`${expStr}.${nonce}`, secret)
  return timingSafeEqualHex(sig, expected)
}

export type X402Delegate = (
  request: NextRequest,
) => Promise<NextResponse> | NextResponse

export async function handlePaymentMiddleware(
  req: NextRequest,
  delegate: X402Delegate,
  sessionSecret: string | undefined,
  allowNext: () => NextResponse,
): Promise<NextResponse> {
  const pathname = req.nextUrl.pathname

  if (FORTUNE_PROTECTED_PATHS.has(pathname)) {
    const token = req.cookies.get(FORTUNE_ACCESS_COOKIE)?.value
    if (await verifyFortuneAccessToken(token, sessionSecret)) {
      return allowNext()
    }
    return await delegate(req)
  }

  const response = await delegate(req)

  if (
    pathname === '/pay-fortune' &&
    sessionSecret &&
    response.status >= 200 &&
    response.status < 300
  ) {
    const token = await createFortuneAccessToken(sessionSecret)
    response.cookies.set(FORTUNE_ACCESS_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.nextUrl.protocol === 'https:',
      path: '/',
      maxAge: DEFAULT_TTL_SECONDS,
    })
  }

  return response
}
