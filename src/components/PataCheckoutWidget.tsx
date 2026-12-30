import { useEffect, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';

const OFFICIAL_WIDGET_HOST = 'pay.pata.co.bw';
const PLACEHOLDER_IDS = new Set([
  'your-merchant-id',
  'my_merchant_id',
  'placeholder',
  'changeme',
]);

interface PataCheckoutWidgetProps {
  merchantId: string;
  scriptUrl: string;
}

function isSafeWidgetUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname === OFFICIAL_WIDGET_HOST;
  } catch {
    return false;
  }
}

function isValidMerchantId(raw: string): boolean {
  const cleaned = raw.trim();
  if (!cleaned || PLACEHOLDER_IDS.has(cleaned.toLowerCase())) return false;
  return /^[a-zA-Z0-9._-]+$/.test(cleaned);
}

/**
 * Renders the exact documented Pata Payments checkout widget markup:
 *   <script src="https://pay.pata.co.bw/widget.js"></script>
 *   <div id="pata-checkout" data-merchant="merchant-id"></div>
 *
 * Intentionally passes NO undocumented data-* attributes or JS options.
 */
export function PataCheckoutWidget({ merchantId, scriptUrl }: PataCheckoutWidgetProps) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const safeUrl = isSafeWidgetUrl(scriptUrl);
  const safeMerchant = isValidMerchantId(merchantId);

  useEffect(() => {
    if (!safeUrl || !safeMerchant) {
      setStatus('error');
      setErrorMsg(
        !safeMerchant
          ? 'A real Pata merchant ID is required. Placeholder values are blocked.'
          : 'Invalid Pata widget script URL.'
      );
      return;
    }

    setStatus('loading');
    setErrorMsg(null);

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-pata-widget="true"]'
    );
    if (existingScript) {
      existingScript.remove();
    }

    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.dataset.pataWidget = 'true';

    const handleLoad = () => {
      setStatus('ready');
    };
    const handleError = () => {
      setStatus('error');
      setErrorMsg(
        'Could not load the official Pata checkout widget (https://pay.pata.co.bw/widget.js). Confirm network access and merchant approval.'
      );
    };

    script.addEventListener('load', handleLoad);
    script.addEventListener('error', handleError);
    document.body.appendChild(script);

    return () => {
      script.removeEventListener('load', handleLoad);
      script.removeEventListener('error', handleError);
      script.remove();
    };
  }, [merchantId, safeMerchant, safeUrl, scriptUrl]);

  if (!safeUrl || !safeMerchant) {
    return (
      <div className="flex items-start gap-2.5 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#7F1D1D]">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <p>{errorMsg || 'Pata checkout widget is not properly configured.'}</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[#E5E0D5] bg-[#FAF7EF]/60 p-4">
      {status === 'loading' && (
        <div className="flex items-center justify-center gap-2 py-4 text-xs font-medium text-[#5C6470]">
          <Loader2 className="h-4 w-4 animate-spin text-[#B97C0A]" />
          <span>Loading official Pata checkout widget…</span>
        </div>
      )}

      {status === 'error' && errorMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#7F1D1D]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{errorMsg}</p>
        </div>
      )}

      {/* Exact documented Pata Payments widget container (no undocumented attributes) */}
      <div
        id="pata-checkout"
        data-merchant={merchantId}
        className={status === 'ready' ? 'min-h-[80px]' : 'min-h-[16px]'}
      />
    </div>
  );
}
