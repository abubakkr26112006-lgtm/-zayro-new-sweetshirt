import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadIndexEngine() {
  const htmlPath = path.resolve(process.cwd(), 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2, 'Expected Meta Pixel and main application script tags in index.html');

  const mainScript = scriptMatches[scriptMatches.length - 1][1];
  const sandbox: Record<string, unknown> = {
    window: {},
    CSS: { escape: (v: string) => v },
    URLSearchParams,
    encodeURIComponent,
    setTimeout,
    clearTimeout,
    fetch: async () => ({ ok: true }),
    console,
  };

  vm.createContext(sandbox);
  vm.runInContext(
    `${mainScript}\nthis.__exports = { DEFAULT_ADMIN_SETTINGS, STORE_CONFIG, PRODUCTS, cart, filterProductsByColor, addToCartState, updateCartQtyState, removeCartItemState, calculateCartTotals, normalizeAndValidateBdPhone, parseTrackingParams, buildGa4EcommercePayload, mergeProductOverrides, filterAdminOrders, computeAdminAnalytics };`,
    sandbox
  );

  return sandbox.__exports as {
    DEFAULT_ADMIN_SETTINGS: {
      adminPin: string;
      telegramBotToken: string;
      telegramChatId: string;
      metaPixelId: string;
      ga4Enabled: boolean;
      whatsappNumber: string;
    };
    STORE_CONFIG: {
      singlePrice: number;
      comboUnitPrice: number;
      comboMinQty: number;
      deliveryInsideDhaka: number;
      deliveryOutsideDhaka: number;
      sizes: string[];
      telegramBotToken: string;
      telegramChatId: string;
      whatsappNumber: string;
    };
    PRODUCTS: Array<{
      id: string;
      name: string;
      price: number;
      oldPrice: number;
      badge: string;
      colors: Array<{ colorName: string; hex: string; image: string }>;
    }>;
    cart: unknown[];
    filterProductsByColor: (products: unknown[], filterKey: string) => unknown[];
    addToCartState: (cart: unknown[], item: Record<string, unknown>) => Array<Record<string, unknown>>;
    updateCartQtyState: (cart: unknown[], index: number, delta: number) => Array<Record<string, unknown>>;
    removeCartItemState: (cart: unknown[], index: number) => Array<Record<string, unknown>>;
    calculateCartTotals: (
      cart: unknown[],
      deliveryArea: 'inside' | 'outside'
    ) => {
      totalQty: number;
      isComboApplied: boolean;
      unitPriceApplied: number;
      subtotal: number;
      comboDiscount: number;
      deliveryFee: number;
      totalSavings: number;
      totalPayable: number;
    };
    normalizeAndValidateBdPhone: (raw: string) => { isValid: boolean; normalized: string };
    parseTrackingParams: (searchStr: string) => Record<string, string>;
    buildGa4EcommercePayload: (eventName: string, itemList: unknown[], extras?: Record<string, unknown>) => Record<string, unknown>;
    mergeProductOverrides: (baseProducts: unknown[], overridesMap?: Record<string, unknown>) => Array<Record<string, unknown>>;
    filterAdminOrders: (orders: unknown[], criteria?: { query?: string; status?: string }) => Array<Record<string, unknown>>;
    computeAdminAnalytics: (orders: unknown[], funnelStats?: Record<string, number>) => {
      totalOrders: number;
      activeOrderCount: number;
      totalRevenue: number;
      avgOrderValue: number;
      totalUnits: number;
      pendingOrders: number;
      deliveredOrders: number;
      sizeCounts: Record<string, number>;
      topProducts: Array<{ name: string; qty: number }>;
      funnel: Record<string, number>;
    };
  };
}

test('cart starts completely empty on page load and catalog has 14 real-photo designs up to XL', () => {
  const engine = loadIndexEngine();
  assert.equal(Array.isArray(JSON.parse(JSON.stringify(engine.cart))), true);
  assert.equal(engine.cart.length, 0);
  assert.deepEqual(Array.from(engine.STORE_CONFIG.sizes), ['M', 'L', 'XL']);
  assert.equal(engine.PRODUCTS.length, 14);
  const allImages = new Set<string>();
  for (const product of engine.PRODUCTS) {
    assert.ok(product.colors.length >= 1, `${product.name} should have at least 1 color variant`);
    for (const variant of product.colors) {
      assert.ok(
        variant.image.startsWith('/src/assets/products/'),
        `Expected bundled photo in /src/assets/products/ for ${product.name}, got ${variant.image}`
      );
      const diskPath = path.resolve(process.cwd(), variant.image.slice(1));
      assert.ok(fs.existsSync(diskPath), `Expected image file on disk: ${diskPath}`);
      allImages.add(variant.image);
    }
  }
  for (const required of [
    '/src/assets/products/image_25ad37f8.jpg',
    '/src/assets/products/image_0c74df02.jpg',
    '/src/assets/products/image_ef8aaa48.jpg',
    '/src/assets/products/image_1c24b432.jpg',
    '/src/assets/products/image_b7640614.jpg',
    '/src/assets/products/image_8768573e.jpg',
    '/src/assets/products/image_a8865130.jpg',
    '/src/assets/products/image_6ba8edeb.jpg',
    '/src/assets/products/image_68446b1c.jpg',
  ]) {
    assert.ok(allImages.has(required), `Expected ${required} in PRODUCTS`);
  }
});

