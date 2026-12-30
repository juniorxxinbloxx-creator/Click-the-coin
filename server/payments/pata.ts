import crypto from 'node:crypto';
import { PREMIUM_PRODUCTS } from '../../src/game/economy.ts';

export type PaymentLifecycleStatus =
  | 'created'
  | 'pending'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export type DeliveryStatus =
  | 'not_delivered'
  | 'pending_server_writer'
  | 'delivered'
  | 'blocked_duplicate';

export interface ServerProduct {
  id: 'x2_money' | 'admin_coin' | 'owner_coin';
  code: string;
  name: string;
  amountUsd: number;
  amountCents: number;
  currency: 'USD';
  tagline: string;
  effectLabel: string;
}

export interface PaymentRecord {
  transactionId: string;
  reference: string;
  userId: string;
  username: string;
  productId: ServerProduct['id'];
  productName: string;
  amount: number;
  currency: 'USD';
  provider: 'Pata Payments';
  paymentStatus: PaymentLifecycleStatus;
  deliveryStatus: DeliveryStatus;
  eventId: string;
  checkoutUrl?: string;
  failureReason?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PaymentLogEntry {
  id: string;
  timestampMs: number;
  level: 'info' | 'warn' | 'error';
  event: string;
  reference?: string;
  userId?: string;
  detail: string;
}

export const OFFICIAL_PATA_WIDGET_URL = 'https://pay.pata.co.bw/widget.js';

export function isConfiguredMerchantId(raw: string): boolean {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 128) return false;
  const lower = cleaned.toLowerCase();
  if (
    lower === 'your-merchant-id' ||
    lower === 'my_merchant_id' ||
    lower === 'placeholder' ||
    lower === 'changeme'
  ) {
    return false;
  }
  return /^[a-zA-Z0-9._-]+$/.test(cleaned);
}

function isAllowedWidgetScriptUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname === 'pay.pata.co.bw';
  } catch {
    return false;
  }
}

export interface PataConfig {
  enabled: boolean;
  mode: 'disabled' | 'sandbox' | 'live';
  widgetScriptUrl: string;
  apiBaseUrl: string;
  checkoutPath: string;
  verifyPath: string;
  merchantId: string;
  apiKey: string;
  secretKey: string;
  webhookSecret: string;
  webhookSignatureHeader: string;
  appUrl: string;
}

export interface DeliveryResult {
  delivered: boolean;
  status: DeliveryStatus;
  reason?: string;
}

export type EntitlementDeliveryAdapter = (
  record: PaymentRecord
) => Promise<DeliveryResult>;

export const SERVER_PRODUCT_CATALOG: Record<ServerProduct['id'], ServerProduct> = {
  x2_money: {
    id: 'x2_money',
    code: 'X2M',
    name: PREMIUM_PRODUCTS.find((p) => p.id === 'x2_money')?.name || 'x2 Money',
    amountUsd: 1,
    amountCents: 100,
    currency: 'USD',
    tagline: 'Permanent Double Income Pass',
    effectLabel: '2× All Earnings',
  },
  admin_coin: {
    id: 'admin_coin',
    code: 'ADM',
    name: PREMIUM_PRODUCTS.find((p) => p.id === 'admin_coin')?.name || 'Admin Coin',
    amountUsd: 10,
    amountCents: 1000,
    currency: 'USD',
    tagline: 'Elite Sapphire Shield Medallion',
    effectLabel: '1,000× Coin Multiplier',
  },
  owner_coin: {
    id: 'owner_coin',
    code: 'OWN',
    name: PREMIUM_PRODUCTS.find((p) => p.id === 'owner_coin')?.name || 'Owner Coin',
    amountUsd: 15,
    amountCents: 1500,
    currency: 'USD',
    tagline: 'Mythic Royal Crown Edition',
    effectLabel: '10,000× Coin Multiplier',
  },
};

