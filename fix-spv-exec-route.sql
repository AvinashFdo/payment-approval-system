-- One-time data correction: set spvExecRoute on 4 pre-Faculty-Payments-feature SPVs
-- that are stuck at SPV_AWAITING_VERIFICATION with spvExecRoute still NULL.
--
-- Matched strictly by primary key id (not by voucher number pattern or any broader
-- filter). Only the spvExecRoute column is touched - status, VoucherSignature,
-- Attachment, and AuditLog rows are never read or written by this script.
--
-- Safety: each of the 4 records is individually re-verified immediately before
-- writing (still exists, still requestType = 'SUPPLIER_PAYMENT', still
-- status = 'SPV_AWAITING_VERIFICATION', still spvExecRoute IS NULL). All four
-- checks run before any UPDATE executes. If any single check fails, the whole
-- block raises and the entire DO $$ ... $$ statement rolls back atomically -
-- zero writes occur.

DO $$
DECLARE
  v_status TEXT;
  v_type   TEXT;
  v_route  TEXT;
BEGIN
  -- ── Check 1: cmsk21fo50001jj1fc74h7kdn → FACULTY ──────────────────────────
  SELECT status::text, "requestType"::text, "spvExecRoute"
    INTO v_status, v_type, v_route
    FROM "PaymentRequest"
    WHERE id = 'cmsk21fo50001jj1fc74h7kdn';

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'Record cmsk21fo50001jj1fc74h7kdn not found - aborting, zero writes.';
  END IF;
  IF v_type <> 'SUPPLIER_PAYMENT' OR v_status <> 'SPV_AWAITING_VERIFICATION' OR v_route IS NOT NULL THEN
    RAISE EXCEPTION 'Record cmsk21fo50001jj1fc74h7kdn failed precondition check (requestType=%, status=%, spvExecRoute=%) - aborting, zero writes.',
      v_type, v_status, v_route;
  END IF;

  -- ── Check 2: cmsmt5ka60001l11fnu03bbi9 → FD ───────────────────────────────
  SELECT status::text, "requestType"::text, "spvExecRoute"
    INTO v_status, v_type, v_route
    FROM "PaymentRequest"
    WHERE id = 'cmsmt5ka60001l11fnu03bbi9';

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'Record cmsmt5ka60001l11fnu03bbi9 not found - aborting, zero writes.';
  END IF;
  IF v_type <> 'SUPPLIER_PAYMENT' OR v_status <> 'SPV_AWAITING_VERIFICATION' OR v_route IS NOT NULL THEN
    RAISE EXCEPTION 'Record cmsmt5ka60001l11fnu03bbi9 failed precondition check (requestType=%, status=%, spvExecRoute=%) - aborting, zero writes.',
      v_type, v_status, v_route;
  END IF;

  -- ── Check 3: cmsmw2xpw0001jj1fvxc8nrev → FD ───────────────────────────────
  SELECT status::text, "requestType"::text, "spvExecRoute"
    INTO v_status, v_type, v_route
    FROM "PaymentRequest"
    WHERE id = 'cmsmw2xpw0001jj1fvxc8nrev';

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'Record cmsmw2xpw0001jj1fvxc8nrev not found - aborting, zero writes.';
  END IF;
  IF v_type <> 'SUPPLIER_PAYMENT' OR v_status <> 'SPV_AWAITING_VERIFICATION' OR v_route IS NOT NULL THEN
    RAISE EXCEPTION 'Record cmsmw2xpw0001jj1fvxc8nrev failed precondition check (requestType=%, status=%, spvExecRoute=%) - aborting, zero writes.',
      v_type, v_status, v_route;
  END IF;

  -- ── Check 4: cmso3kwi80001jx1f6qkdqycy → FD ───────────────────────────────
  SELECT status::text, "requestType"::text, "spvExecRoute"
    INTO v_status, v_type, v_route
    FROM "PaymentRequest"
    WHERE id = 'cmso3kwi80001jx1f6qkdqycy';

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'Record cmso3kwi80001jx1f6qkdqycy not found - aborting, zero writes.';
  END IF;
  IF v_type <> 'SUPPLIER_PAYMENT' OR v_status <> 'SPV_AWAITING_VERIFICATION' OR v_route IS NOT NULL THEN
    RAISE EXCEPTION 'Record cmso3kwi80001jx1f6qkdqycy failed precondition check (requestType=%, status=%, spvExecRoute=%) - aborting, zero writes.',
      v_type, v_status, v_route;
  END IF;

  -- ── All 4 checks passed - perform the 4 updates ───────────────────────────
  UPDATE "PaymentRequest" SET "spvExecRoute" = 'FACULTY' WHERE id = 'cmsk21fo50001jj1fc74h7kdn';
  UPDATE "PaymentRequest" SET "spvExecRoute" = 'FD'      WHERE id = 'cmsmt5ka60001l11fnu03bbi9';
  UPDATE "PaymentRequest" SET "spvExecRoute" = 'FD'      WHERE id = 'cmsmw2xpw0001jj1fvxc8nrev';
  UPDATE "PaymentRequest" SET "spvExecRoute" = 'FD'      WHERE id = 'cmso3kwi80001jx1f6qkdqycy';

  RAISE NOTICE 'All 4 records verified and updated successfully.';
END $$;
