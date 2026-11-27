import { Controller, Get, Param } from '@nestjs/common';
import { ShowsService } from './shows.service';

@Controller('shows')
export class ShowsController {
  constructor(private readonly shows: ShowsService) {}

  @Get(':id')
  describe(@Param('id') id: string) {
    return this.shows.describe(id);
  }

  @Get(':id/seats')
  seats(@Param('id') id: string) {
    return this.shows.seatMap(id);
  }
}
