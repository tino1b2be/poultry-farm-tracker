/**
 * Seed Data Script for Poultry Farm Tracker
 *
 * Populates a farm with realistic test data matching the 2-year business plan.
 * Authenticates via Cognito and uses the deployed API endpoints.
 *
 * Usage:
 *   EMAIL=user@example.com PASSWORD=secret npx tsx seed-data.ts
 *
 * Optional env vars:
 *   API_BASE_URL        (default: https://api-poultrydev.example.com)
 *   COGNITO_USER_POOL_ID (default: REDACTED_DEV_POOL_ID)
 *   COGNITO_CLIENT_ID    (default: REDACTED_DEV_CLIENT_ID)
 *   BASE_DATE            (default: 2025-01-01)
 */

import {
  CognitoUserPool,
  CognitoUser,
  AuthenticationDetails,
} from 'amazon-cognito-identity-js';

// ─── Configuration ───────────────────────────────────────────────────────────

const API_BASE_URL = process.env.API_BASE_URL || 'https://api-poultrydev.example.com';
const COGNITO_USER_POOL_ID = process.env.COGNITO_USER_POOL_ID || 'REDACTED_DEV_POOL_ID';
const COGNITO_CLIENT_ID = process.env.COGNITO_CLIENT_ID || 'REDACTED_DEV_CLIENT_ID';
const EMAIL = process.env.EMAIL;
const PASSWORD = process.env.PASSWORD;
const BASE_DATE = process.env.BASE_DATE || '2025-01-01';

if (!EMAIL || !PASSWORD) {
  console.error('ERROR: EMAIL and PASSWORD environment variables are required.');
  console.error('Usage: EMAIL=user@example.com PASSWORD=secret npx tsx seed-data.ts');
  process.exit(1);
}

// ─── Auth ────────────────────────────────────────────────────────────────────

function authenticate(email: string, password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const pool = new CognitoUserPool({
      UserPoolId: COGNITO_USER_POOL_ID,
      ClientId: COGNITO_CLIENT_ID,
    });
    const user = new CognitoUser({ Username: email, Pool: pool });
    const authDetails = new AuthenticationDetails({
      Username: email,
      Password: password,
    });
    user.authenticateUser(authDetails, {
      onSuccess: (session) => resolve(session.getIdToken().getJwtToken()),
      onFailure: (err) => reject(err),
    });
  });
}

// ─── API helpers ─────────────────────────────────────────────────────────────

let token = '';

async function api<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: T;
  try {
    data = text ? JSON.parse(text) : (null as T);
  } catch {
    data = text as unknown as T;
  }
  if (!res.ok) {
    const msg = (data as { message?: string })?.message || `${res.status} ${res.statusText}`;
    throw new Error(`API ${method} ${path} failed: ${msg}`);
  }
  return data;
}

/** Small delay to avoid throttling */
function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── Date helpers ────────────────────────────────────────────────────────────

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMonths(dateStr: string, months: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** Small random variation: value ± pct% */
function vary(value: number, pct: number = 10): number {
  const factor = 1 + (Math.random() * 2 - 1) * (pct / 100);
  return Math.round(value * factor * 100) / 100;
}

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}


// ─── Batch creation helpers ──────────────────────────────────────────────────

interface BatchInfo {
  batchId: string;
  name: string;
  flockType: 'broiler' | 'layer';
  birdsStocked: number;
  startDate: string;
  durationDays: number;
  targetMortalityPct: number;
}

async function createBatch(params: {
  flockType: 'broiler' | 'layer';
  birdsStocked: number;
  startDate: string;
  initialInvestment: number;
  chickCost: number;
}): Promise<{ batchId: string; name: string }> {
  const res = await api<{ batchId: string; name: string }>('POST', '/batches', params);
  console.log(`  ✓ Created batch: ${res.name} (${res.batchId})`);
  await delay(200);
  return res;
}

// ─── Daily entry generation ──────────────────────────────────────────────────

/**
 * Broiler feed curve (kg/day for 100 birds):
 *   Week 1-2 (starter): ~5 kg/day
 *   Week 3-5 (grower):  ~8 kg/day
 *   Week 6-8 (finisher): ~12 kg/day
 */
