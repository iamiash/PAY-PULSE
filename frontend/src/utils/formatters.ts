export const formatCurrency = (amount: number | string, currency = 'USD'): string => {
  const numericAmount = typeof amount === 'string' ? parseFloat(amount) : amount;
  if (isNaN(numericAmount)) return '$0.00';
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(numericAmount);
  } catch {
    return `${currency} ${numericAmount.toFixed(2)}`;
  }
};

export const formatDate = (dateString?: string): string => {
  if (!dateString) return 'N/A';
  try {
    const cleanDate = dateString.split('T')[0];
    const [year, month, day] = cleanDate.split('-').map(Number);
    if (!year || !month || !day) return dateString;
    const date = new Date(year, month - 1, day);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch (e) {
    return dateString;
  }
};

export const getDaysRemaining = (nextBillingDate?: string): number => {
  if (!nextBillingDate) return -1;
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const cleanDate = nextBillingDate.split('T')[0];
    const [year, month, day] = cleanDate.split('-').map(Number);
    const target = new Date(year, month - 1, day);
    target.setHours(0, 0, 0, 0);
    const diffTime = target.getTime() - today.getTime();
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  } catch (e) {
    return -1;
  }
};

// Accepts legacy dropdown labels so the contract stays stable across versions.
export const toBackendCycle = (label: string): string => {
  const v = String(label || '').trim().toLowerCase();
  const map: Record<string, string> = {
    'half-yearly': 'Semi-Annual', 'half yearly': 'Semi-Annual',
    'semi-annually': 'Semi-Annual', 'biannual': 'Semi-Annual',
    custom: 'One-Time', weekly: 'Weekly', monthly: 'Monthly',
    quarterly: 'Quarterly', yearly: 'Yearly', annually: 'Yearly',
  };
  return map[v] || label;
};