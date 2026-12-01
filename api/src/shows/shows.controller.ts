import { Controller, Get, Inject, Param } from '@nestjs/common';
import { CLOCK, type Clock } from '../clock';
import { ShowsService } from './shows.service';

@Controller('shows')
export class ShowsController {
  constructor(
    private readonly shows: ShowsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // Declared before ':id', or "demo" would be read as a show id.
  @Get('demo')
  demo() {
    return this.shows.demo(this.clock.now());
  }

  @Get(':id')
  describe(@Param('id') id: string) {
    return this.shows.describe(id);
  }

  @Get(':id/seats')
  seats(@Param('id') id: string) {
    return this.shows.seatMap(id);
  }
}
