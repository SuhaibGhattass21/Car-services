CREATE TABLE "principal" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "kind" text NOT NULL CHECK ("kind" IN ('customer', 'staff', 'contractor')),
  "phone" varchar(16) UNIQUE,
  "login" text UNIQUE,
  "email" text,
  "password_hash" text,
  "mfa_secret_cipher" text,
  "verified_at" timestamptz,
  "state" text NOT NULL CHECK ("state" IN ('pending', 'active', 'suspended', 'closed'))
);

CREATE TABLE "session_record" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor" uuid NOT NULL,
  "device" text NOT NULL,
  "token_hash" text NOT NULL UNIQUE,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "mfa_at" timestamptz
);

CREATE TABLE "challenge" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor" uuid,
  "phone" varchar(16) NOT NULL,
  "purpose" text NOT NULL CHECK ("purpose" IN ('contact', 'login', 'register', 'dispatch', 'quote', 'step_up')),
  "target" uuid,
  "revision" integer CHECK ("revision" >= 0),
  "digest" text,
  "code_hash" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "attempts" integer NOT NULL CHECK ("attempts" >= 0),
  "consumed_at" timestamptz
);

CREATE TABLE "department" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "code" text NOT NULL UNIQUE,
  "name_ar" text NOT NULL,
  "name_en" text NOT NULL,
  "active" boolean NOT NULL
);

CREATE TABLE "role" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "code" text NOT NULL UNIQUE,
  "department" uuid,
  "label" text NOT NULL,
  "active" boolean NOT NULL
);

CREATE TABLE "grant_rule" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "role" uuid NOT NULL,
  "operation" text NOT NULL,
  "scope" text NOT NULL CHECK ("scope" IN ('own', 'assigned', 'department', 'related', 'organization')),
  "active" boolean NOT NULL,
  UNIQUE ("role", "operation", "scope")
);

CREATE TABLE "staff_role" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "staff" uuid NOT NULL,
  "role" uuid NOT NULL,
  "starts" timestamptz NOT NULL,
  "ends" timestamptz,
  CHECK ("ends" >= "starts")
);

CREATE TABLE "staff" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor" uuid NOT NULL UNIQUE,
  "employee_no" text NOT NULL UNIQUE,
  "full_name" text NOT NULL,
  "phone" varchar(16) NOT NULL,
  "contact" text,
  "department" uuid NOT NULL,
  "manager" uuid,
  "job_title" text NOT NULL,
  "employment" text NOT NULL CHECK ("employment" IN ('employee', 'contractor')),
  "start_date" date NOT NULL,
  "end_date" date,
  "active" boolean NOT NULL
);

CREATE TABLE "shift" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "staff" uuid NOT NULL,
  "starts" timestamptz NOT NULL,
  "ends" timestamptz NOT NULL,
  "state" text NOT NULL CHECK ("state" IN ('planned', 'active', 'completed', 'cancelled')),
  CHECK ("ends" >= "starts")
);

CREATE TABLE "attendance" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "shift" uuid NOT NULL,
  "check_in" timestamptz NOT NULL,
  "check_out" timestamptz,
  "reviewer" uuid,
  "state" text NOT NULL CHECK ("state" IN ('open', 'submitted', 'approved', 'returned'))
);

CREATE TABLE "leave_request" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "staff" uuid NOT NULL,
  "starts" timestamptz NOT NULL,
  "ends" timestamptz NOT NULL,
  "category" text NOT NULL,
  "reason" text,
  "reviewer" uuid,
  "state" text NOT NULL CHECK ("state" IN ('pending', 'approved', 'rejected', 'cancelled')),
  CHECK ("ends" >= "starts")
);

CREATE TABLE "training" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "staff" uuid NOT NULL,
  "category" text NOT NULL CHECK ("category" IN ('onboarding', 'training', 'certificate', 'qualification')),
  "skill" text NOT NULL,
  "trainer" text,
  "completed" timestamptz,
  "expires" timestamptz,
  "proof" uuid,
  "verifier" uuid,
  "state" text NOT NULL CHECK ("state" IN ('assigned', 'completed', 'verified', 'expired'))
);

CREATE TABLE "evaluation" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "staff" uuid NOT NULL,
  "reviewer" uuid NOT NULL,
  "starts" date NOT NULL,
  "ends" date NOT NULL,
  "task_count" integer NOT NULL CHECK ("task_count" >= 0),
  "comments" text NOT NULL,
  CHECK ("ends" >= "starts")
);

CREATE TABLE "delegation" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "department" uuid NOT NULL,
  "manager" uuid NOT NULL,
  "delegate" uuid NOT NULL,
  "starts" timestamptz NOT NULL,
  "ends" timestamptz NOT NULL,
  "reason" text NOT NULL,
  CHECK (manager <> delegate),
  CHECK ("ends" >= "starts")
);

CREATE TABLE "customer" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor" uuid NOT NULL UNIQUE,
  "full_name" text NOT NULL,
  "source" text NOT NULL CHECK ("source" IN ('app', 'call_center', 'field')),
  "registered_at" timestamptz NOT NULL
);

CREATE TABLE "address" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "customer" uuid NOT NULL,
  "label" text NOT NULL,
  "detail" text NOT NULL,
  "contact" text,
  "phone" varchar(16),
  "lat" numeric(9,6) CHECK ("lat" BETWEEN -90 AND 90),
  "lon" numeric(9,6) CHECK ("lon" BETWEEN -180 AND 180),
  "preferred" boolean NOT NULL
);

CREATE TABLE "vehicle" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "make" uuid NOT NULL,
  "model" uuid NOT NULL,
  "model_year" integer NOT NULL CHECK ("model_year" >= 0),
  "plate" text NOT NULL,
  "normalized_plate" text NOT NULL UNIQUE,
  "color" uuid,
  "vin" text,
  "mileage" integer CHECK ("mileage" >= 0),
  "notes" text
);

CREATE TABLE "ownership" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "customer" uuid NOT NULL,
  "vehicle" uuid NOT NULL,
  "starts" timestamptz NOT NULL,
  "ends" timestamptz,
  "declaration" timestamptz NOT NULL,
  "verified_by" uuid,
  "consent" uuid,
  CHECK ("ends" >= "starts")
);

CREATE TABLE "history_share" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ownership" uuid NOT NULL,
  "original_job" uuid NOT NULL,
  "consent" uuid NOT NULL
);

CREATE TABLE "representative" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "owner" uuid NOT NULL,
  "request" uuid NOT NULL,
  "name" text NOT NULL,
  "phone" varchar(16) NOT NULL,
  "delegate" uuid,
  "can_request" boolean NOT NULL,
  "pickup" boolean NOT NULL,
  "collection" boolean NOT NULL,
  "authorized_at" timestamptz NOT NULL,
  "revoked_at" timestamptz
);

CREATE TABLE "interaction" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "customer" uuid,
  "request" uuid,
  "job" uuid,
  "agent" uuid NOT NULL,
  "channel" text NOT NULL CHECK ("channel" IN ('phone', 'app', 'whatsapp')),
  "direction" text NOT NULL CHECK ("direction" IN ('inbound', 'outbound')),
  "occurred" timestamptz NOT NULL,
  "summary" text NOT NULL,
  "outcome" text NOT NULL,
  "follow_up" timestamptz,
  "visibility" text NOT NULL CHECK ("visibility" IN ('team', 'related')),
  "completed" timestamptz
);

CREATE TABLE "lookup" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "family" text NOT NULL,
  "code" text NOT NULL,
  "parent" uuid,
  "label_en" text NOT NULL,
  "label_ar" text NOT NULL,
  "active" boolean NOT NULL,
  UNIQUE ("family", "code")
);

CREATE TABLE "policy" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "family" text NOT NULL,
  "scope" text NOT NULL,
  "revision" integer NOT NULL CHECK ("revision" >= 0),
  "values" jsonb NOT NULL,
  "effective_at" timestamptz,
  "approved_by" uuid,
  "state" text NOT NULL CHECK ("state" IN ('draft', 'approved', 'retired')),
  UNIQUE ("family", "scope", "revision")
);

CREATE TABLE "service" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "code" text NOT NULL,
  "revision" integer NOT NULL CHECK ("revision" >= 0),
  "category" uuid NOT NULL,
  "name_en" text NOT NULL,
  "name_ar" text NOT NULL,
  "description_en" text NOT NULL,
  "description_ar" text NOT NULL,
  "priority" text NOT NULL CHECK ("priority" IN ('emergency', 'scheduled', 'either')),
  "methods" jsonb NOT NULL,
  "price_mode" text NOT NULL CHECK ("price_mode" IN ('fixed', 'range', 'review')),
  "low" bigint CHECK ("low" >= 0),
  "high" bigint CHECK ("high" >= 0),
  "minutes" integer CHECK ("minutes" >= 0),
  "workflow" uuid NOT NULL,
  "intake" uuid NOT NULL,
  "diagnosis" uuid,
  "qc" uuid NOT NULL,
  "pricing" uuid NOT NULL,
  "active" boolean NOT NULL,
  UNIQUE ("code", "revision")
);

CREATE TABLE "eligibility" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "service" uuid NOT NULL,
  "make" uuid NOT NULL,
  "model" uuid,
  "from_year" integer CHECK ("from_year" >= 0),
  "to_year" integer CHECK ("to_year" >= 0)
);

CREATE TABLE "bundle_item" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "bundle" uuid NOT NULL,
  "service" uuid NOT NULL
);

CREATE TABLE "template" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "kind" text NOT NULL CHECK ("kind" IN ('intake', 'condition', 'diagnosis', 'qc', 'workflow')),
  "code" text NOT NULL,
  "revision" integer NOT NULL CHECK ("revision" >= 0),
  "rules" jsonb NOT NULL,
  "state" text NOT NULL CHECK ("state" IN ('draft', 'published', 'retired')),
  UNIQUE ("kind", "code", "revision")
);

CREATE TABLE "question" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "template" uuid NOT NULL,
  "code" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "label_en" text NOT NULL,
  "label_ar" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('text', 'number', 'choice', 'boolean', 'photo', 'date', 'location')),
  "required" boolean NOT NULL,
  "options" jsonb,
  "condition" jsonb,
  "critical" boolean NOT NULL,
  UNIQUE ("template", "code")
);

CREATE TABLE "submission" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "template" uuid NOT NULL,
  "request" uuid,
  "work" uuid,
  "handover" uuid,
  "author" uuid,
  "captured" timestamptz NOT NULL
);

CREATE TABLE "answer" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submission" uuid NOT NULL,
  "question" uuid NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('answered', 'unknown', 'na')),
  "value" jsonb,
  "note" text,
  UNIQUE ("submission", "question")
);

CREATE TABLE "request" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ref" text NOT NULL UNIQUE,
  "owner" uuid,
  "guest_phone" varchar(16) NOT NULL,
  "contact_name" text NOT NULL,
  "verified_at" timestamptz,
  "verification" text NOT NULL CHECK ("verification" IN ('otp', 'manual', 'pending')),
  "vehicle" uuid NOT NULL,
  "channel" text NOT NULL CHECK ("channel" IN ('app', 'call_center', 'internal')),
  "priority" text NOT NULL CHECK ("priority" IN ('emergency', 'scheduled')),
  "hazard" boolean NOT NULL,
  "issue" text NOT NULL,
  "district" uuid,
  "address" text,
  "lat" numeric(9,6) CHECK ("lat" BETWEEN -90 AND 90),
  "lon" numeric(9,6) CHECK ("lon" BETWEEN -180 AND 180),
  "preferred_at" timestamptz,
  "method" text NOT NULL CHECK ("method" IN ('roadside', 'onsite', 'pickup', 'dropoff', 'tow', 'undecided')),
  "creator" uuid,
  "parent_job" uuid,
  "state" text NOT NULL CHECK ("state" IN ('submitted', 'review', 'fees', 'held', 'confirmed', 'declined', 'cancelled')),
  CHECK ((lat IS NULL) = (lon IS NULL)),
  CHECK (address IS NOT NULL OR lat IS NOT NULL)
);