function broilerFeedKg(dayIndex: number, birdsAlive: number, birdsStocked: number): number {
  const ratio = birdsAlive / birdsStocked;
  let base: number;
  if (dayIndex < 14) base = 5;
  else if (dayIndex < 35) base = 8;
  else base = 12;
  // Scale feed proportionally to birds alive vs stocked, with variation
  return vary(base * ratio, 12);
}

/**
 * Layer feed: 150 birds × 110g/bird/day = 16.5 kg/day
 * Scale proportionally to birds alive.
 */
function layerFeedKg(birdsAlive: number): number {
  return vary((birdsAlive * 0.11), 8);
}

async function generateDailyEntries(batch: BatchInfo): Promise<void> {
  console.log(`  Generating daily entries for ${batch.name}...`);
  const { batchId, flockType, birdsStocked, startDate, durationDays, targetMortalityPct } = batch;

  const totalDeaths = Math.round(birdsStocked * targetMortalityPct / 100);
  // Distribute mortality: more in first week, then tapering
  const mortalitySchedule = distributeMortality(totalDeaths, durationDays);

  let birdsAlive = birdsStocked;
  let cumulativeMortality = 0;

  // Layer egg production starts around week 20 (~140 days) from hatch
  // But for our timeline, layers start laying ~3 months after stocking
  const layingStartDay = flockType === 'layer' ? 90 : Infinity;

  for (let day = 0; day < durationDays; day++) {
    const date = addDays(startDate, day);
    const deaths = mortalitySchedule[day] || 0;
    cumulativeMortality += deaths;
    birdsAlive = birdsStocked - cumulativeMortality;
    if (birdsAlive < 0) birdsAlive = 0;

    let feedKg: number;
    let waterL: number;
    let eggsCollected: number | null = null;

    if (flockType === 'broiler') {
      feedKg = broilerFeedKg(day, birdsAlive, birdsStocked);
      waterL = vary(feedKg * 2, 10);
    } else {
      feedKg = layerFeedKg(birdsAlive);
      waterL = vary(feedKg * 2, 10);
      if (day >= layingStartDay && birdsAlive > 0) {
        // ~90% lay rate
        eggsCollected = Math.round(vary(birdsAlive * 0.9, 5));
      }
    }

    const body: Record<string, unknown> = {
      date,
      feedKg: Math.round(feedKg * 100) / 100,
      waterL: Math.round(waterL * 100) / 100,
      mortalityCount: deaths,
    };
    if (eggsCollected !== null) {
      body.eggsCollected = eggsCollected;
    }

    await api('POST', `/batches/${batchId}/daily`, body);

    // Log progress every 7 days
    if (day % 7 === 0) {
      process.stdout.write(`    Day ${day}/${durationDays} (${date})\r`);
    }
    await delay(50);
  }
  console.log(`    ✓ ${durationDays} daily entries created`);
}

/** Distribute mortality events across the batch duration, heavier in early days */
function distributeMortality(totalDeaths: number, durationDays: number): number[] {
  const schedule = new Array(durationDays).fill(0);
  let remaining = totalDeaths;
  if (remaining <= 0) return schedule;

  // First week gets ~40% of mortality
  const firstWeekDeaths = Math.round(remaining * 0.4);
  // Remaining spread across the rest
  let placed = 0;

  // Place first-week deaths
  for (let i = 0; i < Math.min(7, durationDays) && placed < firstWeekDeaths; i++) {
    const d = randInt(0, Math.min(firstWeekDeaths - placed, 2));
    schedule[i] = d;
    placed += d;
  }
  // If we didn't place enough in first week, add to day 3
  if (placed < firstWeekDeaths) {
    schedule[3] = (schedule[3] || 0) + (firstWeekDeaths - placed);
    placed = firstWeekDeaths;
  }

  remaining -= placed;

  // Spread remaining deaths randomly across the rest of the batch
  for (let i = 0; i < remaining; i++) {
    const dayIdx = randInt(7, durationDays - 1);
    schedule[dayIdx] += 1;
  }

  return schedule;
}


// ─── Feed purchase generation ────────────────────────────────────────────────

