import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { NextRequest, NextResponse } from 'next/server.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

test('middleware config.matcher and x402 routes protect /fortune and /api/devine', () => {
  const middlewareSource = fs.readFileSync(path.join(__dirname, '..', 'middleware.ts'), 'utf8')
  assert.match(middlewareSource, /matcher:\s*\[[\s\S]*['"]\/fortune['"][\s\S]*\]/, 'config.matcher must include /fortune')
  assert.match(middlewareSource, /matcher:\s*\[[\s\S]*['"]\/api\/devine['"][\s\S]*\]/, 'config.matcher must include /api/devine')
})

test('unpaid requests to /fortune and /api/devine are delegated to x402 payment middleware', async () => {
  const { handlePaymentMiddleware } = await import('../lib/fortune-middleware.ts')
  const delegatedPaths = []
  const fakeX402 = async (req) => {
    delegatedPaths.push(req.nextUrl.pathname)
    return NextResponse.json({ error: 'Payment Required' }, { status: 402 })
  }

  const resFortune = await handlePaymentMiddleware(
    new NextRequest('http://localhost:3000/fortune'),
    fakeX402,
    'test-secret',
    () => NextResponse.next(),
  )
  assert.equal(resFortune.status, 402)

  const resDevine = await handlePaymentMiddleware(
    new NextRequest('http://localhost:3000/api/devine', { method: 'POST' }),
    fakeX402,
    'test-secret',
    () => NextResponse.next(),
  )
  assert.equal(resDevine.status, 402)
  assert.deepEqual(delegatedPaths, ['/fortune', '/api/devine'])
})

test('forged or expired fortune access cookie cannot bypass x402', async () => {
  const { handlePaymentMiddleware, FORTUNE_ACCESS_COOKIE, createFortuneAccessToken } = await import('../lib/fortune-middleware.ts')
  const fakeX402 = async () => NextResponse.json({ error: 'Payment Required' }, { status: 402 })

  const forgedReq = new NextRequest('http://localhost:3000/api/devine', {
    method: 'POST',
    headers: { cookie: `${FORTUNE_ACCESS_COOKIE}=forged.token.value` },
  })
  assert.equal((await handlePaymentMiddleware(forgedReq, fakeX402, 'test-secret', () => NextResponse.next())).status, 402)

  const expiredToken = await createFortuneAccessToken('test-secret', -10, Date.now())
  const expiredReq = new NextRequest('http://localhost:3000/api/devine', {
    method: 'POST',
    headers: { cookie: `${FORTUNE_ACCESS_COOKIE}=${expiredToken}` },
  })
  assert.equal((await handlePaymentMiddleware(expiredReq, fakeX402, 'test-secret', () => NextResponse.next())).status, 402)
})

test('settled /pay-fortune payment mints signed cookie unlocking /fortune and /api/devine', async () => {
  const { handlePaymentMiddleware, FORTUNE_ACCESS_COOKIE } = await import('../lib/fortune-middleware.ts')

  const unpaidRes = await handlePaymentMiddleware(
    new NextRequest('http://localhost:3000/pay-fortune'),
    async () => NextResponse.json({ error: 'Payment Required' }, { status: 402 }),
    'test-secret',
    () => NextResponse.next(),
  )
  assert.equal(unpaidRes.status, 402)
  assert.equal(unpaidRes.cookies.get(FORTUNE_ACCESS_COOKIE), undefined)

  const paidRes = await handlePaymentMiddleware(
    new NextRequest('http://localhost:3000/pay-fortune'),
    async () => NextResponse.next(),
    'test-secret',
    () => NextResponse.next(),
  )
  const cookie = paidRes.cookies.get(FORTUNE_ACCESS_COOKIE)
  assert.ok(cookie?.value, 'expected signed access cookie after settled payment')

  let x402Called = false
  const shouldNotCharge = async () => {
    x402Called = true
    return NextResponse.json({ error: 'Payment Required' }, { status: 402 })
  }

  const fortuneRes = await handlePaymentMiddleware(
    new NextRequest('http://localhost:3000/fortune', {
      headers: { cookie: `${FORTUNE_ACCESS_COOKIE}=${cookie.value}` },
    }),
    shouldNotCharge,
    'test-secret',
    () => NextResponse.next(),
  )
  assert.equal(fortuneRes.status, 200)

  const devineRes = await handlePaymentMiddleware(
    new NextRequest('http://localhost:3000/api/devine', {
      method: 'POST',
      headers: { cookie: `${FORTUNE_ACCESS_COOKIE}=${cookie.value}` },
    }),
    shouldNotCharge,
    'test-secret',
    () => NextResponse.next(),
  )
  assert.equal(devineRes.status, 200)
  assert.equal(x402Called, false)
})
