-- The old ID step only set 'pending'; with no documents there is nothing to review, so ask again.
UPDATE "users" SET "kyc_status" = 'none'
WHERE "kyc_status" = 'pending' AND NOT EXISTS (SELECT 1 FROM "kyc_submissions" k WHERE k."user_id" = "users"."id");