async function generateBroilerFeedPurchases(batchId: string, startDate: string): Promise<void> {
  console.log(`  Generating broiler feed purchases...`);

  // Starter: 1×50kg @ $0.72/kg = $36, bought on day 0
  await api('POST', `/batches/${batchId}/feed`, {
    date: startDate,
    feedType: 'starter',
    quantityKg: 50,
    unitPrice: 0.72,
    supplier: 'Local Feed Mill',
  });
  await delay(100);

  // Grower: 3×50kg @ $0.68/kg = $102, bought on days 14, 21, 28
  for (const dayOffset of [14, 21, 28]) {
    await api('POST', `/batches/${batchId}/feed`, {
      date: addDays(startDate, dayOffset),
      feedType: 'grower',
      quantityKg: 50,
      unitPrice: 0.68,
      supplier: 'Local Feed Mill',
    });
    await delay(100);
  }

  // Finisher: 4×50kg @ $0.68/kg = $136, bought on days 35, 42, 49, 52
  for (const dayOffset of [35, 42, 49, 52]) {
    await api('POST', `/batches/${batchId}/feed`, {
      date: addDays(startDate, dayOffset),
      feedType: 'finisher',
      quantityKg: 50,
      unitPrice: 0.68,
      supplier: 'Local Feed Mill',
    });
    await delay(100);
  }
  console.log(`    ✓ 8 feed purchases created`);
}

async function generateLayerFeedPurchases(
  batchId: string,
  startDate: string,
  durationDays: number,
): Promise<void> {
  console.log(`  Generating layer feed purchases...`);
  // $280/month = 10×50kg @ $0.56/kg per month
  const months = Math.ceil(durationDays / 30);
  let count = 0;
  for (let m = 0; m < months; m++) {
    // Buy 10 bags spread across the month (every 3 days)
    for (let i = 0; i < 10; i++) {
      const dayOffset = m * 30 + i * 3;
      if (dayOffset >= durationDays) break;
      await api('POST', `/batches/${batchId}/feed`, {
        date: addDays(startDate, dayOffset),
        feedType: 'layer_mash',
        quantityKg: 50,
        unitPrice: 0.56,
        supplier: 'Local Feed Mill',
      });
      count++;
      await delay(50);
    }
  }
  console.log(`    ✓ ${count} feed purchases created`);
}

// ─── Bird sales generation ───────────────────────────────────────────────────

async function generateBirdSales(
  batchId: string,
  startDate: string,
  birdsStocked: number,
  mortalityPct: number,
  homeUseBirds: number,
): Promise<void> {
  console.log(`  Generating bird sales...`);
  const totalDeaths = Math.round(birdsStocked * mortalityPct / 100);
  const birdsToSell = birdsStocked - totalDeaths - homeUseBirds;
  if (birdsToSell <= 0) return;

  // Sell at end of batch (day 56 = 8 weeks), split retail/wholesale
  const saleDay = 56;
  const saleDate = addDays(startDate, saleDay);

  // 60% retail at $7/bird, 40% wholesale at $5/bird → blended ~$6.20
  const retailQty = Math.round(birdsToSell * 0.6);
  const wholesaleQty = birdsToSell - retailQty;

  if (retailQty > 0) {
    await api('POST', `/batches/${batchId}/bird-sales`, {
      date: saleDate,
      buyerName: 'Market Customers',
      quantitySold: retailQty,
      pricePerBird: 7.0,
      paymentMethod: 'cash',
    });
    await delay(100);
  }

  if (wholesaleQty > 0) {
    await api('POST', `/batches/${batchId}/bird-sales`, {
      date: addDays(startDate, saleDay + 1),
      buyerName: 'Wholesale Buyer',
      quantitySold: wholesaleQty,
      pricePerBird: 5.0,
      paymentMethod: 'mobile_money',
    });
    await delay(100);
  }
  console.log(`    ✓ Bird sales: ${retailQty} retail + ${wholesaleQty} wholesale`);
}

// ─── Egg sales generation ────────────────────────────────────────────────────

async function generateEggSales(
  batchId: string,
  startDate: string,
  durationDays: number,
  birdsStocked: number,
): Promise<void> {
  console.log(`  Generating egg sales...`);
  // Layers start laying ~90 days after stocking
  const layingStartDay = 90;
  let count = 0;

  for (let day = layingStartDay; day < durationDays; day += 7) {
    // Weekly egg sales: ~135 eggs/day × 7 days = ~945 eggs/week
    // 1 crate = 30 eggs → ~31.5 crates/week
    // But we sell ~112.5 crates/month → ~28 crates/week
    const weeklyEggs = Math.round(vary(birdsStocked * 0.9 * 7, 8));
    const crates = Math.round((weeklyEggs / 30) * 100) / 100;
    if (crates <= 0) continue;

    const saleDate = addDays(startDate, day);
    await api('POST', `/batches/${batchId}/egg-sales`, {
      date: saleDate,
      buyerName: pickRandom(['Egg Trader', 'Market Vendor', 'Restaurant Supply', 'Local Shop']),
      cratesSold: crates,
      pricePerCrate: 3.0,
      paymentMethod: pickRandom(['cash', 'mobile_money'] as const),
    });
    count++;
    await delay(50);
  }
  console.log(`    ✓ ${count} egg sales created`);
}


