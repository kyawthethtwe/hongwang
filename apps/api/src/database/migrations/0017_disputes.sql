CREATE TABLE "disputes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "disputes_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1001 CACHE 1),
	"booking_id" uuid NOT NULL,
	"source" varchar(12) NOT NULL,
	"status" varchar(10) DEFAULT 'open' NOT NULL,
	"opened_by_id" uuid,
	"reason" varchar(20),
	"description" text,
	"photo_keys" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"stripe_dispute_id" text,
	"disputed_amount" integer,
	"decision" varchar(10),
	"refunded_nights" integer,
	"refunded_cleaning" boolean,
	"refund_amount" integer,
	"host_amount" integer,
	"note" text,
	"decided_by_id" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "disputes_number_unique" UNIQUE("number"),
	CONSTRAINT "disputes_stripe_dispute_id_unique" UNIQUE("stripe_dispute_id"),
	CONSTRAINT "disputes_source" CHECK ("disputes"."source" in ('guest', 'chargeback')),
	CONSTRAINT "disputes_status" CHECK ("disputes"."status" in ('open', 'decided')),
	CONSTRAINT "disputes_decision" CHECK ("disputes"."decision" is null or "disputes"."decision" in ('full', 'partial', 'none')),
	CONSTRAINT "disputes_decided" CHECK (("disputes"."status" = 'decided') = ("disputes"."decision" is not null))
);
--> statement-breakpoint
ALTER TABLE "host_ledger_entries" DROP CONSTRAINT "host_ledger_entries_kind";--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_opened_by_id_users_id_fk" FOREIGN KEY ("opened_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_decided_by_id_users_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "disputes_one_guest_report" ON "disputes" USING btree ("booking_id") WHERE "disputes"."source" = 'guest';--> statement-breakpoint
CREATE INDEX "disputes_booking_idx" ON "disputes" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "disputes_status_idx" ON "disputes" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "host_ledger_entries" ADD CONSTRAINT "host_ledger_entries_kind" CHECK ("host_ledger_entries"."kind" in ('stay_earning', 'stay_reversal', 'cancellation_fee', 'payout_sent', 'chargeback'));