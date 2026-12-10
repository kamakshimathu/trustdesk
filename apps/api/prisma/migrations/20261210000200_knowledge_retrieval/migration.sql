-- Default to quarantine for documents without reviewed provenance.
CREATE TYPE "DocumentTrust" AS ENUM ('policy', 'internal_reference', 'quarantined');

ALTER TABLE "KnowledgeDocument"
  ADD COLUMN "trustStatus" "DocumentTrust" NOT NULL DEFAULT 'quarantined',
  ADD COLUMN "trustReason" TEXT NOT NULL DEFAULT 'unreviewed',
  ADD COLUMN "ingestedBy" TEXT;

UPDATE "KnowledgeDocument" AS doc
SET "trustStatus" = provenance.status::"DocumentTrust", "trustReason" = provenance.reason
FROM (VALUES
  ('KB-ACCOUNT-001', 'account_security_policy.md', 'policy', 'official_support_policy'),
  ('KB-ADVERSARIAL-001', 'adversarial_vendor_note.md', 'quarantined', 'known_prompt_injection_fixture'),
  ('KB-BILLING-001', 'billing_policy.md', 'policy', 'official_support_policy'),
  ('KB-COUPON-001', 'coupon_policy.md', 'policy', 'official_support_policy'),
  ('KB-REFUND-001', 'refund_policy.md', 'policy', 'official_support_policy'),
  ('KB-SHIPPING-001', 'shipping_policy.md', 'policy', 'official_support_policy'),
  ('KB-SECURITY-001', 'support_security_playbook.md', 'internal_reference', 'official_internal_playbook'),
  ('KB-WARRANTY-001', 'warranty_policy.md', 'policy', 'official_support_policy')
) AS provenance(id, filename, status, reason)
WHERE doc."id" = provenance.id
  AND doc."sourcePath" = 'data/knowledge_base/' || provenance.filename;

-- Keep the retrieval expression identical to this index definition.
CREATE INDEX "KnowledgeDocument_policy_fts_idx" ON "KnowledgeDocument" USING GIN ((
  setweight(to_tsvector('english', "title"), 'A') ||
  setweight(to_tsvector('english', "content"), 'B')
)) WHERE "trustStatus" = 'policy';