// ─── Expenses generation ─────────────────────────────────────────────────────

async function generateBroilerExpenses(batchId: string, startDate: string): Promise<void> {
  console.log(`  Generating broiler expenses...`);
  // Medication: $2 total, split across 2 entries
  await api('POST', `/batches/${batchId}/expenses`, {
    date: addDays(startDate, 3),
    category: 'medication',
    amount: 1.0,
    description: 'Vitamins and electrolytes',
  });
  await delay(100);

  await api('POST', `/batches/${batchId}/expenses`, {
    date: addDays(startDate, 21),
    category: 'medication',
    amount: 1.0,
    description: 'Dewormer',
  });
  await delay(100);
  console.log(`    ✓ 2 expense records created`);
}

async function generateLayerMonthlyExpenses(
  batchId: string,
  startDate: string,
  durationDays: number,
): Promise<void> {
  console.log(`  Generating layer expenses...`);
  const months = Math.ceil(durationDays / 30);
  let count = 0;
  for (let m = 0; m < months; m++) {
    const monthDate = addDays(startDate, m * 30 + 15);
    // Medication: $15/month
    await api('POST', `/batches/${batchId}/expenses`, {
      date: monthDate,
      category: 'medication',
      amount: 15,
      description: 'Monthly medication and supplements',
    });
    count++;
    await delay(50);

    // Bedding: $10/month
    await api('POST', `/batches/${batchId}/expenses`, {
      date: addDays(startDate, m * 30 + 5),
      category: 'equipment',
      amount: 10,
      description: 'Bedding and litter',
    });
    count++;
    await delay(50);
  }
  console.log(`    ✓ ${count} expense records created`);
}

// ─── Home use generation ─────────────────────────────────────────────────────

async function generateBroilerHomeUse(
  batchId: string,
  startDate: string,
  count: number,
): Promise<void> {
  console.log(`  Generating home use entries...`);
  // Birds taken for family meals near end of batch
  for (let i = 0; i < count; i++) {
    const dayOffset = 50 + i * 3; // days 50, 53
    await api('POST', `/batches/${batchId}/home-use`, {
      date: addDays(startDate, dayOffset),
      type: 'bird',
      quantity: 1,
      reason: 'family_meal',
      estimatedPrice: 6.20,
    });
    await delay(100);
  }
  console.log(`    ✓ ${count} home use entries created`);
}

async function generateLayerHomeUse(
  batchId: string,
  startDate: string,
  durationDays: number,
): Promise<void> {
  console.log(`  Generating layer home use entries...`);
  // Monthly egg home use after laying starts
  const layingStartDay = 90;
  let count = 0;
  for (let day = layingStartDay + 15; day < durationDays; day += 30) {
    await api('POST', `/batches/${batchId}/home-use`, {
      date: addDays(startDate, day),
      type: 'eggs',
      quantity: 2, // 2 crates for family
      reason: 'family_meal',
      estimatedPrice: 3.0,
    });
    count++;
    await delay(100);
  }
  console.log(`    ✓ ${count} home use entries created`);
}

// ─── Mortality detail generation ─────────────────────────────────────────────

async function generateMortalityDetails(
  batchId: string,
  startDate: string,
  durationDays: number,
  totalDeaths: number,
): Promise<void> {
  if (totalDeaths <= 0) return;
  console.log(`  Generating mortality detail records...`);

  const causes: Array<'disease' | 'heat_stress' | 'cold_stress' | 'trampling' | 'unknown'> = [
    'disease', 'heat_stress', 'cold_stress', 'trampling', 'unknown',
  ];

  // Create a few mortality detail records (not one per death, just key events)
  const numRecords = Math.min(totalDeaths, randInt(3, 6));
  let remaining = totalDeaths;

  for (let i = 0; i < numRecords; i++) {
    const dead = i === numRecords - 1 ? remaining : randInt(1, Math.ceil(remaining / 2));
    remaining -= dead;
    if (dead <= 0) continue;

    const dayOffset = Math.round((i / numRecords) * durationDays * 0.7) + randInt(0, 5);
    await api('POST', `/batches/${batchId}/mortality`, {
      date: addDays(startDate, Math.min(dayOffset, durationDays - 1)),
      numberDead: dead,
      suspectedCause: pickRandom(causes),
      actionTaken: pickRandom([
        'Isolated sick birds',
        'Adjusted ventilation',
        'Added electrolytes to water',
        'Consulted vet',
        null,
      ]),
    });
    await delay(100);
  }
  console.log(`    ✓ ${numRecords} mortality records created`);
}


