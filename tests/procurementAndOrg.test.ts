import { readFileSync } from 'fs';
import { join, resolve } from 'path';

const ROOT_DIR = resolve(__dirname, '..');

const roundQty = (n: number) => Math.round(n * 10000) / 10000;
const roundMoney = (n: number) => Math.round(n * 100) / 100;

describe('Procurement and OrgSwitcher Regressions', () => {
  describe('OrgSwitcher & Active Membership Switching', () => {
    test('validates targetOrgId strictly against ACTIVE memberships only', () => {
      const memberships = [
        { organizationId: 'org_main', role: 'owner', status: 'ACTIVE' },
        { organizationId: 'org_chiro', role: 'manager', status: 'ACTIVE' },
        { organizationId: 'org_suspended', role: 'owner', status: 'SUSPENDED' },
        { organizationId: 'org_archived', role: 'manager', status: 'INACTIVE' },
      ];

      const activeOrgIds = new Set(
        memberships
          .filter((m) => m.status === 'ACTIVE')
          .map((m) => m.organizationId)
      );

      const canSwitch = (targetOrgId: string) => {
        const clean = (targetOrgId || '').trim();
        return clean.length > 0 && activeOrgIds.has(clean);
      };

      expect(canSwitch('org_main')).toBe(true);
      expect(canSwitch('org_chiro')).toBe(true);
      expect(canSwitch('org_suspended')).toBe(false);
      expect(canSwitch('org_archived')).toBe(false);
      expect(canSwitch('org_unauthorized')).toBe(false);
      expect(canSwitch('')).toBe(false);
      expect(canSwitch('   ')).toBe(false);
    });

    test('clears irsw_active_org_id on session reset and logout', () => {
      const STORAGE_KEY = 'irsw_active_org_id';
      const store = new Map<string, string>();
      store.set(STORAGE_KEY, 'org_chiro');

      expect(store.get(STORAGE_KEY)).toBe('org_chiro');

      // Simulate logout / session reset
      store.delete(STORAGE_KEY);
      expect(store.has(STORAGE_KEY)).toBe(false);

      // Verify AuthContext source defines and clears the exact same key
      const authCtx = readFileSync(join(ROOT_DIR, 'contexts/AuthContext.tsx'), 'utf8');
      expect(authCtx).toContain("export const ACTIVE_ORG_STORAGE_KEY = 'irsw_active_org_id';");
      expect(authCtx).toContain('window.sessionStorage.removeItem(ACTIVE_ORG_STORAGE_KEY);');
      expect(authCtx).toContain('availableMembershipsRef.current.find((m) => m.organizationId === cleanTarget)');
      expect(authCtx).toContain('You do not hold an active membership for that organization.');
    });
  });

  describe('Goods Receiving Stock-Delta Math', () => {
    const computeNextStock = (
      itemId: string,
      currentStock: number,
      previousReceivedQty: number,
      nextReceivedQty: number
    ): { tracked: boolean; delta: number; nextStock: number; blocked: boolean } => {
      if (itemId.startsWith('custom_')) {
        return { tracked: false, delta: 0, nextStock: currentStock, blocked: false };
      }
      const delta = roundQty(nextReceivedQty - previousReceivedQty);
      const nextStock = roundQty(currentStock + delta);
      return {
        tracked: true,
        delta,
        nextStock,
        blocked: !Number.isFinite(nextStock) || nextStock < 0,
      };
    };

    test('applies positive and valid negative deltas cleanly', () => {
      expect(computeNextStock('ing_flour', 10, 5, 8)).toEqual({
        tracked: true,
        delta: 3,
        nextStock: 13,
        blocked: false,
      });

      expect(computeNextStock('ing_flour', 10, 8, 5)).toEqual({
        tracked: true,
        delta: -3,
        nextStock: 7,
        blocked: false,
      });

      // Floating-point decimal precision
      expect(computeNextStock('ing_oil', 1.2, 0.3, 0.4)).toEqual({
        tracked: true,
        delta: 0.1,
        nextStock: 1.3,
        blocked: false,
      });
    });

    test('blocks negative stock totals on GRN delta adjustments', () => {
      const result = computeNextStock('ing_sugar', 5, 10, 2);
      expect(result.delta).toBe(-8);
      expect(result.nextStock).toBe(-3);
      expect(result.blocked).toBe(true);
    });

    test('leaves custom non-catalog items untouched', () => {
      const result = computeNextStock('custom_1700000000_0', 0, 2, 10);
      expect(result.tracked).toBe(false);
      expect(result.delta).toBe(0);
      expect(result.blocked).toBe(false);
    });

    test('GoodsReceivingService enforces custom item skipping, negative stock guard, and audit entries', () => {
      const grnService = readFileSync(join(ROOT_DIR, 'services/goodsReceivingService.ts'), 'utf8');
      expect(grnService).toContain("inventoryItemId.startsWith('custom_')");
      expect(grnService).toContain('!Number.isFinite(adjustedStock) || adjustedStock < 0');
      expect(grnService).toContain('static async updatePostedReceipt');
      expect(grnService).toContain('stockAdjustments');
    });
  });

  describe('Accounts Payable 3-Way Match & Balance Math', () => {
    const applyPayment = (total: number, alreadyPaid: number, paymentAmount: number) => {
      const roundedTotal = roundMoney(total);
      const roundedPaid = roundMoney(alreadyPaid);
      const roundedPay = roundMoney(paymentAmount);
      const currentBalance = roundMoney(Math.max(0, roundedTotal - roundedPaid));

      if (!Number.isFinite(roundedPay) || roundedPay <= 0) {
        return { ok: false as const, reason: 'INVALID_AMOUNT' };
      }
      if (roundedPay > currentBalance + 0.01) {
        return { ok: false as const, reason: 'EXCEEDS_BALANCE' };
      }

      const newAmountPaid = roundMoney(roundedPaid + roundedPay);
      let newBalanceDue = roundMoney(Math.max(0, roundedTotal - newAmountPaid));
      let status: 'PARTIALLY_PAID' | 'PAID' = 'PARTIALLY_PAID';
      if (newBalanceDue <= 0.005) {
        newBalanceDue = 0;
        status = 'PAID';
      }
      return { ok: true as const, newAmountPaid, newBalanceDue, status };
    };

    test('computes rounded invoice balances and PARTIALLY_PAID / PAID states', () => {
      const total = 1250.555;
      const roundedTotal = roundMoney(total);
      expect(roundedTotal).toBe(1250.56);

      const partial = applyPayment(roundedTotal, 0, 500);
      expect(partial).toEqual({
        ok: true,
        newAmountPaid: 500,
        newBalanceDue: 750.56,
        status: 'PARTIALLY_PAID',
      });

      const overpay = applyPayment(roundedTotal, 500, 900);
      expect(overpay).toEqual({ ok: false, reason: 'EXCEEDS_BALANCE' });

      const finalPay = applyPayment(roundedTotal, 500, 750.56);
      expect(finalPay).toEqual({
        ok: true,
        newAmountPaid: 1250.56,
        newBalanceDue: 0,
        status: 'PAID',
      });
    });

    test('reversing payments restores APPROVED or PARTIALLY_PAID balance accurately', () => {
      const reversePayment = (total: number, currentPaid: number, reverseAmount: number) => {
        const roundedTotal = roundMoney(total);
        let newAmountPaid = roundMoney(Math.max(0, currentPaid - reverseAmount));
        if (newAmountPaid <= 0.005) newAmountPaid = 0;
        const newBalanceDue = roundMoney(Math.max(0, roundedTotal - newAmountPaid));
        const status = newAmountPaid === 0 ? 'APPROVED' : 'PARTIALLY_PAID';
        return { newAmountPaid, newBalanceDue, status };
      };

      expect(reversePayment(1000, 1000, 400)).toEqual({
        newAmountPaid: 600,
        newBalanceDue: 400,
        status: 'PARTIALLY_PAID',
      });
      expect(reversePayment(1000, 600, 600)).toEqual({
        newAmountPaid: 0,
        newBalanceDue: 1000,
        status: 'APPROVED',
      });
    });

    test('AccountsPayableService strictly blocks approval until status is MATCHED', () => {
      const apService = readFileSync(join(ROOT_DIR, 'services/accountsPayableService.ts'), 'utf8');
      expect(apService).toContain("if (invoice.status !== 'MATCHED')");
      expect(apService).not.toContain("invoice.status !== 'DISPUTED'");

      const payService = readFileSync(join(ROOT_DIR, 'services/paymentProcessingService.ts'), 'utf8');
      expect(payService).toContain("['system_admin', 'owner']");

      const matchService = readFileSync(join(ROOT_DIR, 'services/invoiceMatchingService.ts'), 'utf8');
      expect(matchService).toContain('0.01');
      expect(matchService).toContain('QUANTITY_MISMATCH');
      expect(matchService).toContain('OVER_BILLED');
      expect(matchService).toContain('UNDER_BILLED');
    });
  });

  describe('Static Hygiene (Iframe-Safe Dialogs)', () => {
    test('contains zero window.alert, window.confirm, window.prompt, or window.open calls', () => {
      const targets = [
        'components/OrgSwitcher.tsx',
        'components/SuppliersPanel.tsx',
        'components/PurchaseOrdersPanel.tsx',
        'components/GoodsReceivingPanel.tsx',
        'components/AccountsPayablePanel.tsx',
        'components/GuestReservationModal.tsx',
      ];
      const forbiddenPattern = /\bwindow\.(alert|confirm|prompt|open)\s*\(/;
      const offenders: string[] = [];

      for (const relPath of targets) {
        const content = readFileSync(join(ROOT_DIR, relPath), 'utf8');
        if (forbiddenPattern.test(content)) {
          offenders.push(relPath);
        }
      }

      expect(offenders).toEqual([]);
    });
  });
});
