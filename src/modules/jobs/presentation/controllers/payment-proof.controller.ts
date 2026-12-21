import { Body, Controller, Headers, HttpCode, Param, Post, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { PaymentProofService } from '../../application/services/payment-proof.service'
import { paymentProofOf } from '../../domain/rules/payment-proof.rules'

/** Guest path. No session: the request capability is the only credential. */
@Controller('requests')
export class PaymentProofController {
  constructor(private readonly proofs: PaymentProofService) {}
  @Post(':id/payment-proof')
  @HttpCode(200)
  async submit(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-request-capability') capability: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      let value
      try {
        if (!isUuid(id)) throw new InvalidInput()
        value = paymentProofOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the amount, transaction reference and proof', correlation)
        throw e
      }
      const version = versionOf(match)
      if (!key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the Idempotency-Key and If-Match', correlation)
      const out = await this.proofs.submit(id.toLowerCase(), capability, version, value, {
        key,
        correlation,
      })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
