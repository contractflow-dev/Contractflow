import type {
  ContractSite as ContractSiteResponse,
  InventoryItem as InventoryItemResponse,
  InventoryTransaction as InventoryTransactionResponse,
} from '@contractflow/contracts-schema';
import {
  toIntegerString,
  toNullableText,
  toTimestamp,
} from '../../../common/dto/response-values';
import type { ContractSite } from '../entities/contract-site.entity';
import type { InventoryItem } from '../entities/inventory-item.entity';
import type { InventoryTransaction } from '../entities/inventory-transaction.entity';

/** The same shape as the site-management endpoints return. */
export function toContractSiteResponse(
  site: ContractSite,
): ContractSiteResponse {
  return {
    id: site.id,
    contractId: site.contractId,
    name: site.name,
    siteCode: site.siteCode,
    addressLine1: site.addressLine1,
    city: site.city,
    stateRegion: site.stateRegion,
    countryCode: site.countryCode,
    latitudeE6: site.latitudeE6,
    longitudeE6: site.longitudeE6,
    status: site.status,
    createdAt: toTimestamp(site.createdAt),
    updatedAt: toTimestamp(site.updatedAt),
  };
}

export function toInventoryItemResponse(
  item: InventoryItem,
): InventoryItemResponse {
  return {
    id: item.id,
    contractId: item.contractId,
    contractSiteId: item.contractSiteId,
    contractPartyId: item.contractPartyId,
    itemCode: item.itemCode,
    name: item.name,
    category: item.category,
    unitOfMeasure: item.unitOfMeasure,
    quantityOnHandMilli: toIntegerString(item.quantityOnHandMilli),
    reorderLevelMilli: toIntegerString(item.reorderLevelMilli),
    createdAt: toTimestamp(item.createdAt),
    updatedAt: toTimestamp(item.updatedAt),
  };
}

export function toInventoryTransactionResponse(
  transaction: InventoryTransaction,
): InventoryTransactionResponse {
  return {
    id: transaction.id,
    contractId: transaction.contractId,
    inventoryItemId: transaction.inventoryItemId,
    siteDailyLogId: toNullableText(transaction.siteDailyLogId),
    transactionType: transaction.transactionType,
    quantityMilli: toIntegerString(transaction.quantityMilli),
    unitCostMinor: toIntegerString(transaction.unitCostMinor),
    currencyCode: transaction.currencyCode,
    referenceNumber: transaction.referenceNumber,
    counterPartyName: transaction.counterPartyName,
    transactionAt: toTimestamp(transaction.transactionAt),
    performedById: transaction.performedById,
    remarks: transaction.remarks,
    createdAt: toTimestamp(transaction.createdAt),
    updatedAt: toTimestamp(transaction.updatedAt),
  };
}
