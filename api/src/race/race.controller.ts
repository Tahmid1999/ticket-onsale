import { Controller, Get, Post } from '@nestjs/common';
import { RaceService } from './race.service';

@Controller('race')
export class RaceController {
  constructor(private readonly race: RaceService) {}

  @Post()
  start() {
    return this.race.start();
  }

  @Get('current')
  current() {
    return this.race.current();
  }
}