test('color filter returns matching sweatshirt designs accurately', () => {
  const engine = loadIndexEngine();
  assert.equal(engine.filterProductsByColor(engine.PRODUCTS, 'All').length, 14);
  assert.equal(engine.filterProductsByColor(engine.PRODUCTS, 'Black').length, 14);
  assert.equal(engine.filterProductsByColor(engine.PRODUCTS, 'Green').length, 4);
  assert.equal(engine.filterProductsByColor(engine.PRODUCTS, 'Maroon').length, 3);
  assert.equal(engine.filterProductsByColor(engine.PRODUCTS, 'White').length, 5);
  assert.equal(engine.filterProductsByColor(engine.PRODUCTS, 'Beige').length, 2);
});

test('single add-to-cart adds exactly 1 item without duplication and merges identical variants', () => {
  const engine = loadIndexEngine();
  const sample = {
    productId: 'zayro-lee-mountain',
    name: 'Lee Mountain Retro',
    colorName: 'Jet Black',
    hex: '#141414',
    image: '/src/assets/products/zayro_gb81hsgb81hsgb81_277dbbba.jpg',
    size: 'L',
    unitPrice: 650,
  };

  let cart = engine.addToCartState([], sample);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].qty, 1);

  // Adding same design + color + size increments qty to 2
  cart = engine.addToCartState(cart, sample);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].qty, 2);

  // Adding different color creates a second line item
  cart = engine.addToCartState(cart, { ...sample, colorName: 'Forest Green', hex: '#0f3d2e' });
  assert.equal(cart.length, 2);
});

test('2+ pieces unlock free delivery while each sweatshirt stays ৳650', () => {
  const engine = loadIndexEngine();
  assert.equal(engine.STORE_CONFIG.singlePrice, 650);
  assert.equal(engine.STORE_CONFIG.comboUnitPrice, 650);
  for (const product of engine.PRODUCTS) {
    assert.equal(product.price, 650);
  }

  const item1 = {
    productId: 'zayro-lee-mountain',
    name: 'Lee Mountain Retro',
    colorName: 'Jet Black',
    hex: '#141414',
    image: '/src/assets/products/zayro_gb81hsgb81hsgb81_277dbbba.jpg',
    size: 'L',
    unitPrice: 650,
  };

  // Empty cart totals
  const emptyTotals = engine.calculateCartTotals([], 'inside');
  assert.equal(emptyTotals.totalPayable, 0);
  assert.equal(emptyTotals.isComboApplied, false);

  // 1 piece Inside Dhaka = 650 + 70 = 720
  let cart = engine.addToCartState([], item1);
  const singleInside = engine.calculateCartTotals(cart, 'inside');
  assert.equal(singleInside.isComboApplied, false);
  assert.equal(singleInside.subtotal, 650);
  assert.equal(singleInside.deliveryFee, 70);
  assert.equal(singleInside.totalPayable, 720);

  // 1 piece Outside Dhaka = 650 + 130 = 780
  const singleOutside = engine.calculateCartTotals(cart, 'outside');
  assert.equal(singleOutside.deliveryFee, 130);
  assert.equal(singleOutside.totalPayable, 780);

  // 2 pieces unlock free delivery (650 * 2 = 1300 + 0 free delivery)
  cart = engine.addToCartState(cart, { ...item1, colorName: 'Forest Green' });
  const comboTotals = engine.calculateCartTotals(cart, 'outside');
  assert.equal(comboTotals.totalQty, 2);
  assert.equal(comboTotals.isComboApplied, true);
  assert.equal(comboTotals.unitPriceApplied, 650);
  assert.equal(comboTotals.subtotal, 1300);
  assert.equal(comboTotals.deliveryFee, 0);
  assert.equal(comboTotals.comboDiscount, 0);
  assert.equal(comboTotals.totalSavings, 130);
  assert.equal(comboTotals.totalPayable, 1300);

  // Removing back below 2 reverts to standard delivery fee
  cart = engine.removeCartItemState(cart, 1);
  const revertedTotals = engine.calculateCartTotals(cart, 'inside');
  assert.equal(revertedTotals.isComboApplied, false);
  assert.equal(revertedTotals.totalPayable, 720);
});