CREATE TABLE "request_item" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "request" uuid NOT NULL,
  "service" uuid NOT NULL,
  "detail" text,
  "form" uuid,
  UNIQUE ("request", "service")
);

CREATE TABLE "triage" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "request" uuid NOT NULL UNIQUE,
  "starts" text NOT NULL CHECK ("starts" IN ('yes', 'no', 'unknown', 'na')),
  "smoke" text NOT NULL CHECK ("smoke" IN ('yes', 'no', 'unknown', 'na')),
  "leak" text NOT NULL CHECK ("leak" IN ('yes', 'no', 'unknown', 'na')),
  "hot" text NOT NULL CHECK ("hot" IN ('yes', 'no', 'unknown', 'na')),
  "fuel_smell" text NOT NULL CHECK ("fuel_smell" IN ('yes', 'no', 'unknown', 'na')),
  "road_hazard" text NOT NULL CHECK ("road_hazard" IN ('yes', 'no', 'unknown', 'na')),
  "preference" text NOT NULL CHECK ("preference" IN ('onsite', 'tow', 'unknown', 'na')),
  "notes" text,
  "verification" text NOT NULL CHECK ("verification" IN ('unassessed', 'required', 'complete', 'unneeded')),
  "verifier" uuid,
  "verified_at" timestamptz
);

CREATE TABLE "fee_offer" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "request" uuid NOT NULL,
  "revision" integer NOT NULL CHECK ("revision" >= 0),
  "purpose" text NOT NULL CHECK ("purpose" IN ('initial', 'transport')),
  "distance_km" numeric(16,4) CHECK ("distance_km" >= 0),
  "fees" bigint NOT NULL CHECK ("fees" >= 0),
  "deposit" bigint NOT NULL CHECK ("deposit" >= 0),
  "reason" text,
  "policy" uuid NOT NULL,
  "proposed_by" uuid NOT NULL,
  "approved_by" uuid,
  "accepted_by" uuid,
  "accepted_at" timestamptz,
  "challenge" uuid,
  "state" text NOT NULL CHECK ("state" IN ('draft', 'approved', 'published', 'accepted', 'rejected', 'superseded')),
  UNIQUE ("request", "revision", "purpose")
);

CREATE TABLE "fee_component" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "offer" uuid NOT NULL,
  "service" uuid,
  "description" text NOT NULL,
  "amount" bigint NOT NULL CHECK ("amount" >= 0)
);

CREATE TABLE "job" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ref" text NOT NULL UNIQUE,
  "request" uuid NOT NULL UNIQUE,
  "vehicle" uuid NOT NULL,
  "owner" uuid,
  "coordinator" uuid NOT NULL,
  "initial_offer" uuid,
  "custody" uuid,
  "state" text NOT NULL CHECK ("state" IN ('confirmed', 'active', 'ready', 'released', 'closed', 'terminated')),
  "closed_at" timestamptz,
  UNIQUE ("request")
);

CREATE TABLE "work_order" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ref" text NOT NULL UNIQUE,
  "job" uuid NOT NULL,
  "item" uuid NOT NULL,
  "workshop" uuid,
  "correction_of" uuid,
  "failed_qc" uuid UNIQUE,
  "scope" text NOT NULL,
  "due" timestamptz,
  "notes" text,
  "state" text NOT NULL CHECK ("state" IN ('pending', 'authorized', 'in_progress', 'completed', 'cancelled'))
);

CREATE TABLE "job_hold" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "request" uuid NOT NULL,
  "job" uuid,
  "work" uuid,
  "department" uuid NOT NULL,
  "reason" text NOT NULL,
  "next_action" text NOT NULL,
  "opened" timestamptz NOT NULL,
  "cleared" timestamptz,
  "cleared_by" uuid
);

CREATE TABLE "appointment" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "request" uuid NOT NULL,
  "method" text NOT NULL CHECK ("method" IN ('pickup', 'dropoff', 'onsite')),
  "requested" timestamptz NOT NULL,
  "confirmed" timestamptz,
  "location" text NOT NULL,
  "assigned" uuid,
  "capacity" text NOT NULL CHECK ("capacity" IN ('pending', 'available', 'unavailable')),
  "reason" text,
  "state" text NOT NULL CHECK ("state" IN ('requested', 'confirmed', 'rescheduled', 'cancelled', 'completed'))
);

CREATE TABLE "task" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "department" uuid NOT NULL,
  "role" uuid NOT NULL,
  "request" uuid,
  "job" uuid,
  "work" uuid,
  "kind" text NOT NULL,
  "target_type" text NOT NULL,
  "target" uuid NOT NULL,
  "owner" uuid,
  "claimed" timestamptz,
  "due" timestamptz,
  "finished" timestamptz,
  "state" text NOT NULL CHECK ("state" IN ('queued', 'claimed', 'submitted', 'approved', 'returned', 'cancelled'))
);

CREATE TABLE "task_link" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "predecessor" uuid NOT NULL,
  "successor" uuid NOT NULL,
  "mode" text NOT NULL CHECK ("mode" IN ('required', 'parallel')),
  "authorized_by" uuid,
  CHECK (predecessor <> successor),
  UNIQUE ("predecessor", "successor")
);

CREATE TABLE "approval" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "target_type" text NOT NULL,
  "target" uuid NOT NULL,
  "revision" integer NOT NULL CHECK ("revision" >= 0),
  "action" text NOT NULL,
  "department" uuid NOT NULL,
  "voter" uuid NOT NULL,
  "capacity" text NOT NULL CHECK ("capacity" IN ('manager', 'acting', 'super', 'technical', 'finance', 'operations', 'qc')),
  "decision" text NOT NULL CHECK ("decision" IN ('approve', 'reject')),
  "reason" text,
  "voted_at" timestamptz NOT NULL,
  UNIQUE ("target_type", "target", "revision", "action", "voter")
);

CREATE TABLE "exception_record" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "target_type" text NOT NULL,
  "target" uuid NOT NULL,
  "revision" integer NOT NULL CHECK ("revision" >= 0),
  "action" text NOT NULL,
  "requester" uuid NOT NULL,
  "reason" text NOT NULL,
  "evidence" uuid,
  "state" text NOT NULL CHECK ("state" IN ('pending', 'approved', 'rejected', 'applied'))
);

CREATE TABLE "transition" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "target_type" text NOT NULL,
  "target" uuid NOT NULL,
  "previous" text,
  "current" text NOT NULL,
  "reason" text,
  "actor" uuid,
  "occurred" timestamptz NOT NULL,
  "correlation" uuid NOT NULL
);

CREATE TABLE "district" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "code" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "boundary" jsonb NOT NULL,
  "active" boolean NOT NULL
);

CREATE TABLE "team" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "district" uuid NOT NULL,
  "name" text NOT NULL,
  "skills" jsonb NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('available', 'busy', 'returning', 'unavailable'))
);

CREATE TABLE "team_member" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "team" uuid NOT NULL,
  "staff" uuid NOT NULL,
  "starts" timestamptz NOT NULL,
  "ends" timestamptz,
  CHECK ("ends" >= "starts")
);

CREATE TABLE "fleet_unit" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "plate" text NOT NULL UNIQUE,
  "kind" text NOT NULL,
  "capacity" text NOT NULL,
  "team" uuid,
  "driver" uuid,
  "odometer" integer NOT NULL CHECK ("odometer" >= 0),
  "status" text NOT NULL CHECK ("status" IN ('available', 'busy', 'returning', 'maintenance'))
);

CREATE TABLE "fleet_event" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "unit" uuid NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('fuel', 'maintenance', 'breakdown', 'registration', 'insurance')),
  "occurred" timestamptz NOT NULL,
  "meter" integer CHECK ("meter" >= 0),
  "liters" numeric(16,4) CHECK ("liters" >= 0),
  "next_due" timestamptz,
  "expense" uuid,
  "notes" text
);

CREATE TABLE "dispatch" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "job" uuid NOT NULL,
  "team" uuid NOT NULL,
  "district" uuid NOT NULL,
  "engineer" uuid,
  "technician" uuid,
  "driver" uuid,
  "unit" uuid,
  "tow_provider" uuid,
  "origin" text NOT NULL,
  "destination" text,
  "route" text,
  "eta" timestamptz,
  "readiness" jsonb NOT NULL,
  "assigned" timestamptz NOT NULL,
  "accepted" timestamptz,
  "arrived" timestamptz,
  "finished" timestamptz,
  "reason" text,
  "state" text NOT NULL CHECK ("state" IN ('assigned', 'accepted', 'arrived', 'completed', 'failed', 'cancelled'))
);

CREATE TABLE "delay" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "job" uuid NOT NULL,
  "dispatch" uuid,
  "source" text NOT NULL CHECK ("source" IN ('customer', 'company', 'provider', 'other')),
  "starts" timestamptz NOT NULL,
  "ends" timestamptz,
  "reason" text NOT NULL,
  CHECK ("ends" >= "starts")
);

CREATE TABLE "field_report" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dispatch" uuid NOT NULL,
  "work" uuid NOT NULL,
  "author" uuid NOT NULL,
  "symptoms" text NOT NULL,
  "findings" text NOT NULL,
  "recommendation" text NOT NULL CHECK ("recommendation" IN ('repair', 'tow', 'escalate')),
  "risks" text,
  "estimate" bigint CHECK ("estimate" >= 0),
  "tests" text,
  "completed" timestamptz
);

CREATE TABLE "tracking" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "job" uuid,
  "vehicle" uuid,
  "unit" uuid,
  "device" text NOT NULL,
  "authority" uuid NOT NULL,
  "starts" timestamptz NOT NULL,
  "ends" timestamptz,
  "state" text NOT NULL CHECK ("state" IN ('active', 'interrupted', 'ended')),
  CHECK ((vehicle IS NULL) <> (unit IS NULL)),
  CHECK ("ends" >= "starts")
);

CREATE TABLE "position" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "tracking" uuid NOT NULL,
  "event_key" text NOT NULL,
  "captured" timestamptz NOT NULL,
  "received" timestamptz NOT NULL,
  "lat" numeric(9,6) NOT NULL CHECK ("lat" BETWEEN -90 AND 90),
  "lon" numeric(9,6) NOT NULL CHECK ("lon" BETWEEN -180 AND 180),
  "accuracy_m" numeric(16,4) CHECK ("accuracy_m" >= 0),
  "source" text NOT NULL,
  UNIQUE ("tracking", "event_key")
);

CREATE TABLE "custody" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "vehicle" uuid NOT NULL,
  "opened" timestamptz NOT NULL,
  "returned" timestamptz,
  "state" text NOT NULL CHECK ("state" IN ('pending', 'held', 'returned'))
);

CREATE TABLE "handover" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "custody" uuid NOT NULL,
  "job" uuid NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('pickup', 'workshop', 'partner', 'internal', 'return')),
  "from_party" text NOT NULL,
  "to_party" text NOT NULL,
  "location" text NOT NULL,
  "captured" timestamptz NOT NULL,
  "lat" numeric(9,6) CHECK ("lat" BETWEEN -90 AND 90),
  "lon" numeric(9,6) CHECK ("lon" BETWEEN -180 AND 180),
  "pin_at" timestamptz,
  "mileage" integer CHECK ("mileage" >= 0),
  "fuel_pct" integer CHECK ("fuel_pct" >= 0),
  "exterior" text,
  "interior" text,
  "damage" text,
  "belongings" text,
  "keys" text,
  "note" text,
  "verifier" uuid,
  "verified_at" timestamptz,
  "digest" text,
  "exception" uuid,
  "state" text NOT NULL CHECK ("state" IN ('draft', 'pending', 'verified', 'returned')),
  CHECK (fuel_pct BETWEEN 0 AND 100),
  CHECK ((lat IS NULL) = (lon IS NULL))
);

