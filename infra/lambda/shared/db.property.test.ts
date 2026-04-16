import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { farmPK, batchPK, SK } from './db';

// ── Generators ───────────────────────────────────────────────────────

// UUID-like IDs (alphanumeric + hyphens, non-empty)
const arbId = fc
  .stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789-'.split('')), {
    minLength: 1,
    maxLength: 36,
  });

// YYYY-MM-DD date strings
const arbDateString = fc
  .date({ min: new Date('2020-01-01'), max: new Date('2030-12-31') })
  .map((d) => d.toISOString().slice(0, 10));

// Item names for inventory (alphanumeric + spaces, non-empty)
const arbItemName = fc
  .stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789 '.split('')), {
    minLength: 1,
    maxLength: 30,
  })
  .filter((s) => s.trim().length > 0);

// Invite codes (8-char alphanumeric)
const arbInviteCode = fc.stringOf(
  fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('')),
  { minLength: 8, maxLength: 8 },
);

// **Validates: Requirements 17.3**
describe('Property 20: DynamoDB key format consistency', () => {
  // ── Partition key tests ──────────────────────────────────────────

  it('farmPK always starts with "FARM#" and contains the farmId', () => {
    fc.assert(
      fc.property(arbId, (farmId) => {
        const pk = farmPK(farmId);
        expect(pk).toBe(`FARM#${farmId}`);
        expect(pk.startsWith('FARM#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it('batchPK starts with "FARM#" and matches FARM#{farmId}#BATCH#{batchId}', () => {
    fc.assert(
      fc.property(arbId, arbId, (farmId, batchId) => {
        const pk = batchPK(farmId, batchId);
        expect(pk).toBe(`FARM#${farmId}#BATCH#${batchId}`);
        expect(pk.startsWith('FARM#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: Farm META ──────────────────────────────────────────

  it('SK.meta() returns exactly "META"', () => {
    expect(SK.meta()).toBe('META');
  });

  // ── Sort key: Batch ──────────────────────────────────────────────

  it('SK.batch matches BATCH#{batchId}', () => {
    fc.assert(
      fc.property(arbId, (batchId) => {
        const sk = SK.batch(batchId);
        expect(sk).toBe(`BATCH#${batchId}`);
        expect(sk.startsWith('BATCH#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: Daily Entry ────────────────────────────────────────

  it('SK.daily matches DAILY#{date}', () => {
    fc.assert(
      fc.property(arbDateString, (date) => {
        const sk = SK.daily(date);
        expect(sk).toBe(`DAILY#${date}`);
        expect(sk.startsWith('DAILY#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: Feed Purchase ──────────────────────────────────────

  it('SK.feed matches FEED#{date}#{recordId}', () => {
    fc.assert(
      fc.property(arbDateString, arbId, (date, recordId) => {
        const sk = SK.feed(date, recordId);
        expect(sk).toBe(`FEED#${date}#${recordId}`);
        expect(sk.startsWith('FEED#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: Bird Sale ──────────────────────────────────────────

  it('SK.birdSale matches BIRDSALE#{date}#{recordId}', () => {
    fc.assert(
      fc.property(arbDateString, arbId, (date, recordId) => {
        const sk = SK.birdSale(date, recordId);
        expect(sk).toBe(`BIRDSALE#${date}#${recordId}`);
        expect(sk.startsWith('BIRDSALE#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: Egg Sale ───────────────────────────────────────────

  it('SK.eggSale matches EGGSALE#{date}#{recordId}', () => {
    fc.assert(
      fc.property(arbDateString, arbId, (date, recordId) => {
        const sk = SK.eggSale(date, recordId);
        expect(sk).toBe(`EGGSALE#${date}#${recordId}`);
        expect(sk.startsWith('EGGSALE#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: Expense ────────────────────────────────────────────

  it('SK.expense matches EXPENSE#{date}#{recordId}', () => {
    fc.assert(
      fc.property(arbDateString, arbId, (date, recordId) => {
        const sk = SK.expense(date, recordId);
        expect(sk).toBe(`EXPENSE#${date}#${recordId}`);
        expect(sk.startsWith('EXPENSE#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: Vaccination ────────────────────────────────────────

  it('SK.vaccination matches VAC#{date}#{recordId}', () => {
    fc.assert(
      fc.property(arbDateString, arbId, (date, recordId) => {
        const sk = SK.vaccination(date, recordId);
        expect(sk).toBe(`VAC#${date}#${recordId}`);
        expect(sk.startsWith('VAC#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: Mortality ──────────────────────────────────────────

  it('SK.mortality matches MORT#{date}#{recordId}', () => {
    fc.assert(
      fc.property(arbDateString, arbId, (date, recordId) => {
        const sk = SK.mortality(date, recordId);
        expect(sk).toBe(`MORT#${date}#${recordId}`);
        expect(sk.startsWith('MORT#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: Inventory ──────────────────────────────────────────

  it('SK.inventory matches INV#{itemName}#{date}#{recordId}', () => {
    fc.assert(
      fc.property(arbItemName, arbDateString, arbId, (itemName, date, recordId) => {
        const sk = SK.inventory(itemName, date, recordId);
        expect(sk).toBe(`INV#${itemName}#${date}#${recordId}`);
        expect(sk.startsWith('INV#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: Home Use ───────────────────────────────────────────

  it('SK.homeUse matches HOMEUSE#{date}#{recordId}', () => {
    fc.assert(
      fc.property(arbDateString, arbId, (date, recordId) => {
        const sk = SK.homeUse(date, recordId);
        expect(sk).toBe(`HOMEUSE#${date}#${recordId}`);
        expect(sk.startsWith('HOMEUSE#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: User Profile ───────────────────────────────────────

  it('SK.user matches USER#{userId}', () => {
    fc.assert(
      fc.property(arbId, (userId) => {
        const sk = SK.user(userId);
        expect(sk).toBe(`USER#${userId}`);
        expect(sk.startsWith('USER#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Sort key: Invite Code ────────────────────────────────────────

  it('SK.invite matches INVITE#{code}', () => {
    fc.assert(
      fc.property(arbInviteCode, (code) => {
        const sk = SK.invite(code);
        expect(sk).toBe(`INVITE#${code}`);
        expect(sk.startsWith('INVITE#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Cross-entity: all PKs start with FARM# ──────────────────────

  it('all PK builders produce keys starting with "FARM#"', () => {
    fc.assert(
      fc.property(arbId, arbId, (farmId, batchId) => {
        expect(farmPK(farmId).startsWith('FARM#')).toBe(true);
        expect(batchPK(farmId, batchId).startsWith('FARM#')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  // ── Cross-entity: SK prefixes match documented patterns ──────────

  it('all SK builders produce keys matching their documented prefix', () => {
    fc.assert(
      fc.property(
        arbId,
        arbId,
        arbDateString,
        arbItemName,
        arbInviteCode,
        (id1, id2, date, itemName, code) => {
          const prefixMap: Record<string, string> = {
            meta: 'META',
            batch: 'BATCH#',
            daily: 'DAILY#',
            feed: 'FEED#',
            birdSale: 'BIRDSALE#',
            eggSale: 'EGGSALE#',
            expense: 'EXPENSE#',
            vaccination: 'VAC#',
            mortality: 'MORT#',
            inventory: 'INV#',
            homeUse: 'HOMEUSE#',
            user: 'USER#',
            invite: 'INVITE#',
          };

          expect(SK.meta().startsWith(prefixMap.meta)).toBe(true);
          expect(SK.batch(id1).startsWith(prefixMap.batch)).toBe(true);
          expect(SK.daily(date).startsWith(prefixMap.daily)).toBe(true);
          expect(SK.feed(date, id1).startsWith(prefixMap.feed)).toBe(true);
          expect(SK.birdSale(date, id1).startsWith(prefixMap.birdSale)).toBe(true);
          expect(SK.eggSale(date, id1).startsWith(prefixMap.eggSale)).toBe(true);
          expect(SK.expense(date, id1).startsWith(prefixMap.expense)).toBe(true);
          expect(SK.vaccination(date, id1).startsWith(prefixMap.vaccination)).toBe(true);
          expect(SK.mortality(date, id1).startsWith(prefixMap.mortality)).toBe(true);
          expect(SK.inventory(itemName, date, id1).startsWith(prefixMap.inventory)).toBe(true);
          expect(SK.homeUse(date, id1).startsWith(prefixMap.homeUse)).toBe(true);
          expect(SK.user(id2).startsWith(prefixMap.user)).toBe(true);
          expect(SK.invite(code).startsWith(prefixMap.invite)).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });
});
