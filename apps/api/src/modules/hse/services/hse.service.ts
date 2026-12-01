import { Injectable } from '@nestjs/common';
import type { HseInspection as HseInspectionResponse } from '@contractflow/contracts-schema';
import { ContractAccessService } from '../../contract/services/contract-access.service';
import { ContractResourceReader } from '../../contract/services/contract-resource-reader';
import { toHseInspectionResponse } from '../dto/hse-response.dto';
import type { HseInspection } from '../entities/hse-inspection.entity';
import { HseInspectionRepository } from '../repositories/hse-inspection.repository';

/** HSE inspections, read only. Incidents are `IncidentService`. */
@Injectable()
export class HseService {
  readonly inspections: ContractResourceReader<
    HseInspection,
    HseInspectionResponse
  >;

  constructor(
    access: ContractAccessService,
    inspections: HseInspectionRepository,
  ) {
    this.inspections = new ContractResourceReader(
      access,
      inspections,
      'hse',
      'HSE inspection',
      toHseInspectionResponse,
    );
  }
}
