// Integer minor units for client validation; PostgreSQL numeric remains authoritative.
export function depositPaise(value: string | number): number | null {
 const text = String(value);
 if (!/^\d{1,10}(\.\d{1,2})?$/.test(text)) return null;
 const [whole, decimal = ''] = text.split('.');
 const amount = Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
 return Number.isSafeInteger(amount) ? amount : null;
}
export function validateDepositPayment(value: string, balance: string | number | null) {
 const amount = depositPaise(value), maximum = balance == null ? null : depositPaise(balance);
 return amount == null || amount <= 0 ? 'Enter a positive amount with at most two decimal places.'
  : maximum == null || amount > maximum ? 'Amount exceeds the available balance.' : '';
}
