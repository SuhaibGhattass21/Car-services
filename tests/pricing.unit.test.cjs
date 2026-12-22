const test = require('node:test')
const assert = require('node:assert/strict')
const {
  divide,
  priceQuote,
  pricingPolicyOf,
} = require('../dist/modules/quotes/domain/rules/pricing.rules')
const { newQuoteOf } = require('../dist/modules/quotes/domain/rules/quote.rules')
const { InvalidInput } = require('../dist/shared/errors')

const policy = (o = {}) =>
  pricingPolicyOf({
    fixed_minor: 1000,
    minimum_minor: 5000,
    rate: 0.1,
    eligible_components: ['labor', 'part'],
    rounding_method: 'half_up',
    ...o,
  })

test('rounding methods divide whole numbers the way their names say', () => {
  assert.deepEqual(
    [7n, 7n, 7n, 7n].map((n, i) => divide(n * 10n, 10n, ['half_up', 'half_even', 'floor', 'ceil'][i])),
    [7n, 7n, 7n, 7n],
  )
  // 2.5 and 3.5 and 2.4 and 2.6
  for (const [n, how, want] of [
    [25n, 'half_up', 3n],
    [25n, 'half_even', 2n],
    [35n, 'half_even', 4n],
    [24n, 'half_up', 2n],
    [26n, 'half_even', 3n],
    [21n, 'ceil', 3n],
    [29n, 'floor', 2n],
  ])
    assert.equal(divide(n, 10n, how), want, `${n} ${how}`)
})

test('a policy is read only when it is a price policy with a known rounding method', () => {
  assert.equal(pricingPolicyOf(null), null)
  assert.equal(pricingPolicyOf({ schema_version: 1, settings: {} }), null)
  assert.equal(policy({ rounding_method: 'banker' }), 'rounding')
  const p = policy()
  assert.deepEqual(
    [p.fixed, p.minimum, p.rate, p.eligible, p.rounding],
    [1000n, 5000n, 10_000_000n, ['labor', 'part'], 'half_up'],
  )
})

test('the company fee is the larger of the minimum and the fixed part plus the rate on the eligible cost', () => {
  const line = (o) => ({
    kind: 'labor',
    qty: 10_000n,
    cost: 0n,
    selling: 0n,
    discount: 0n,
    fee: 0n,
    ...o,
  })
  // Basis 100000: 1000 + 10% of 100000 = 11000, above the minimum.
  const big = priceQuote(policy(), [
    line({ cost: 60_000n, selling: 90_000n }),
    line({ kind: 'part', cost: 40_000n, selling: 50_000n }),
  ])
  assert.deepEqual([big.costBasis, big.companyFee, big.total], [100_000n, 11_000n, 140_000n])
  // Basis 10000: 1000 + 1000 = 2000, below the minimum 5000.
  assert.equal(priceQuote(policy(), [line({ cost: 10_000n })]).companyFee, 5000n)
  // Fee lines and kinds that are not eligible never count toward the basis.
  const skipped = priceQuote(policy({ eligible_components: ['labor', 'fee', 'transport'] }), [
    line({ cost: 10_000n }),
    line({ kind: 'fee', cost: 99_999n }),
    line({ kind: 'part', cost: 99_999n }),
    line({ kind: 'transport', cost: 20_000n }),
  ])
  assert.equal(skipped.costBasis, 30_000n)
  assert.equal(skipped.companyFee, 5000n)
})

test('a line is quantity times selling price plus its fee less its discount, and totals add up', () => {
  const l = (o) => ({
    kind: 'part',
    qty: 15_000n,
    cost: 100n,
    selling: 333n,
    discount: 0n,
    fee: 0n,
    ...o,
  })
  // 1.5 x 333 = 499.5 -> 500 by half-up, 499 by floor.
  assert.equal(priceQuote(policy(), [l()]).lines[0].total, 500n)
  assert.equal(priceQuote(policy({ rounding_method: 'floor' }), [l()]).lines[0].total, 499n)
  const r = priceQuote(policy(), [l({ fee: 50n }), l({ qty: 20_000n, selling: 100n, discount: 30n })])
  assert.deepEqual([r.lines[0].total, r.lines[1].total, r.total, r.discount], [550n, 170n, 720n, 30n])
})

test('a quotation body is strict about shape, quantity and money', () => {
  const line = (o = {}) => ({
    work: '7f3c9a6e-1b2d-4c8e-9a10-5d6e7f8a9b0c',
    kind: 'labor',
    description: 'Brake job',
    qty: 1.5,
    unit: 'hour',
    cost: 100,
    selling: 200,
    discount: 0,
    fee: 0,
    ...o,
  })
  const body = (o = {}) => ({
    kind: 'repair',
    policy: '8a4d0b7f-2c3e-4d9f-8b21-6e7f8a9b0c1d',
    terms: 'Net 7',
    expires: '2030-01-01T00:00:00Z',
    deposit: 0,
    lines: [line()],
    ...o,
  })
  const v = newQuoteOf(body())
  assert.deepEqual([v.lines[0].qty, v.deposit, v.expires], [15_000n, 0, '2030-01-01T00:00:00.000Z'])
  for (const bad of [
    null,
    [],
    body({ extra: 1 }),
    body({ kind: 'x' }),
    body({ lines: [] }),
    body({ lines: 'x' }),
    body({ deposit: -1 }),
    body({ deposit: 1.5 }),
    body({ expires: 'soon' }),
    body({ terms: ' ' }),
    body({ lines: [line({ qty: 0 })] }),
    body({ lines: [line({ qty: 1.00001 })] }),
    body({ lines: [line({ cost: -1 })] }),
    body({ lines: [line({ selling: 1e13 })] }),
    body({ lines: [line({ kind: 'tax' })] }),
    body({ lines: [line({ extra: 1 })] }),
    body({ lines: [{ ...line(), work: undefined }] }),
  ])
    assert.throws(() => newQuoteOf(bad), InvalidInput, JSON.stringify(bad))
})
