import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  createFarmSchema,
  createBatchSchema,
  dailyEntrySchema,
  feedPurchaseSchema,
  birdSaleSchema,
  eggSaleSchema,
  expenseSchema,
  vaccinationSchema,
  mortalitySchema,
  inventorySchema,
  homeUseSchema,
  inviteSchema,
} from './validation';

// Helper: generate a valid YYYY-MM-DD date string
const arbDateString = fc
  .date({ min: new Date('2020-01-01'), max: new Date('2030-12-31') })
  .map((d) => d.toISOString().slice(0, 10));

// Helper: positive number (> 0)
const arbPositiveNumber = fc.double({ min: 0.01, max: 100_000, noNaN: true });

// Helper: positive integer (> 0)
const arbPositiveInt = fc.integer({ min: 1, max: 100_000 });

// Helper: non-negative number (>= 0)
const arbNonNegativeNumber = fc.double({ min: 0, max: 100_000, noNaN: true });

// Helper: non-negative integer (>= 0)
const arbNonNegativeInt = fc.integer({ min: 0, max: 100_000 });

// Helper: non-empty string
const arbNonEmptyString = fc.string({ minLength: 1, maxLength: 50 }).filter((s) => s.trim().length > 0);

const paymentMethods = ['cash', 'mobile_money', 'bank_transfer'] as const;
const arbPaymentMethod = fc.constantFrom(...paymentMethods);

const expenseCategories = ['labor', 'medication', 'utilities', 'transport', 'equipment', 'other'] as const;
const nonOtherCategories = ['labor', 'medication', 'utilities', 'transport', 'equipment'] as const;

const suspectedCauses = ['disease', 'heat_stress', 'cold_stress', 'predator', 'trampling', 'unknown', 'other'] as const;
const vaccineMethods = ['oral', 'injection', 'spray', 'eye_drop'] as const;
const inventoryUnits = ['kg', 'L', 'pieces', 'bags'] as const;
const homeUseTypes = ['bird', 'eggs'] as const;
const homeUseReasons = ['family_meal', 'gift', 'other'] as const;