test('BD 11-digit phone validator accepts valid numbers and rejects invalid formats', () => {
  const engine = loadIndexEngine();
  const r1 = engine.normalizeAndValidateBdPhone('01712345678');
  assert.equal(r1.isValid, true);
  assert.equal(r1.normalized, '01712345678');

  const r2 = engine.normalizeAndValidateBdPhone('+880 1812-345678');
  assert.equal(r2.isValid, true);
  assert.equal(r2.normalized, '01812345678');

  assert.equal(engine.normalizeAndValidateBdPhone('01212345678').isValid, false);
  assert.equal(engine.normalizeAndValidateBdPhone('0171234').isValid, false);
  assert.equal(engine.normalizeAndValidateBdPhone('').isValid, false);
});

test('Telegram & Meta Pixel defaults match provided configuration and GA4 payload builds cleanly', () => {
  const engine = loadIndexEngine();
  assert.equal(engine.DEFAULT_ADMIN_SETTINGS.telegramBotToken, '9112289090:AAEcGi8Zl6wbONgMvZjbBzpFA_xRp6bzi5o');
  assert.equal(engine.DEFAULT_ADMIN_SETTINGS.telegramChatId, '9092823495');
  assert.equal(engine.DEFAULT_ADMIN_SETTINGS.metaPixelId, '4359430210987692');
  assert.equal(engine.DEFAULT_ADMIN_SETTINGS.adminPin, '2611');
  assert.equal(engine.DEFAULT_ADMIN_SETTINGS.whatsappNumber, '8801940080878');
  assert.equal(engine.STORE_CONFIG.whatsappNumber, '8801940080878');

  const utm = engine.parseTrackingParams('?utm_source=facebook&utm_campaign=winter&fbclid=abc123');
  assert.equal(utm.utm_source, 'facebook');
  assert.equal(utm.utm_campaign, 'winter');
  assert.equal(utm.fbclid, 'abc123');

  const ga = engine.buildGa4EcommercePayload(
    'purchase',
    [{ productId: 'zayro-lee-mountain', name: 'Lee Mountain Retro', colorName: 'Jet Black', size: 'XL', unitPrice: 650, qty: 2 }],
    { transactionId: 'ZAYRO-123456', shipping: 0 }
  );
  assert.equal(ga.currency, 'BDT');
  assert.equal(ga.value, 1300);
  assert.equal(ga.transaction_id, 'ZAYRO-123456');
  assert.equal(ga.shipping, 0);
  assert.equal((ga.items as Array<Record<string, unknown>>)[0].item_variant, 'Jet Black / XL');
});

test('Admin analytics, order filters, and product stock overrides compute accurately', () => {
  const engine = loadIndexEngine();
  const sampleOrders = [
    {
      orderId: 'ZAYRO-100001',
      customerName: 'Rifat Ahmed',
      customerPhone: '01711112222',
      customerAddress: 'Mirpur 10, Dhaka',
      deliveryArea: 'inside',
      status: 'Pending',
      items: [{ name: 'Lee Mountain Retro', size: 'L', qty: 2 }],
      totals: { totalPayable: 1300 }
    },
    {
      orderId: 'ZAYRO-100002',
      customerName: 'Sadia Islam',
      customerPhone: '01822223333',
      customerAddress: 'Agrabad, Chattogram',
      deliveryArea: 'outside',
      status: 'Delivered',
      items: [{ name: 'Crimson Spider Graphic', size: 'XL', qty: 1 }],
      totals: { totalPayable: 780 }
    },
    {
      orderId: 'ZAYRO-100003',
      customerName: 'Cancelled User',
      customerPhone: '01933334444',
      customerAddress: 'Uttara, Dhaka',
      deliveryArea: 'inside',
      status: 'Cancelled',
      items: [{ name: 'Lee Mountain Retro', size: 'M', qty: 1 }],
      totals: { totalPayable: 720 }
    }
  ];

  assert.equal(engine.filterAdminOrders(sampleOrders, { query: 'rifat', status: 'All' }).length, 1);
  assert.equal(engine.filterAdminOrders(sampleOrders, { status: 'Delivered' }).length, 1);

  const analytics = engine.computeAdminAnalytics(sampleOrders, { pageViews: 100, addToCart: 20, purchase: 2 });
  assert.equal(analytics.totalOrders, 3);
  assert.equal(analytics.activeOrderCount, 2);
  assert.equal(analytics.totalRevenue, 2080);
  assert.equal(analytics.avgOrderValue, 1040);
  assert.equal(analytics.totalUnits, 3);
  assert.equal(analytics.pendingOrders, 1);
  assert.equal(analytics.deliveredOrders, 1);
  assert.equal(analytics.sizeCounts.L, 2);
  assert.equal(analytics.sizeCounts.XL, 1);
  assert.equal(analytics.funnel.pageViews, 100);

  const merged = engine.mergeProductOverrides(engine.PRODUCTS, {
    'zayro-lee-mountain': { price: 699, inStock: false, badge: 'Sold Out' }
  });
  const first = merged.find((p) => p.id === 'zayro-lee-mountain');
  assert.equal(first?.price, 699);
  assert.equal(first?.inStock, false);
  assert.equal(first?.badge, 'Sold Out');
});

