-- Only additional access paths for active checks, no second copy of an existing index.
CREATE UNIQUE INDEX ux_staff_active_role ON staff_role(staff,role) WHERE ends IS NULL;
CREATE UNIQUE INDEX ux_active_service_code ON service(code) WHERE active;
CREATE UNIQUE INDEX ux_active_fee ON fee_offer(request,purpose) WHERE state='published';
CREATE INDEX ix_public_lookup ON lookup(family,updated_at,id) WHERE active;
CREATE INDEX ix_case_request ON request(district,state,created_at);
CREATE INDEX ix_work_state ON work_order(job,state);
ALTER TABLE tracking ADD CHECK (vehicle IS NULL OR job IS NOT NULL);
ALTER TABLE service ADD CHECK (high IS NULL OR low IS NULL OR high >= low);
ALTER TABLE invoice ADD CHECK (revision>0);
ALTER TABLE quotation ADD CHECK (revision>0);
ALTER TABLE signature ADD CHECK (capacity NOT IN ('field','customer') OR signer IS NOT NULL);
ALTER TABLE settlement ADD CHECK (state NOT IN ('paid','reversed') OR (paid_at IS NOT NULL AND proof IS NOT NULL));
ALTER TABLE payment ADD CHECK (state <> 'verified' OR (verified IS NOT NULL AND verifier IS NOT NULL));
