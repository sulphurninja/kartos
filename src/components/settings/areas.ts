/** Agent autonomy areas, in merchant words. Shared by the Rules form and its action. */
export const AUTONOMY_AREAS = [
  { id: 'recovery', label: 'Cart recovery', hint: 'Follow-ups on abandoned carts' },
  { id: 'cod', label: 'COD & RTO', hint: 'Confirmations, risky pincodes' },
  { id: 'winback', label: 'Win-back', hint: 'Messages to quiet customers' },
  { id: 'ads', label: 'Ads', hint: 'Budgets and audiences' },
  { id: 'creatives', label: 'Creatives', hint: 'New ad copy and visuals' },
  { id: 'offers', label: 'Offers', hint: 'Discount codes' },
] as const;

export const AUTONOMY_LEVELS = ['Suggest only', 'Ask first', 'Act on its own'] as const;
