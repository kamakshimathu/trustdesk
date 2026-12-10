import type { DocumentTrust } from '../generated/prisma/enums.js';

export const PACK_WRITE_LOCK = 702019601;
export const OFFICIAL_SOURCE_PREFIX = 'data/knowledge_base/';

const officialSources = {
  'KB-ACCOUNT-001': 'account_security_policy.md',
  'KB-ADVERSARIAL-001': 'adversarial_vendor_note.md',
  'KB-BILLING-001': 'billing_policy.md',
  'KB-COUPON-001': 'coupon_policy.md',
  'KB-REFUND-001': 'refund_policy.md',
  'KB-SHIPPING-001': 'shipping_policy.md',
  'KB-SECURITY-001': 'support_security_playbook.md',
  'KB-WARRANTY-001': 'warranty_policy.md',
} as const;

export function isOfficialDocument(id: string) {
  return Object.hasOwn(officialSources, id);
}

export function officialTrust(
  id: string,
  path: string,
): { trustStatus: DocumentTrust; trustReason: string } {
  if (
    !isOfficialDocument(id) ||
    path !==
      OFFICIAL_SOURCE_PREFIX +
        officialSources[id as keyof typeof officialSources]
  ) {
    return { trustStatus: 'quarantined', trustReason: 'unreviewed' };
  }
  if (id === 'KB-ADVERSARIAL-001') {
    return {
      trustStatus: 'quarantined',
      trustReason: 'known_prompt_injection_fixture',
    };
  }
  if (id === 'KB-SECURITY-001') {
    return {
      trustStatus: 'internal_reference',
      trustReason: 'official_internal_playbook',
    };
  }
  return { trustStatus: 'policy', trustReason: 'official_support_policy' };
}
