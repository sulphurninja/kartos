import * as G from '@/components/brand/glyphs';
import type { IconType } from '@/components/brand/glyphs';

/**
 * The whole product, mapped once. The sidebar groups pages by what the
 * merchant is trying to do (verbs, not features), the topbar shows the
 * breadcrumb, and the command bar searches all of it. "G then key" jumps.
 */
export type GroupId = 'home' | 'acquire' | 'convert' | 'engage' | 'retain' | 'workspace';

export interface View {
  href: string;
  label: string;
  icon: IconType;
  /** What the page does, in the merchant's words (command bar, page headers). */
  line: string;
  /** "G then this key" shortcut. */
  key?: string;
  exact?: boolean;
}

export interface Group {
  id: GroupId;
  label: string;
  views: View[];
}

export const GROUPS: Group[] = [
  {
    id: 'home', label: 'Overview',
    views: [
      { href: '/app', label: 'Home', icon: G.Home, line: 'Your store at a glance', key: 'h', exact: true },
      { href: '/app/agent', label: 'Agent', icon: G.Agent, line: 'Ask anything, approve what it proposes', key: 'j' },
      { href: '/app/analytics', label: 'Analytics', icon: G.Analytics, line: 'Revenue, cohorts and channels', key: 'a' },
    ],
  },
  {
    id: 'acquire', label: 'Acquire',
    views: [
      { href: '/app/ads', label: 'Ads', icon: G.Ads, line: 'Spend, ROAS and fatigue against real orders', key: 'd' },
      { href: '/app/studio', label: 'Studio', icon: G.Studio, line: 'Ad copy, images and videos for your products', key: 's' },
      { href: '/app/competitors', label: 'Competitors', icon: G.Radar, line: 'Their prices, launches and sales, tracked daily', key: 'x' },
      { href: '/app/remix', label: 'Remix Lab', icon: G.Remix, line: 'Turn competitors’ winning ads into yours', key: 'k' },
      { href: '/app/visitors', label: 'Visitors', icon: G.Visitors, line: 'Who is browsing, and who you can reach', key: 'v' },
    ],
  },
  {
    id: 'convert', label: 'Convert',
    views: [
      { href: '/app/checkouts', label: 'Cart recovery', icon: G.Cart, line: 'Abandoned carts from Shopify and GoKwik, won back', key: 'r' },
      { href: '/app/cod', label: 'COD & RTO', icon: G.Cod, line: 'Confirm cash orders, score risk, cut returns to origin', key: 'o' },
      { href: '/app/offers', label: 'Offers', icon: G.Offer, line: 'Discount codes, created in Shopify and tracked', key: 'f' },
    ],
  },
  {
    id: 'engage', label: 'Engage',
    views: [
      { href: '/app/journeys', label: 'Journeys', icon: G.Journey, line: 'Automated WhatsApp flows triggered by what shoppers do', key: 'u' },
      { href: '/app/campaigns', label: 'Campaigns', icon: G.Campaign, line: 'One-off broadcasts to a segment', key: 'c' },
      { href: '/app/messages', label: 'Message log', icon: G.Message, line: 'Every message sent, and what happened to it', key: 'm' },
    ],
  },
  {
    id: 'retain', label: 'Retain',
    views: [
      { href: '/app/customers', label: 'Customers', icon: G.Customers, line: 'Everyone who bought, sorted into groups', key: 'p' },
      { href: '/app/segments', label: 'Segments', icon: G.Segments, line: 'Saved audiences for journeys, campaigns and ads', key: 'g' },
      { href: '/app/loyalty', label: 'Loyalty', icon: G.Loyalty, line: 'Points on every order, redeemed as discount codes', key: 'l' },
      { href: '/app/returns', label: 'Returns', icon: G.Returns, line: 'Refunds and RTO by product, customer and pincode', key: 'e' },
    ],
  },
  {
    id: 'workspace', label: 'Workspace',
    views: [
      { href: '/app/integrations', label: 'Integrations', icon: G.Integrations, line: 'Shopify, GoKwik, Zaptick, Meta and more', key: 'i' },
      { href: '/app/settings', label: 'Settings', icon: G.Settings, line: 'Store, team, rules and appearance', key: ',' },
    ],
  },
];

export const ALL_VIEWS = GROUPS.flatMap((g) => g.views.map((v) => ({ ...v, group: g })));

const matches = (v: View, pathname: string) =>
  v.exact ? pathname === v.href : pathname === v.href || pathname.startsWith(`${v.href}/`);

/** The group and view a path belongs to (longest matching view wins). */
export function locate(pathname: string): { group?: Group; view?: View } {
  const hit = [...ALL_VIEWS].sort((a, b) => b.href.length - a.href.length).find((v) => matches(v, pathname));
  return hit ? { group: hit.group, view: hit } : {};
}

export const VIEW_BY_HREF = Object.fromEntries(ALL_VIEWS.map((v) => [v.href, v])) as Record<string, (typeof ALL_VIEWS)[number]>;

/** Which part of the product a move or insight belongs to. */
export type StageId = GroupId;
