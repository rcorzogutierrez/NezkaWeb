import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

let env: RulesTestEnvironment;

const profile = (name: string, role: 'admin' | 'user', extra: Record<string, unknown> = {}) => ({
  name,
  email: `${name.toLowerCase()}@example.com`,
  role,
  active: true,
  createdAt: serverTimestamp(),
  ...extra,
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();
const anonymous = () => env.unauthenticatedContext().firestore();

/** Seeds data bypassing the rules. */
async function seed(data: Record<string, Record<string, unknown>>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [path, value] of Object.entries(data)) {
      await setDoc(doc(db, path), value);
    }
  });
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-nezka-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
    storage: { rules: readFileSync('storage.rules', 'utf8'), host: '127.0.0.1', port: 9199 },
  });
});

afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

describe('first administrator', () => {
  it('anyone can check whether the setup is pending', async () => {
    await assertSucceeds(getDoc(doc(anonymous(), 'settings/setup')));
  });

  it('the first signed-in person can create their admin profile together with the setup', async () => {
    const db = as('ana');
    const batch = writeBatch(db);
    batch.set(doc(db, 'users/ana'), profile('Ana', 'admin', { createdBy: 'ana' }));
    batch.set(doc(db, 'settings/setup'), { admin: 'ana', createdAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });

  it('cannot become admin alone, without completing the setup', async () => {
    await assertFails(setDoc(doc(as('ana'), 'users/ana'), profile('Ana', 'admin')));
  });

  it('nobody can repeat the setup once it is done', async () => {
    await seed({ 'settings/setup': { admin: 'ana' }, 'users/ana': profile('Ana', 'admin') });
    const db = as('intruso');
    const batch = writeBatch(db);
    batch.set(doc(db, 'users/intruso'), profile('Intruso', 'admin'));
    batch.set(doc(db, 'settings/setup'), { admin: 'intruso', createdAt: serverTimestamp() });
    await assertFails(batch.commit());
  });
});

describe('users', () => {
  beforeEach(() =>
    seed({
      'settings/setup': { admin: 'ana' },
      'users/ana': profile('Ana', 'admin'),
      'users/beto': profile('Beto', 'user'),
      'users/carla': profile('Carla', 'admin', { active: false }),
    }),
  );

  it('a user reads their own profile but not the others', async () => {
    await assertSucceeds(getDoc(doc(as('beto'), 'users/beto')));
    await assertFails(getDoc(doc(as('beto'), 'users/ana')));
  });

  it('someone with an account but no profile can read only their (missing) profile', async () => {
    await assertSucceeds(getDoc(doc(as('nuevo'), 'users/nuevo')));
    await assertFails(getDoc(doc(as('nuevo'), 'users/ana')));
  });

  it('visitors cannot read profiles', async () => {
    await assertFails(getDoc(doc(anonymous(), 'users/ana')));
  });

  it('an admin reads everyone and creates users', async () => {
    await assertSucceeds(getDoc(doc(as('ana'), 'users/beto')));
    await assertSucceeds(
      setDoc(doc(as('ana'), 'users/dora'), profile('Dora', 'user', { createdBy: 'ana' })),
    );
  });

  it('a regular user cannot create users or give themselves access', async () => {
    await assertFails(setDoc(doc(as('beto'), 'users/dora'), profile('Dora', 'user')));
    await assertFails(setDoc(doc(as('nuevo'), 'users/nuevo'), profile('Nuevo', 'user')));
  });

  it('a deactivated admin has no admin rights', async () => {
    await assertFails(getDoc(doc(as('carla'), 'users/beto')));
    await assertFails(updateDoc(doc(as('carla'), 'users/carla'), { active: true }));
  });

  it('rejects profiles with an unknown role or extra fields', async () => {
    await assertFails(setDoc(doc(as('ana'), 'users/dora'), profile('Dora', 'owner' as 'admin')));
    await assertFails(
      setDoc(doc(as('ana'), 'users/dora'), profile('Dora', 'user', { esJefe: true })),
    );
  });

  it('an admin changes role and active state of others', async () => {
    await assertSucceeds(updateDoc(doc(as('ana'), 'users/beto'), { role: 'admin' }));
    await assertSucceeds(updateDoc(doc(as('ana'), 'users/beto'), { active: false }));
  });

  it('an admin cannot demote or deactivate themselves', async () => {
    await assertFails(updateDoc(doc(as('ana'), 'users/ana'), { role: 'user' }));
    await assertFails(updateDoc(doc(as('ana'), 'users/ana'), { active: false }));
    await assertSucceeds(updateDoc(doc(as('ana'), 'users/ana'), { name: 'Ana María' }));
  });

  it('the email of an account cannot be changed', async () => {
    await assertFails(updateDoc(doc(as('ana'), 'users/beto'), { email: 'otro@example.com' }));
  });

  it('a user cannot change their own role', async () => {
    await assertFails(updateDoc(doc(as('beto'), 'users/beto'), { role: 'admin' }));
  });

  it('an admin creates a user with a temporary password', async () => {
    await assertSucceeds(
      setDoc(
        doc(as('ana'), 'users/dora'),
        profile('Dora', 'user', { createdBy: 'ana', mustChangePassword: true }),
      ),
    );
    await assertFails(
      setDoc(doc(as('ana'), 'users/eva'), profile('Eva', 'user', { mustChangePassword: 'yes' })),
    );
  });

  it('a user clears their own temporary-password flag, and nothing else', async () => {
    await seed({ 'users/dora': profile('Dora', 'user', { mustChangePassword: true }) });
    await assertFails(updateDoc(doc(as('beto'), 'users/dora'), { mustChangePassword: false }));
    await assertFails(
      updateDoc(doc(as('dora'), 'users/dora'), { mustChangePassword: false, role: 'admin' }),
    );
    await assertSucceeds(updateDoc(doc(as('dora'), 'users/dora'), { mustChangePassword: false }));
    await assertFails(updateDoc(doc(as('dora'), 'users/dora'), { mustChangePassword: true }));
  });

  it('only administrators delete profiles, never their own', async () => {
    await assertFails(deleteDoc(doc(as('beto'), 'users/ana')));
    await assertFails(deleteDoc(doc(as('ana'), 'users/ana')));
    await assertSucceeds(deleteDoc(doc(as('ana'), 'users/beto')));
  });
});

describe('clients', () => {
  const client = (uid: string, extra: Record<string, unknown> = {}) => ({
    name: 'Tree Logistics',
    branch: 'A Tree Corporation Branch',
    contactName: '',
    taxId: '',
    email: 'compras@treelogistics.com',
    phone: '305-555-0142',
    mobile: '',
    address: '',
    city: 'Miami',
    state: 'FL',
    zipCode: '33142',
    country: '',
    notes: '',
    active: true,
    createdAt: serverTimestamp(),
    createdBy: uid,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...extra,
  });

  beforeEach(async () => {
    await seed({
      'users/ana': profile('Ana', 'admin'),
      'users/beto': profile('Beto', 'user'),
      'users/carla': profile('Carla', 'user', { active: false }),
    });
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'clients/tree'), client('ana'));
    });
  });

  it('active users read, create and edit clients', async () => {
    await assertSucceeds(getDoc(doc(as('beto'), 'clients/tree')));
    await assertSucceeds(setDoc(doc(as('beto'), 'clients/nuevo'), client('beto')));
    await assertSucceeds(
      updateDoc(doc(as('beto'), 'clients/tree'), {
        city: 'Doral',
        updatedAt: serverTimestamp(),
        updatedBy: 'beto',
      }),
    );
  });

  it('people without access see nothing', async () => {
    await assertFails(getDoc(doc(as('carla'), 'clients/tree')));
    await assertFails(getDoc(doc(as('nadie'), 'clients/tree')));
    await assertFails(getDoc(doc(anonymous(), 'clients/tree')));
    await assertFails(setDoc(doc(as('carla'), 'clients/nuevo'), client('carla')));
  });

  it('rejects clients without a name, with a bad email or extra fields', async () => {
    await assertFails(setDoc(doc(as('beto'), 'clients/x'), client('beto', { name: '' })));
    await assertFails(setDoc(doc(as('beto'), 'clients/x'), client('beto', { email: 'no' })));
    await assertFails(setDoc(doc(as('beto'), 'clients/x'), client('beto', { saldo: 10 })));
    await assertFails(
      setDoc(doc(as('beto'), 'clients/x'), client('beto', { notes: 'x'.repeat(2001) })),
    );
  });

  it('the author and the audit fields cannot be faked', async () => {
    await assertFails(setDoc(doc(as('beto'), 'clients/x'), client('ana')));
    await assertFails(
      updateDoc(doc(as('beto'), 'clients/tree'), {
        createdBy: 'beto',
        updatedAt: serverTimestamp(),
        updatedBy: 'beto',
      }),
    );
    await assertFails(updateDoc(doc(as('beto'), 'clients/tree'), { city: 'Doral' }));
  });

  it('only administrators delete clients', async () => {
    await assertFails(deleteDoc(doc(as('beto'), 'clients/tree')));
    await assertSucceeds(deleteDoc(doc(as('ana'), 'clients/tree')));
  });
});

