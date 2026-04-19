import { z } from 'zod';

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

// --- Farm ---
export const createFarmSchema = z.object({
  name: z.string().min(1, 'Farm name is required'),
  location: z.string().min(1, 'Location is required'),
  contact: z.string().min(1, 'Contact is required'),
});

// --- Batch ---
export const createBatchSchema = z.object({
  flockType: z.enum(['broiler', 'layer']),
  name: z.string().optional(),
  birdsStocked: z.number().int().positive('Birds stocked must be a positive integer'),
  startDate: dateString,
  initialInvestment: z.number().nonnegative('Initial investment must be non-negative'),
  chickCost: z.number().nonnegative('Chick cost must be non-negative'),
  targetMarketWeight: z.number().positive().nullable().optional(),
  expectedLayingAge: z.number().int().positive().nullable().optional(),
});

// --- Daily Entry ---
export const dailyEntrySchema = z.object({
  date: dateString,
  feedKg: z.number().nonnegative('Feed must be non-negative'),
  waterL: z.number().nonnegative('Water must be non-negative'),
  mortalityCount: z.number().int().nonnegative('Mortality count must be a non-negative integer'),
  eggsCollected: z.number().int().nonnegative().nullable().optional(),
  notes: z.string().nullable().optional(),
});

// --- Feed Purchase ---
export const feedPurchaseSchema = z.object({
  date: dateString,
  feedType: z.string().min(1, 'Feed type is required'),
  quantityKg: z.number().positive('Quantity must be positive'),
  unitPrice: z.number().positive('Unit price must be positive'),
  supplier: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

const paymentMethod = z.enum(['cash', 'mobile_money', 'bank_transfer']);

// --- Bird Sale ---
export const birdSaleSchema = z.object({
  date: dateString,
  buyerName: z.string().min(1, 'Buyer name is required'),
  quantitySold: z.number().int().positive('Quantity sold must be a positive integer'),
  pricePerBird: z.number().positive('Price per bird must be positive'),
  paymentMethod,
  notes: z.string().nullable().optional(),
});

// --- Egg Sale ---
export const eggSaleSchema = z.object({
  date: dateString,
  buyerName: z.string().min(1, 'Buyer name is required'),
  cratesSold: z.number().positive('Crates sold must be positive'),
  pricePerCrate: z.number().positive('Price per crate must be positive'),
  paymentMethod,
  notes: z.string().nullable().optional(),
});

// --- Expense ---
export const expenseSchema = z
  .object({
    date: dateString,
    category: z.enum(['labor', 'medication', 'utilities', 'transport', 'equipment', 'other']),
    description: z.string().nullable().optional(),
    amount: z.number().positive('Amount must be positive'),
    notes: z.string().nullable().optional(),
  })
  .refine(
    (data) => {
      if (data.category === 'other') {
        return typeof data.description === 'string' && data.description.trim().length > 0;
      }
      return true;
    },
    { message: 'Description is required when category is "other"', path: ['description'] },
  );

// --- Vaccination ---
export const vaccinationSchema = z.object({
  date: dateString,
  vaccineName: z.string().min(1, 'Vaccine name is required'),
  method: z.enum(['oral', 'injection', 'spray', 'eye_drop']),
  dosage: z.string().min(1, 'Dosage is required'),
  notes: z.string().nullable().optional(),
});

// --- Mortality ---
export const mortalitySchema = z.object({
  date: dateString,
  numberDead: z.number().int().positive('Number dead must be a positive integer'),
  suspectedCause: z.enum([
    'disease',
    'heat_stress',
    'cold_stress',
    'predator',
    'trampling',
    'unknown',
    'other',
  ]),
  actionTaken: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

// --- Inventory ---
export const inventorySchema = z.object({
  date: dateString,
  itemName: z.string().min(1, 'Item name is required'),
  quantityIn: z.number().nonnegative('Quantity in must be non-negative'),
  quantityUsed: z.number().nonnegative('Quantity used must be non-negative'),
  unit: z.enum(['kg', 'L', 'pieces', 'bags']),
  notes: z.string().nullable().optional(),
});

// --- Home Use ---
export const homeUseSchema = z.object({
  date: dateString,
  type: z.enum(['bird', 'eggs']),
  quantity: z.number().positive('Quantity must be positive'),
  reason: z.enum(['family_meal', 'gift', 'other']),
  estimatedPrice: z.number().nonnegative().nullable().optional(),
  notes: z.string().nullable().optional(),
});

// --- Invite ---
export const inviteSchema = z.object({
  role: z.enum(['operator', 'viewer']),
});

// ═══════════════════════════════════════════════════════════════════
// Layer / House schemas
// ═══════════════════════════════════════════════════════════════════

// --- House ---
export const createHouseSchema = z.object({
  name: z.string().min(1, 'House name is required'),
  description: z.string().nullable().optional(),
  startDate: dateString,
  notes: z.string().nullable().optional(),
});

export const updateHouseSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  // Phase 3 fields — accepted but UI-hidden for now
  isMolting: z.boolean().nullable().optional(),
  moltStartDate: dateString.nullable().optional(),
  moltEndDate: dateString.nullable().optional(),
  lightingHoursTarget: z.number().nonnegative().nullable().optional(),
});

// --- Bird Addition ---
export const birdAdditionSchema = z.object({
  date: dateString,
  quantity: z.number().int().positive('Quantity must be a positive integer'),
  costPerBird: z.number().nonnegative('Cost per bird must be non-negative'),
  totalCost: z.number().nonnegative('Total cost must be non-negative'),
  supplier: z.string().nullable().optional(),
  ageAtPlacementWeeks: z.number().int().nonnegative('Age at placement must be non-negative'),
  notes: z.string().nullable().optional(),
}).refine(
  (data) => Math.abs(data.totalCost - data.quantity * data.costPerBird) < 0.01,
  { message: 'totalCost must equal quantity × costPerBird', path: ['totalCost'] },
);

// --- House Daily Entry ---
export const houseDailyEntrySchema = z.object({
  date: dateString,
  eggsCollected: z.number().int().nonnegative('Eggs collected must be non-negative'),
  eggsBroken: z.number().int().nonnegative().nullable().optional(),
  feedKg: z.number().nonnegative().nullable().optional(),
  waterL: z.number().nonnegative().nullable().optional(),
  mortalityCount: z.number().int().nonnegative().nullable().optional(),
  lightingHours: z.number().nonnegative().nullable().optional(),
  notes: z.string().nullable().optional(),
});

// --- House Egg Sale --- (same structure as batch egg sale, no batch-specific fields)
export const houseEggSaleSchema = eggSaleSchema;

// --- House Bird Sale (spent hens) ---
export const houseBirdSaleSchema = z.object({
  date: dateString,
  buyerName: z.string().min(1, 'Buyer name is required'),
  quantitySold: z.number().int().positive('Quantity sold must be a positive integer'),
  pricePerBird: z.number().positive('Price per bird must be positive'),
  paymentMethod,
  reason: z.enum(['cull', 'end_of_cycle', 'other']),
  notes: z.string().nullable().optional(),
});

// --- House Feed Purchase --- (same as batch feed purchase)
export const houseFeedPurchaseSchema = feedPurchaseSchema;

// --- House Expense --- (same as batch expense)
export const houseExpenseSchema = expenseSchema;

// --- House Vaccination --- (same as batch vaccination)
export const houseVaccinationSchema = vaccinationSchema;

// --- House Mortality Detail --- (same as batch mortality)
export const houseMortalitySchema = mortalitySchema;

// --- House Home Use --- (same as batch home use)
export const houseHomeUseSchema = homeUseSchema;
