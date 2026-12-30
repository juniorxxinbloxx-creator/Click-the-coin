import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import {
  createPataGateway,
  getMissingPataEnvVars,
  isConfiguredMerchantId,
  OFFICIAL_PATA_WIDGET_URL,
  readPataConfigFromEnv,
  SERVER_PRODUCT_CATALOG,
  type PataConfig,
} from '../server/payments/pata.ts';
import {
  computeMaxPlausibleEarningsDelta,
  getEffectiveClickValue,
  getEffectiveMps,
} from '../src/game/economy.ts';

interface StubOrderState {
  status: string;
  amount: number;
  currency: string;
  transactionId: string;
}

function signBody(raw: Buffer, secret: string): string {
  return crypto.createHmac('sha256', secret).update(raw).digest('hex');
}

async function run() {
  const webhookSecret = 'test_webhook_secret_only_for_local_unit_test';
  const stubOrders = new Map<string, StubOrderState>();
  const deliveredKeys = new Set<string>();
  const deliveryEvents: string[] = [];

  // Spin up an isolated loopback HTTP stub mimicking Pata's checkout & verify endpoints
  const stubServer = http.createServer((req, res) => {
    const url = req.url || '/';
    if (req.method === 'POST' && url === '/v1/checkout/sessions') {
      let body = '';
      req.on('data', (chunk) => {
        body += String(chunk);
      });
      req.on('end', () => {
        const payload = JSON.parse(body) as {
          reference: string;
          amount: number;
          currency: string;
        };
        const txId = `pata_stub_${stubOrders.size + 1}`;
        stubOrders.set(payload.reference, {
          status: 'pending',
          amount: payload.amount,
          currency: payload.currency,
          transactionId: txId,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            transactionId: txId,
            checkoutUrl: `http://127.0.0.1/stub-checkout/${payload.reference}`,
          })
        );
      });
      return;
    }

    if (req.method === 'GET' && url.startsWith('/v1/payments/verify/')) {
      const ref = decodeURIComponent(url.replace('/v1/payments/verify/', ''));
      const order = stubOrders.get(ref);
      if (!order) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not_found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(order));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => {
    stubServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = stubServer.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Disabled-by-default guard
    const disabledCfg = readPataConfigFromEnv({
      PATA_PAYMENTS_ENABLED: 'false',
    } as unknown as NodeJS.ProcessEnv);
    assert.equal(disabledCfg.enabled, false);
    assert.equal(disabledCfg.mode, 'disabled');
    assert(getMissingPataEnvVars(disabledCfg).length === 6);

    const disabledGateway = createPataGateway({ getConfig: () => disabledCfg });
    const blockedCheckout = await disabledGateway.createCheckout({
      userId: 'user_a',
      username: 'PlayerA',
      productId: 'x2_money',
    });
    assert.equal(blockedCheckout.ok, false);
    assert.equal(blockedCheckout.statusCode, 503);
    assert(blockedCheckout.missingEnvVars && blockedCheckout.missingEnvVars.length === 6);

    const blockedWidget = disabledGateway.prepareWidgetCheckout({
      userId: 'user_a',
      username: 'PlayerA',
      productId: 'x2_money',
    });
    assert.equal(blockedWidget.ok, false);
    assert.equal(blockedWidget.statusCode, 503);

    const blockedWebhook = await disabledGateway.processWebhook({
      rawBody: Buffer.from('{}'),
      signatureHeader: 'abc',
      body: {},
    });
    assert.equal(blockedWebhook.ok, false);
    assert.equal(blockedWebhook.statusCode, 503);
    console.log('PASS 1: Disabled configuration blocks widget, redirect checkout, and webhooks (503).');

    // Configure gateway pointing strictly at loopback stub for lifecycle tests
    const testConfig: PataConfig = {
      enabled: true,
      mode: 'sandbox',
      widgetScriptUrl: OFFICIAL_PATA_WIDGET_URL,
      apiBaseUrl: baseUrl,
      checkoutPath: '/v1/checkout/sessions',
      verifyPath: '/v1/payments/verify/:reference',
      merchantId: 'stub_merchant',
      apiKey: 'stub_api_key',
      secretKey: 'stub_secret_key',
      webhookSecret,
      webhookSignatureHeader: 'x-pata-signature',
      appUrl: 'http://127.0.0.1:3000',
    };

    const gateway = createPataGateway({
      getConfig: () => testConfig,
      deliveryAdapter: async (record) => {
        const key = `${record.userId}:${record.productId}`;
        if (deliveredKeys.has(key)) {
          return { delivered: false, status: 'blocked_duplicate' };
        }
        deliveredKeys.add(key);
        deliveryEvents.push(key);
        return { delivered: true, status: 'delivered' };
      },
    });

    // 2. Payment creation & locked USD prices
    assert.equal(SERVER_PRODUCT_CATALOG.x2_money.amountUsd, 1);
    assert.equal(SERVER_PRODUCT_CATALOG.admin_coin.amountUsd, 10);
    assert.equal(SERVER_PRODUCT_CATALOG.owner_coin.amountUsd, 15);

    const invalidProduct = await gateway.createCheckout({
      userId: 'user_1',
      username: 'PlayerOne',
      productId: 'free_hack_item',
    });
    assert.equal(invalidProduct.ok, false);
    assert.equal(invalidProduct.statusCode, 400);

    const cX2 = await gateway.createCheckout({
      userId: 'user_1',
      username: 'PlayerOne',
      productId: 'x2_money',
    });
    const cAdmin = await gateway.createCheckout({
      userId: 'user_1',
      username: 'PlayerOne',
      productId: 'admin_coin',
    });
    const cOwner = await gateway.createCheckout({
      userId: 'user_1',
      username: 'PlayerOne',
      productId: 'owner_coin',
    });

    assert(cX2.ok && cAdmin.ok && cOwner.ok);
    assert.equal(cX2.record.amount, 1);
    assert.equal(cAdmin.record.amount, 10);
    assert.equal(cOwner.record.amount, 15);
    assert.equal(cX2.record.currency, 'USD');
    assert.notEqual(cX2.record.reference, cAdmin.record.reference);
    assert.notEqual(cAdmin.record.reference, cOwner.record.reference);
    assert(cX2.record.reference.startsWith('CTC-X2M-'));
    assert(cAdmin.record.reference.startsWith('CTC-ADM-'));
    assert(cOwner.record.reference.startsWith('CTC-OWN-'));
    console.log('PASS 2: Checkout creation generates unique references and locks USD prices.');

    // 3. Unauthorized user cannot inspect another player's payment
    const crossUserVerify = await gateway.verifyPaymentWithProvider({
      reference: cX2.record.reference,
      requesterUid: 'intruder_uid',
      isAdminOwner: false,
    });
    assert.equal(crossUserVerify.ok, false);
    assert.equal(crossUserVerify.statusCode, 403);
    console.log('PASS 3: Cross-user verification rejected (403).');

    // 4. Pending payment never delivers product — even if webhook body lies and claims "succeeded"
    const lyingBodyObj = {
      eventId: 'evt_lie_1',
      reference: cX2.record.reference,
      status: 'succeeded',
    };
    const lyingRaw = Buffer.from(JSON.stringify(lyingBodyObj));
    const lyingHook = await gateway.processWebhook({
      rawBody: lyingRaw,
      signatureHeader: signBody(lyingRaw, webhookSecret),
      body: lyingBodyObj,
    });
    assert.equal(lyingHook.ok, true);
    assert.equal(lyingHook.record?.paymentStatus, 'pending');
    assert.equal(lyingHook.record?.deliveryStatus, 'not_delivered');
    assert.equal(deliveredKeys.has('user_1:x2_money'), false);
    console.log('PASS 4: Pending payment (and lying webhook body) delivers nothing.');

    // 5. Invalid HMAC signature rejected (401)
    const badSigHook = await gateway.processWebhook({
      rawBody: lyingRaw,
      signatureHeader: '0'.repeat(64),
      body: { eventId: 'evt_bad_sig', reference: cX2.record.reference },
    });
    assert.equal(badSigHook.ok, false);
    assert.equal(badSigHook.statusCode, 401);
    console.log('PASS 5: Invalid HMAC-SHA256 webhook signature rejected (401).');

    // 6. Successful verification + automatic one-time delivery for all 3 products
    stubOrders.get(cX2.record.reference)!.status = 'succeeded';
    stubOrders.get(cAdmin.record.reference)!.status = 'completed';
    stubOrders.get(cOwner.record.reference)!.status = 'paid';

    const okBodyObj = { eventId: 'evt_ok_x2', reference: cX2.record.reference, status: 'succeeded' };
    const okRaw = Buffer.from(JSON.stringify(okBodyObj));
    const okHook = await gateway.processWebhook({
      rawBody: okRaw,
      signatureHeader: signBody(okRaw, webhookSecret),
      body: okBodyObj,
    });
    assert.equal(okHook.ok, true);
    assert.equal(okHook.record?.paymentStatus, 'succeeded');
    assert.equal(okHook.record?.deliveryStatus, 'delivered');

    const vAdmin = await gateway.verifyPaymentWithProvider({
      reference: cAdmin.record.reference,
      requesterUid: 'user_1',
      isAdminOwner: false,
    });
    const vOwner = await gateway.verifyPaymentWithProvider({
      reference: cOwner.record.reference,
      requesterUid: 'user_1',
      isAdminOwner: false,
    });
    assert(vAdmin.ok && vAdmin.record.deliveryStatus === 'delivered');
    assert(vOwner.ok && vOwner.record.deliveryStatus === 'delivered');
    assert.deepEqual(deliveryEvents, [
      'user_1:x2_money',
      'user_1:admin_coin',
      'user_1:owner_coin',
    ]);
    console.log('PASS 6: Verified succeeded/completed/paid orders deliver all 3 products automatically.');

    // 7. Duplicate webhook (same eventId) rejected (409) & duplicate delivery blocked
    const dupHook = await gateway.processWebhook({
      rawBody: okRaw,
      signatureHeader: signBody(okRaw, webhookSecret),
      body: okBodyObj,
    });
    assert.equal(dupHook.ok, false);
    assert.equal(dupHook.statusCode, 409);

    const dupVerify = await gateway.verifyPaymentWithProvider({
      reference: cX2.record.reference,
      requesterUid: 'user_1',
      isAdminOwner: false,
    });
    assert(dupVerify.ok && dupVerify.record.deliveryStatus === 'blocked_duplicate');

    const dupCheckout = await gateway.createCheckout({
      userId: 'user_1',
      username: 'PlayerOne',
      productId: 'x2_money',
    });
    assert.equal(dupCheckout.ok, false);
    assert.equal(dupCheckout.statusCode, 409);
    assert.equal(deliveryEvents.length, 3);
    console.log('PASS 7: Duplicate webhooks (409), duplicate deliveries, and repeat buys blocked.');

    // 8. Failed & cancelled payments never deliver
    const cFail = await gateway.createCheckout({
      userId: 'user_2',
      username: 'PlayerTwo',
      productId: 'x2_money',
    });
    const cCancel = await gateway.createCheckout({
      userId: 'user_2',
      username: 'PlayerTwo',
      productId: 'admin_coin',
    });
    assert(cFail.ok && cCancel.ok);

    stubOrders.get(cFail.record.reference)!.status = 'failed';
    stubOrders.get(cCancel.record.reference)!.status = 'cancelled';

    const vFail = await gateway.verifyPaymentWithProvider({
      reference: cFail.record.reference,
      requesterUid: 'user_2',
      isAdminOwner: false,
    });
    const vCancel = await gateway.verifyPaymentWithProvider({
      reference: cCancel.record.reference,
      requesterUid: 'user_2',
      isAdminOwner: false,
    });
    assert(vFail.ok && vFail.record.paymentStatus === 'failed' && vFail.record.deliveryStatus === 'not_delivered');
    assert(vCancel.ok && vCancel.record.paymentStatus === 'cancelled' && vCancel.record.deliveryStatus === 'not_delivered');
    assert.equal(deliveredKeys.has('user_2:x2_money'), false);
    assert.equal(deliveredKeys.has('user_2:admin_coin'), false);
    console.log('PASS 8: Failed and cancelled payments never deliver products.');

    // 9. Amount/currency tampering mismatch during verify fails cleanly with no delivery
    const cTamper = await gateway.createCheckout({
      userId: 'user_3',
      username: 'PlayerThree',
      productId: 'owner_coin',
    });
    assert(cTamper.ok);
    stubOrders.get(cTamper.record.reference)!.status = 'succeeded';
    stubOrders.get(cTamper.record.reference)!.amount = 1.0; // tampered from $15 to $1
    const vTamper = await gateway.verifyPaymentWithProvider({
      reference: cTamper.record.reference,
      requesterUid: 'user_3',
      isAdminOwner: false,
    });
    assert.equal(vTamper.ok, false);
    assert.equal(vTamper.statusCode, 400);
    assert.equal(deliveredKeys.has('user_3:owner_coin'), false);
    console.log('PASS 9: Amount mismatch during verification fails (400) with no delivery.');

    // 10. Default deliveryAdapter honesty check (never spoofs delivery without server writer)
    const honestGateway = createPataGateway({ getConfig: () => testConfig });
    const cHonest = await honestGateway.createCheckout({
      userId: 'user_4',
      username: 'PlayerFour',
      productId: 'x2_money',
    });
    assert(cHonest.ok);
    stubOrders.get(cHonest.record.reference)!.status = 'succeeded';
    const vHonest = await honestGateway.verifyPaymentWithProvider({
      reference: cHonest.record.reference,
      requesterUid: 'user_4',
      isAdminOwner: false,
    });
    assert(vHonest.ok);
    assert.equal(vHonest.record.paymentStatus, 'succeeded');
    assert.equal(vHonest.record.deliveryStatus, 'pending_server_writer');
    console.log('PASS 10: Default adapter honestly marks pending_server_writer (never spoofs).');

    // 11. Economy multiplier check for x2_money + admin_coin + owner_coin
    const baseState = {
      clickUpgradeLevels: {},
      mpsUpgradeLevels: { piggy_bank: 1 },
      ownedCoinIds: ['bronze_starter'],
      equippedCoinId: 'bronze_starter',
      rebirthCount: 0,
      hasDoubleMoney: false,
    };
    const doubleState = { ...baseState, hasDoubleMoney: true };
    const adminState = {
      ...doubleState,
      ownedCoinIds: ['bronze_starter', 'admin_coin'],
      equippedCoinId: 'admin_coin',
    };
    const ownerState = {
      ...doubleState,
      ownedCoinIds: ['bronze_starter', 'owner_coin'],
      equippedCoinId: 'owner_coin',
    };

    const baseClick = getEffectiveClickValue(baseState);
    const baseMps = getEffectiveMps(baseState);
    assert.equal(getEffectiveClickValue(doubleState), baseClick * 2);
    assert.equal(getEffectiveMps(doubleState), baseMps * 2);
    assert.equal(getEffectiveClickValue(adminState), baseClick * 2 * 1000);
    assert.equal(getEffectiveMps(adminState), baseMps * 2 * 1000);
    assert.equal(getEffectiveClickValue(ownerState), baseClick * 2 * 10000);
    assert.equal(getEffectiveMps(ownerState), baseMps * 2 * 10000);

    const baseDelta = computeMaxPlausibleEarningsDelta(baseState, baseState, 10);
    const boostedDelta = computeMaxPlausibleEarningsDelta(adminState, adminState, 10);
    assert(boostedDelta > baseDelta);
    console.log('PASS 11: Exact multipliers verified (x2 Money, 1,000x Admin Coin, 10,000x Owner Coin) and anti-cheat delta grows.');

    // 12. Record isolation check
    assert.equal(gateway.listRecordsForUser('user_2', false).length, 2);
    assert(gateway.listRecordsForUser('admin_uid', true).length >= 6);
    assert(gateway.getLogs(50).length > 0);
    console.log('PASS 12: Payment records scoped per user; full logs visible only to admin.');

    // 13. Placeholder merchant ID rejected & untrusted widget script URL sanitized
    assert.equal(isConfiguredMerchantId('your-merchant-id'), false);
    assert.equal(isConfiguredMerchantId('placeholder'), false);
    assert.equal(isConfiguredMerchantId(''), false);
    assert.equal(isConfiguredMerchantId('merchant_real_123'), true);
    const placeholderCfg = readPataConfigFromEnv({
      PATA_PAYMENTS_ENABLED: 'true',
      PATA_WIDGET_SCRIPT_URL: 'https://evil.example/widget.js',
      PATA_MERCHANT_ID: 'your-merchant-id',
      PATA_API_BASE_URL: baseUrl,
      PATA_VERIFY_PATH: '/v1/payments/verify/:reference',
      PATA_API_KEY: 'k',
      PATA_SECRET_KEY: 's',
      PATA_WEBHOOK_SECRET: 'w',
    } as unknown as NodeJS.ProcessEnv);
    assert.equal(placeholderCfg.enabled, false);
    assert.equal(placeholderCfg.widgetScriptUrl, OFFICIAL_PATA_WIDGET_URL);
    console.log('PASS 13: Placeholder merchant ID rejected and untrusted widget script URL blocked.');

    // 14. Official widget checkout prepares locked pending record and never leaks secrets
    const widgetRes = gateway.prepareWidgetCheckout({
      userId: 'user_widget',
      username: 'WidgetPlayer',
      productId: 'admin_coin',
    });
    assert(widgetRes.ok);
    assert.equal(widgetRes.statusCode, 201);
    assert.equal(widgetRes.merchantId, 'stub_merchant');
    assert.equal(widgetRes.widgetScriptUrl, OFFICIAL_PATA_WIDGET_URL);
    assert.equal(widgetRes.record.amount, 10);
    assert.equal(widgetRes.record.currency, 'USD');
    assert.equal(widgetRes.record.paymentStatus, 'pending');
    assert.equal(widgetRes.record.deliveryStatus, 'not_delivered');
    const serializedWidget = JSON.stringify(widgetRes);
    assert(!serializedWidget.includes('stub_api_key'));
    assert(!serializedWidget.includes('stub_secret_key'));
    assert(!serializedWidget.includes(webhookSecret));
    const statusJson = JSON.stringify(gateway.getStatusPayload());
    assert(!statusJson.includes('stub_api_key'));
    assert(!statusJson.includes('stub_secret_key'));
    assert(!statusJson.includes(webhookSecret));
    console.log('PASS 14: Widget checkout locks price ($10 USD), starts pending, and leaks zero secrets.');

    // 15. Widget payment only unlocks after server-side verify confirms succeeded
    const badWidgetProduct = gateway.prepareWidgetCheckout({
      userId: 'user_widget',
      username: 'WidgetPlayer',
      productId: 'bogus_product',
    });
    assert.equal(badWidgetProduct.ok, false);
    assert.equal(badWidgetProduct.statusCode, 400);

    stubOrders.set(widgetRes.record.reference, {
      status: 'succeeded',
      amount: 10,
      currency: 'USD',
      transactionId: 'pata_widget_tx_1',
    });
    const verifiedWidget = await gateway.verifyPaymentWithProvider({
      reference: widgetRes.record.reference,
      requesterUid: 'user_widget',
      isAdminOwner: false,
    });
    assert(verifiedWidget.ok);
    assert.equal(verifiedWidget.record.paymentStatus, 'succeeded');
    assert.equal(verifiedWidget.record.deliveryStatus, 'delivered');

    const repeatWidget = gateway.prepareWidgetCheckout({
      userId: 'user_widget',
      username: 'WidgetPlayer',
      productId: 'admin_coin',
    });
    assert.equal(repeatWidget.ok, false);
    assert.equal(repeatWidget.statusCode, 409);
    console.log('PASS 15: Widget checkout delivers once after server verify and blocks repeat purchase (409).');

    console.log('\nALL 15 PATA PAYMENT & WIDGET TESTS PASSED (against local loopback stub).');
  } finally {
    await new Promise<void>((resolve) => stubServer.close(() => resolve()));
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