CREATE TABLE "signature" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "handover" uuid NOT NULL,
  "signer" uuid,
  "party" text NOT NULL,
  "capacity" text NOT NULL CHECK ("capacity" IN ('customer', 'field', 'custodian', 'representative')),
  "proof" uuid NOT NULL,
  "digest" text NOT NULL,
  "signed_at" timestamptz NOT NULL,
  UNIQUE ("handover", "signer", "digest")
);

CREATE TABLE "leg" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "job" uuid NOT NULL,
  "custody" uuid NOT NULL,
  "dispatch" uuid,
  "kind" text NOT NULL CHECK ("kind" IN ('pickup', 'transfer', 'delivery')),
  "mode" text NOT NULL CHECK ("mode" IN ('drive', 'tow', 'transporter')),
  "origin" text NOT NULL,
  "destination" text NOT NULL,
  "offer" uuid,
  "departure" uuid,
  "arrival" uuid,
  "planned" timestamptz NOT NULL,
  "started" timestamptz,
  "finished" timestamptz,
  "state" text NOT NULL CHECK ("state" IN ('planned', 'authorized', 'moving', 'arrived', 'completed', 'cancelled'))
);

CREATE TABLE "provider" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "name" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('workshop', 'supplier', 'tow')),
  "internal" boolean NOT NULL,
  "phone" varchar(16) NOT NULL,
  "address" text NOT NULL,
  "lat" numeric(9,6) CHECK ("lat" BETWEEN -90 AND 90),
  "lon" numeric(9,6) CHECK ("lon" BETWEEN -180 AND 180),
  "contacts" jsonb NOT NULL,
  "capabilities" jsonb NOT NULL,
  "pricing" text,
  "terms" text,
  "contract" uuid,
  "availability" text,
  "rating" numeric(16,4) CHECK ("rating" >= 0),
  "active" boolean NOT NULL
);

CREATE TABLE "compatibility" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "provider" uuid NOT NULL,
  "make" uuid NOT NULL,
  "model" uuid,
  "category" uuid,
  "specification" text
);

CREATE TABLE "resource" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "workshop" uuid NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('bay', 'technician', 'equipment')),
  "staff" uuid,
  "label" text NOT NULL,
  "specialty" text NOT NULL,
  "available" boolean NOT NULL
);

CREATE TABLE "reservation" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "work" uuid NOT NULL,
  "resource" uuid NOT NULL,
  "starts" timestamptz NOT NULL,
  "ends" timestamptz NOT NULL,
  "priority" integer NOT NULL CHECK ("priority" >= 0),
  "state" text NOT NULL CHECK ("state" IN ('booked', 'released', 'cancelled')),
  CHECK ("ends" >= "starts")
);

CREATE TABLE "diagnosis" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "work" uuid NOT NULL,
  "workshop" uuid,
  "author" uuid NOT NULL,
  "form" uuid NOT NULL,
  "symptoms" text NOT NULL,
  "findings" text NOT NULL,
  "components" jsonb NOT NULL,
  "proposed" text NOT NULL,
  "labor" bigint NOT NULL CHECK ("labor" >= 0),
  "severity" text NOT NULL,
  "eta" timestamptz NOT NULL,
  "notes" text,
  "state" text NOT NULL CHECK ("state" IN ('draft', 'submitted', 'validated', 'returned', 'reassigned'))
);

CREATE TABLE "repair_log" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "work" uuid NOT NULL,
  "technician" uuid NOT NULL,
  "provider" uuid,
  "performed" text NOT NULL,
  "tests" text NOT NULL,
  "result" text NOT NULL CHECK ("result" IN ('pass', 'fail', 'na')),
  "completed" timestamptz NOT NULL,
  "rating" integer CHECK ("rating" >= 0),
  "outcome" text
);

CREATE TABLE "internal_feedback" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "work" uuid NOT NULL,
  "workshop" uuid NOT NULL,
  "author" uuid NOT NULL,
  "findings" text NOT NULL,
  "recommendations" text,
  "recorded" timestamptz NOT NULL
);

CREATE TABLE "quotation" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "job" uuid NOT NULL,
  "ref" text NOT NULL,
  "revision" integer NOT NULL CHECK ("revision" >= 0),
  "previous" uuid,
  "kind" text NOT NULL CHECK ("kind" IN ('repair', 'roadside', 'diagnostic', 'addon', 'transport', 'substitution')),
  "policy" uuid NOT NULL,
  "offer" uuid,
  "expires" timestamptz NOT NULL,
  "issued" timestamptz,
  "terms" text NOT NULL,
  "currency" char(3) NOT NULL CHECK ("currency" IN ('EGP')),
  "cost_basis" bigint NOT NULL CHECK ("cost_basis" >= 0),
  "fixed" bigint NOT NULL CHECK ("fixed" >= 0),
  "rate" numeric(12,8) NOT NULL CHECK ("rate" >= 0),
  "minimum" bigint NOT NULL CHECK ("minimum" >= 0),
  "company_fee" bigint NOT NULL CHECK ("company_fee" >= 0),
  "discount" bigint NOT NULL CHECK ("discount" >= 0),
  "total" bigint NOT NULL CHECK ("total" >= 0),
  "deposit" bigint NOT NULL CHECK ("deposit" >= 0),
  "digest" text,
  "state" text NOT NULL CHECK ("state" IN ('draft', 'review', 'approved', 'published', 'accepted', 'declined', 'expired', 'invalidated')),
  UNIQUE ("ref", "revision")
);

CREATE TABLE "quote_line" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "quote" uuid NOT NULL,
  "work" uuid NOT NULL,
  "part" uuid,
  "kind" text NOT NULL CHECK ("kind" IN ('labor', 'part', 'transport', 'service', 'fee')),
  "description" text NOT NULL,
  "qty" numeric(16,4) NOT NULL CHECK ("qty" > 0),
  "unit" text NOT NULL,
  "cost" bigint NOT NULL CHECK ("cost" >= 0),
  "selling" bigint NOT NULL CHECK ("selling" >= 0),
  "discount" bigint NOT NULL CHECK ("discount" >= 0),
  "fee" bigint NOT NULL CHECK ("fee" >= 0),
  "total" bigint NOT NULL CHECK ("total" >= 0),
  "brand" text,
  "condition" text,
  "warranty" text
);

CREATE TABLE "quote_acceptance" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "quote" uuid NOT NULL UNIQUE,
  "customer" uuid NOT NULL,
  "challenge" uuid NOT NULL UNIQUE,
  "digest" text NOT NULL,
  "accepted" timestamptz NOT NULL,
  UNIQUE ("quote", "challenge")
);

CREATE TABLE "part_request" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "work" uuid NOT NULL,
  "description" text NOT NULL,
  "qty" numeric(16,4) NOT NULL CHECK ("qty" > 0),
  "unit" text NOT NULL,
  "specification" text NOT NULL,
  "condition" text NOT NULL,
  "brand" text,
  "notes" text,
  "requested_by" uuid NOT NULL,
  "needed" timestamptz,
  "state" text NOT NULL CHECK ("state" IN ('requested', 'sourcing', 'unavailable', 'available', 'ordered', 'issued', 'cancelled'))
);

CREATE TABLE "supplier_offer" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "part" uuid NOT NULL,
  "provider" uuid NOT NULL,
  "cost" bigint NOT NULL CHECK ("cost" >= 0),
  "available" numeric(16,4) NOT NULL CHECK ("available" >= 0),
  "valid_until" timestamptz,
  "terms" text
);

CREATE TABLE "purchase" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ref" text NOT NULL UNIQUE,
  "kind" text NOT NULL CHECK ("kind" IN ('job', 'internal')),
  "job" uuid,
  "department" uuid,
  "provider" uuid NOT NULL,
  "location" text NOT NULL,
  "terms" text NOT NULL,
  "total" bigint NOT NULL CHECK ("total" >= 0),
  "revision" integer NOT NULL CHECK ("revision" >= 0),
  "state" text NOT NULL CHECK ("state" IN ('draft', 'approved', 'ordered', 'partial', 'received', 'closed', 'cancelled')),
  CHECK ((kind='job' AND job IS NOT NULL) OR (kind='internal' AND job IS NULL AND department IS NOT NULL))
);

CREATE TABLE "purchase_line" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "purchase" uuid NOT NULL,
  "quote_line" uuid,
  "description" text NOT NULL,
  "qty" numeric(16,4) NOT NULL CHECK ("qty" > 0),
  "unit" text NOT NULL,
  "cost" bigint NOT NULL CHECK ("cost" >= 0)
);

CREATE TABLE "movement" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "line" uuid NOT NULL,
  "work" uuid,
  "kind" text NOT NULL CHECK ("kind" IN ('receive', 'issue', 'return', 'replacement', 'reverse_issue')),
  "qty" numeric(16,4) NOT NULL CHECK ("qty" > 0),
  "source" text NOT NULL,
  "destination" text NOT NULL,
  "receiver" uuid NOT NULL,
  "occurred" timestamptz NOT NULL,
  "reason" text,
  "original" uuid
);

CREATE TABLE "consumption" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "work" uuid NOT NULL,
  "movement" uuid,
  "description" text NOT NULL,
  "qty" numeric(16,4) NOT NULL CHECK ("qty" > 0),
  "unit" text NOT NULL,
  "technician" uuid NOT NULL
);

CREATE TABLE "qc_report" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "work" uuid NOT NULL,
  "form" uuid NOT NULL,
  "method" text NOT NULL CHECK ("method" IN ('remote', 'physical')),
  "reviewer" uuid NOT NULL,
  "findings" text NOT NULL,
  "critical" boolean NOT NULL,
  "result" text NOT NULL CHECK ("result" IN ('draft', 'pass', 'fail', 'conditional')),
  "decided" timestamptz
);

CREATE TABLE "qc_item" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "report" uuid NOT NULL,
  "criterion" uuid NOT NULL,
  "result" text NOT NULL CHECK ("result" IN ('pass', 'fail', 'na')),
  "critical" boolean NOT NULL,
  "note" text,
  "corrective" text,
  UNIQUE ("report", "criterion")
);

CREATE TABLE "release_exception" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "report" uuid NOT NULL UNIQUE,
  "findings" text NOT NULL,
  "owner" uuid NOT NULL,
  "accepted" timestamptz,
  "state" text NOT NULL CHECK ("state" IN ('pending', 'accepted', 'declined'))
);

CREATE TABLE "delivery" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "custody" uuid NOT NULL,
  "job" uuid NOT NULL,
  "method" text NOT NULL CHECK ("method" IN ('collection', 'home')),
  "location" text NOT NULL,
  "recipient" text NOT NULL,
  "planned" timestamptz NOT NULL,
  "leg" uuid,
  "return_event" uuid,
  "reason" text,
  "state" text NOT NULL CHECK ("state" IN ('planned', 'rescheduled', 'failed', 'completed'))
);

CREATE TABLE "warranty" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "line" uuid NOT NULL,
  "provider" uuid NOT NULL,
  "terms" text NOT NULL,
  "starts" timestamptz,
  "ends" timestamptz,
  "start_event" text NOT NULL,
  "exclusions" text,
  "evidence" uuid,
  CHECK ("ends" >= "starts")
);

