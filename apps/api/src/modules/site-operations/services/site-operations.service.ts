import { Injectable } from '@nestjs/common';
import type {
  ContractSite as ContractSiteResponse,
  InventoryItem as InventoryItemResponse,
  InventoryTransaction as InventoryTransactionResponse,
} from '@contractflow/contracts-schema';
import { ContractAccessService } from '../../contract/services/contract-access.service';
import { ContractResourceReader } from '../../contract/services/contract-resource-reader';
import {
  toContractSiteResponse,
  toInventoryItemResponse,
  toInventoryTransactionResponse,
} from '../dto/site-operations-response.dto';
import type { ContractSite } from '../entities/contract-site.entity';
import type { InventoryItem } from '../entities/inventory-item.entity';
import type { InventoryTransaction } from '../entities/inventory-transaction.entity';
import { ContractSiteRepository } from '../repositories/contract-site.repository';
import { InventoryItemRepository } from '../repositories/inventory-item.repository';
import { InventoryTransactionRepository } from '../repositories/inventory-transaction.repository';

/**
 * Generic Project workspace readers for sites and inventory. Daily logs have
 * their own workflow service (`DailyLogService`).
 */
@Injectable()
export class SiteOperationsService {
  readonly sites: ContractResourceReader<ContractSite, ContractSiteResponse>;
  readonly inventoryItems: ContractResourceReader<
    InventoryItem,
    InventoryItemResponse
  >;
  readonly inventoryTransactions: ContractResourceReader<
    InventoryTransaction,
    InventoryTransactionResponse
  >;

  constructor(
    access: ContractAccessService,
    sites: ContractSiteRepository,
    inventoryItems: InventoryItemRepository,
    inventoryTransactions: InventoryTransactionRepository,
  ) {
    this.sites = new ContractResourceReader(
      access,
      sites,
      'project',
      'Site',
      toContractSiteResponse,
    );
    this.inventoryItems = new ContractResourceReader(
      access,
      inventoryItems,
      'project',
      'Inventory item',
      toInventoryItemResponse,
    );
    this.inventoryTransactions = new ContractResourceReader(
      access,
      inventoryTransactions,
      'project',
      'Inventory transaction',
      toInventoryTransactionResponse,
    );
  }
}
