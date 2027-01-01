import { Address } from 'viem'
import { paymentMiddleware, Resource, Network } from 'x402-next'
import { NextRequest, NextResponse } from 'next/server'
import { handlePaymentMiddleware, X402Delegate } from './lib/fortune-middleware'

const address = process.env.NEXT_PUBLIC_RECEIVER_ADDRESS as Address
const network = process.env.NEXT_PUBLIC_NETWORK as Network
const facilitatorUrl = process.env.NEXT_PUBLIC_FACILITATOR_URL as Resource
const cdpClientKey = process.env.NEXT_PUBLIC_CDP_CLIENT_KEY as string
const fortuneSessionSecret =
  process.env.FORTUNE_SESSION_SECRET || process.env.OPENAI_API_KEY

const fortunePaymentConfig = {
  price: '$0.01',
  config: {
    description: 'AI Fortune Telling Service',
  },
  network,
}

const x402PaymentMiddleware = paymentMiddleware(
  address,
  {
    '/pay-fortune': fortunePaymentConfig,
    '/fortune': fortunePaymentConfig,
    '/api/devine': fortunePaymentConfig,
    '/content/cheap': {
      price: '$0.01',
      config: {
        description: 'Access to cheap content',
      },
      network,
    },
    '/content/expensive': {
      price: '$0.25',
      config: {
        description: 'Access to expensive content',
      },
      network,
    },
  },
  {
    url: facilitatorUrl,
  },
  {
    cdpClientKey,
    appLogo: '/logos/x402-examples.png',
    appName: 'x402 Demo',
    sessionTokenEndpoint: '/api/x402/session-token',
  },
)

export const middleware = (req: NextRequest) => {
  const delegate = x402PaymentMiddleware as unknown as X402Delegate
  return handlePaymentMiddleware(req, delegate, fortuneSessionSecret, () => NextResponse.next())
}

// Configure which paths the middleware should run on
export const config = {
  matcher: [
    '/pay-fortune',
    '/fortune',
    '/api/devine',
    '/content/cheap',
    '/content/expensive',
  ],
}