CREATE TABLE "support_case" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ref" text NOT NULL UNIQUE,
  "customer" uuid,
  "job" uuid,
  "vehicle" uuid,
  "handover" uuid,
  "kind" text NOT NULL CHECK ("kind" IN ('complaint', 'incident', 'deletion', 'ownership', 'dispute', 'callback', 'warranty', 'other')),
  "summary" text NOT NULL,
  "priority" boolean NOT NULL,
  "opened" timestamptz NOT NULL,
  "owner" uuid,
  "resolution" text,
  "state" text NOT NULL CHECK ("state" IN ('open', 'review', 'resolved', 'closed'))
);

CREATE TABLE "claim" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "support" uuid NOT NULL UNIQUE,
  "coverage" uuid,
  "issue" text NOT NULL,
  "reviewer" uuid,
  "eligibility" text,
  "decision" text NOT NULL CHECK ("decision" IN ('pending', 'accepted', 'rejected')),
  "corrective_job" uuid,
  "resolution" text
);

CREATE TABLE "survey" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "job" uuid NOT NULL UNIQUE,
  "invited" timestamptz NOT NULL,
  "score" integer CHECK ("score" >= 0),
  "comments" text,
  "responded" timestamptz
);

CREATE TABLE "invoice" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ref" text NOT NULL,
  "revision" integer NOT NULL CHECK ("revision" >= 0),
  "job" uuid NOT NULL,
  "previous" uuid,
  "issued" timestamptz,
  "currency" char(3) NOT NULL CHECK ("currency" IN ('EGP')),
  "discount" bigint NOT NULL CHECK ("discount" >= 0),
  "taxes" bigint NOT NULL CHECK ("taxes" >= 0),
  "total" bigint NOT NULL CHECK ("total" >= 0),
  "state" text NOT NULL CHECK ("state" IN ('draft', 'issued', 'superseded', 'settled')),
  UNIQUE ("ref", "revision")
);

CREATE TABLE "invoice_line" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "invoice" uuid NOT NULL,
  "quote_line" uuid,
  "component" uuid,
  "description" text NOT NULL,
  "qty" numeric(16,4) NOT NULL CHECK ("qty" > 0),
  "price" bigint NOT NULL CHECK ("price" >= 0),
  "discount" bigint NOT NULL CHECK ("discount" >= 0),
  "total" bigint NOT NULL CHECK ("total" >= 0),
  CHECK ((quote_line IS NULL) <> (component IS NULL))
);

CREATE TABLE "payment" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "request" uuid NOT NULL,
  "job" uuid,
  "method" text NOT NULL CHECK ("method" IN ('cash', 'instapay')),
  "amount" bigint NOT NULL CHECK ("amount" >= 0),
  "currency" char(3) NOT NULL CHECK ("currency" IN ('EGP')),
  "payer" text NOT NULL,
  "receiver" uuid,
  "transaction_ref" text,
  "proof" uuid,
  "received" timestamptz NOT NULL,
  "verifier" uuid,
  "verified" timestamptz,
  "rejection" text,
  "state" text NOT NULL CHECK ("state" IN ('pending', 'verified', 'rejected')),
  CHECK (amount > 0),
  CHECK ((method <> 'instapay' OR (proof IS NOT NULL AND transaction_ref IS NOT NULL)))
);

CREATE TABLE "allocation" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "payment" uuid NOT NULL,
  "invoice_line" uuid,
  "component" uuid,
  "quote" uuid,
  "amount" bigint NOT NULL CHECK ("amount" >= 0),
  "reversed_by" uuid,
  CHECK ((CASE WHEN invoice_line IS NULL THEN 0 ELSE 1 END + CASE WHEN component IS NULL THEN 0 ELSE 1 END + CASE WHEN quote IS NULL THEN 0 ELSE 1 END)=1),
  CHECK (amount > 0)
);

CREATE TABLE "adjustment" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "invoice" uuid,
  "payment" uuid,
  "kind" text NOT NULL CHECK ("kind" IN ('refund', 'credit', 'debit')),
  "amount" bigint NOT NULL CHECK ("amount" >= 0),
  "reason" text NOT NULL,
  "destination" text,
  "evidence" uuid,
  "state" text NOT NULL CHECK ("state" IN ('requested', 'approved', 'paid', 'applied', 'rejected'))
);

CREATE TABLE "cash_batch" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "agent" uuid NOT NULL,
  "day" date NOT NULL,
  "expected" bigint NOT NULL CHECK ("expected" >= 0),
  "actual" bigint NOT NULL CHECK ("actual" >= 0),
  "variance" bigint NOT NULL,
  "reviewer" uuid,
  "reason" text,
  "state" text NOT NULL CHECK ("state" IN ('submitted', 'disputed', 'settled')),
  UNIQUE ("agent", "day")
);

CREATE TABLE "cash_entry" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "batch" uuid NOT NULL,
  "payment" uuid NOT NULL UNIQUE
);

CREATE TABLE "expense" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "job" uuid,
  "purchase" uuid,
  "provider" uuid,
  "payee" text NOT NULL,
  "category" uuid NOT NULL,
  "amount" bigint NOT NULL CHECK ("amount" >= 0),
  "incurred" timestamptz NOT NULL,
  "due" timestamptz,
  "document" text,
  "evidence" uuid,
  "state" text NOT NULL CHECK ("state" IN ('draft', 'approved', 'disputed', 'void'))
);

CREATE TABLE "settlement" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "provider" uuid,
  "payee" text NOT NULL,
  "amount" bigint NOT NULL CHECK ("amount" >= 0),
  "method" text NOT NULL,
  "paid_at" timestamptz,
  "proof" uuid,
  "reference" text NOT NULL,
  "state" text NOT NULL CHECK ("state" IN ('pending', 'approved', 'paid', 'reversed'))
);

CREATE TABLE "settlement_item" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "settlement" uuid NOT NULL,
  "expense" uuid NOT NULL,
  "amount" bigint NOT NULL CHECK ("amount" >= 0)
);

CREATE TABLE "asset" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "owner" uuid,
  "object_key" text NOT NULL UNIQUE,
  "media_type" text NOT NULL,
  "bytes" bigint NOT NULL CHECK ("bytes" >= 0),
  "checksum" text NOT NULL,
  "captured" timestamptz,
  "previous" uuid,
  "state" text NOT NULL CHECK ("state" IN ('pending', 'quarantined', 'clean', 'rejected', 'archived'))
);

CREATE TABLE "attachment" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "asset" uuid NOT NULL,
  "target_type" text NOT NULL,
  "target" uuid NOT NULL,
  "purpose" text NOT NULL,
  "visibility" text NOT NULL CHECK ("visibility" IN ('private', 'related', 'customer', 'operations'))
);

CREATE TABLE "milestone" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "job" uuid NOT NULL,
  "code" text NOT NULL,
  "message_ar" text NOT NULL,
  "message_en" text NOT NULL,
  "eta" timestamptz,
  "publisher" uuid NOT NULL,
  "published" timestamptz NOT NULL
);

CREATE TABLE "notification" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "customer" uuid,
  "request" uuid,
  "milestone" uuid,
  "channel" text NOT NULL CHECK ("channel" IN ('in_app', 'push', 'sms', 'whatsapp')),
  "dedupe" text NOT NULL UNIQUE,
  "template_code" text NOT NULL,
  "state" text NOT NULL CHECK ("state" IN ('pending', 'sent', 'failed', 'read')),
  "sent" timestamptz,
  "read_at" timestamptz
);

CREATE TABLE "audit_event" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor" uuid,
  "action" text NOT NULL,
  "target_type" text NOT NULL,
  "target" uuid NOT NULL,
  "before_data" jsonb,
  "after_data" jsonb,
  "reason" text,
  "correlation" uuid NOT NULL,
  "occurred" timestamptz NOT NULL
);

CREATE TABLE "outbox" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "topic" text NOT NULL,
  "aggregate" uuid NOT NULL,
  "revision" integer NOT NULL CHECK ("revision" >= 0),
  "payload" jsonb NOT NULL,
  "dedupe" text NOT NULL UNIQUE,
  "attempts" integer NOT NULL CHECK ("attempts" >= 0),
  "available" timestamptz NOT NULL,
  "delivered" timestamptz,
  "error" text
);

CREATE TABLE "dedup" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "scope" text NOT NULL,
  "key" text NOT NULL,
  "request_hash" text NOT NULL,
  "result" jsonb,
  "expires" timestamptz NOT NULL,
  UNIQUE ("scope", "key")
);

CREATE TABLE "export_job" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "staff" uuid NOT NULL,
  "report" text NOT NULL,
  "filters" jsonb NOT NULL,
  "format" text NOT NULL CHECK ("format" IN ('pdf', 'xlsx')),
  "asset" uuid,
  "expires" timestamptz,
  "state" text NOT NULL CHECK ("state" IN ('queued', 'running', 'ready', 'failed', 'expired'))
);

CREATE TABLE "push_device" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor" uuid NOT NULL,
  "session" uuid NOT NULL,
  "platform" text NOT NULL CHECK ("platform" IN ('ios', 'android')),
  "token_cipher" text NOT NULL,
  "revoked_at" timestamptz
);

CREATE TABLE "sync_item" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "staff" uuid NOT NULL,
  "device" text NOT NULL,
  "client_id" uuid NOT NULL,
  "target" uuid NOT NULL,
  "version_seen" integer NOT NULL CHECK ("version_seen" >= 0),
  "captured" timestamptz NOT NULL,
  "outcome" text NOT NULL CHECK ("outcome" IN ('applied', 'conflict', 'rejected')),
  UNIQUE ("staff", "device", "client_id")
);

CREATE TABLE "delegation_intent" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "owner" uuid NOT NULL,
  "vehicle" uuid NOT NULL,
  "name" text NOT NULL,
  "phone" varchar(16) NOT NULL,
  "pickup" boolean NOT NULL,
  "collection" boolean NOT NULL,
  "request" uuid UNIQUE,
  "revoked" timestamptz
);

CREATE TABLE "location_authority" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "vehicle" uuid,
  "unit" uuid,
  "device" text NOT NULL,
  "authority" text NOT NULL,
  "authorized_by" uuid NOT NULL,
  "start_at" timestamptz NOT NULL,
  "end_at" timestamptz,
  CHECK ((vehicle IS NULL) <> (unit IS NULL))
);

CREATE TABLE "callback_window" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "job" uuid NOT NULL UNIQUE,
  "begins" timestamptz NOT NULL,
  "ends" timestamptz NOT NULL,
  "trigger" text NOT NULL CHECK ("trigger" IN ('handover', 'closure')),
  "policy" uuid
);

