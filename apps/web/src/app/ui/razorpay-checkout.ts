/** Razorpay Checkout in the page, for a subscription made by the API: the owner authorises auto-pay without leaving OCTO. */
const SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let loading: Promise<void> | null = null;

function load(): Promise<void> {
  if ((window as any).Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      s.remove();
      reject(new Error('Razorpay Checkout did not load'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export type CheckoutResult = 'paid' | 'closed';

/** Opens Checkout; resolves 'paid' once Razorpay reports the authorisation, 'closed' if the owner closes it. Rejects if it cannot load. */
export async function openCheckout(o: { key: string; subscriptionId: string; description: string }): Promise<CheckoutResult> {
  await load();
  return new Promise<CheckoutResult>((resolve) => {
    const rzp = new (window as any).Razorpay({
      key: o.key,
      subscription_id: o.subscriptionId,
      name: 'OCTO',
      description: o.description,
      theme: { color: '#0f766e' },
      handler: () => resolve('paid'),
      modal: { ondismiss: () => resolve('closed') },
    });
    rzp.open();
  });
}
