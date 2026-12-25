import { doc, getDoc, runTransaction } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { firestore } from './firestoreService';
import { FirestoreCollections } from './repository';
import { SupplierDoc, SupplierPerformanceDoc } from '../types/firestoreSchema';

export class SupplierManagementService {
  static async calculateSupplierPerformance(
    organizationId: string,
    supplierId: string,
    performedBy: string = 'SYSTEM'
  ): Promise<SupplierPerformanceDoc> {
    const roundScore = (n: number) => Math.round(Math.max(0, Math.min(100, n)) * 100) / 100;

    // 1. Get all non-cancelled POs for this supplier
    const pos = await firestore.purchaseOrders.executeQuery(organizationId, {
      where: [{ field: 'supplierId', operator: '==', value: supplierId }]
    });
    const supplierPos = pos.filter((po: any) => po.status !== 'CANCELLED');
    
    // 2. Get all Receipts for this supplier
    const supplierReceipts = await firestore.inventoryReceipts.executeQuery(organizationId, {
      where: [{ field: 'supplierId', operator: '==', value: supplierId }]
    });

    let matchedReceipts = 0;
    let onTimeDeliveries = 0;
    let lateDeliveries = 0;
    let totalLeadTimeDays = 0;
    let receiptsWithLeadTime = 0;
    let totalOrderedQty = 0;
    let totalReceivedQty = 0;
    let stockoutIncidents = 0;

    for (const receipt of supplierReceipts) {
      const po = supplierPos.find((p: any) => p.id === receipt.purchaseOrderId);
      if (po) {
        matchedReceipts++;
        const receivedAt = Number(receipt.receivedAt);
        const expectedDate = Number(po.expectedDeliveryDate);
        const orderDate = Number(po.orderDate);

        // Calculate late vs on-time
        if (Number.isFinite(expectedDate) && expectedDate > 0 && Number.isFinite(receivedAt) && receivedAt > expectedDate) {
          lateDeliveries++;
        } else {
          onTimeDeliveries++;
        }

        // Calculate lead time in days when both timestamps are valid
        if (Number.isFinite(receivedAt) && Number.isFinite(orderDate) && orderDate > 0 && receivedAt >= orderDate) {
          const leadTimeMs = receivedAt - orderDate;
          const days = leadTimeMs / (1000 * 60 * 60 * 24);
          totalLeadTimeDays += days;
          receiptsWithLeadTime++;
        }

        // Calculate variance safely across line items
        const rLines = Array.isArray(receipt.lineItems) ? receipt.lineItems : [];
        const pLines = Array.isArray(po.lineItems) ? po.lineItems : [];
        for (const rLine of rLines) {
            const recQty = Number(rLine.receivedQuantity);
            if (Number.isFinite(recQty)) {
              totalReceivedQty += Math.abs(recQty);
            }
            const poLine = pLines.find((pLine: any) => pLine.inventoryItemId === rLine.inventoryItemId);
            if (poLine) {
              const ordQty = Number(poLine.quantity);
              if (Number.isFinite(ordQty)) {
                totalOrderedQty += Math.abs(ordQty);
              }
            }
        }
      }
    }

    const averageLeadTime = receiptsWithLeadTime > 0
      ? Math.round((totalLeadTimeDays / receiptsWithLeadTime) * 100) / 100
      : 0;
    const reliabilityScore = matchedReceipts > 0 ? roundScore((onTimeDeliveries / matchedReceipts) * 100) : 100;
    const varianceRate = totalOrderedQty > 0
      ? Math.round((Math.abs(totalOrderedQty - totalReceivedQty) / totalOrderedQty) * 10000) / 10000
      : 0;
    const qualityScore = roundScore(100 - (varianceRate * 100));

    const overallScore = roundScore((reliabilityScore * 0.6) + (qualityScore * 0.4));

    const perfData: Partial<SupplierPerformanceDoc> = {
      supplierId,
      organizationId,
      totalPurchaseOrders: supplierPos.length,
      totalReceipts: supplierReceipts.length,
      onTimeDeliveries,
      lateDeliveries,
      averageLeadTime,
      varianceRate,
      stockoutIncidents,
      reliabilityScore,
      qualityScore,
      overallScore,
      lastCalculatedAt: Date.now()
    };

    // Save or update to performance collection
    const existingList = await firestore.supplierPerformance.executeQuery(organizationId, {
      where: [{ field: 'supplierId', operator: '==', value: supplierId }]
    });
    const existing = existingList[0];

    if (existing) {
      await firestore.supplierPerformance.update(organizationId, existing.id, perfData, performedBy);
      return { ...existing, ...perfData } as SupplierPerformanceDoc;
    } else {
      const createdDoc = await firestore.supplierPerformance.create(organizationId, perfData as Omit<SupplierPerformanceDoc, 'id'>, performedBy);
      return createdDoc;
    }
  }
}