describe('products', () => {
  const product = (uid: string, extra: Record<string, unknown> = {}) => ({
    ref: '01',
    description: 'NEZKA CHICOTICOS JAMON',
    upc: '612789567096',
    size: '6 OZ',
    pack: '6',
    qtyPerPallet: '63',
    pricePerBox: 24,
    notes: '',
    active: true,
    photoPath: '',
    photoUrl: '',
    createdAt: serverTimestamp(),
    createdBy: uid,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...extra,
  });

  beforeEach(async () => {
    await seed({
      'users/ana': profile('Ana', 'admin'),
      'users/beto': profile('Beto', 'user'),
      'users/carla': profile('Carla', 'user', { active: false }),
    });
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'products/p1'), product('ana'));
    });
  });

  it('active users read, create and edit products', async () => {
    await assertSucceeds(getDoc(doc(as('beto'), 'products/p1')));
    await assertSucceeds(setDoc(doc(as('beto'), 'products/p2'), product('beto')));
    await assertSucceeds(
      updateDoc(doc(as('beto'), 'products/p1'), {
        pricePerBox: 25.5,
        pricePerUnit: 1.06,
        photoPath: 'products/p1/a.webp',
        photoUrl: 'https://example.com/a.webp',
        photoThumb: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        updatedAt: serverTimestamp(),
        updatedBy: 'beto',
      }),
    );
  });

  it('accepts the size as number + unit, or as a measure, and nothing else', async () => {
    await assertSucceeds(
      setDoc(
        doc(as('beto'), 'products/s1'),
        product('beto', { size: '3.52 oz', sizeValue: 3.52, sizeUnit: 'oz' }),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(as('beto'), 'products/s2'),
        product('beto', { size: '11.5X6.5X21', sizeValue: 0, sizeUnit: 'text' }),
      ),
    );
    await assertFails(
      setDoc(doc(as('beto'), 'products/x'), product('beto', { sizeValue: -1, sizeUnit: 'g' })),
    );
    await assertFails(
      setDoc(doc(as('beto'), 'products/x'), product('beto', { sizeValue: 1, sizeUnit: 'gal' })),
    );
  });

  it('accepts a weight per case in lb, oz, kg or g, and nothing else', async () => {
    await assertSucceeds(
      setDoc(
        doc(as('beto'), 'products/w1'),
        product('beto', { boxWeight: 12.5, boxWeightUnit: 'lb' }),
      ),
    );
    await assertSucceeds(
      setDoc(doc(as('beto'), 'products/w2'), product('beto', { boxWeight: 0, boxWeightUnit: 'g' })),
    );
    await assertFails(
      setDoc(
        doc(as('beto'), 'products/x'),
        product('beto', { boxWeight: -1, boxWeightUnit: 'lb' }),
      ),
    );
    await assertFails(
      setDoc(
        doc(as('beto'), 'products/x'),
        product('beto', { boxWeight: '12', boxWeightUnit: 'lb' }),
      ),
    );
    await assertFails(
      setDoc(
        doc(as('beto'), 'products/x'),
        product('beto', { boxWeight: 12, boxWeightUnit: 'ton' }),
      ),
    );
  });

  it('people without access see nothing', async () => {
    await assertFails(getDoc(doc(as('carla'), 'products/p1')));
    await assertFails(getDoc(doc(anonymous(), 'products/p1')));
  });

  it('keeps a QuickBooks code of up to 20 characters', async () => {
    await assertSucceeds(
      setDoc(doc(as('beto'), 'products/q1'), product('beto', { code: 'NCHTJ' })),
    );
    await assertSucceeds(
      updateDoc(doc(as('beto'), 'products/p1'), {
        code: 'NPCJ',
        updatedAt: serverTimestamp(),
        updatedBy: 'beto',
      }),
    );
    await assertFails(
      setDoc(doc(as('beto'), 'products/x'), product('beto', { code: 'x'.repeat(21) })),
    );
    await assertFails(setDoc(doc(as('beto'), 'products/x'), product('beto', { code: 7 })));
  });

  it('keeps a category of up to 40 characters', async () => {
    await assertSucceeds(
      setDoc(doc(as('beto'), 'products/c1'), product('beto', { category: 'Galletas' })),
    );
    await assertSucceeds(
      updateDoc(doc(as('beto'), 'products/p1'), {
        category: 'Lácteos',
        updatedAt: serverTimestamp(),
        updatedBy: 'beto',
      }),
    );
    await assertFails(
      setDoc(doc(as('beto'), 'products/x'), product('beto', { category: 'x'.repeat(41) })),
    );
    await assertFails(setDoc(doc(as('beto'), 'products/x'), product('beto', { category: 7 })));
  });

  it('rejects bad prices, missing descriptions and photos outside the product folder', async () => {
    await assertFails(setDoc(doc(as('beto'), 'products/x'), product('beto', { pricePerBox: -1 })));
    await assertFails(
      setDoc(doc(as('beto'), 'products/x'), product('beto', { pricePerBox: '24' })),
    );
    await assertFails(setDoc(doc(as('beto'), 'products/x'), product('beto', { pricePerUnit: -1 })));
    await assertFails(
      setDoc(doc(as('beto'), 'products/x'), product('beto', { pricePerUnit: '1.00' })),
    );
    await assertFails(setDoc(doc(as('beto'), 'products/x'), product('beto', { description: '' })));
    await assertFails(
      setDoc(doc(as('beto'), 'products/x'), product('beto', { photoPath: 'users/ana/a.webp' })),
    );
    await assertFails(
      setDoc(
        doc(as('beto'), 'products/x'),
        product('beto', { photoThumb: 'data:text/html;base64,PHNjcmlwdD4=' }),
      ),
    );
  });

  it('only administrators delete products', async () => {
    await assertFails(deleteDoc(doc(as('beto'), 'products/p1')));
    await assertSucceeds(deleteDoc(doc(as('ana'), 'products/p1')));
  });
});

