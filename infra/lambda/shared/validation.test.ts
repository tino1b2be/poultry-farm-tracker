import { describe, it, expect } from 'vitest';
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

describe('createFarmSchema', () => {
  it('accepts valid input', () => {
    const result = createFarmSchema.safeParse({ name: 'My Farm', location: 'Mutare', contact: '+263' });
    expect(result.success).toBe(true);
  });

  it('rejects empty name', () => {
    const result = createFarmSchema.safeParse({ name: '', location: 'Mutare', contact: '+263' });
    expect(result.success).toBe(false);
  });
});

describe('createBatchSchema', () => {
  it('accepts valid broiler batch', () => {
    const result = createBatchSchema.safeParse({
      flockType: 'broiler', name: 'Batch 1', birdsStocked: 100,
      startDate: '2024-01-01', initialInvestment: 500, chickCost: 200,
      targetMarketWeight: 2.5, expectedLayingAge: null,
    });
    expect(result.success).toBe(true);
  });

  it('rejects zero birdsStocked', () => {
    const result = createBatchSchema.safeParse({
      flockType: 'broiler', name: 'Batch 1', birdsStocked: 0,
      startDate: '2024-01-01', initialInvestment: 500, chickCost: 200,
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid date format', () => {
    const result = createBatchSchema.safeParse({
      flockType: 'broiler', name: 'Batch 1', birdsStocked: 100,
      startDate: '01-01-2024', initialInvestment: 500, chickCost: 200,
    });
    expect(result.success).toBe(false);
  });
});

describe('dailyEntrySchema', () => {
  it('accepts valid entry', () => {
    const result = dailyEntrySchema.safeParse({
      date: '2024-01-15', feedKg: 10, waterL: 20, mortalityCount: 0,
    });
    expect(result.success).toBe(true);
  });

  it('rejects negative feedKg', () => {
    const result = dailyEntrySchema.safeParse({
      date: '2024-01-15', feedKg: -1, waterL: 20, mortalityCount: 0,
    });
    expect(result.success).toBe(false);
  });
});

describe('feedPurchaseSchema', () => {
  it('accepts valid purchase', () => {
    const result = feedPurchaseSchema.safeParse({
      date: '2024-01-15', feedType: 'Starter', quantityKg: 50, unitPrice: 0.5,
    });
    expect(result.success).toBe(true);
  });

  it('rejects zero quantityKg', () => {
    const result = feedPurchaseSchema.safeParse({
      date: '2024-01-15', feedType: 'Starter', quantityKg: 0, unitPrice: 0.5,
    });
    expect(result.success).toBe(false);
  });
});

describe('birdSaleSchema', () => {
  it('accepts valid sale', () => {
    const result = birdSaleSchema.safeParse({
      date: '2024-02-01', buyerName: 'John', quantitySold: 10,
      pricePerBird: 5, paymentMethod: 'cash',
    });
    expect(result.success).toBe(true);
  });

  it('rejects negative pricePerBird', () => {
    const result = birdSaleSchema.safeParse({
      date: '2024-02-01', buyerName: 'John', quantitySold: 10,
      pricePerBird: -5, paymentMethod: 'cash',
    });
    expect(result.success).toBe(false);
  });
});

describe('eggSaleSchema', () => {
  it('accepts valid egg sale', () => {
    const result = eggSaleSchema.safeParse({
      date: '2024-02-01', buyerName: 'Jane', cratesSold: 5,
      pricePerCrate: 10, paymentMethod: 'mobile_money',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid paymentMethod', () => {
    const result = eggSaleSchema.safeParse({
      date: '2024-02-01', buyerName: 'Jane', cratesSold: 5,
      pricePerCrate: 10, paymentMethod: 'bitcoin',
    });
    expect(result.success).toBe(false);
  });
});

describe('expenseSchema', () => {
  it('accepts valid expense with non-other category', () => {
    const result = expenseSchema.safeParse({
      date: '2024-02-01', category: 'labor', amount: 50,
    });
    expect(result.success).toBe(true);
  });

  it('rejects "other" category without description', () => {
    const result = expenseSchema.safeParse({
      date: '2024-02-01', category: 'other', amount: 50,
    });
    expect(result.success).toBe(false);
  });

  it('accepts "other" category with description', () => {
    const result = expenseSchema.safeParse({
      date: '2024-02-01', category: 'other', description: 'Misc repair', amount: 50,
    });
    expect(result.success).toBe(true);
  });

  it('rejects "other" category with empty description', () => {
    const result = expenseSchema.safeParse({
      date: '2024-02-01', category: 'other', description: '', amount: 50,
    });
    expect(result.success).toBe(false);
  });
});

describe('vaccinationSchema', () => {
  it('accepts valid vaccination', () => {
    const result = vaccinationSchema.safeParse({
      date: '2024-01-10', vaccineName: 'Newcastle', method: 'oral', dosage: '1ml',
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty vaccineName', () => {
    const result = vaccinationSchema.safeParse({
      date: '2024-01-10', vaccineName: '', method: 'oral', dosage: '1ml',
    });
    expect(result.success).toBe(false);
  });
});

describe('mortalitySchema', () => {
  it('accepts valid mortality', () => {
    const result = mortalitySchema.safeParse({
      date: '2024-01-10', numberDead: 3, suspectedCause: 'disease',
    });
    expect(result.success).toBe(true);
  });

  it('rejects zero numberDead', () => {
    const result = mortalitySchema.safeParse({
      date: '2024-01-10', numberDead: 0, suspectedCause: 'disease',
    });
    expect(result.success).toBe(false);
  });
});

describe('inventorySchema', () => {
  it('accepts valid inventory entry', () => {
    const result = inventorySchema.safeParse({
      date: '2024-01-10', itemName: 'Feed', quantityIn: 100, quantityUsed: 20, unit: 'kg',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid unit', () => {
    const result = inventorySchema.safeParse({
      date: '2024-01-10', itemName: 'Feed', quantityIn: 100, quantityUsed: 20, unit: 'tons',
    });
    expect(result.success).toBe(false);
  });
});

describe('homeUseSchema', () => {
  it('accepts valid home use', () => {
    const result = homeUseSchema.safeParse({
      date: '2024-01-10', type: 'bird', quantity: 2, reason: 'family_meal',
    });
    expect(result.success).toBe(true);
  });

  it('rejects zero quantity', () => {
    const result = homeUseSchema.safeParse({
      date: '2024-01-10', type: 'bird', quantity: 0, reason: 'family_meal',
    });
    expect(result.success).toBe(false);
  });
});

describe('inviteSchema', () => {
  it('accepts operator role', () => {
    expect(inviteSchema.safeParse({ role: 'operator' }).success).toBe(true);
  });

  it('accepts viewer role', () => {
    expect(inviteSchema.safeParse({ role: 'viewer' }).success).toBe(true);
  });

  it('rejects owner role', () => {
    expect(inviteSchema.safeParse({ role: 'owner' }).success).toBe(false);
  });
});