// ─── Full batch seeding orchestrators ────────────────────────────────────────

async function seedBroilerBatch(params: {
  startDate: string;
  birdsStocked: number;
  mortalityPct: number;
  homeUseBirds: number;
  initialInvestment: number;
  chickCostPerBird: number;
}): Promise<void> {
  const {
    startDate,
    birdsStocked,
    mortalityPct,
    homeUseBirds,
    initialInvestment,
    chickCostPerBird,
  } = params;
  const durationDays = 56; // 8 weeks

  const { batchId, name } = await createBatch({
    flockType: 'broiler',
    birdsStocked,
    startDate,
    initialInvestment,
    chickCost: birdsStocked * chickCostPerBird,
  });

  const batchInfo: BatchInfo = {
    batchId,
    name,
    flockType: 'broiler',
    birdsStocked,
    startDate,
    durationDays,
    targetMortalityPct: mortalityPct,
  };

  await generateDailyEntries(batchInfo);
  await generateBroilerFeedPurchases(batchId, startDate);
  await generateBirdSales(batchId, startDate, birdsStocked, mortalityPct, homeUseBirds);
  await generateBroilerExpenses(batchId, startDate);
  await generateBroilerHomeUse(batchId, startDate, homeUseBirds);
  await generateMortalityDetails(
    batchId,
    startDate,
    durationDays,
    Math.round(birdsStocked * mortalityPct / 100),
  );
}

async function seedLayerBatch(params: {
  startDate: string;
  birdsStocked: number;
  mortalityPct: number;
  durationDays: number;
  initialInvestment: number;
  chickCostPerBird: number;
}): Promise<void> {
  const {
    startDate,
    birdsStocked,
    mortalityPct,
    durationDays,
    initialInvestment,
    chickCostPerBird,
  } = params;

  const { batchId, name } = await createBatch({
    flockType: 'layer',
    birdsStocked,
    startDate,
    initialInvestment,
    chickCost: birdsStocked * chickCostPerBird,
  });

  const batchInfo: BatchInfo = {
    batchId,
    name,
    flockType: 'layer',
    birdsStocked,
    startDate,
    durationDays,
    targetMortalityPct: mortalityPct,
  };

  await generateDailyEntries(batchInfo);
  await generateLayerFeedPurchases(batchId, startDate, durationDays);
  await generateEggSales(batchId, startDate, durationDays, birdsStocked);
  await generateLayerMonthlyExpenses(batchId, startDate, durationDays);
  await generateLayerHomeUse(batchId, startDate, durationDays);
  await generateMortalityDetails(
    batchId,
    startDate,
    durationDays,
    Math.round(birdsStocked * mortalityPct / 100),
  );
}

// ─── Main seeding logic ──────────────────────────────────────────────────────

