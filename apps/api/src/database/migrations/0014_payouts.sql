CREATE TABLE "host_ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"host_id" uuid NOT NULL,
	"kind" varchar(20) NOT NULL,
	"amount" integer NOT NULL,
	"booking_id" uuid,
	"payout_id" uuid,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_ledger_entries_kind" CHECK ("host_ledger_entries"."kind" in ('stay_earning', 'stay_reversal', 'cancellation_fee', 'payout_sent'))
);
--> statement-breakpoint
CREATE TABLE "host_payout_accounts" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"bank" varchar(10) NOT NULL,
	"account_name" varchar(120) NOT NULL,
	"account_number_enc" text NOT NULL,
	"account_last4" varchar(4) NOT NULL,
	"status" varchar(10) DEFAULT 'pending' NOT NULL,
	"reject_reason" text,
	"verified_by_id" uuid,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_payout_accounts_status" CHECK ("host_payout_accounts"."status" in ('pending', 'verified', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"host_id" uuid NOT NULL,
	"status" varchar(10) DEFAULT 'scheduled' NOT NULL,
	"amount" integer NOT NULL,
	"deducted" integer DEFAULT 0 NOT NULL,
	"release_at" timestamp with time zone NOT NULL,
	"released_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"paid_by_id" uuid,
	"reference" varchar(60),
	"failure_reason" text,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payouts_booking_id_unique" UNIQUE("booking_id"),
	CONSTRAINT "payouts_status" CHECK ("payouts"."status" in ('scheduled', 'on_hold', 'released', 'paid', 'failed', 'cancelled')),
	CONSTRAINT "payouts_amounts" CHECK ("payouts"."amount" >= 0 AND "payouts"."deducted" >= 0 AND "payouts"."deducted" <= "payouts"."amount")
);
--> statement-breakpoint
ALTER TABLE "host_ledger_entries" ADD CONSTRAINT "host_ledger_entries_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_ledger_entries" ADD CONSTRAINT "host_ledger_entries_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_ledger_entries" ADD CONSTRAINT "host_ledger_entries_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_ledger_entries" ADD CONSTRAINT "host_ledger_entries_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_payout_accounts" ADD CONSTRAINT "host_payout_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_payout_accounts" ADD CONSTRAINT "host_payout_accounts_verified_by_id_users_id_fk" FOREIGN KEY ("verified_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_paid_by_id_users_id_fk" FOREIGN KEY ("paid_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "host_ledger_entries_host_idx" ON "host_ledger_entries" USING btree ("host_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "host_ledger_entries_once_per_payout" ON "host_ledger_entries" USING btree ("payout_id","kind") WHERE "host_ledger_entries"."payout_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "host_ledger_entries_one_fee" ON "host_ledger_entries" USING btree ("booking_id") WHERE "host_ledger_entries"."kind" = 'cancellation_fee';--> statement-breakpoint
CREATE INDEX "host_payout_accounts_status_idx" ON "host_payout_accounts" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "payouts_host_idx" ON "payouts" USING btree ("host_id","status");--> statement-breakpoint
CREATE INDEX "payouts_status_idx" ON "payouts" USING btree ("status","release_at");--> statement-breakpoint
CREATE INDEX "payouts_due_idx" ON "payouts" USING btree ("release_at") WHERE "payouts"."status" = 'scheduled';