CREATE TABLE "invitation" (
  "id" uuid PRIMARY KEY,
  "version" integer NOT NULL DEFAULT 1 CHECK (version >= 1) CHECK ("version" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor" uuid NOT NULL,
  "purpose" text NOT NULL CHECK ("purpose" IN ('activation', 'recovery')),
  "token_hash" text NOT NULL UNIQUE,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz
);
ALTER TABLE "session_record" ADD FOREIGN KEY ("actor") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "challenge" ADD FOREIGN KEY ("actor") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "role" ADD FOREIGN KEY ("department") REFERENCES "department" ("id") ON DELETE RESTRICT;
ALTER TABLE "grant_rule" ADD FOREIGN KEY ("role") REFERENCES "role" ("id") ON DELETE RESTRICT;
ALTER TABLE "staff_role" ADD FOREIGN KEY ("staff") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "staff_role" ADD FOREIGN KEY ("role") REFERENCES "role" ("id") ON DELETE RESTRICT;
ALTER TABLE "staff" ADD FOREIGN KEY ("actor") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "staff" ADD FOREIGN KEY ("department") REFERENCES "department" ("id") ON DELETE RESTRICT;
ALTER TABLE "staff" ADD FOREIGN KEY ("manager") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "shift" ADD FOREIGN KEY ("staff") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "attendance" ADD FOREIGN KEY ("shift") REFERENCES "shift" ("id") ON DELETE RESTRICT;
ALTER TABLE "attendance" ADD FOREIGN KEY ("reviewer") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "leave_request" ADD FOREIGN KEY ("staff") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "leave_request" ADD FOREIGN KEY ("reviewer") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "training" ADD FOREIGN KEY ("staff") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "training" ADD FOREIGN KEY ("proof") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "training" ADD FOREIGN KEY ("verifier") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "evaluation" ADD FOREIGN KEY ("staff") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "evaluation" ADD FOREIGN KEY ("reviewer") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "delegation" ADD FOREIGN KEY ("department") REFERENCES "department" ("id") ON DELETE RESTRICT;
ALTER TABLE "delegation" ADD FOREIGN KEY ("manager") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "delegation" ADD FOREIGN KEY ("delegate") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "customer" ADD FOREIGN KEY ("actor") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "address" ADD FOREIGN KEY ("customer") REFERENCES "customer" ("id") ON DELETE RESTRICT;
ALTER TABLE "vehicle" ADD FOREIGN KEY ("make") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "vehicle" ADD FOREIGN KEY ("model") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "vehicle" ADD FOREIGN KEY ("color") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "ownership" ADD FOREIGN KEY ("customer") REFERENCES "customer" ("id") ON DELETE RESTRICT;
ALTER TABLE "ownership" ADD FOREIGN KEY ("vehicle") REFERENCES "vehicle" ("id") ON DELETE RESTRICT;
ALTER TABLE "ownership" ADD FOREIGN KEY ("verified_by") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "ownership" ADD FOREIGN KEY ("consent") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "history_share" ADD FOREIGN KEY ("ownership") REFERENCES "ownership" ("id") ON DELETE RESTRICT;
ALTER TABLE "history_share" ADD FOREIGN KEY ("original_job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "history_share" ADD FOREIGN KEY ("consent") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "representative" ADD FOREIGN KEY ("owner") REFERENCES "customer" ("id") ON DELETE RESTRICT;
ALTER TABLE "representative" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "representative" ADD FOREIGN KEY ("delegate") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "interaction" ADD FOREIGN KEY ("customer") REFERENCES "customer" ("id") ON DELETE RESTRICT;
ALTER TABLE "interaction" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "interaction" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "interaction" ADD FOREIGN KEY ("agent") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "lookup" ADD FOREIGN KEY ("parent") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "policy" ADD FOREIGN KEY ("approved_by") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "service" ADD FOREIGN KEY ("category") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "service" ADD FOREIGN KEY ("workflow") REFERENCES "template" ("id") ON DELETE RESTRICT;
ALTER TABLE "service" ADD FOREIGN KEY ("intake") REFERENCES "template" ("id") ON DELETE RESTRICT;
ALTER TABLE "service" ADD FOREIGN KEY ("diagnosis") REFERENCES "template" ("id") ON DELETE RESTRICT;
ALTER TABLE "service" ADD FOREIGN KEY ("qc") REFERENCES "template" ("id") ON DELETE RESTRICT;
ALTER TABLE "service" ADD FOREIGN KEY ("pricing") REFERENCES "policy" ("id") ON DELETE RESTRICT;
ALTER TABLE "eligibility" ADD FOREIGN KEY ("service") REFERENCES "service" ("id") ON DELETE RESTRICT;
ALTER TABLE "eligibility" ADD FOREIGN KEY ("make") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "eligibility" ADD FOREIGN KEY ("model") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "bundle_item" ADD FOREIGN KEY ("bundle") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "bundle_item" ADD FOREIGN KEY ("service") REFERENCES "service" ("id") ON DELETE RESTRICT;
ALTER TABLE "question" ADD FOREIGN KEY ("template") REFERENCES "template" ("id") ON DELETE RESTRICT;
ALTER TABLE "submission" ADD FOREIGN KEY ("template") REFERENCES "template" ("id") ON DELETE RESTRICT;
ALTER TABLE "submission" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "submission" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "submission" ADD FOREIGN KEY ("handover") REFERENCES "handover" ("id") ON DELETE RESTRICT;
ALTER TABLE "submission" ADD FOREIGN KEY ("author") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "answer" ADD FOREIGN KEY ("submission") REFERENCES "submission" ("id") ON DELETE RESTRICT;
ALTER TABLE "answer" ADD FOREIGN KEY ("question") REFERENCES "question" ("id") ON DELETE RESTRICT;
ALTER TABLE "request" ADD FOREIGN KEY ("owner") REFERENCES "customer" ("id") ON DELETE RESTRICT;
ALTER TABLE "request" ADD FOREIGN KEY ("vehicle") REFERENCES "vehicle" ("id") ON DELETE RESTRICT;
ALTER TABLE "request" ADD FOREIGN KEY ("district") REFERENCES "district" ("id") ON DELETE RESTRICT;
ALTER TABLE "request" ADD FOREIGN KEY ("creator") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "request" ADD FOREIGN KEY ("parent_job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "request_item" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "request_item" ADD FOREIGN KEY ("service") REFERENCES "service" ("id") ON DELETE RESTRICT;
ALTER TABLE "request_item" ADD FOREIGN KEY ("form") REFERENCES "submission" ("id") ON DELETE RESTRICT;
ALTER TABLE "triage" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "triage" ADD FOREIGN KEY ("verifier") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "fee_offer" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "fee_offer" ADD FOREIGN KEY ("policy") REFERENCES "policy" ("id") ON DELETE RESTRICT;
ALTER TABLE "fee_offer" ADD FOREIGN KEY ("proposed_by") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "fee_offer" ADD FOREIGN KEY ("approved_by") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "fee_offer" ADD FOREIGN KEY ("accepted_by") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "fee_offer" ADD FOREIGN KEY ("challenge") REFERENCES "challenge" ("id") ON DELETE RESTRICT;
ALTER TABLE "fee_component" ADD FOREIGN KEY ("offer") REFERENCES "fee_offer" ("id") ON DELETE RESTRICT;
ALTER TABLE "fee_component" ADD FOREIGN KEY ("service") REFERENCES "service" ("id") ON DELETE RESTRICT;
ALTER TABLE "job" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "job" ADD FOREIGN KEY ("vehicle") REFERENCES "vehicle" ("id") ON DELETE RESTRICT;
ALTER TABLE "job" ADD FOREIGN KEY ("owner") REFERENCES "customer" ("id") ON DELETE RESTRICT;
ALTER TABLE "job" ADD FOREIGN KEY ("coordinator") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "job" ADD FOREIGN KEY ("initial_offer") REFERENCES "fee_offer" ("id") ON DELETE RESTRICT;
ALTER TABLE "job" ADD FOREIGN KEY ("custody") REFERENCES "custody" ("id") ON DELETE RESTRICT;
ALTER TABLE "work_order" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "work_order" ADD FOREIGN KEY ("item") REFERENCES "request_item" ("id") ON DELETE RESTRICT;
ALTER TABLE "work_order" ADD FOREIGN KEY ("workshop") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "work_order" ADD FOREIGN KEY ("correction_of") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "work_order" ADD FOREIGN KEY ("failed_qc") REFERENCES "qc_report" ("id") ON DELETE RESTRICT;
ALTER TABLE "job_hold" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "job_hold" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "job_hold" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "job_hold" ADD FOREIGN KEY ("department") REFERENCES "department" ("id") ON DELETE RESTRICT;
ALTER TABLE "job_hold" ADD FOREIGN KEY ("cleared_by") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "appointment" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "appointment" ADD FOREIGN KEY ("assigned") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "task" ADD FOREIGN KEY ("department") REFERENCES "department" ("id") ON DELETE RESTRICT;
ALTER TABLE "task" ADD FOREIGN KEY ("role") REFERENCES "role" ("id") ON DELETE RESTRICT;
ALTER TABLE "task" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "task" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "task" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "task" ADD FOREIGN KEY ("owner") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "task_link" ADD FOREIGN KEY ("predecessor") REFERENCES "task" ("id") ON DELETE RESTRICT;
ALTER TABLE "task_link" ADD FOREIGN KEY ("successor") REFERENCES "task" ("id") ON DELETE RESTRICT;
ALTER TABLE "task_link" ADD FOREIGN KEY ("authorized_by") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "approval" ADD FOREIGN KEY ("department") REFERENCES "department" ("id") ON DELETE RESTRICT;
ALTER TABLE "approval" ADD FOREIGN KEY ("voter") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "exception_record" ADD FOREIGN KEY ("requester") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "exception_record" ADD FOREIGN KEY ("evidence") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "transition" ADD FOREIGN KEY ("actor") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "team" ADD FOREIGN KEY ("district") REFERENCES "district" ("id") ON DELETE RESTRICT;
ALTER TABLE "team_member" ADD FOREIGN KEY ("team") REFERENCES "team" ("id") ON DELETE RESTRICT;
ALTER TABLE "team_member" ADD FOREIGN KEY ("staff") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "fleet_unit" ADD FOREIGN KEY ("team") REFERENCES "team" ("id") ON DELETE RESTRICT;
ALTER TABLE "fleet_unit" ADD FOREIGN KEY ("driver") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "fleet_event" ADD FOREIGN KEY ("unit") REFERENCES "fleet_unit" ("id") ON DELETE RESTRICT;
ALTER TABLE "fleet_event" ADD FOREIGN KEY ("expense") REFERENCES "expense" ("id") ON DELETE RESTRICT;
ALTER TABLE "dispatch" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "dispatch" ADD FOREIGN KEY ("team") REFERENCES "team" ("id") ON DELETE RESTRICT;
ALTER TABLE "dispatch" ADD FOREIGN KEY ("district") REFERENCES "district" ("id") ON DELETE RESTRICT;
ALTER TABLE "dispatch" ADD FOREIGN KEY ("engineer") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "dispatch" ADD FOREIGN KEY ("technician") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "dispatch" ADD FOREIGN KEY ("driver") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "dispatch" ADD FOREIGN KEY ("unit") REFERENCES "fleet_unit" ("id") ON DELETE RESTRICT;
ALTER TABLE "dispatch" ADD FOREIGN KEY ("tow_provider") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "delay" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "delay" ADD FOREIGN KEY ("dispatch") REFERENCES "dispatch" ("id") ON DELETE RESTRICT;
ALTER TABLE "field_report" ADD FOREIGN KEY ("dispatch") REFERENCES "dispatch" ("id") ON DELETE RESTRICT;
ALTER TABLE "field_report" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "field_report" ADD FOREIGN KEY ("author") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "tracking" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "tracking" ADD FOREIGN KEY ("vehicle") REFERENCES "vehicle" ("id") ON DELETE RESTRICT;
ALTER TABLE "tracking" ADD FOREIGN KEY ("unit") REFERENCES "fleet_unit" ("id") ON DELETE RESTRICT;
ALTER TABLE "tracking" ADD FOREIGN KEY ("authority") REFERENCES "location_authority" ("id") ON DELETE RESTRICT;
ALTER TABLE "position" ADD FOREIGN KEY ("tracking") REFERENCES "tracking" ("id") ON DELETE RESTRICT;
ALTER TABLE "custody" ADD FOREIGN KEY ("vehicle") REFERENCES "vehicle" ("id") ON DELETE RESTRICT;
ALTER TABLE "handover" ADD FOREIGN KEY ("custody") REFERENCES "custody" ("id") ON DELETE RESTRICT;
ALTER TABLE "handover" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "handover" ADD FOREIGN KEY ("verifier") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "handover" ADD FOREIGN KEY ("exception") REFERENCES "exception_record" ("id") ON DELETE RESTRICT;
ALTER TABLE "signature" ADD FOREIGN KEY ("handover") REFERENCES "handover" ("id") ON DELETE RESTRICT;
ALTER TABLE "signature" ADD FOREIGN KEY ("signer") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "signature" ADD FOREIGN KEY ("proof") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "leg" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "leg" ADD FOREIGN KEY ("custody") REFERENCES "custody" ("id") ON DELETE RESTRICT;
ALTER TABLE "leg" ADD FOREIGN KEY ("dispatch") REFERENCES "dispatch" ("id") ON DELETE RESTRICT;
ALTER TABLE "leg" ADD FOREIGN KEY ("offer") REFERENCES "fee_offer" ("id") ON DELETE RESTRICT;
ALTER TABLE "leg" ADD FOREIGN KEY ("departure") REFERENCES "handover" ("id") ON DELETE RESTRICT;
ALTER TABLE "leg" ADD FOREIGN KEY ("arrival") REFERENCES "handover" ("id") ON DELETE RESTRICT;
ALTER TABLE "provider" ADD FOREIGN KEY ("contract") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "compatibility" ADD FOREIGN KEY ("provider") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "compatibility" ADD FOREIGN KEY ("make") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "compatibility" ADD FOREIGN KEY ("model") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "compatibility" ADD FOREIGN KEY ("category") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "resource" ADD FOREIGN KEY ("workshop") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "resource" ADD FOREIGN KEY ("staff") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "reservation" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "reservation" ADD FOREIGN KEY ("resource") REFERENCES "resource" ("id") ON DELETE RESTRICT;
ALTER TABLE "diagnosis" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "diagnosis" ADD FOREIGN KEY ("workshop") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "diagnosis" ADD FOREIGN KEY ("author") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "diagnosis" ADD FOREIGN KEY ("form") REFERENCES "submission" ("id") ON DELETE RESTRICT;
ALTER TABLE "repair_log" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "repair_log" ADD FOREIGN KEY ("technician") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "repair_log" ADD FOREIGN KEY ("provider") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "internal_feedback" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "internal_feedback" ADD FOREIGN KEY ("workshop") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "internal_feedback" ADD FOREIGN KEY ("author") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "quotation" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "quotation" ADD FOREIGN KEY ("previous") REFERENCES "quotation" ("id") ON DELETE RESTRICT;
ALTER TABLE "quotation" ADD FOREIGN KEY ("policy") REFERENCES "policy" ("id") ON DELETE RESTRICT;
ALTER TABLE "quotation" ADD FOREIGN KEY ("offer") REFERENCES "fee_offer" ("id") ON DELETE RESTRICT;
ALTER TABLE "quote_line" ADD FOREIGN KEY ("quote") REFERENCES "quotation" ("id") ON DELETE RESTRICT;
ALTER TABLE "quote_line" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "quote_line" ADD FOREIGN KEY ("part") REFERENCES "part_request" ("id") ON DELETE RESTRICT;
ALTER TABLE "quote_acceptance" ADD FOREIGN KEY ("quote") REFERENCES "quotation" ("id") ON DELETE RESTRICT;
ALTER TABLE "quote_acceptance" ADD FOREIGN KEY ("customer") REFERENCES "customer" ("id") ON DELETE RESTRICT;
ALTER TABLE "quote_acceptance" ADD FOREIGN KEY ("challenge") REFERENCES "challenge" ("id") ON DELETE RESTRICT;
ALTER TABLE "part_request" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "part_request" ADD FOREIGN KEY ("requested_by") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "supplier_offer" ADD FOREIGN KEY ("part") REFERENCES "part_request" ("id") ON DELETE RESTRICT;
ALTER TABLE "supplier_offer" ADD FOREIGN KEY ("provider") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "purchase" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "purchase" ADD FOREIGN KEY ("department") REFERENCES "department" ("id") ON DELETE RESTRICT;
ALTER TABLE "purchase" ADD FOREIGN KEY ("provider") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "purchase_line" ADD FOREIGN KEY ("purchase") REFERENCES "purchase" ("id") ON DELETE RESTRICT;
ALTER TABLE "purchase_line" ADD FOREIGN KEY ("quote_line") REFERENCES "quote_line" ("id") ON DELETE RESTRICT;
ALTER TABLE "movement" ADD FOREIGN KEY ("line") REFERENCES "purchase_line" ("id") ON DELETE RESTRICT;
ALTER TABLE "movement" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "movement" ADD FOREIGN KEY ("receiver") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "movement" ADD FOREIGN KEY ("original") REFERENCES "movement" ("id") ON DELETE RESTRICT;
ALTER TABLE "consumption" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "consumption" ADD FOREIGN KEY ("movement") REFERENCES "movement" ("id") ON DELETE RESTRICT;
ALTER TABLE "consumption" ADD FOREIGN KEY ("technician") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "qc_report" ADD FOREIGN KEY ("work") REFERENCES "work_order" ("id") ON DELETE RESTRICT;
ALTER TABLE "qc_report" ADD FOREIGN KEY ("form") REFERENCES "submission" ("id") ON DELETE RESTRICT;
ALTER TABLE "qc_report" ADD FOREIGN KEY ("reviewer") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "qc_item" ADD FOREIGN KEY ("report") REFERENCES "qc_report" ("id") ON DELETE RESTRICT;
ALTER TABLE "qc_item" ADD FOREIGN KEY ("criterion") REFERENCES "question" ("id") ON DELETE RESTRICT;
ALTER TABLE "release_exception" ADD FOREIGN KEY ("report") REFERENCES "qc_report" ("id") ON DELETE RESTRICT;
ALTER TABLE "release_exception" ADD FOREIGN KEY ("owner") REFERENCES "customer" ("id") ON DELETE RESTRICT;
ALTER TABLE "delivery" ADD FOREIGN KEY ("custody") REFERENCES "custody" ("id") ON DELETE RESTRICT;
ALTER TABLE "delivery" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "delivery" ADD FOREIGN KEY ("leg") REFERENCES "leg" ("id") ON DELETE RESTRICT;
ALTER TABLE "delivery" ADD FOREIGN KEY ("return_event") REFERENCES "handover" ("id") ON DELETE RESTRICT;
ALTER TABLE "warranty" ADD FOREIGN KEY ("line") REFERENCES "quote_line" ("id") ON DELETE RESTRICT;
ALTER TABLE "warranty" ADD FOREIGN KEY ("provider") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "warranty" ADD FOREIGN KEY ("evidence") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "support_case" ADD FOREIGN KEY ("customer") REFERENCES "customer" ("id") ON DELETE RESTRICT;
ALTER TABLE "support_case" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "support_case" ADD FOREIGN KEY ("vehicle") REFERENCES "vehicle" ("id") ON DELETE RESTRICT;
ALTER TABLE "support_case" ADD FOREIGN KEY ("handover") REFERENCES "handover" ("id") ON DELETE RESTRICT;
ALTER TABLE "support_case" ADD FOREIGN KEY ("owner") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "claim" ADD FOREIGN KEY ("support") REFERENCES "support_case" ("id") ON DELETE RESTRICT;
ALTER TABLE "claim" ADD FOREIGN KEY ("coverage") REFERENCES "warranty" ("id") ON DELETE RESTRICT;
ALTER TABLE "claim" ADD FOREIGN KEY ("reviewer") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "claim" ADD FOREIGN KEY ("corrective_job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "survey" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "invoice" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "invoice" ADD FOREIGN KEY ("previous") REFERENCES "invoice" ("id") ON DELETE RESTRICT;
ALTER TABLE "invoice_line" ADD FOREIGN KEY ("invoice") REFERENCES "invoice" ("id") ON DELETE RESTRICT;
ALTER TABLE "invoice_line" ADD FOREIGN KEY ("quote_line") REFERENCES "quote_line" ("id") ON DELETE RESTRICT;
ALTER TABLE "invoice_line" ADD FOREIGN KEY ("component") REFERENCES "fee_component" ("id") ON DELETE RESTRICT;
ALTER TABLE "payment" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "payment" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "payment" ADD FOREIGN KEY ("receiver") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "payment" ADD FOREIGN KEY ("proof") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "payment" ADD FOREIGN KEY ("verifier") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "allocation" ADD FOREIGN KEY ("payment") REFERENCES "payment" ("id") ON DELETE RESTRICT;
ALTER TABLE "allocation" ADD FOREIGN KEY ("invoice_line") REFERENCES "invoice_line" ("id") ON DELETE RESTRICT;
ALTER TABLE "allocation" ADD FOREIGN KEY ("component") REFERENCES "fee_component" ("id") ON DELETE RESTRICT;
ALTER TABLE "allocation" ADD FOREIGN KEY ("quote") REFERENCES "quotation" ("id") ON DELETE RESTRICT;
ALTER TABLE "allocation" ADD FOREIGN KEY ("reversed_by") REFERENCES "allocation" ("id") ON DELETE RESTRICT;
ALTER TABLE "adjustment" ADD FOREIGN KEY ("invoice") REFERENCES "invoice" ("id") ON DELETE RESTRICT;
ALTER TABLE "adjustment" ADD FOREIGN KEY ("payment") REFERENCES "payment" ("id") ON DELETE RESTRICT;
ALTER TABLE "adjustment" ADD FOREIGN KEY ("evidence") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "cash_batch" ADD FOREIGN KEY ("agent") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "cash_batch" ADD FOREIGN KEY ("reviewer") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "cash_entry" ADD FOREIGN KEY ("batch") REFERENCES "cash_batch" ("id") ON DELETE RESTRICT;
ALTER TABLE "cash_entry" ADD FOREIGN KEY ("payment") REFERENCES "payment" ("id") ON DELETE RESTRICT;
ALTER TABLE "expense" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "expense" ADD FOREIGN KEY ("purchase") REFERENCES "purchase" ("id") ON DELETE RESTRICT;
ALTER TABLE "expense" ADD FOREIGN KEY ("provider") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "expense" ADD FOREIGN KEY ("category") REFERENCES "lookup" ("id") ON DELETE RESTRICT;
ALTER TABLE "expense" ADD FOREIGN KEY ("evidence") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "settlement" ADD FOREIGN KEY ("provider") REFERENCES "provider" ("id") ON DELETE RESTRICT;
ALTER TABLE "settlement" ADD FOREIGN KEY ("proof") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "settlement_item" ADD FOREIGN KEY ("settlement") REFERENCES "settlement" ("id") ON DELETE RESTRICT;
ALTER TABLE "settlement_item" ADD FOREIGN KEY ("expense") REFERENCES "expense" ("id") ON DELETE RESTRICT;
ALTER TABLE "asset" ADD FOREIGN KEY ("owner") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "asset" ADD FOREIGN KEY ("previous") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "attachment" ADD FOREIGN KEY ("asset") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "milestone" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "milestone" ADD FOREIGN KEY ("publisher") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "notification" ADD FOREIGN KEY ("customer") REFERENCES "customer" ("id") ON DELETE RESTRICT;
ALTER TABLE "notification" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "notification" ADD FOREIGN KEY ("milestone") REFERENCES "milestone" ("id") ON DELETE RESTRICT;
ALTER TABLE "audit_event" ADD FOREIGN KEY ("actor") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "export_job" ADD FOREIGN KEY ("staff") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "export_job" ADD FOREIGN KEY ("asset") REFERENCES "asset" ("id") ON DELETE RESTRICT;
ALTER TABLE "push_device" ADD FOREIGN KEY ("actor") REFERENCES "principal" ("id") ON DELETE RESTRICT;
ALTER TABLE "push_device" ADD FOREIGN KEY ("session") REFERENCES "session_record" ("id") ON DELETE RESTRICT;
ALTER TABLE "sync_item" ADD FOREIGN KEY ("staff") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "delegation_intent" ADD FOREIGN KEY ("owner") REFERENCES "customer" ("id") ON DELETE RESTRICT;
ALTER TABLE "delegation_intent" ADD FOREIGN KEY ("vehicle") REFERENCES "vehicle" ("id") ON DELETE RESTRICT;
ALTER TABLE "delegation_intent" ADD FOREIGN KEY ("request") REFERENCES "request" ("id") ON DELETE RESTRICT;
ALTER TABLE "location_authority" ADD FOREIGN KEY ("vehicle") REFERENCES "vehicle" ("id") ON DELETE RESTRICT;
ALTER TABLE "location_authority" ADD FOREIGN KEY ("unit") REFERENCES "fleet_unit" ("id") ON DELETE RESTRICT;
ALTER TABLE "location_authority" ADD FOREIGN KEY ("authorized_by") REFERENCES "staff" ("id") ON DELETE RESTRICT;
ALTER TABLE "callback_window" ADD FOREIGN KEY ("job") REFERENCES "job" ("id") ON DELETE RESTRICT;
ALTER TABLE "callback_window" ADD FOREIGN KEY ("policy") REFERENCES "policy" ("id") ON DELETE RESTRICT;
ALTER TABLE "invitation" ADD FOREIGN KEY ("actor") REFERENCES "principal" ("id") ON DELETE RESTRICT;
CREATE INDEX "ix_session_record_actor" ON "session_record" ("actor");
CREATE INDEX "ix_challenge_actor" ON "challenge" ("actor");
CREATE INDEX "ix_role_department" ON "role" ("department");
CREATE INDEX "ix_grant_rule_role" ON "grant_rule" ("role");
CREATE INDEX "ix_staff_role_staff" ON "staff_role" ("staff");
CREATE INDEX "ix_staff_role_role" ON "staff_role" ("role");
CREATE INDEX "ix_staff_department" ON "staff" ("department");
CREATE INDEX "ix_staff_manager" ON "staff" ("manager");
CREATE INDEX "ix_shift_staff" ON "shift" ("staff");
CREATE INDEX "ix_attendance_shift" ON "attendance" ("shift");
CREATE INDEX "ix_attendance_reviewer" ON "attendance" ("reviewer");
CREATE INDEX "ix_leave_request_staff" ON "leave_request" ("staff");
CREATE INDEX "ix_leave_request_reviewer" ON "leave_request" ("reviewer");
CREATE INDEX "ix_training_staff" ON "training" ("staff");
CREATE INDEX "ix_training_proof" ON "training" ("proof");
CREATE INDEX "ix_training_verifier" ON "training" ("verifier");
CREATE INDEX "ix_evaluation_staff" ON "evaluation" ("staff");
CREATE INDEX "ix_evaluation_reviewer" ON "evaluation" ("reviewer");
CREATE INDEX "ix_delegation_department" ON "delegation" ("department");
CREATE INDEX "ix_delegation_manager" ON "delegation" ("manager");
CREATE INDEX "ix_delegation_delegate" ON "delegation" ("delegate");
CREATE INDEX "ix_address_customer" ON "address" ("customer");
CREATE INDEX "ix_vehicle_make" ON "vehicle" ("make");
CREATE INDEX "ix_vehicle_model" ON "vehicle" ("model");
CREATE INDEX "ix_vehicle_color" ON "vehicle" ("color");
CREATE INDEX "ix_ownership_customer" ON "ownership" ("customer");
CREATE INDEX "ix_ownership_vehicle" ON "ownership" ("vehicle");
CREATE INDEX "ix_ownership_verified_by" ON "ownership" ("verified_by");
CREATE INDEX "ix_ownership_consent" ON "ownership" ("consent");
CREATE INDEX "ix_history_share_ownership" ON "history_share" ("ownership");
CREATE INDEX "ix_history_share_original_job" ON "history_share" ("original_job");
CREATE INDEX "ix_history_share_consent" ON "history_share" ("consent");
CREATE INDEX "ix_representative_owner" ON "representative" ("owner");
CREATE INDEX "ix_representative_request" ON "representative" ("request");
CREATE INDEX "ix_representative_delegate" ON "representative" ("delegate");
CREATE INDEX "ix_interaction_customer" ON "interaction" ("customer");
CREATE INDEX "ix_interaction_request" ON "interaction" ("request");
CREATE INDEX "ix_interaction_job" ON "interaction" ("job");
CREATE INDEX "ix_interaction_agent" ON "interaction" ("agent");
CREATE INDEX "ix_lookup_parent" ON "lookup" ("parent");
CREATE INDEX "ix_policy_approved_by" ON "policy" ("approved_by");
CREATE INDEX "ix_service_category" ON "service" ("category");
CREATE INDEX "ix_service_workflow" ON "service" ("workflow");
CREATE INDEX "ix_service_intake" ON "service" ("intake");
CREATE INDEX "ix_service_diagnosis" ON "service" ("diagnosis");
CREATE INDEX "ix_service_qc" ON "service" ("qc");
CREATE INDEX "ix_service_pricing" ON "service" ("pricing");
CREATE INDEX "ix_eligibility_service" ON "eligibility" ("service");
CREATE INDEX "ix_eligibility_make" ON "eligibility" ("make");
CREATE INDEX "ix_eligibility_model" ON "eligibility" ("model");
CREATE INDEX "ix_bundle_item_bundle" ON "bundle_item" ("bundle");
CREATE INDEX "ix_bundle_item_service" ON "bundle_item" ("service");
CREATE INDEX "ix_question_template" ON "question" ("template");
CREATE INDEX "ix_submission_template" ON "submission" ("template");
CREATE INDEX "ix_submission_request" ON "submission" ("request");
CREATE INDEX "ix_submission_work" ON "submission" ("work");
CREATE INDEX "ix_submission_handover" ON "submission" ("handover");
CREATE INDEX "ix_submission_author" ON "submission" ("author");
CREATE INDEX "ix_answer_submission" ON "answer" ("submission");
CREATE INDEX "ix_answer_question" ON "answer" ("question");
CREATE INDEX "ix_request_owner" ON "request" ("owner");
CREATE INDEX "ix_request_vehicle" ON "request" ("vehicle");
CREATE INDEX "ix_request_district" ON "request" ("district");
CREATE INDEX "ix_request_creator" ON "request" ("creator");
CREATE INDEX "ix_request_parent_job" ON "request" ("parent_job");
CREATE INDEX "ix_request_item_request" ON "request_item" ("request");
CREATE INDEX "ix_request_item_service" ON "request_item" ("service");
CREATE INDEX "ix_request_item_form" ON "request_item" ("form");
CREATE INDEX "ix_triage_verifier" ON "triage" ("verifier");
CREATE INDEX "ix_fee_offer_request" ON "fee_offer" ("request");
CREATE INDEX "ix_fee_offer_policy" ON "fee_offer" ("policy");
CREATE INDEX "ix_fee_offer_proposed_by" ON "fee_offer" ("proposed_by");
CREATE INDEX "ix_fee_offer_approved_by" ON "fee_offer" ("approved_by");
CREATE INDEX "ix_fee_offer_accepted_by" ON "fee_offer" ("accepted_by");
CREATE INDEX "ix_fee_offer_challenge" ON "fee_offer" ("challenge");
CREATE INDEX "ix_fee_component_offer" ON "fee_component" ("offer");
CREATE INDEX "ix_fee_component_service" ON "fee_component" ("service");
CREATE INDEX "ix_job_vehicle" ON "job" ("vehicle");
CREATE INDEX "ix_job_owner" ON "job" ("owner");
CREATE INDEX "ix_job_coordinator" ON "job" ("coordinator");
CREATE INDEX "ix_job_initial_offer" ON "job" ("initial_offer");
CREATE INDEX "ix_job_custody" ON "job" ("custody");
CREATE INDEX "ix_work_order_job" ON "work_order" ("job");
CREATE INDEX "ix_work_order_item" ON "work_order" ("item");
CREATE INDEX "ix_work_order_workshop" ON "work_order" ("workshop");
CREATE INDEX "ix_work_order_correction_of" ON "work_order" ("correction_of");
CREATE INDEX "ix_job_hold_request" ON "job_hold" ("request");
CREATE INDEX "ix_job_hold_job" ON "job_hold" ("job");
CREATE INDEX "ix_job_hold_work" ON "job_hold" ("work");
CREATE INDEX "ix_job_hold_department" ON "job_hold" ("department");
CREATE INDEX "ix_job_hold_cleared_by" ON "job_hold" ("cleared_by");
CREATE INDEX "ix_appointment_request" ON "appointment" ("request");
CREATE INDEX "ix_appointment_assigned" ON "appointment" ("assigned");
CREATE INDEX "ix_task_department" ON "task" ("department");
CREATE INDEX "ix_task_role" ON "task" ("role");
CREATE INDEX "ix_task_request" ON "task" ("request");
CREATE INDEX "ix_task_job" ON "task" ("job");
CREATE INDEX "ix_task_work" ON "task" ("work");
CREATE INDEX "ix_task_owner" ON "task" ("owner");
CREATE INDEX "ix_task_link_predecessor" ON "task_link" ("predecessor");
CREATE INDEX "ix_task_link_successor" ON "task_link" ("successor");
CREATE INDEX "ix_task_link_authorized_by" ON "task_link" ("authorized_by");
CREATE INDEX "ix_approval_department" ON "approval" ("department");
CREATE INDEX "ix_approval_voter" ON "approval" ("voter");
CREATE INDEX "ix_exception_record_requester" ON "exception_record" ("requester");
CREATE INDEX "ix_exception_record_evidence" ON "exception_record" ("evidence");
CREATE INDEX "ix_transition_actor" ON "transition" ("actor");
CREATE INDEX "ix_team_district" ON "team" ("district");
CREATE INDEX "ix_team_member_team" ON "team_member" ("team");
CREATE INDEX "ix_team_member_staff" ON "team_member" ("staff");
CREATE INDEX "ix_fleet_unit_team" ON "fleet_unit" ("team");
CREATE INDEX "ix_fleet_unit_driver" ON "fleet_unit" ("driver");
CREATE INDEX "ix_fleet_event_unit" ON "fleet_event" ("unit");
CREATE INDEX "ix_fleet_event_expense" ON "fleet_event" ("expense");
CREATE INDEX "ix_dispatch_job" ON "dispatch" ("job");
CREATE INDEX "ix_dispatch_team" ON "dispatch" ("team");
CREATE INDEX "ix_dispatch_district" ON "dispatch" ("district");
CREATE INDEX "ix_dispatch_engineer" ON "dispatch" ("engineer");
CREATE INDEX "ix_dispatch_technician" ON "dispatch" ("technician");
CREATE INDEX "ix_dispatch_driver" ON "dispatch" ("driver");
CREATE INDEX "ix_dispatch_unit" ON "dispatch" ("unit");
CREATE INDEX "ix_dispatch_tow_provider" ON "dispatch" ("tow_provider");
CREATE INDEX "ix_delay_job" ON "delay" ("job");
CREATE INDEX "ix_delay_dispatch" ON "delay" ("dispatch");
CREATE INDEX "ix_field_report_dispatch" ON "field_report" ("dispatch");
CREATE INDEX "ix_field_report_work" ON "field_report" ("work");
CREATE INDEX "ix_field_report_author" ON "field_report" ("author");
CREATE INDEX "ix_tracking_job" ON "tracking" ("job");
CREATE INDEX "ix_tracking_vehicle" ON "tracking" ("vehicle");
CREATE INDEX "ix_tracking_unit" ON "tracking" ("unit");
CREATE INDEX "ix_tracking_authority" ON "tracking" ("authority");
CREATE INDEX "ix_position_tracking" ON "position" ("tracking");
CREATE INDEX "ix_custody_vehicle" ON "custody" ("vehicle");
CREATE INDEX "ix_handover_custody" ON "handover" ("custody");
CREATE INDEX "ix_handover_job" ON "handover" ("job");
CREATE INDEX "ix_handover_verifier" ON "handover" ("verifier");
CREATE INDEX "ix_handover_exception" ON "handover" ("exception");
CREATE INDEX "ix_signature_handover" ON "signature" ("handover");
CREATE INDEX "ix_signature_signer" ON "signature" ("signer");
CREATE INDEX "ix_signature_proof" ON "signature" ("proof");
CREATE INDEX "ix_leg_job" ON "leg" ("job");
CREATE INDEX "ix_leg_custody" ON "leg" ("custody");
CREATE INDEX "ix_leg_dispatch" ON "leg" ("dispatch");
CREATE INDEX "ix_leg_offer" ON "leg" ("offer");
CREATE INDEX "ix_leg_departure" ON "leg" ("departure");
CREATE INDEX "ix_leg_arrival" ON "leg" ("arrival");
CREATE INDEX "ix_provider_contract" ON "provider" ("contract");
CREATE INDEX "ix_compatibility_provider" ON "compatibility" ("provider");
CREATE INDEX "ix_compatibility_make" ON "compatibility" ("make");
CREATE INDEX "ix_compatibility_model" ON "compatibility" ("model");
CREATE INDEX "ix_compatibility_category" ON "compatibility" ("category");
CREATE INDEX "ix_resource_workshop" ON "resource" ("workshop");
CREATE INDEX "ix_resource_staff" ON "resource" ("staff");
CREATE INDEX "ix_reservation_work" ON "reservation" ("work");
CREATE INDEX "ix_reservation_resource" ON "reservation" ("resource");
CREATE INDEX "ix_diagnosis_work" ON "diagnosis" ("work");
CREATE INDEX "ix_diagnosis_workshop" ON "diagnosis" ("workshop");
CREATE INDEX "ix_diagnosis_author" ON "diagnosis" ("author");
CREATE INDEX "ix_diagnosis_form" ON "diagnosis" ("form");
CREATE INDEX "ix_repair_log_work" ON "repair_log" ("work");
CREATE INDEX "ix_repair_log_technician" ON "repair_log" ("technician");
CREATE INDEX "ix_repair_log_provider" ON "repair_log" ("provider");
CREATE INDEX "ix_internal_feedback_work" ON "internal_feedback" ("work");
CREATE INDEX "ix_internal_feedback_workshop" ON "internal_feedback" ("workshop");
CREATE INDEX "ix_internal_feedback_author" ON "internal_feedback" ("author");
CREATE INDEX "ix_quotation_job" ON "quotation" ("job");
CREATE INDEX "ix_quotation_previous" ON "quotation" ("previous");
CREATE INDEX "ix_quotation_policy" ON "quotation" ("policy");
CREATE INDEX "ix_quotation_offer" ON "quotation" ("offer");
CREATE INDEX "ix_quote_line_quote" ON "quote_line" ("quote");
CREATE INDEX "ix_quote_line_work" ON "quote_line" ("work");
CREATE INDEX "ix_quote_line_part" ON "quote_line" ("part");
CREATE INDEX "ix_quote_acceptance_customer" ON "quote_acceptance" ("customer");
CREATE INDEX "ix_part_request_work" ON "part_request" ("work");
CREATE INDEX "ix_part_request_requested_by" ON "part_request" ("requested_by");
CREATE INDEX "ix_supplier_offer_part" ON "supplier_offer" ("part");
CREATE INDEX "ix_supplier_offer_provider" ON "supplier_offer" ("provider");
CREATE INDEX "ix_purchase_job" ON "purchase" ("job");
CREATE INDEX "ix_purchase_department" ON "purchase" ("department");
CREATE INDEX "ix_purchase_provider" ON "purchase" ("provider");
CREATE INDEX "ix_purchase_line_purchase" ON "purchase_line" ("purchase");
CREATE INDEX "ix_purchase_line_quote_line" ON "purchase_line" ("quote_line");
CREATE INDEX "ix_movement_line" ON "movement" ("line");
CREATE INDEX "ix_movement_work" ON "movement" ("work");
CREATE INDEX "ix_movement_receiver" ON "movement" ("receiver");
CREATE INDEX "ix_movement_original" ON "movement" ("original");
CREATE INDEX "ix_consumption_work" ON "consumption" ("work");
CREATE INDEX "ix_consumption_movement" ON "consumption" ("movement");
CREATE INDEX "ix_consumption_technician" ON "consumption" ("technician");
CREATE INDEX "ix_qc_report_work" ON "qc_report" ("work");
CREATE INDEX "ix_qc_report_form" ON "qc_report" ("form");
CREATE INDEX "ix_qc_report_reviewer" ON "qc_report" ("reviewer");
CREATE INDEX "ix_qc_item_report" ON "qc_item" ("report");
CREATE INDEX "ix_qc_item_criterion" ON "qc_item" ("criterion");
CREATE INDEX "ix_release_exception_owner" ON "release_exception" ("owner");
CREATE INDEX "ix_delivery_custody" ON "delivery" ("custody");
CREATE INDEX "ix_delivery_job" ON "delivery" ("job");
CREATE INDEX "ix_delivery_leg" ON "delivery" ("leg");
CREATE INDEX "ix_delivery_return_event" ON "delivery" ("return_event");
CREATE INDEX "ix_warranty_line" ON "warranty" ("line");
CREATE INDEX "ix_warranty_provider" ON "warranty" ("provider");
CREATE INDEX "ix_warranty_evidence" ON "warranty" ("evidence");
CREATE INDEX "ix_support_case_customer" ON "support_case" ("customer");
CREATE INDEX "ix_support_case_job" ON "support_case" ("job");
CREATE INDEX "ix_support_case_vehicle" ON "support_case" ("vehicle");
CREATE INDEX "ix_support_case_handover" ON "support_case" ("handover");
CREATE INDEX "ix_support_case_owner" ON "support_case" ("owner");
CREATE INDEX "ix_claim_coverage" ON "claim" ("coverage");
CREATE INDEX "ix_claim_reviewer" ON "claim" ("reviewer");
CREATE INDEX "ix_claim_corrective_job" ON "claim" ("corrective_job");
CREATE INDEX "ix_invoice_job" ON "invoice" ("job");
CREATE INDEX "ix_invoice_previous" ON "invoice" ("previous");
CREATE INDEX "ix_invoice_line_invoice" ON "invoice_line" ("invoice");
CREATE INDEX "ix_invoice_line_quote_line" ON "invoice_line" ("quote_line");
CREATE INDEX "ix_invoice_line_component" ON "invoice_line" ("component");
CREATE INDEX "ix_payment_request" ON "payment" ("request");
CREATE INDEX "ix_payment_job" ON "payment" ("job");
CREATE INDEX "ix_payment_receiver" ON "payment" ("receiver");
CREATE INDEX "ix_payment_proof" ON "payment" ("proof");
CREATE INDEX "ix_payment_verifier" ON "payment" ("verifier");
CREATE INDEX "ix_allocation_payment" ON "allocation" ("payment");
CREATE INDEX "ix_allocation_invoice_line" ON "allocation" ("invoice_line");
CREATE INDEX "ix_allocation_component" ON "allocation" ("component");
CREATE INDEX "ix_allocation_quote" ON "allocation" ("quote");
CREATE INDEX "ix_allocation_reversed_by" ON "allocation" ("reversed_by");
CREATE INDEX "ix_adjustment_invoice" ON "adjustment" ("invoice");
CREATE INDEX "ix_adjustment_payment" ON "adjustment" ("payment");
CREATE INDEX "ix_adjustment_evidence" ON "adjustment" ("evidence");
CREATE INDEX "ix_cash_batch_agent" ON "cash_batch" ("agent");
CREATE INDEX "ix_cash_batch_reviewer" ON "cash_batch" ("reviewer");
CREATE INDEX "ix_cash_entry_batch" ON "cash_entry" ("batch");
CREATE INDEX "ix_expense_job" ON "expense" ("job");
CREATE INDEX "ix_expense_purchase" ON "expense" ("purchase");
CREATE INDEX "ix_expense_provider" ON "expense" ("provider");
CREATE INDEX "ix_expense_category" ON "expense" ("category");
CREATE INDEX "ix_expense_evidence" ON "expense" ("evidence");
CREATE INDEX "ix_settlement_provider" ON "settlement" ("provider");
CREATE INDEX "ix_settlement_proof" ON "settlement" ("proof");
CREATE INDEX "ix_settlement_item_settlement" ON "settlement_item" ("settlement");
CREATE INDEX "ix_settlement_item_expense" ON "settlement_item" ("expense");
CREATE INDEX "ix_asset_owner" ON "asset" ("owner");
CREATE INDEX "ix_asset_previous" ON "asset" ("previous");
CREATE INDEX "ix_attachment_asset" ON "attachment" ("asset");
CREATE INDEX "ix_milestone_job" ON "milestone" ("job");
CREATE INDEX "ix_milestone_publisher" ON "milestone" ("publisher");
CREATE INDEX "ix_notification_customer" ON "notification" ("customer");
CREATE INDEX "ix_notification_request" ON "notification" ("request");
CREATE INDEX "ix_notification_milestone" ON "notification" ("milestone");
CREATE INDEX "ix_audit_event_actor" ON "audit_event" ("actor");
CREATE INDEX "ix_export_job_staff" ON "export_job" ("staff");
CREATE INDEX "ix_export_job_asset" ON "export_job" ("asset");
CREATE INDEX "ix_push_device_actor" ON "push_device" ("actor");
CREATE INDEX "ix_push_device_session" ON "push_device" ("session");
CREATE INDEX "ix_sync_item_staff" ON "sync_item" ("staff");
CREATE INDEX "ix_delegation_intent_owner" ON "delegation_intent" ("owner");
CREATE INDEX "ix_delegation_intent_vehicle" ON "delegation_intent" ("vehicle");
CREATE INDEX "ix_location_authority_vehicle" ON "location_authority" ("vehicle");
CREATE INDEX "ix_location_authority_unit" ON "location_authority" ("unit");
CREATE INDEX "ix_location_authority_authorized_by" ON "location_authority" ("authorized_by");
CREATE INDEX "ix_callback_window_policy" ON "callback_window" ("policy");
CREATE INDEX "ix_invitation_actor" ON "invitation" ("actor");
CREATE UNIQUE INDEX ux_owner ON ownership(vehicle) WHERE ends IS NULL;
CREATE UNIQUE INDEX ux_custody ON custody(vehicle) WHERE state <> 'returned';
CREATE UNIQUE INDEX ux_transfer ON payment(transaction_ref) WHERE state='verified' AND method='instapay';
CREATE UNIQUE INDEX ux_bill ON invoice(job) WHERE state IN ('issued','settled');
CREATE UNIQUE INDEX ux_live_car ON tracking(vehicle) WHERE ends IS NULL;
CREATE UNIQUE INDEX ux_live_unit ON tracking(unit) WHERE ends IS NULL;
CREATE INDEX ix_points ON "position"(tracking, captured DESC);
CREATE INDEX ix_queue ON task(department, state, due);
CREATE INDEX ix_relay ON outbox(available) WHERE delivered IS NULL;
CREATE INDEX ix_cases ON support_case(vehicle, opened DESC);