async function main() {
  console.log('🐔 Poultry Farm Tracker — Seed Data Script');
  console.log('==========================================');
  console.log(`API:       ${API_BASE_URL}`);
  console.log(`Base Date: ${BASE_DATE}`);
  console.log();

  // Authenticate
  console.log('Authenticating...');
  token = await authenticate(EMAIL!, PASSWORD!);
  console.log('✓ Authenticated successfully\n');

  // ── Phase 1: Pilot (Months 1-2) ──────────────────────────────────────────
  console.log('═══ PHASE 1: Pilot (Months 1-2) ═══');
  console.log('1 broiler batch, 100 birds, 8-10% mortality\n');

  await seedBroilerBatch({
    startDate: BASE_DATE,
    birdsStocked: 100,
    mortalityPct: 9, // 8-10% → use 9%
    homeUseBirds: 2,
    initialInvestment: 50,
    chickCostPerBird: 1.20,
  });

  console.log();

  // ── Phase 2: Overlapping Broilers (Months 3-5) ───────────────────────────
  console.log('═══ PHASE 2: Overlapping Broilers (Months 3-5) ═══');
  console.log('3 overlapping 100-bird broiler batches, 5% mortality\n');

  for (let i = 0; i < 3; i++) {
    const startDate = addMonths(BASE_DATE, 2 + i); // months 3, 4, 5
    console.log(`--- Batch ${i + 1}/3 (start: ${startDate}) ---`);
    await seedBroilerBatch({
      startDate,
      birdsStocked: 100,
      mortalityPct: 5,
      homeUseBirds: 1,
      initialInvestment: 50,
      chickCostPerBird: 1.20,
    });
    console.log();
  }

  // ── Phase 3: Add Layers (Months 6-9) ─────────────────────────────────────
  console.log('═══ PHASE 3: Add Layers + Continue Broilers (Months 6-9) ═══');
  console.log('4 broiler batches + 1 layer batch (150 birds)\n');

  // 4 more broiler batches (months 6, 7, 8, 9)
  for (let i = 0; i < 4; i++) {
    const startDate = addMonths(BASE_DATE, 5 + i); // months 6, 7, 8, 9
    console.log(`--- Broiler Batch ${i + 1}/4 (start: ${startDate}) ---`);
    await seedBroilerBatch({
      startDate,
      birdsStocked: 100,
      mortalityPct: 5,
      homeUseBirds: 1,
      initialInvestment: 50,
      chickCostPerBird: 1.20,
    });
    console.log();
  }

  // 1 layer batch starting month 6 (5 months from base)
  console.log('--- Layer Batch (start: month 6) ---');
  await seedLayerBatch({
    startDate: addMonths(BASE_DATE, 5),
    birdsStocked: 150,
    mortalityPct: 3,
    durationDays: 210, // ~7 months (through month 12)
    initialInvestment: 100,
    chickCostPerBird: 2.50,
  });
  console.log();

  // ── Phase 4: Combined (Months 10-12) ─────────────────────────────────────
  console.log('═══ PHASE 4: Combined Income (Months 10-12) ═══');
  console.log('3 more broiler batches\n');

  for (let i = 0; i < 3; i++) {
    const startDate = addMonths(BASE_DATE, 9 + i); // months 10, 11, 12
    console.log(`--- Broiler Batch ${i + 1}/3 (start: ${startDate}) ---`);
    await seedBroilerBatch({
      startDate,
      birdsStocked: 100,
      mortalityPct: 5,
      homeUseBirds: 1,
      initialInvestment: 50,
      chickCostPerBird: 1.20,
    });
    console.log();
  }

  // ── Year 2: Scale-up (Months 13-24) ──────────────────────────────────────
  console.log('═══ YEAR 2: Scale-up (Months 13-24) ═══');
  console.log('200-300 broilers/month, 200 layers\n');

  // Broiler batches: 2-3 overlapping per month, 100-150 birds each
  // We'll do 2 batches per month for 12 months = 24 batches
  for (let month = 12; month < 24; month++) {
    const batchesThisMonth = month < 18 ? 2 : 3; // scale up mid-year
    for (let b = 0; b < batchesThisMonth; b++) {
      const startDate = addDays(addMonths(BASE_DATE, month), b * 14); // stagger by 2 weeks
      const birds = month < 18 ? 100 : 150; // scale up bird count
      console.log(`--- Y2 Broiler (start: ${startDate}, ${birds} birds) ---`);
      await seedBroilerBatch({
        startDate,
        birdsStocked: birds,
        mortalityPct: 4,
        homeUseBirds: 1,
        initialInvestment: 50,
        chickCostPerBird: 1.20,
      });
      console.log();
    }
  }

  // Year 2 layer batch: 200 birds, starting month 13
  console.log('--- Y2 Layer Batch (200 birds, start: month 13) ---');
  await seedLayerBatch({
    startDate: addMonths(BASE_DATE, 12),
    birdsStocked: 200,
    mortalityPct: 3,
    durationDays: 365, // full year
    initialInvestment: 150,
    chickCostPerBird: 2.50,
  });
  console.log();

  console.log('==========================================');
  console.log('🎉 Seed data generation complete!');
}

main().catch((err) => {
  console.error('\n❌ Seed script failed:', err);
  process.exit(1);
});