describe('produce', () => {
  const item = (uid: string, extra: Record<string, unknown> = {}) => ({
    name: 'Avocado Hass #1',
    unit: '60 ct',
    category: 'fruits',
    price: null,
    active: true,
    priceUpdatedAt: null,
    createdAt: serverTimestamp(),
    createdBy: uid,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...extra,
  });

  beforeEach(async () => {
    await seed({
      'users/ana': profile('Ana', 'admin'),
      'users/beto': profile('Beto', 'user'),
      'users/carla': profile('Carla', 'user', { active: false }),
    });
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'produce/a1'), item('ana'));
    });
  });

  it('active users read, create and change prices, also many at once', async () => {
    await assertSucceeds(getDoc(doc(as('beto'), 'produce/a1')));
    await assertSucceeds(
      setDoc(
        doc(as('beto'), 'produce/a2'),
        item('beto', { price: 33, priceUpdatedAt: serverTimestamp() }),
      ),
    );
    const db = as('beto');
    const batch = writeBatch(db);
    const change = { updatedAt: serverTimestamp(), updatedBy: 'beto' };
    batch.update(doc(db, 'produce/a1'), {
      ...change,
      price: 28.5,
      priceUpdatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'produce/a2'), { ...change, price: null, active: false });
    await assertSucceeds(batch.commit());
  });

  it('people without access see nothing', async () => {
    await assertFails(getDoc(doc(as('carla'), 'produce/a1')));
    await assertFails(getDoc(doc(anonymous(), 'produce/a1')));
  });

  it('rejects bad prices, unknown groups and missing names', async () => {
    await assertFails(setDoc(doc(as('beto'), 'produce/x'), item('beto', { price: 0 })));
    await assertFails(setDoc(doc(as('beto'), 'produce/x'), item('beto', { price: -2 })));
    await assertFails(setDoc(doc(as('beto'), 'produce/x'), item('beto', { price: '3.00' })));
    await assertFails(setDoc(doc(as('beto'), 'produce/x'), item('beto', { category: 'meat' })));
    await assertFails(setDoc(doc(as('beto'), 'produce/x'), item('beto', { name: '' })));
    await assertFails(setDoc(doc(as('beto'), 'produce/x'), item('beto', { photoUrl: 'x' })));
    await assertFails(setDoc(doc(as('beto'), 'produce/x'), item('ana')));
  });

  it('takes an optional short code, as text', async () => {
    await assertSucceeds(setDoc(doc(as('beto'), 'produce/x'), item('beto', { code: 'L24' })));
    await assertFails(setDoc(doc(as('beto'), 'produce/y'), item('beto', { code: 24 })));
    await assertFails(setDoc(doc(as('beto'), 'produce/z'), item('beto', { code: 'X'.repeat(21) })));
  });

  it('only administrators delete produce', async () => {
    await assertFails(deleteDoc(doc(as('beto'), 'produce/a1')));
    await assertSucceeds(deleteDoc(doc(as('ana'), 'produce/a1')));
  });
});

