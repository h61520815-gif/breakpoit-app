export type Language = 'en' | 'ar' | 'de';
export type ThemeMode = 'light' | 'dark';
export type CurrencyCode = 'EGP' | 'USD' | 'SAR' | 'AED' | 'EUR' | 'GBP';

export const CURRENCY_CONFIG: Record<
  CurrencyCode,
  { symbol: string; code: string; decimals: number }
> = {
  EGP: { symbol: 'EGP ', code: 'EGP', decimals: 0 },
  USD: { symbol: '$', code: 'USD', decimals: 2 },
  SAR: { symbol: 'SAR ', code: 'SAR', decimals: 2 },
  AED: { symbol: 'AED ', code: 'AED', decimals: 2 },
  EUR: { symbol: '€', code: 'EUR', decimals: 2 },
  GBP: { symbol: '£', code: 'GBP', decimals: 2 },
};

export function formatNumber(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  const isWhole = Math.abs(value - Math.round(value)) < 0.005;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: isWhole ? 0 : Math.min(2, maxDecimals),
    maximumFractionDigits: maxDecimals,
  }).format(isWhole ? Math.round(value) : value);
}

export function formatCurrency(
  value: number,
  currency: CurrencyCode = 'EGP',
  options?: {
    forceDecimals?: boolean;
    noDecimals?: boolean;
    accountingNegative?: boolean;
  },
): string {
  if (!Number.isFinite(value)) return '—';
  const cfg = CURRENCY_CONFIG[currency];
  const forceDecimals = options?.forceDecimals ?? false;
  const noDecimals = options?.noDecimals ?? false;
  const accountingNegative = options?.accountingNegative ?? false;
  const abs = Math.abs(value);
  const hasFraction = Math.abs(abs - Math.round(abs)) >= 0.005;
  const decimals = noDecimals
    ? 0
    : forceDecimals || (hasFraction && cfg.decimals > 0)
      ? cfg.decimals
      : 0;

  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(decimals === 0 ? Math.round(abs) : abs);

  if (value < -0.004) {
    return accountingNegative
      ? `(${cfg.symbol}${formatted})`
      : `-${cfg.symbol}${formatted}`;
  }
  return `${cfg.symbol}${formatted}`;
}

export function formatAxisShort(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    const m = abs / 1_000_000;
    return `${sign}${Number.isInteger(m) ? m.toFixed(0) : m.toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    const k = abs / 1_000;
    return `${sign}${Number.isInteger(k) ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return `${sign}${Math.round(abs)}`;
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([`\uFEFF${csvContent}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