export function readPataConfigFromEnv(env: NodeJS.ProcessEnv = process.env): PataConfig {
  const widgetCandidate = (env.PATA_WIDGET_SCRIPT_URL || OFFICIAL_PATA_WIDGET_URL).trim();
  const widgetScriptUrl = isAllowedWidgetScriptUrl(widgetCandidate)
    ? widgetCandidate
    : OFFICIAL_PATA_WIDGET_URL;
  const apiBaseUrl = (env.PATA_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const checkoutPath = (env.PATA_CHECKOUT_PATH || '').trim();
  const verifyPath = (env.PATA_VERIFY_PATH || '').trim();
  const merchantId = (env.PATA_MERCHANT_ID || '').trim();
  const apiKey = (env.PATA_API_KEY || '').trim();
  const secretKey = (env.PATA_SECRET_KEY || '').trim();
  const webhookSecret = (env.PATA_WEBHOOK_SECRET || '').trim();
  const webhookSignatureHeader = (env.PATA_WEBHOOK_SIGNATURE_HEADER || 'x-pata-signature')
    .trim()
    .toLowerCase();
  const appUrl = (env.APP_URL || '').trim().replace(/\/+$/, '');
  const requestedMode = env.PATA_PAYMENTS_MODE === 'live' ? 'live' : 'sandbox';
  const enabledFlag = env.PATA_PAYMENTS_ENABLED === 'true';

  const requiredVars = getMissingPataEnvVars({
    apiBaseUrl,
    checkoutPath,
    verifyPath,
    merchantId,
    apiKey,
    secretKey,
    webhookSecret,
  });

  const active = enabledFlag && requiredVars.length === 0;
  return {
    enabled: active,
    mode: active ? requestedMode : 'disabled',
    widgetScriptUrl,
    apiBaseUrl,
    checkoutPath,
    verifyPath,
    merchantId,
    apiKey,
    secretKey,
    webhookSecret,
    webhookSignatureHeader,
    appUrl,
  };
}

export function getMissingPataEnvVars(partial: {
  apiBaseUrl: string;
  checkoutPath?: string;
  verifyPath: string;
  merchantId: string;
  apiKey: string;
  secretKey: string;
  webhookSecret: string;
}): string[] {
  const missing: string[] = [];
  if (!isConfiguredMerchantId(partial.merchantId)) missing.push('PATA_MERCHANT_ID');
  if (!partial.apiBaseUrl) missing.push('PATA_API_BASE_URL');
  if (!partial.verifyPath) missing.push('PATA_VERIFY_PATH');
  if (!partial.apiKey) missing.push('PATA_API_KEY');
  if (!partial.secretKey) missing.push('PATA_SECRET_KEY');
  if (!partial.webhookSecret) missing.push('PATA_WEBHOOK_SECRET');
  return missing;
}

export function generatePaymentReference(product: ServerProduct): string {
  const rand = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `CTC-${product.code}-${Date.now()}-${rand}`;
}

export function normalizeGatewayStatus(raw: unknown): PaymentLifecycleStatus {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'succeeded' || val === 'success' || val === 'paid' || val === 'completed') {
    return 'succeeded';
  }
  if (val === 'cancelled' || val === 'canceled' || val === 'voided' || val === 'expired') {
    return 'cancelled';
  }
  if (val === 'failed' || val === 'declined' || val === 'error' || val === 'rejected') {
    return 'failed';
  }
  return 'pending';
}