describe('produce price history', () => {
  const entry = (uid: string, name: string, extra: Record<string, unknown> = {}) => ({
    produceId: 'a1',
    name: 'Avocado Hass #1',
    unit: '60 ct',
    category: 'fruits',
    before: 35,
    after: 38,
    at: serverTimestamp(),
    by: uid,
    byName: name,
    ...extra,
  });
  const item = {
    name: 'Avocado Hass #1',
    unit: '60 ct',
    category: 'fruits',
    price: 35,
    active: true,
    priceUpdatedAt: null,
    createdAt: serverTimestamp(),
    createdBy: 'ana',
    updatedAt: serverTimestamp(),
    updatedBy: 'ana',
  };

  beforeEach(async () => {
    await seed({
      'users/ana': profile('Ana', 'admin'),
      'users/beto': profile('Beto', 'user'),
      'users/carla': profile('Carla', 'user', { active: false }),
    });
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      for (let i = 1; i <= 40; i++) await setDoc(doc(db, `produce/a${i}`), item);
      await setDoc(doc(db, 'producePriceHistory/h1'), entry('ana', 'Ana'));
    });
  });

  it('is written with the price change, also many at once', async () => {
    const db = as('beto');
    const batch = writeBatch(db);
    for (let i = 1; i <= 40; i++) {
      batch.update(doc(db, `produce/a${i}`), {
        price: 38,
        previousPrice: 35,
        priceUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: 'beto',
      });
      batch.set(
        doc(db, `producePriceHistory/n${i}`),
        entry('beto', 'Beto', { produceId: `a${i}` }),
      );
    }
    await assertSucceeds(batch.commit());
  });

  it('records a first price and a cleared one', async () => {
    const db = as('beto');
    await assertSucceeds(
      setDoc(doc(db, 'producePriceHistory/x'), entry('beto', 'Beto', { before: null })),
    );
    await assertSucceeds(
      setDoc(doc(db, 'producePriceHistory/y'), entry('beto', 'Beto', { after: null })),
    );
  });

  it('active users read it; people without access do not', async () => {
    await assertSucceeds(getDoc(doc(as('beto'), 'producePriceHistory/h1')));
    await assertFails(getDoc(doc(as('carla'), 'producePriceHistory/h1')));
    await assertFails(getDoc(doc(anonymous(), 'producePriceHistory/h1')));
  });

  it('must say truly who and when, and be a real change', async () => {
    const db = as('beto');
    await assertFails(setDoc(doc(db, 'producePriceHistory/x'), entry('ana', 'Beto')));
    await assertFails(setDoc(doc(db, 'producePriceHistory/x'), entry('beto', 'Ana')));
    await assertFails(
      setDoc(doc(db, 'producePriceHistory/x'), entry('beto', 'Beto', { at: null })),
    );
    await assertFails(
      setDoc(doc(db, 'producePriceHistory/x'), entry('beto', 'Beto', { after: 35 })),
    );
    await assertFails(
      setDoc(doc(db, 'producePriceHistory/x'), entry('beto', 'Beto', { after: 0 })),
    );
    await assertFails(
      setDoc(doc(db, 'producePriceHistory/x'), entry('beto', 'Beto', { extra: 1 })),
    );
    await assertFails(setDoc(doc(as('carla'), 'producePriceHistory/x'), entry('carla', 'Carla')));
  });

  it('nobody edits or deletes it, not even administrators', async () => {
    await assertFails(updateDoc(doc(as('ana'), 'producePriceHistory/h1'), { after: 40 }));
    await assertFails(deleteDoc(doc(as('ana'), 'producePriceHistory/h1')));
  });

  it('the item keeps a valid previous price', async () => {
    const change = { updatedAt: serverTimestamp(), updatedBy: 'beto' };
    await assertSucceeds(
      updateDoc(doc(as('beto'), 'produce/a1'), { ...change, previousPrice: null }),
    );
    await assertFails(updateDoc(doc(as('beto'), 'produce/a1'), { ...change, previousPrice: -1 }));
  });
});

