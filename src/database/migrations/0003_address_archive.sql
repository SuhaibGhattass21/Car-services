-- A saved address is archived, never deleted: the application role has no DELETE right.
ALTER TABLE address ADD COLUMN archived_at timestamptz;
CREATE INDEX ix_address_live ON address(customer) WHERE archived_at IS NULL;