export function verifyWebhookSignature(
  rawBody: Buffer,
  providedSignature: string,
  webhookSecret: string
): boolean {
  if (!rawBody || !providedSignature || !webhookSecret) return false;
  const cleaned = providedSignature.trim().replace(/^sha256=/i, '');
  const expectedHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');

  const providedBuf = Buffer.from(cleaned.toLowerCase(), 'utf8');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

function isSafeHttpsOrLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

export interface CreatePataGatewayOptions {
  getConfig?: () => PataConfig;
  deliveryAdapter?: EntitlementDeliveryAdapter;
  fetchImpl?: typeof fetch;
}

export function createPataGateway(options: CreatePataGatewayOptions = {}) {
  const getConfig = options.getConfig ?? (() => readPataConfigFromEnv(process.env));
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  const recordsByRef = new Map<string, PaymentRecord>();
  const processedEventIds = new Set<string>();
  const deliveredEntitlements = new Set<string>();
  const paymentLogs: PaymentLogEntry[] = [];

  const deliveryAdapter: EntitlementDeliveryAdapter =
    options.deliveryAdapter ??
    (async (record) => {
      // On Starter Tier hosted apps, server-side Firestore IAM writes are unavailable
      // until an adult-managed backend service account is configured. Never spoof delivery.
      appendLog(
        'warn',
        'delivery_adapter_unconfigured',
        `Verified payment ${record.reference} recorded; automatic Firestore delivery requires server-side entitlement writer credentials.`,
        record.reference,
        record.userId
      );
      return {
        delivered: false,
        status: 'pending_server_writer',
        reason: 'Payment verified. Waiting for server-side database entitlement writer configuration.',
      };
    });

  function appendLog(
    level: PaymentLogEntry['level'],
    event: string,
    detail: string,
    reference?: string,
    userId?: string
  ) {
    paymentLogs.unshift({
      id: `plog_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      timestampMs: Date.now(),
      level,
      event,
      reference,
      userId,
      detail,
    });
    if (paymentLogs.length > 500) {
      paymentLogs.length = 500;
    }
  }

  function getStatusPayload() {
    const cfg = getConfig();
    const missingEnvVars = getMissingPataEnvVars(cfg);
    const configured = missingEnvVars.length === 0;
    const enabled = cfg.enabled && configured;
    return {
      provider: 'Pata Payments',
      integrationMode: 'widget' as const,
      widgetScriptUrl: cfg.widgetScriptUrl || OFFICIAL_PATA_WIDGET_URL,
      merchantId: enabled ? cfg.merchantId : undefined,
      enabled,
      configured,
      mode: enabled ? cfg.mode : ('disabled' as const),
      currency: 'USD' as const,
      missingEnvVars,
      message: enabled
        ? `Pata Payments checkout widget is active (${cfg.mode} mode).`
        : 'Live payments are currently disabled pending parent/guardian merchant ID, server verification endpoints, and secret credentials.',
    };
  }

  function listProducts() {
    return Object.values(SERVER_PRODUCT_CATALOG).map((p) => ({
      id: p.id,
      name: p.name,
      priceUsd: p.amountUsd,
      priceLabel: `$${p.amountUsd.toFixed(2)} USD`,
      currency: p.currency,
      tagline: p.tagline,
      effectLabel: p.effectLabel,
    }));
  }

  function listRecordsForUser(userId: string, includeAll = false): PaymentRecord[] {
    const all = Array.from(recordsByRef.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
    if (includeAll) return all.slice(0, 200);
    return all.filter((r) => r.userId === userId).slice(0, 50);
  }

  function getLogs(limit = 100): PaymentLogEntry[] {
    return paymentLogs.slice(0, Math.min(200, Math.max(1, limit)));
  }

  async function deliverOnce(record: PaymentRecord): Promise<PaymentRecord> {
    if (record.paymentStatus !== 'succeeded') {
      return record;
    }
    const entitlementKey = `${record.userId}:${record.productId}`;
    if (record.deliveryStatus === 'delivered' || deliveredEntitlements.has(entitlementKey)) {
      record.deliveryStatus = 'blocked_duplicate';
      record.updatedAtMs = Date.now();
      appendLog(
        'warn',
        'duplicate_delivery_blocked',
        `Blocked duplicate delivery for ${record.productId} (${record.reference}).`,
        record.reference,
        record.userId
      );
      return record;
    }

    const result = await deliveryAdapter(record);
    record.deliveryStatus = result.status;
    record.updatedAtMs = Date.now();
    if (result.delivered && result.status === 'delivered') {
      deliveredEntitlements.add(entitlementKey);
      appendLog(
        'info',
        'product_delivered',
        `Delivered ${record.productId} permanently to ${record.username}.`,
        record.reference,
        record.userId
      );
    }
    return record;
  }

  function prepareWidgetCheckout(params: {
    userId: string;
    username: string;
    productId: string;
  }):
    | {
        ok: true;
        statusCode: 201;
        record: PaymentRecord;
        merchantId: string;
        widgetScriptUrl: string;
        product: ServerProduct;
      }
    | { ok: false; statusCode: number; reason: string; missingEnvVars?: string[] } {
    const product = SERVER_PRODUCT_CATALOG[params.productId as ServerProduct['id']];
    if (!product) {
      return { ok: false, statusCode: 400, reason: 'Invalid premium product requested.' };
    }

    const entitlementKey = `${params.userId}:${product.id}`;
    if (deliveredEntitlements.has(entitlementKey)) {
      return {
        ok: false,
        statusCode: 409,
        reason: `You already own ${product.name}. Duplicate purchases are blocked.`,
      };
    }

    const cfg = getConfig();
    const missing = getMissingPataEnvVars(cfg);
    if (!cfg.enabled || missing.length > 0) {
      appendLog(
        'info',
        'widget_checkout_blocked_disabled',
        `Widget checkout attempt for ${product.id} blocked (payments disabled or missing config).`,
        undefined,
        params.userId
      );
      return {
        ok: false,
        statusCode: 503,
        reason:
          'Live payments are currently disabled until the parent/guardian configures the Pata merchant ID and server-side verification credentials.',
        missingEnvVars: missing,
      };
    }

    const reference = generatePaymentReference(product);
    const now = Date.now();
    const record: PaymentRecord = {
      transactionId: `txn_${crypto.randomBytes(8).toString('hex')}`,
      reference,
      userId: params.userId,
      username: params.username.slice(0, 20) || 'Player',
      productId: product.id,
      productName: product.name,
      amount: product.amountUsd,
      currency: product.currency,
      provider: 'Pata Payments',
      paymentStatus: 'pending',
      deliveryStatus: 'not_delivered',
      eventId: '',
      createdAtMs: now,
      updatedAtMs: now,
    };
    recordsByRef.set(reference, record);
    appendLog(
      'info',
      'widget_checkout_prepared',
      `Prepared Pata widget checkout record (${product.currency} $${product.amountUsd.toFixed(2)}) for ${product.id}.`,
      reference,
      params.userId
    );

    return {
      ok: true,
      statusCode: 201,
      record,
      merchantId: cfg.merchantId,
      widgetScriptUrl: cfg.widgetScriptUrl || OFFICIAL_PATA_WIDGET_URL,
      product,
    };
  }

  async function createCheckout(params: {
    userId: string;
    username: string;
    email?: string;
    productId: string;
    returnBaseUrl?: string;
  }): Promise<
    | { ok: true; statusCode: 201; record: PaymentRecord; checkoutUrl: string }
    | { ok: false; statusCode: number; reason: string; missingEnvVars?: string[] }
  > {
    const product = SERVER_PRODUCT_CATALOG[params.productId as ServerProduct['id']];
    if (!product) {
      return { ok: false, statusCode: 400, reason: 'Invalid premium product requested.' };
    }

    const entitlementKey = `${params.userId}:${product.id}`;
    if (deliveredEntitlements.has(entitlementKey)) {
      return {
        ok: false,
        statusCode: 409,
        reason: `You already own ${product.name}. Duplicate purchases are blocked.`,
      };
    }

    const cfg = getConfig();
    const missing = getMissingPataEnvVars(cfg);
    if (!cfg.enabled || missing.length > 0) {
      appendLog(
        'info',
        'checkout_blocked_disabled',
        `Checkout attempt for ${product.id} blocked (payments disabled or missing config).`,
        undefined,
        params.userId
      );
      return {
        ok: false,
        statusCode: 503,
        reason:
          'Live payments are currently disabled until parent/guardian Pata merchant approval and server credentials are configured.',
        missingEnvVars: missing,
      };
    }

    if (!cfg.checkoutPath) {
      return {
        ok: false,
        statusCode: 400,
        reason: 'Use the official Pata checkout widget endpoint (/api/payments/pata/prepare-widget) or configure PATA_CHECKOUT_PATH.',
      };
    }

    const reference = generatePaymentReference(product);
    const now = Date.now();
    const baseUrl = (params.returnBaseUrl || cfg.appUrl || '').replace(/\/+$/, '');
    const checkoutEndpoint = `${cfg.apiBaseUrl}${cfg.checkoutPath.startsWith('/') ? '' : '/'}${cfg.checkoutPath}`;

    if (!isSafeHttpsOrLocalhostUrl(checkoutEndpoint)) {
      return { ok: false, statusCode: 500, reason: 'Configured PATA_API_BASE_URL must use HTTPS.' };
    }

    const record: PaymentRecord = {
      transactionId: `txn_${crypto.randomBytes(8).toString('hex')}`,
      reference,
      userId: params.userId,
      username: params.username.slice(0, 20) || 'Player',
      productId: product.id,
      productName: product.name,
      amount: product.amountUsd,
      currency: product.currency,
      provider: 'Pata Payments',
      paymentStatus: 'created',
      deliveryStatus: 'not_delivered',
      eventId: '',
      createdAtMs: now,
      updatedAtMs: now,
    };
    recordsByRef.set(reference, record);

    const requestBody = {
      merchantId: cfg.merchantId,
      reference,
      amount: product.amountUsd,
      amountMinor: product.amountCents,
      currency: product.currency,
      description: `Click the Coin — ${product.name}`,
      customer: {
        id: params.userId,
        username: record.username,
        email: params.email || undefined,
      },
      returnUrl: baseUrl ? `${baseUrl}/?payment=return&ref=${encodeURIComponent(reference)}` : undefined,
      cancelUrl: baseUrl ? `${baseUrl}/?payment=cancelled&ref=${encodeURIComponent(reference)}` : undefined,
      webhookUrl: baseUrl ? `${baseUrl}/api/payments/pata/webhook` : undefined,
      metadata: {
        userId: params.userId,
        productId: product.id,
        reference,
      },
    };

    try {
      const response = await fetchImpl(checkoutEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
          'X-Merchant-Id': cfg.merchantId,
        },
        body: JSON.stringify(requestBody),
      });

      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        record.paymentStatus = 'failed';
        record.failureReason = String(data.message || data.error || `Gateway HTTP ${response.status}`);
        record.updatedAtMs = Date.now();
        appendLog('error', 'checkout_creation_failed', record.failureReason, reference, params.userId);
        return {
          ok: false,
          statusCode: 502,
          reason: 'Unable to initiate Pata checkout session. Please try again later.',
        };
      }

      const checkoutUrl = String(data.checkoutUrl || data.checkout_url || data.paymentUrl || data.redirectUrl || '');
      const providerTxId = String(data.transactionId || data.transaction_id || data.id || record.transactionId);
      if (!checkoutUrl || !isSafeHttpsOrLocalhostUrl(checkoutUrl)) {
        record.paymentStatus = 'failed';
        record.failureReason = 'Gateway response missing valid HTTPS checkout URL.';
        record.updatedAtMs = Date.now();
        appendLog('error', 'checkout_missing_url', record.failureReason, reference, params.userId);
        return { ok: false, statusCode: 502, reason: 'Payment gateway returned an invalid checkout URL.' };
      }

      record.transactionId = providerTxId;
      record.checkoutUrl = checkoutUrl;
      record.paymentStatus = 'pending';
      record.updatedAtMs = Date.now();
      appendLog(
        'info',
        'checkout_created',
        `Created pending ${product.currency} $${product.amountUsd.toFixed(2)} checkout for ${product.id}.`,
        reference,
        params.userId
      );
      return { ok: true, statusCode: 201, record, checkoutUrl };
    } catch (err) {
      record.paymentStatus = 'failed';
      record.failureReason = err instanceof Error ? err.message : 'Network error reaching gateway.';
      record.updatedAtMs = Date.now();
      appendLog('error', 'checkout_network_error', record.failureReason, reference, params.userId);
      return {
        ok: false,
        statusCode: 502,
        reason: 'Could not reach Pata Payments right now. No charge was confirmed.',
      };
    }
  }

  async function verifyPaymentWithProvider(params: {
    reference: string;
    requesterUid: string;
    isAdminOwner: boolean;
  }): Promise<
    | { ok: true; statusCode: 200; record: PaymentRecord }
    | { ok: false; statusCode: number; reason: string }
  > {
    const record = recordsByRef.get(params.reference);
    if (!record) {
      return { ok: false, statusCode: 404, reason: 'Payment reference not found.' };
    }
    if (!params.isAdminOwner && record.userId !== params.requesterUid) {
      return { ok: false, statusCode: 403, reason: 'Not authorized to inspect this payment.' };
    }

    const cfg = getConfig();
    if (!cfg.enabled) {
      return {
        ok: false,
        statusCode: 503,
        reason: 'Live payment verification is disabled until merchant setup is complete.',
      };
    }

    const resolvedPath = cfg.verifyPath.includes(':reference')
      ? cfg.verifyPath.replace(':reference', encodeURIComponent(record.reference))
      : `${cfg.verifyPath.replace(/\/+$/, '')}/${encodeURIComponent(record.reference)}`;
    const verifyUrl = `${cfg.apiBaseUrl}${resolvedPath.startsWith('/') ? '' : '/'}${resolvedPath}`;

    if (!isSafeHttpsOrLocalhostUrl(verifyUrl)) {
      return { ok: false, statusCode: 500, reason: 'Configured verify URL must use HTTPS.' };
    }

    try {
      const response = await fetchImpl(verifyUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          'X-Merchant-Id': cfg.merchantId,
        },
      });
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        appendLog('warn', 'verify_http_error', `Verify returned HTTP ${response.status}`, record.reference, record.userId);
        return { ok: false, statusCode: 502, reason: 'Could not verify payment status with Pata Payments.' };
      }

      const nextStatus = normalizeGatewayStatus(data.status || data.paymentStatus || data.state);
      const returnedAmount = data.amount !== undefined ? Number(data.amount) : record.amount;
      const returnedCurrency = String(data.currency || record.currency).toUpperCase();

      if (
        nextStatus === 'succeeded' &&
        (Math.abs(returnedAmount - record.amount) > 0.001 || returnedCurrency !== record.currency)
      ) {
        record.paymentStatus = 'failed';
        record.failureReason = 'Amount or currency mismatch during server verification.';
        record.updatedAtMs = Date.now();
        appendLog('error', 'verify_amount_mismatch', record.failureReason, record.reference, record.userId);
        return { ok: false, statusCode: 400, reason: record.failureReason };
      }

      record.paymentStatus = nextStatus;
      record.updatedAtMs = Date.now();
      if (nextStatus === 'succeeded') {
        await deliverOnce(record);
      } else {
        appendLog(
          'info',
          `payment_${nextStatus}`,
          `Direct verification returned status "${nextStatus}". No product delivered.`,
          record.reference,
          record.userId
        );
      }
      return { ok: true, statusCode: 200, record };
    } catch {
      return { ok: false, statusCode: 502, reason: 'Network error verifying payment with Pata.' };
    }
  }

  async function processWebhook(params: {
    rawBody: Buffer | undefined;
    signatureHeader: string | undefined;
    body: Record<string, unknown> | undefined;
  }): Promise<{ ok: boolean; statusCode: number; reason?: string; record?: PaymentRecord }> {
    const cfg = getConfig();
    if (!cfg.enabled || !cfg.webhookSecret) {
      return {
        ok: false,
        statusCode: 503,
        reason: 'Pata Payments webhook is disabled until merchant setup is complete.',
      };
    }

    if (!params.rawBody || !params.signatureHeader) {
      return { ok: false, statusCode: 400, reason: 'Missing webhook signature or payload.' };
    }

    if (!verifyWebhookSignature(params.rawBody, params.signatureHeader, cfg.webhookSecret)) {
      appendLog('warn', 'webhook_bad_signature', 'Rejected webhook with invalid HMAC signature.');
      return { ok: false, statusCode: 401, reason: 'Invalid webhook signature.' };
    }

    const eventId = String(params.body?.eventId || params.body?.event_id || '').trim();
    const reference = String(params.body?.reference || params.body?.orderReference || '').trim();
    if (!eventId || eventId.length > 128 || !reference) {
      return { ok: false, statusCode: 400, reason: 'Missing required eventId or reference.' };
    }

    if (processedEventIds.has(eventId)) {
      appendLog('warn', 'webhook_duplicate_ignored', `Ignored duplicate webhook event ${eventId}.`, reference);
      return { ok: false, statusCode: 409, reason: 'Duplicate webhook event ignored.' };
    }
    processedEventIds.add(eventId);
    if (processedEventIds.size > 5000) {
      const oldest = processedEventIds.values().next().value;
      if (oldest) processedEventIds.delete(oldest);
    }

    const record = recordsByRef.get(reference);
    if (!record) {
      appendLog('warn', 'webhook_unknown_reference', `Received webhook for unknown reference ${reference}.`, reference);
      return { ok: false, statusCode: 404, reason: 'Order reference not found.' };
    }

    record.eventId = eventId;
    record.updatedAtMs = Date.now();

    // Always re-verify status directly with Pata rather than blindly trusting webhook payload
    const verifyRes = await verifyPaymentWithProvider({
      reference,
      requesterUid: record.userId,
      isAdminOwner: true,
    });
    if (!verifyRes.ok) {
      return { ok: false, statusCode: verifyRes.statusCode, reason: verifyRes.reason };
    }
    return { ok: true, statusCode: 200, record: verifyRes.record };
  }

  return {
    getStatusPayload,
    listProducts,
    listRecordsForUser,
    getLogs,
    prepareWidgetCheckout,
    createCheckout,
    verifyPaymentWithProvider,
    processWebhook,
    _recordsByRef: recordsByRef,
  };
}