describe('produce inventory', () => {
  const move = (uid: string, name: string, extra: Record<string, unknown> = {}) => ({
    produceId: 'a1',
    name: 'Banana',
    unit: '40 lbs',
    category: 'fruits',
    kind: 'in',
    qty: 20,
    after: 26,
    day: '2026-12-12',
    ref: 'R-4471',
    party: 'Pedro',
    cost: 16.5,
    entryId: 'e1',
    at: serverTimestamp(),
    by: uid,
    byName: name,
    ...extra,
  });
  const stock = (uid: string, extra: Record<string, unknown> = {}) => ({
    qty: 26,
    min: 15,
    lastInAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...extra,
  });
  const line = (uid: string, extra: Record<string, unknown> = {}) => ({
    type: 'Invoice',
    num: '121301',
    item: 'L24',
    qty: 6,
    produceId: 'a1',
    at: serverTimestamp(),
    by: uid,
    ...extra,
  });
  const report = (uid: string, name: string, extra: Record<string, unknown> = {}) => ({
    fileName: 'Sales by Item Detail.xlsx',
    from: '2026-12-11',
    to: '2026-12-11',
    invoices: 18,
    lines: 41,
    boxes: 142,
    firstNum: '121301',
    lastNum: '121318',
    at: serverTimestamp(),
    by: uid,
    byName: name,
    ...extra,
  });

  beforeEach(async () => {
    await seed({
      'users/ana': profile('Ana', 'admin'),
      'users/beto': profile('Beto', 'user'),
      'users/carla': profile('Carla', 'user', { active: false }),
      'produceStock/a1': { qty: 6, min: 15, lastInAt: null, updatedAt: null, updatedBy: 'ana' },
      'inventoryMoves/m1': { ...move('ana', 'Ana'), at: null },
      'qbSalesLines/old': { ...line('ana'), at: null },
    });
  });

  it('active users write stock and movements together, many at once', async () => {
    const db = as('beto');
    await assertSucceeds(
      runTransaction(db, async (tx) => {
        await tx.get(doc(db, 'produceStock/a1'));
        for (let i = 1; i <= 60; i++) {
          tx.set(doc(db, `produceStock/s${i}`), stock('beto', { qty: -i, min: null }));
          tx.set(doc(db, `inventoryMoves/n${i}`), move('beto', 'Beto', { kind: 'sale', qty: -i }));
          tx.set(doc(db, `qbSalesLines/l${i}`), line('beto', { num: String(i) }));
        }
      }),
    );
  });

  it('active users read it; people without access do not', async () => {
    for (const path of ['produceStock/a1', 'inventoryMoves/m1', 'qbSalesLines/old']) {
      await assertSucceeds(getDoc(doc(as('beto'), path)));
      await assertFails(getDoc(doc(as('carla'), path)));
      await assertFails(getDoc(doc(anonymous(), path)));
    }
  });

  it('stock must be a number, stamped by whoever writes it', async () => {
    const db = as('beto');
    await assertSucceeds(setDoc(doc(db, 'produceStock/a1'), stock('beto')));
    await assertFails(setDoc(doc(db, 'produceStock/a1'), stock('ana')));
    await assertFails(setDoc(doc(db, 'produceStock/a1'), stock('beto', { qty: '3' })));
    await assertFails(setDoc(doc(db, 'produceStock/a1'), stock('beto', { min: -1 })));
    await assertFails(setDoc(doc(db, 'produceStock/a1'), stock('beto', { extra: 1 })));
    await assertSucceeds(
      setDoc(doc(db, 'produceStock/a1'), stock('beto', { countedAt: serverTimestamp() })),
    );
    await assertSucceeds(setDoc(doc(db, 'produceStock/a1'), stock('beto', { countedAt: null })));
    await assertFails(setDoc(doc(db, 'produceStock/a1'), stock('beto', { countedAt: 'hoy' })));
    await assertFails(setDoc(doc(as('carla'), 'produceStock/a1'), stock('carla')));
    await assertFails(deleteDoc(doc(db, 'produceStock/a1')));
    await assertSucceeds(deleteDoc(doc(as('ana'), 'produceStock/a1')));
  });

  it('movements say truly who and when, and nobody edits or deletes them', async () => {
    const db = as('beto');
    await assertFails(setDoc(doc(db, 'inventoryMoves/x'), move('ana', 'Beto')));
    await assertFails(setDoc(doc(db, 'inventoryMoves/x'), move('beto', 'Ana')));
    await assertFails(setDoc(doc(db, 'inventoryMoves/x'), move('beto', 'Beto', { qty: 0 })));
    await assertFails(setDoc(doc(db, 'inventoryMoves/x'), move('beto', 'Beto', { kind: 'magic' })));
    await assertFails(setDoc(doc(db, 'inventoryMoves/x'), move('beto', 'Beto', { at: null })));
    await assertFails(setDoc(doc(db, 'inventoryMoves/x'), move('beto', 'Beto', { day: '12/12' })));
    await assertSucceeds(
      setDoc(doc(db, 'inventoryMoves/x'), move('beto', 'Beto', { cost: null, day: '' })),
    );
    await assertFails(updateDoc(doc(as('ana'), 'inventoryMoves/m1'), { qty: 1 }));
    await assertFails(deleteDoc(doc(as('ana'), 'inventoryMoves/m1')));
  });

  it('a QuickBooks line is applied once and never changed', async () => {
    const db = as('beto');
    await assertSucceeds(setDoc(doc(db, 'qbSalesLines/new'), line('beto')));
    await assertFails(setDoc(doc(db, 'qbSalesLines/old'), line('beto')));
    await assertFails(deleteDoc(doc(as('ana'), 'qbSalesLines/old')));
    await assertFails(setDoc(doc(db, 'qbSalesLines/y'), line('ana')));
  });

  it('pairings and imports are kept by active users, truthfully', async () => {
    const db = as('beto');
    const pairing = (produceId: string | null) => ({
      item: 'L24',
      produceId,
      updatedAt: serverTimestamp(),
      updatedBy: 'beto',
    });
    await assertSucceeds(setDoc(doc(db, 'qbItemMap/l24'), pairing('a1')));
    await assertSucceeds(setDoc(doc(db, 'qbItemMap/mayo'), pairing(null)));
    await assertFails(setDoc(doc(as('carla'), 'qbItemMap/l24'), pairing('a1')));
    await assertSucceeds(setDoc(doc(db, 'inventoryImports/i1'), report('beto', 'Beto')));
    await assertFails(setDoc(doc(db, 'inventoryImports/i2'), report('beto', 'Ana')));
    await assertFails(
      setDoc(doc(db, 'inventoryImports/i3'), report('beto', 'Beto', { lines: 1.5 })),
    );
    await assertFails(updateDoc(doc(as('ana'), 'inventoryImports/i1'), { lines: 1 }));
  });
});

