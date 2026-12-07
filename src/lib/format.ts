/** Rupees with Indian digit grouping and compact lakh/crore for big numbers. */
export function formatInr(n: number): string {
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

/** "+91 98••• ••210": enough to recognise, not enough to copy. */
export function maskPhone(phone?: string): string {
  if (!phone) return '';
  const d = phone.replace(/\D/g, '');
  if (d.length < 8) return phone;
  return `+${d.slice(0, d.length - 10)} ${d.slice(-10, -8)}••• ••${d.slice(-3)}`;
}

export function daysAgo(days?: number): string {
  if (days == null) return '';
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 60) return `${days} days ago`;
  return `${Math.round(days / 30)} months ago`;
}

export function formatCount(n: number): string {
  return n.toLocaleString('en-IN');
}
