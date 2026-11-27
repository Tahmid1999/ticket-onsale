import {
  Controller,
  ForbiddenException,
  Headers,
  Param,
  Post,
} from '@nestjs/common';
import { isBotKey } from '../race/bot-key';
import { StubProvider } from './stub.provider';

@Controller('stub')
export class StubController {
  constructor(private readonly stub: StubProvider) {}

  // Bots call this with the key; humans only when the stub is their provider (local dev).
  // Real Stripe intents are never in StubIntent, so they 404 here whatever the caller sends.
  @Post('intents/:id/authorize')
  authorize(@Param('id') id: string, @Headers('x-bot-key') botKey?: string) {
    if (!isBotKey(botKey) && process.env.PAY_PROVIDER_FOR_HUMANS !== 'stub') {
      throw new ForbiddenException();
    }
    return this.stub.stubAuthorize(id);
  }
}