describe('public showcase', () => {
  const showcase = (extra: Record<string, unknown> = {}) => ({
    items: [
      { ref: '12', description: 'Mango Pulp', size: '14 oz', pack: '24', photoUrl: '', price: 24 },
    ],
    showPrices: true,
    publishedAt: serverTimestamp(),
    ...extra,
  });

  beforeEach(async () => {
    await seed({
      'users/ana': profile('Ana', 'admin'),
      'users/beto': profile('Beto', 'user'),
    });
  });

  it('anyone, even without signing in, reads the published showcase', async () => {
    await seed({ 'public/nezka': { items: [], showPrices: false } });
    await assertSucceeds(getDoc(doc(anonymous(), 'public/nezka')));
  });

  it('nothing else under public can be read', async () => {
    await seed({ 'public/other': { secret: true } });
    await assertFails(getDoc(doc(anonymous(), 'public/other')));
    await assertFails(getDoc(doc(as('ana'), 'public/other')));
  });

  it('only administrators publish', async () => {
    await assertFails(setDoc(doc(anonymous(), 'public/nezka'), showcase()));
    await assertFails(setDoc(doc(as('beto'), 'public/nezka'), showcase()));
    await assertSucceeds(setDoc(doc(as('ana'), 'public/nezka'), showcase()));
    await assertSucceeds(setDoc(doc(as('ana'), 'public/nezka'), showcase({ showPrices: false })));
  });

  it('rejects extra fields, a missing date and other documents', async () => {
    await assertFails(setDoc(doc(as('ana'), 'public/nezka'), showcase({ notes: 'x' })));
    await assertFails(setDoc(doc(as('ana'), 'public/nezka'), showcase({ publishedAt: null })));
    await assertFails(setDoc(doc(as('ana'), 'public/nezka'), showcase({ items: 'all' })));
    await assertFails(setDoc(doc(as('ana'), 'public/other'), showcase()));
  });
});

describe('product photos (Storage)', () => {
  const image = new Uint8Array([82, 73, 70, 70]);
  const put = (uid: string | null, path: string, size = image, contentType = 'image/webp') => {
    const storage = uid
      ? env.authenticatedContext(uid).storage()
      : env.unauthenticatedContext().storage();
    return storage.ref(path).put(size, { contentType });
  };

  beforeEach(() =>
    seed({
      'users/beto': profile('Beto', 'user'),
      'users/carla': profile('Carla', 'user', { active: false }),
    }),
  );

  it('an active user uploads, reads and deletes a product photo', async () => {
    await assertSucceeds(put('beto', 'products/p1/a.webp'));
    const storage = env.authenticatedContext('beto').storage();
    await assertSucceeds(storage.ref('products/p1/a.webp').getMetadata());
    await assertSucceeds(storage.ref('products/p1/a.webp').delete());
  });

  it('nobody else uploads', async () => {
    await assertFails(put('carla', 'products/p1/a.webp'));
    await assertFails(put(null, 'products/p1/a.webp'));
  });

  it('only images, only in the product folders, and not too big', async () => {
    await assertFails(put('beto', 'products/p1/a.pdf', image, 'application/pdf'));
    await assertFails(put('beto', 'otros/a.webp'));
    await assertFails(put('beto', 'products/p1/big.webp', new Uint8Array(2 * 1024 * 1024)));
  });
});

