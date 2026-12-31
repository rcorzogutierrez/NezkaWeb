import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  deleteDoc,
  deleteField,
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

const STORAGE_URL =
  'https://firebasestorage.googleapis.com/v0/b/nezka-web.firebasestorage.app/o/products%2Fp1%2Fa.webp?alt=media&token=c1d87cf4-12b6-433b-a891-fa520b54aa11';
const EMULATOR_URL =
  'http://127.0.0.1:9199/v0/b/demo-nezka.appspot.com/o/products%2Fp8%2Fa.webp?alt=media&token=x';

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
        photoUrl: STORAGE_URL,
        photoThumb: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        updatedAt: serverTimestamp(),
        updatedBy: 'beto',
      }),
    );
  });

  it('takes a photo URL only from the project bucket, never from another site', async () => {
    const withPhoto = (photoUrl: string) =>
      product('beto', { photoPath: 'products/p9/a.webp', photoUrl });
    await assertSucceeds(setDoc(doc(as('beto'), 'products/p9'), withPhoto(STORAGE_URL)));
    await assertSucceeds(setDoc(doc(as('beto'), 'products/p8'), withPhoto(EMULATOR_URL)));
    for (const url of [
      'https://example.com/a.webp',
      'https://firebasestorage.googleapis.com/v0/b/other-project.appspot.com/o/products%2Fp9%2Fa.webp?alt=media',
      'https://firebasestorage.googleapis.com.evil.com/v0/b/nezka-web.firebasestorage.app/o/products%2Fp9%2Fa.webp?alt=media',
      'https://firebasestorage.googleapis.com/v0/b/nezka-web.firebasestorage.app/o/users%2Fana%2Fa.webp?alt=media',
      'javascript:alert(1)',
    ]) {
      await assertFails(setDoc(doc(as('beto'), 'products/p7'), withPhoto(url)));
    }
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

  it('accepts the website texts, allergens from the list and two extra photos', async () => {
    await assertSucceeds(
      setDoc(
        doc(as('beto'), 'products/web1'),
        product('beto', {
          webDescriptionEs: 'Galleta wafer rellena de crema de fresa.',
          webDescriptionEn: 'Wafer cookie filled with strawberry cream.',
          ingredients: 'Harina de trigo, azúcar, aceite vegetal.',
          allergens: ['wheat', 'soy', 'milk'],
          photoBackPath: 'products/web1/b.webp',
          photoBackUrl: STORAGE_URL,
          photoCasePath: '',
          photoCaseUrl: '',
        }),
      ),
    );
    await assertFails(
      setDoc(doc(as('beto'), 'products/x'), product('beto', { allergens: ['gluten'] })),
    );
    await assertFails(
      setDoc(doc(as('beto'), 'products/x'), product('beto', { allergens: 'milk' })),
    );
    await assertFails(
      setDoc(doc(as('beto'), 'products/x'), product('beto', { webDescriptionEs: 'x'.repeat(301) })),
    );
    await assertFails(
      setDoc(
        doc(as('beto'), 'products/x'),
        product('beto', {
          photoCasePath: 'products/x/c.webp',
          photoCaseUrl: 'https://example.com/c.webp',
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(as('beto'), 'products/x'),
        product('beto', { photoBackPath: 'users/ana/b.webp', photoBackUrl: '' }),
      ),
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

describe('product costs', () => {
  const cost = (uid: string, extra: Record<string, unknown> = {}) => ({
    costPerBox: 12.4,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...extra,
  });

  beforeEach(async () => {
    await seed({
      'users/ana': profile('Ana', 'admin'),
      'users/beto': profile('Beto', 'user'),
      'users/dani': profile('Dani', 'admin', { active: false }),
      'productCosts/p1': { costPerBox: 10, updatedAt: new Date(), updatedBy: 'ana' },
    });
  });

  it('only active administrators read the cost', async () => {
    await assertSucceeds(getDoc(doc(as('ana'), 'productCosts/p1')));
    await assertSucceeds(getDocs(collection(as('ana'), 'productCosts')));
    await assertFails(getDoc(doc(as('beto'), 'productCosts/p1')));
    await assertFails(getDocs(collection(as('beto'), 'productCosts')));
    await assertFails(getDoc(doc(as('dani'), 'productCosts/p1')));
    await assertFails(getDoc(doc(anonymous(), 'productCosts/p1')));
  });

  it('only active administrators write or delete it', async () => {
    await assertSucceeds(setDoc(doc(as('ana'), 'productCosts/p2'), cost('ana')));
    await assertSucceeds(
      setDoc(doc(as('ana'), 'productCosts/p1'), cost('ana', { costPerBox: 11 })),
    );
    await assertFails(setDoc(doc(as('beto'), 'productCosts/p3'), cost('beto')));
    await assertFails(setDoc(doc(as('dani'), 'productCosts/p3'), cost('dani')));
    await assertFails(deleteDoc(doc(as('beto'), 'productCosts/p1')));
    await assertSucceeds(deleteDoc(doc(as('ana'), 'productCosts/p1')));
  });

  it('rejects a bad cost, extra fields and someone else as author', async () => {
    const at = doc(as('ana'), 'productCosts/x');
    await assertFails(setDoc(at, cost('ana', { costPerBox: 0 })));
    await assertFails(setDoc(at, cost('ana', { costPerBox: -1 })));
    await assertFails(setDoc(at, cost('ana', { costPerBox: '12.40' })));
    await assertFails(setDoc(at, cost('ana', { costPerBox: 1000000 })));
    await assertFails(setDoc(at, cost('ana', { notes: 'x' })));
    await assertFails(setDoc(at, cost('beto')));
    await assertFails(setDoc(at, cost('ana', { updatedAt: new Date(0) })));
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

  it('takes an optional note for the list, an internal note and up to 10 brands', async () => {
    const change = { updatedAt: serverTimestamp(), updatedBy: 'beto' };
    const ref = doc(as('beto'), 'produce/a1');
    await assertSucceeds(updateDoc(ref, { ...change, note: 'California' }));
    await assertFails(updateDoc(ref, { ...change, note: 'x'.repeat(41) }));
    await assertFails(updateDoc(ref, { ...change, note: 3 }));
    await assertSucceeds(updateDoc(ref, { ...change, brands: ['Chiquita', 'Del Monte'] }));
    await assertSucceeds(updateDoc(ref, { ...change, brands: [] }));
    await assertSucceeds(
      updateDoc(ref, { ...change, internalNote: 'Viene de Salinas.\nPedir a Coastline.' }),
    );
    await assertFails(updateDoc(ref, { ...change, internalNote: 'x'.repeat(301) }));
    await assertFails(updateDoc(ref, { ...change, internalNote: 3 }));
    await assertFails(updateDoc(ref, { ...change, brands: 'Chiquita' }));
    await assertFails(
      updateDoc(ref, { ...change, brands: Array.from({ length: 11 }, (_, i) => `B${i}`) }),
    );
  });

  it('takes the note for the list per brand, up to 10 brands', async () => {
    const change = { updatedAt: serverTimestamp(), updatedBy: 'beto' };
    const ref = doc(as('beto'), 'produce/a1');
    await assertSucceeds(
      updateDoc(ref, {
        ...change,
        brandNotes: { 'Queen Victoria': 'California', 'American Classic': 'Canada' },
      }),
    );
    await assertSucceeds(updateDoc(ref, { ...change, brandNotes: {} }));
    await assertFails(updateDoc(ref, { ...change, brandNotes: 'California' }));
    await assertFails(
      updateDoc(ref, {
        ...change,
        brandNotes: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`B${i}`, 'X'])),
      }),
    );
  });

  it('takes a pallet base for the item or per brand, a whole number up to 999', async () => {
    const change = { updatedAt: serverTimestamp(), updatedBy: 'beto' };
    const ref = doc(as('beto'), 'produce/a1');
    await assertSucceeds(updateDoc(ref, { ...change, palletBase: 10 }));
    await assertSucceeds(updateDoc(ref, { ...change, palletBase: null }));
    await assertSucceeds(
      updateDoc(ref, { ...change, brandBases: { 'Queen Victoria': 10, 'American Classic': 12 } }),
    );
    await assertSucceeds(updateDoc(ref, { ...change, brandBases: {} }));
    await assertFails(updateDoc(ref, { ...change, palletBase: 0 }));
    await assertFails(updateDoc(ref, { ...change, palletBase: 1000 }));
    await assertFails(updateDoc(ref, { ...change, palletBase: 2.5 }));
    await assertFails(updateDoc(ref, { ...change, palletBase: '10' }));
    await assertFails(updateDoc(ref, { ...change, brandBases: [10] }));
    await assertFails(
      updateDoc(ref, {
        ...change,
        brandBases: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`B${i}`, 10])),
      }),
    );
  });

  it('pairs with a USDA line by its key, or unpairs with null', async () => {
    const change = { updatedAt: serverTimestamp(), updatedBy: 'beto' };
    const ref = doc(as('beto'), 'produce/a1');
    await assertSucceeds(updateDoc(ref, { ...change, usdaKey: 'fruits~bananas~40-lb-cartons' }));
    await assertSucceeds(updateDoc(ref, { ...change, usdaKey: null }));
    await assertFails(updateDoc(ref, { ...change, usdaKey: 3 }));
    await assertFails(updateDoc(ref, { ...change, usdaKey: '' }));
    await assertFails(updateDoc(ref, { ...change, usdaKey: 'x'.repeat(201) }));
  });

  it('keeps up to 4 photos per item, added and removed by any active user', async () => {
    const change = { updatedAt: serverTimestamp(), updatedBy: 'beto' };
    const ref = doc(as('beto'), 'produce/a1');
    const photo = { id: 'p1', hash: 'h'.repeat(64), thumb: 'data:image/jpeg;base64,AA' };
    await assertSucceeds(updateDoc(ref, { ...change, photos: [photo] }));
    await assertSucceeds(updateDoc(ref, { ...change, photos: [] }));
    await assertFails(updateDoc(ref, { ...change, photos: [photo, photo, photo, photo, photo] }));
    await assertFails(updateDoc(ref, { ...change, photos: 'p1' }));

    const full = {
      produceId: 'a1',
      hash: 'h'.repeat(64),
      data: 'data:image/jpeg;base64,AAAA',
      createdAt: serverTimestamp(),
      createdBy: 'beto',
    };
    await assertSucceeds(setDoc(doc(as('beto'), 'producePhotos/p1'), full));
    await assertSucceeds(getDoc(doc(as('beto'), 'producePhotos/p1')));
    await assertFails(getDoc(doc(as('carla'), 'producePhotos/p1')));
    await assertFails(
      setDoc(doc(as('carla'), 'producePhotos/p2'), { ...full, createdBy: 'carla' }),
    );
    await assertFails(setDoc(doc(as('beto'), 'producePhotos/p3'), { ...full, createdBy: 'ana' }));
    await assertFails(setDoc(doc(as('beto'), 'producePhotos/p4'), { ...full, hash: 'short' }));
    await assertFails(setDoc(doc(as('beto'), 'producePhotos/p5'), { ...full, extra: 1 }));
    await assertFails(
      setDoc(doc(as('beto'), 'producePhotos/p6'), { ...full, data: 'x'.repeat(1000000) }),
    );
    await assertFails(updateDoc(doc(as('beto'), 'producePhotos/p1'), { hash: 'g'.repeat(64) }));
    await assertSucceeds(deleteDoc(doc(as('beto'), 'producePhotos/p1')));
  });

  it('only administrators delete produce', async () => {
    await assertFails(deleteDoc(doc(as('beto'), 'produce/a1')));
    await assertSucceeds(deleteDoc(doc(as('ana'), 'produce/a1')));
  });
});

describe('USDA market prices', () => {
  beforeEach(async () => {
    await seed({
      'users/beto': profile('Beto', 'user'),
      'users/carla': profile('Carla', 'user', { active: false }),
      'usdaMarket/fruits': { reportDate: '2026-12-16', dates: ['2026-12-16'], lines: [] },
    });
  });

  it('active users read them; nobody writes them from the app', async () => {
    await assertSucceeds(getDoc(doc(as('beto'), 'usdaMarket/fruits')));
    await assertFails(getDoc(doc(as('carla'), 'usdaMarket/fruits')));
    await assertFails(getDoc(doc(anonymous(), 'usdaMarket/fruits')));
    await assertFails(setDoc(doc(as('beto'), 'usdaMarket/fruits'), { lines: [] }));
    await assertFails(deleteDoc(doc(as('beto'), 'usdaMarket/fruits')));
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

describe('physical counts', () => {
  const start = (uid: string, name: string, extra: Record<string, unknown> = {}) => ({
    day: '2026-12-31',
    status: 'open',
    countedBy: 'Luis',
    counts: {},
    startedAt: serverTimestamp(),
    startedBy: uid,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    updatedByName: name,
    ...extra,
  });
  const stamp = (uid: string, name: string) => ({
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    updatedByName: name,
  });
  const lines = [
    {
      id: 'a1',
      name: 'Banana',
      unit: '40 lbs',
      category: 'fruits',
      counted: 4,
      app: 6,
      reason: 'loss',
      initial: false,
    },
  ];

  beforeEach(async () => {
    await seed({
      'users/ana': profile('Ana', 'admin'),
      'users/beto': profile('Beto', 'user'),
      'users/carla': profile('Carla', 'user', { active: false }),
      'inventoryCounts/2026-12-30': {
        ...start('ana', 'Ana', { day: '2026-12-30', status: 'done', counts: { a1: 4 } }),
        startedAt: null,
        updatedAt: null,
      },
      'inventoryCounts/2026-12-29': {
        ...start('ana', 'Ana', { day: '2026-12-29', status: 'adjusted', lines }),
        startedAt: null,
        updatedAt: null,
      },
    });
  });

  it('any active user starts the day, saying who counts, truthfully', async () => {
    const db = as('beto');
    await assertSucceeds(setDoc(doc(db, 'inventoryCounts/2026-12-31'), start('beto', 'Beto')));
    await assertFails(
      setDoc(doc(db, 'inventoryCounts/2027-01-02'), start('beto', 'Ana', { day: '2027-01-02' })),
    );
    await assertFails(
      setDoc(doc(db, 'inventoryCounts/2027-01-02'), start('beto', 'Beto', { day: '2027-01-03' })),
    );
    await assertFails(
      setDoc(
        doc(db, 'inventoryCounts/2027-01-02'),
        start('beto', 'Beto', { day: '2027-01-02', countedBy: '' }),
      ),
    );
    await assertFails(
      setDoc(doc(db, 'inventoryCounts/hoy'), start('beto', 'Beto', { day: 'hoy' })),
    );
    await assertFails(
      setDoc(
        doc(as('carla'), 'inventoryCounts/2027-01-02'),
        start('carla', 'Carla', { day: '2027-01-02' }),
      ),
    );
  });

  it('saves counts item by item while open, and closes with who and when', async () => {
    const db = as('beto');
    const ref = doc(db, 'inventoryCounts/2026-12-30');
    await assertSucceeds(updateDoc(ref, { 'counts.a2': 3, ...stamp('beto', 'Beto') }));
    await assertSucceeds(updateDoc(ref, { 'counts.a2': deleteField(), ...stamp('beto', 'Beto') }));
    await assertSucceeds(
      updateDoc(ref, {
        'counts.a2': 15,
        'brandCounts.a2': { Chiquita: 10, 'Del Monte': 5 },
        ...stamp('beto', 'Beto'),
      }),
    );
    await assertSucceeds(
      updateDoc(ref, {
        'counts.a2': deleteField(),
        'brandCounts.a2': deleteField(),
        ...stamp('beto', 'Beto'),
      }),
    );
    await assertFails(updateDoc(ref, { brandCounts: 'x', ...stamp('beto', 'Beto') }));
    await assertFails(updateDoc(ref, { 'counts.a2': 3, ...stamp('beto', 'Ana') }));
    await assertFails(updateDoc(ref, { startedBy: 'beto', ...stamp('beto', 'Beto') }));
    await assertFails(updateDoc(ref, { status: 'adjusted', lines, ...stamp('beto', 'Beto') }));
    await assertSucceeds(
      updateDoc(ref, {
        status: 'adjusted',
        lines,
        closedAt: serverTimestamp(),
        closedBy: 'beto',
        closedByName: 'Beto',
        ...stamp('beto', 'Beto'),
      }),
    );
  });

  it('a closed count is the record: nobody edits or deletes it', async () => {
    const ref = doc(as('ana'), 'inventoryCounts/2026-12-29');
    await assertFails(updateDoc(ref, { 'counts.a1': 9, ...stamp('ana', 'Ana') }));
    await assertFails(updateDoc(ref, { status: 'open', ...stamp('ana', 'Ana') }));
    await assertFails(deleteDoc(ref));
  });

  it('active users read the counts; people without access do not', async () => {
    await assertSucceeds(getDocs(collection(as('beto'), 'inventoryCounts')));
    await assertFails(getDoc(doc(as('carla'), 'inventoryCounts/2026-12-29')));
    await assertFails(getDoc(doc(anonymous(), 'inventoryCounts/2026-12-29')));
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
      'estimateNumbers/pf-2026-1028': { estimateId: 'e1' },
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
    // Made directly: no estimate, but always for a client that exists, with at least one line.
    await assertFails(
      setDoc(doc(as('beto'), 'invoices/121290'), invoice('beto', '121290', { estimateId: 'e1' })),
    );
    await assertFails(
      setDoc(doc(as('beto'), 'invoices/121291'), invoice('beto', '121291', { clientId: 'nadie' })),
    );
    await assertFails(
      setDoc(doc(as('beto'), 'invoices/121292'), invoice('beto', '121292', { lines: [] })),
    );
  });

  it('a number in use cannot be created again', async () => {
    await assertFails(setDoc(doc(as('beto'), 'invoices/121286'), invoice('beto', '121286')));
  });

  it('while open, everything can change; once paid, only the header', async () => {
    const stamp = { updatedAt: serverTimestamp(), updatedBy: 'beto' };
    const ref = doc(as('beto'), 'invoices/121286');
    await assertSucceeds(
      updateDoc(ref, { ...stamp, lines: [{ ...line, boxes: 41 }], totalBoxes: 41, total: 1066 }),
    );
    await assertFails(updateDoc(ref, { ...stamp, createdBy: 'beto' }));
    await assertFails(updateDoc(ref, { ...stamp, status: 'void' }));
    await assertSucceeds(updateDoc(ref, { ...stamp, poNumber: '4471', status: 'paid' }));
    await assertFails(updateDoc(ref, { ...stamp, total: 1 }));
    await assertFails(updateDoc(ref, { ...stamp, lines: [line], totalBoxes: 40, total: 1040 }));
    await assertSucceeds(updateDoc(ref, { ...stamp, shipTo: 'Warehouse 2', status: 'open' }));
    await assertSucceeds(updateDoc(ref, { ...stamp, total: 1 }));
  });

  it('the old estimates are closed to everyone', async () => {
    await assertFails(getDoc(doc(as('ana'), 'estimates/e1')));
    await assertFails(getDoc(doc(as('ana'), 'estimateNumbers/pf-2026-1028')));
    await assertFails(setDoc(doc(as('beto'), 'estimates/e2'), { number: 'PF-2026-1029' }));
  });

  it('people without access see nothing; only administrators delete', async () => {
    await assertFails(getDoc(doc(as('carla'), 'invoices/121286')));
    await assertFails(getDoc(doc(anonymous(), 'invoices/121286')));
    await assertFails(deleteDoc(doc(as('beto'), 'invoices/121286')));
    await assertSucceeds(deleteDoc(doc(as('ana'), 'invoices/121286')));
  });
});