// Feature: poultry-farm-tracker, Property 2: Input validation rejects invalid values
// **Validates: Requirements 3.6, 4.3, 5.3, 6.3, 7.2, 9.2**
describe('Property 2: Input validation rejects invalid values', () => {
  // --- Rejection of zero/negative values for required-positive fields ---

  it('feedPurchaseSchema rejects zero or negative quantityKg', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -100_000, max: 0, noNaN: true }),
        arbDateString,
        arbNonEmptyString,
        arbPositiveNumber,
        (badQty, date, feedType, unitPrice) => {
          const result = feedPurchaseSchema.safeParse({
            date,
            feedType,
            quantityKg: badQty,
            unitPrice,
          });
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('feedPurchaseSchema rejects zero or negative unitPrice', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -100_000, max: 0, noNaN: true }),
        arbDateString,
        arbNonEmptyString,
        arbPositiveNumber,
        (badPrice, date, feedType, quantityKg) => {
          const result = feedPurchaseSchema.safeParse({
            date,
            feedType,
            quantityKg,
            unitPrice: badPrice,
          });
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('birdSaleSchema rejects zero or negative quantitySold', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -100_000, max: 0 }),
        arbDateString,
        arbNonEmptyString,
        arbPositiveNumber,
        arbPaymentMethod,
        (badQty, date, buyerName, pricePerBird, paymentMethod) => {
          const result = birdSaleSchema.safeParse({
            date,
            buyerName,
            quantitySold: badQty,
            pricePerBird,
            paymentMethod,
          });
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('birdSaleSchema rejects zero or negative pricePerBird', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -100_000, max: 0, noNaN: true }),
        arbDateString,
        arbNonEmptyString,
        arbPositiveInt,
        arbPaymentMethod,
        (badPrice, date, buyerName, quantitySold, paymentMethod) => {
          const result = birdSaleSchema.safeParse({
            date,
            buyerName,
            quantitySold,
            pricePerBird: badPrice,
            paymentMethod,
          });
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('eggSaleSchema rejects zero or negative cratesSold', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -100_000, max: 0, noNaN: true }),
        arbDateString,
        arbNonEmptyString,
        arbPositiveNumber,
        arbPaymentMethod,
        (badCrates, date, buyerName, pricePerCrate, paymentMethod) => {
          const result = eggSaleSchema.safeParse({
            date,
            buyerName,
            cratesSold: badCrates,
            pricePerCrate,
            paymentMethod,
          });
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('eggSaleSchema rejects zero or negative pricePerCrate', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -100_000, max: 0, noNaN: true }),
        arbDateString,
        arbNonEmptyString,
        arbPositiveNumber,
        arbPaymentMethod,
        (badPrice, date, buyerName, cratesSold, paymentMethod) => {
          const result = eggSaleSchema.safeParse({
            date,
            buyerName,
            cratesSold,
            pricePerCrate: badPrice,
            paymentMethod,
          });
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('expenseSchema rejects zero or negative amount', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -100_000, max: 0, noNaN: true }),
        arbDateString,
        fc.constantFrom(...nonOtherCategories),
        (badAmount, date, category) => {
          const result = expenseSchema.safeParse({
            date,
            category,
            amount: badAmount,
          });
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('mortalitySchema rejects zero or negative numberDead', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -100_000, max: 0 }),
        arbDateString,
        fc.constantFrom(...suspectedCauses),
        (badCount, date, suspectedCause) => {
          const result = mortalitySchema.safeParse({
            date,
            numberDead: badCount,
            suspectedCause,
          });
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('dailyEntrySchema rejects negative feedKg or waterL', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -100_000, max: -0.01, noNaN: true }),
        arbDateString,
        arbNonNegativeNumber,
        arbNonNegativeInt,
        (badValue, date, goodValue, mortalityCount) => {
          // Negative feedKg
          const r1 = dailyEntrySchema.safeParse({
            date,
            feedKg: badValue,
            waterL: goodValue,
            mortalityCount,
          });
          expect(r1.success).toBe(false);

          // Negative waterL
          const r2 = dailyEntrySchema.safeParse({
            date,
            feedKg: goodValue,
            waterL: badValue,
            mortalityCount,
          });
          expect(r2.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  // --- Acceptance of valid payloads ---

  it('feedPurchaseSchema accepts valid payloads', () => {
    fc.assert(
      fc.property(
        arbDateString,
        arbNonEmptyString,
        arbPositiveNumber,
        arbPositiveNumber,
        (date, feedType, quantityKg, unitPrice) => {
          const result = feedPurchaseSchema.safeParse({
            date,
            feedType,
            quantityKg,
            unitPrice,
          });
          expect(result.success).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('birdSaleSchema accepts valid payloads', () => {
    fc.assert(
      fc.property(
        arbDateString,
        arbNonEmptyString,
        arbPositiveInt,
        arbPositiveNumber,
        arbPaymentMethod,
        (date, buyerName, quantitySold, pricePerBird, paymentMethod) => {
          const result = birdSaleSchema.safeParse({
            date,
            buyerName,
            quantitySold,
            pricePerBird,
            paymentMethod,
          });
          expect(result.success).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('eggSaleSchema accepts valid payloads', () => {
    fc.assert(
      fc.property(
        arbDateString,
        arbNonEmptyString,
        arbPositiveNumber,
        arbPositiveNumber,
        arbPaymentMethod,
        (date, buyerName, cratesSold, pricePerCrate, paymentMethod) => {
          const result = eggSaleSchema.safeParse({
            date,
            buyerName,
            cratesSold,
            pricePerCrate,
            paymentMethod,
          });
          expect(result.success).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('expenseSchema accepts valid payloads with non-other category', () => {
    fc.assert(
      fc.property(
        arbDateString,
        fc.constantFrom(...nonOtherCategories),
        arbPositiveNumber,
        (date, category, amount) => {
          const result = expenseSchema.safeParse({
            date,
            category,
            amount,
          });
          expect(result.success).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('mortalitySchema accepts valid payloads', () => {
    fc.assert(
      fc.property(
        arbDateString,
        arbPositiveInt,
        fc.constantFrom(...suspectedCauses),
        (date, numberDead, suspectedCause) => {
          const result = mortalitySchema.safeParse({
            date,
            numberDead,
            suspectedCause,
          });
          expect(result.success).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('dailyEntrySchema accepts valid payloads', () => {
    fc.assert(
      fc.property(
        arbDateString,
        arbNonNegativeNumber,
        arbNonNegativeNumber,
        arbNonNegativeInt,
        (date, feedKg, waterL, mortalityCount) => {
          const result = dailyEntrySchema.safeParse({
            date,
            feedKg,
            waterL,
            mortalityCount,
          });
          expect(result.success).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});


// Feature: poultry-farm-tracker, Property 17: Conditional validation for expense "other" category
// **Validates: Requirements 7.3**
describe('Property 17: Conditional validation for expense "other" category', () => {
  it('rejects expense with category "other" and empty/missing description', () => {
    fc.assert(
      fc.property(
        arbDateString,
        arbPositiveNumber,
        fc.constantFrom(null, undefined, '', '   '),
        (date, amount, badDescription) => {
          const payload: Record<string, unknown> = {
            date,
            category: 'other',
            amount,
          };
          if (badDescription !== undefined) {
            payload.description = badDescription;
          }
          const result = expenseSchema.safeParse(payload);
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('accepts expense with category "other" and non-empty description', () => {
    fc.assert(
      fc.property(arbDateString, arbPositiveNumber, arbNonEmptyString, (date, amount, description) => {
        const result = expenseSchema.safeParse({
          date,
          category: 'other',
          description,
          amount,
        });
        expect(result.success).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('accepts expense with non-"other" category and empty/missing description', () => {
    fc.assert(
      fc.property(
        arbDateString,
        fc.constantFrom(...nonOtherCategories),
        arbPositiveNumber,
        fc.constantFrom(null, undefined, ''),
        (date, category, amount, description) => {
          const payload: Record<string, unknown> = {
            date,
            category,
            amount,
          };
          if (description !== undefined) {
            payload.description = description;
          }
          const result = expenseSchema.safeParse(payload);
          expect(result.success).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});


// Feature: poultry-farm-tracker, Property 27: API schema validation
// **Validates: Requirements 17.2, 17.4**
describe('Property 27: API schema validation', () => {
  // --- Missing required fields ---

  it('createFarmSchema rejects payloads with missing required fields', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('name', 'location', 'contact'),
        arbNonEmptyString,
        arbNonEmptyString,
        arbNonEmptyString,
        (missingField, name, location, contact) => {
          const payload: Record<string, unknown> = { name, location, contact };
          delete payload[missingField];
          const result = createFarmSchema.safeParse(payload);
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('createBatchSchema rejects payloads with missing required fields', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('flockType', 'name', 'birdsStocked', 'startDate', 'initialInvestment', 'chickCost'),
        arbDateString,
        arbNonEmptyString,
        arbPositiveInt,
        arbNonNegativeNumber,
        arbNonNegativeNumber,
        (missingField, startDate, name, birdsStocked, initialInvestment, chickCost) => {
          const payload: Record<string, unknown> = {
            flockType: 'broiler',
            name,
            birdsStocked,
            startDate,
            initialInvestment,
            chickCost,
          };
          delete payload[missingField];
          const result = createBatchSchema.safeParse(payload);
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('dailyEntrySchema rejects payloads with missing required fields', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('date', 'feedKg', 'waterL', 'mortalityCount'),
        arbDateString,
        arbNonNegativeNumber,
        arbNonNegativeNumber,
        arbNonNegativeInt,
        (missingField, date, feedKg, waterL, mortalityCount) => {
          const payload: Record<string, unknown> = { date, feedKg, waterL, mortalityCount };
          delete payload[missingField];
          const result = dailyEntrySchema.safeParse(payload);
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('feedPurchaseSchema rejects payloads with missing required fields', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('date', 'feedType', 'quantityKg', 'unitPrice'),
        arbDateString,
        arbNonEmptyString,
        arbPositiveNumber,
        arbPositiveNumber,
        (missingField, date, feedType, quantityKg, unitPrice) => {
          const payload: Record<string, unknown> = { date, feedType, quantityKg, unitPrice };
          delete payload[missingField];
          const result = feedPurchaseSchema.safeParse(payload);
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('birdSaleSchema rejects payloads with missing required fields', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('date', 'buyerName', 'quantitySold', 'pricePerBird', 'paymentMethod'),
        arbDateString,
        arbNonEmptyString,
        arbPositiveInt,
        arbPositiveNumber,
        arbPaymentMethod,
        (missingField, date, buyerName, quantitySold, pricePerBird, paymentMethod) => {
          const payload: Record<string, unknown> = { date, buyerName, quantitySold, pricePerBird, paymentMethod };
          delete payload[missingField];
          const result = birdSaleSchema.safeParse(payload);
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('eggSaleSchema rejects payloads with missing required fields', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('date', 'buyerName', 'cratesSold', 'pricePerCrate', 'paymentMethod'),
        arbDateString,
        arbNonEmptyString,
        arbPositiveNumber,
        arbPositiveNumber,
        arbPaymentMethod,
        (missingField, date, buyerName, cratesSold, pricePerCrate, paymentMethod) => {
          const payload: Record<string, unknown> = { date, buyerName, cratesSold, pricePerCrate, paymentMethod };
          delete payload[missingField];
          const result = eggSaleSchema.safeParse(payload);
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('expenseSchema rejects payloads with missing required fields', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('date', 'category', 'amount'),
        arbDateString,
        fc.constantFrom(...nonOtherCategories),
        arbPositiveNumber,
        (missingField, date, category, amount) => {
          const payload: Record<string, unknown> = { date, category, amount };
          delete payload[missingField];
          const result = expenseSchema.safeParse(payload);
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('vaccinationSchema rejects payloads with missing required fields', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('date', 'vaccineName', 'method', 'dosage'),
        arbDateString,
        arbNonEmptyString,
        fc.constantFrom(...vaccineMethods),
        arbNonEmptyString,
        (missingField, date, vaccineName, method, dosage) => {
          const payload: Record<string, unknown> = { date, vaccineName, method, dosage };
          delete payload[missingField];
          const result = vaccinationSchema.safeParse(payload);
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('mortalitySchema rejects payloads with missing required fields', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('date', 'numberDead', 'suspectedCause'),
        arbDateString,
        arbPositiveInt,
        fc.constantFrom(...suspectedCauses),
        (missingField, date, numberDead, suspectedCause) => {
          const payload: Record<string, unknown> = { date, numberDead, suspectedCause };
          delete payload[missingField];
          const result = mortalitySchema.safeParse(payload);
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('homeUseSchema rejects payloads with missing required fields', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('date', 'type', 'quantity', 'reason'),
        arbDateString,
        fc.constantFrom(...homeUseTypes),
        arbPositiveNumber,
        fc.constantFrom(...homeUseReasons),
        (missingField, date, type, quantity, reason) => {
          const payload: Record<string, unknown> = { date, type, quantity, reason };
          delete payload[missingField];
          const result = homeUseSchema.safeParse(payload);
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  // --- Wrong types for numeric fields ---

  it('rejects string values where numbers are expected', () => {
    fc.assert(
      fc.property(arbDateString, arbNonEmptyString, (date, badValue) => {
        // feedPurchaseSchema: quantityKg should be number
        const r1 = feedPurchaseSchema.safeParse({
          date,
          feedType: 'Starter',
          quantityKg: badValue,
          unitPrice: 10,
        });
        expect(r1.success).toBe(false);

        // birdSaleSchema: quantitySold should be number
        const r2 = birdSaleSchema.safeParse({
          date,
          buyerName: 'Buyer',
          quantitySold: badValue,
          pricePerBird: 5,
          paymentMethod: 'cash',
        });
        expect(r2.success).toBe(false);

        // mortalitySchema: numberDead should be number
        const r3 = mortalitySchema.safeParse({
          date,
          numberDead: badValue,
          suspectedCause: 'disease',
        });
        expect(r3.success).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  // --- Wrong enum values ---

  it('rejects invalid enum values', () => {
    fc.assert(
      fc.property(
        arbDateString,
        fc.string({ minLength: 1 }).filter(
          (s) => !['broiler', 'layer'].includes(s),
        ),
        (date, badFlockType) => {
          const result = createBatchSchema.safeParse({
            flockType: badFlockType,
            name: 'Batch',
            birdsStocked: 100,
            startDate: date,
            initialInvestment: 500,
            chickCost: 200,
          });
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('rejects invalid payment method enum', () => {
    fc.assert(
      fc.property(
        arbDateString,
        fc.string({ minLength: 1 }).filter(
          (s) => !['cash', 'mobile_money', 'bank_transfer'].includes(s),
        ),
        (date, badMethod) => {
          const result = birdSaleSchema.safeParse({
            date,
            buyerName: 'Buyer',
            quantitySold: 10,
            pricePerBird: 5,
            paymentMethod: badMethod,
          });
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  // --- Extra fields are stripped (Zod default) but schema still accepts ---
  // Note: Zod by default strips extra fields in .parse() and ignores them in .safeParse()
  // The key property is that the required fields must still be valid

  it('schemas accept valid payloads even with extra fields (Zod strips them)', () => {
    fc.assert(
      fc.property(
        arbDateString,
        arbNonEmptyString,
        arbPositiveNumber,
        arbPositiveNumber,
        fc.string(),
        (date, feedType, quantityKg, unitPrice, extraValue) => {
          const result = feedPurchaseSchema.safeParse({
            date,
            feedType,
            quantityKg,
            unitPrice,
            someExtraField: extraValue,
          });
          // Zod by default allows extra fields in safeParse (they're stripped in parse)
          // The important thing is valid payloads are accepted
          expect(result.success).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  // --- Invalid date format ---

  it('rejects invalid date formats across all schemas', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }).filter((s) => !/^\d{4}-\d{2}-\d{2}$/.test(s)),
        (badDate) => {
          const r1 = dailyEntrySchema.safeParse({
            date: badDate,
            feedKg: 10,
            waterL: 20,
            mortalityCount: 0,
          });
          expect(r1.success).toBe(false);

          const r2 = feedPurchaseSchema.safeParse({
            date: badDate,
            feedType: 'Starter',
            quantityKg: 50,
            unitPrice: 0.5,
          });
          expect(r2.success).toBe(false);

          const r3 = birdSaleSchema.safeParse({
            date: badDate,
            buyerName: 'Buyer',
            quantitySold: 10,
            pricePerBird: 5,
            paymentMethod: 'cash',
          });
          expect(r3.success).toBe(false);

          const r4 = expenseSchema.safeParse({
            date: badDate,
            category: 'labor',
            amount: 50,
          });
          expect(r4.success).toBe(false);

          const r5 = mortalitySchema.safeParse({
            date: badDate,
            numberDead: 3,
            suspectedCause: 'disease',
          });
          expect(r5.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  // --- Invite schema validation ---

  it('inviteSchema rejects invalid roles', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }).filter((s) => !['operator', 'viewer'].includes(s)),
        (badRole) => {
          const result = inviteSchema.safeParse({ role: badRole });
          expect(result.success).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});