describe('estimates', () => {
  const line = {
    productId: 'p1',
    ref: '01',
    description: 'NEZKA CHICOTICOS JAMON',
    upc: '612789567096',
    size: '6 OZ',
    pack: '6',
    boxes: 334,
    pricePerBox: 24,
  };
  const produceLine = {
    kind: 'produce',
    productId: '',
    produceId: 'f1',
    ref: 'L24',
    description: 'Lettuce Iceberg (California)',
    upc: '',
    size: '24 ct',
    pack: '',
    boxes: 40,
    pricePerBox: 26,
    pricePerUnit: 0,
    listPrice: 26,
  };
  const estimate = (uid: string, extra: Record<string, unknown> = {}) => ({
    number: 'PF-2026-1028',
    clientId: 'c1',
    clientName: 'Tree Logistics',
    clientBranch: '',
    date: '2026-10-28',
    reference: 'Quote request',
    status: 'sent',
    notes: '',
    lines: [line],
    totalBoxes: 334,
    total: 8016,
    createdAt: serverTimestamp(),
    createdBy: uid,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...extra,
  });

  beforeEach(async () => {
    await seed({
      'users/ana': profile('Ana', 'admin'),
      'users/beto': profile('Beto', 'user'),
      'users/carla': profile('Carla', 'user', { active: false }),
      'clients/c1': { name: 'Tree Logistics' },
    });
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'estimates/e1'), estimate('ana'));
      await setDoc(doc(ctx.firestore(), 'estimateNumbers/pf-2026-1028'), { estimateId: 'e1' });
    });
  });

  /** Writes an estimate together with the reservation of its number, as the app does. */
  function saveWithNumber(uid: string, id: string, data: Record<string, unknown>) {
    const db = as(uid);
    const batch = writeBatch(db);
    batch.set(doc(db, `estimates/${id}`), data);
    batch.set(doc(db, `estimateNumbers/${String(data['number']).toLowerCase()}`), {
      estimateId: id,
    });
    return batch.commit();
  }

  it('active users read, create and edit estimates', async () => {
    await assertSucceeds(getDoc(doc(as('beto'), 'estimates/e1')));
    await assertSucceeds(
      saveWithNumber('beto', 'e2', estimate('beto', { number: 'PF-2026-1029' })),
    );
    await assertSucceeds(
      updateDoc(doc(as('beto'), 'estimates/e1'), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
        updatedBy: 'beto',
      }),
    );
  });

  it('mixes Nezka and produce lines on one estimate', async () => {
    await assertSucceeds(
      saveWithNumber(
        'beto',
        'e3',
        estimate('beto', {
          number: 'PF-2026-1030',
          lines: [line, produceLine],
          totalBoxes: 374,
          total: 9056,
        }),
      ),
    );
  });

  it('people without access see nothing', async () => {
    await assertFails(getDoc(doc(as('carla'), 'estimates/e1')));
    await assertFails(getDoc(doc(anonymous(), 'estimates/e1')));
  });

  it('rejects unknown clients, statuses, dates and empty estimates', async () => {
    const bad = (extra: Record<string, unknown>) => {
      const db = as('beto');
      const batch = writeBatch(db);
      batch.set(doc(db, 'estimates/x'), estimate('beto', { number: 'PF-2026-1030', ...extra }));
      batch.set(doc(db, 'estimateNumbers/pf-2026-1030'), { estimateId: 'x' });
      return assertFails(batch.commit());
    };
    await bad({ clientId: 'nobody' });
    await bad({ status: 'Enviado' });
    await bad({ date: '28/10/2026' });
    await bad({ lines: [] });
    await bad({ number: '' });
    await bad({ number: 'PF/2026' });
    await bad({ createdBy: 'ana' });
  });

  it('needs the number reserved for the estimate in the same write', async () => {
    const db = as('beto');
    await assertFails(
      setDoc(doc(db, 'estimates/e2'), estimate('beto', { number: 'PF-2026-1029' })),
    );
    // A reservation alone, or one naming another number, is refused.
    await assertFails(setDoc(doc(db, 'estimateNumbers/pf-2026-1029'), { estimateId: 'e2' }));
    const batch = writeBatch(db);
    batch.set(doc(db, 'estimates/e2'), estimate('beto', { number: 'PF-2026-1029' }));
    batch.set(doc(db, 'estimateNumbers/pf-2026-9999'), { estimateId: 'e2' });
    await assertFails(batch.commit());
  });

  it('two estimates never share a number, whatever the case', async () => {
    await assertFails(saveWithNumber('beto', 'e2', estimate('beto')));
    await assertFails(saveWithNumber('beto', 'e2', estimate('beto', { number: 'pf-2026-1028' })));
    await assertFails(
      updateDoc(doc(as('beto'), 'estimateNumbers/pf-2026-1028'), { estimateId: 'e2' }),
    );
  });

  it('a new number replaces the old reservation', async () => {
    const db = as('beto');
    const batch = writeBatch(db);
    batch.update(doc(db, 'estimates/e1'), {
      number: 'PF-2026-2000',
      updatedAt: serverTimestamp(),
      updatedBy: 'beto',
    });
    batch.set(doc(db, 'estimateNumbers/pf-2026-2000'), { estimateId: 'e1' });
    batch.delete(doc(db, 'estimateNumbers/pf-2026-1028'));
    await assertSucceeds(batch.commit());
    // The freed number can be used by another estimate.
    await assertSucceeds(saveWithNumber('beto', 'e2', estimate('beto')));
  });

  it('saving in a transaction, as the app does, keeps numbers unique', async () => {
    const db = as('beto');
    const save = (id: string, number: string) =>
      runTransaction(db, async (tx) => {
        const claimRef = doc(db, `estimateNumbers/${number.toLowerCase()}`);
        const claim = await tx.get(claimRef);
        if (claim.exists() && claim.data()['estimateId'] !== id) throw new Error('taken');
        if (!claim.exists()) tx.set(claimRef, { estimateId: id });
        tx.set(doc(db, `estimates/${id}`), estimate('beto', { number }));
      });
    await assertSucceeds(save('e2', 'PF-2026-1029'));
    await expect(save('e3', 'PF-2026-1029')).rejects.toThrow('taken');
  });

  it('a reservation stays while its estimate has that number', async () => {
    await assertFails(deleteDoc(doc(as('beto'), 'estimateNumbers/pf-2026-1028')));
    await assertFails(deleteDoc(doc(as('ana'), 'estimateNumbers/pf-2026-1028')));
  });

  it('an older estimate without a reservation gets one when edited', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), 'estimates/old'),
        estimate('ana', { number: 'PF-2025-1001' }),
      );
    });
    const db = as('beto');
    await assertFails(
      updateDoc(doc(db, 'estimates/old'), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
        updatedBy: 'beto',
      }),
    );
    const batch = writeBatch(db);
    batch.update(doc(db, 'estimates/old'), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
      updatedBy: 'beto',
    });
    batch.set(doc(db, 'estimateNumbers/pf-2025-1001'), { estimateId: 'old' });
    await assertSucceeds(batch.commit());
  });

  it('only administrators delete estimates', async () => {
    await assertFails(deleteDoc(doc(as('beto'), 'estimates/e1')));
    const db = as('ana');
    const batch = writeBatch(db);
    batch.delete(doc(db, 'estimates/e1'));
    batch.delete(doc(db, 'estimateNumbers/pf-2026-1028'));
    await assertSucceeds(batch.commit());
  });

  it('people without access cannot read reservations', async () => {
    await assertSucceeds(getDoc(doc(as('beto'), 'estimateNumbers/pf-2026-1028')));
    await assertFails(getDoc(doc(as('carla'), 'estimateNumbers/pf-2026-1028')));
    await assertFails(getDoc(doc(anonymous(), 'estimateNumbers/pf-2026-1028')));
  });
});

describe('everything else', () => {
  it('is closed until a feature opens it', async () => {
    await seed({ 'users/ana': profile('Ana', 'admin') });
    await assertFails(setDoc(doc(as('ana'), 'otra/cosa'), { a: 1 }));
  });
});

describe('invoices', () => {
  const line = {
    kind: 'produce',
    productId: '',
    produceId: 'f1',
    ref: 'L24',
    description: 'Lettuce Iceberg (California)',
    upc: '',
    size: '24 ct',
    pack: '',
    boxes: 40,
    pricePerBox: 26,
    pricePerUnit: 0,
    listPrice: 26,
  };
  const invoice = (uid: string, number: string, extra: Record<string, unknown> = {}) => ({
    number,
    estimateId: 'e1',
    estimateNumber: 'PF-2026-1028',
    clientId: 'c1',
    clientName: 'Luis Five Star',
    clientBranch: '',
    reference: '',
    lines: [line],
    totalBoxes: 40,
    total: 1040,
    date: '2026-12-07',
    poNumber: '',
    terms: 'Net 15',
    dueDate: '2026-12-22',
    shipTo: '',
    status: 'open',
    notes: '',
    createdAt: serverTimestamp(),
    createdBy: uid,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...extra,
  });

  beforeEach(async () => {
    await seed({
      'users/ana': profile('Ana', 'admin'),
      'users/beto': profile('Beto', 'user'),
      'users/carla': profile('Carla', 'user', { active: false }),
      'clients/c1': { name: 'Luis Five Star' },
      'estimates/e1': { number: 'PF-2026-1028' },
    });
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'invoices/121286'), invoice('ana', '121286'));
    });
  });

  it('active users read and create invoices numbered by their id', async () => {
    await assertSucceeds(getDoc(doc(as('beto'), 'invoices/121286')));
    await assertSucceeds(setDoc(doc(as('beto'), 'invoices/121287'), invoice('beto', '121287')));
    await assertFails(setDoc(doc(as('beto'), 'invoices/121288'), invoice('beto', '121289')));
    await assertFails(setDoc(doc(as('beto'), 'invoices/PF-1'), invoice('beto', 'PF-1')));
    await assertFails(
      setDoc(doc(as('beto'), 'invoices/121290'), invoice('beto', '121290', { estimateId: 'x' })),
    );
  });

  it('a number in use cannot be created again', async () => {
    await assertFails(setDoc(doc(as('beto'), 'invoices/121286'), invoice('beto', '121286')));
  });

  it('edits the header but never the lines or totals', async () => {
    const stamp = { updatedAt: serverTimestamp(), updatedBy: 'beto' };
    await assertSucceeds(
      updateDoc(doc(as('beto'), 'invoices/121286'), {
        ...stamp,
        poNumber: '4471',
        status: 'paid',
        shipTo: 'Warehouse 2',
      }),
    );
    await assertFails(updateDoc(doc(as('beto'), 'invoices/121286'), { ...stamp, total: 1 }));
    await assertFails(updateDoc(doc(as('beto'), 'invoices/121286'), { ...stamp, status: 'void' }));
  });

  it('people without access see nothing; only administrators delete', async () => {
    await assertFails(getDoc(doc(as('carla'), 'invoices/121286')));
    await assertFails(getDoc(doc(anonymous(), 'invoices/121286')));
    await assertFails(deleteDoc(doc(as('beto'), 'invoices/121286')));
    await assertSucceeds(deleteDoc(doc(as('ana'), 'invoices/121286')));
  });
});
