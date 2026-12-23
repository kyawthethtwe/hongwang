CREATE TABLE "deposit_settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"status" varchar(10) DEFAULT 'open' NOT NULL,
	"send_by" date NOT NULL,
	"respond_by" date,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sent_at" timestamp with time zone,
	"answer" varchar(10),
	"answered_at" timestamp with time zone,
	"kept" integer,
	"refunded" integer,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposit_settlements_booking_id_unique" UNIQUE("booking_id"),
	CONSTRAINT "deposit_settlements_status" CHECK ("deposit_settlements"."status" in ('open', 'proposed', 'disputed', 'settled')),
	CONSTRAINT "deposit_settlements_answer" CHECK ("deposit_settlements"."answer" is null or "deposit_settlements"."answer" in ('agreed', 'no_answer', 'disputed')),
	CONSTRAINT "deposit_settlements_settled" CHECK (("deposit_settlements"."status" = 'settled') = ("deposit_settlements"."settled_at" is not null and "deposit_settlements"."kept" is not null and "deposit_settlements"."refunded" is not null))
);
--> statement-breakpoint
CREATE TABLE "stay_extensions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"months" integer NOT NULL,
	"new_check_out" date NOT NULL,
	"status" varchar(10) DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stay_extensions_status" CHECK ("stay_extensions"."status" in ('pending', 'accepted', 'declined', 'expired', 'withdrawn')),
	CONSTRAINT "stay_extensions_months" CHECK ("stay_extensions"."months" >= 1)
);
--> statement-breakpoint
ALTER TABLE "disputes" DROP CONSTRAINT "disputes_source";--> statement-breakpoint
DROP INDEX "payouts_one_per_booking";--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "notice_given_on" date;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "deposit_settlement_id" uuid;--> statement-breakpoint
ALTER TABLE "deposit_settlements" ADD CONSTRAINT "deposit_settlements_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_extensions" ADD CONSTRAINT "stay_extensions_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deposit_settlements_open_idx" ON "deposit_settlements" USING btree ("status","send_by") WHERE "deposit_settlements"."status" <> 'settled';--> statement-breakpoint
CREATE UNIQUE INDEX "stay_extensions_one_pending" ON "stay_extensions" USING btree ("booking_id") WHERE "stay_extensions"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "stay_extensions_booking_idx" ON "stay_extensions" USING btree ("booking_id","created_at");--> statement-breakpoint
CREATE INDEX "stay_extensions_expiry_idx" ON "stay_extensions" USING btree ("expires_at") WHERE "stay_extensions"."status" = 'pending';--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_deposit_settlement_id_deposit_settlements_id_fk" FOREIGN KEY ("deposit_settlement_id") REFERENCES "public"."deposit_settlements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payouts_one_per_booking" ON "payouts" USING btree ("booking_id") WHERE "payouts"."rent_payment_id" is null and "payouts"."deposit_settlement_id" is null;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_deposit_settlement_id_unique" UNIQUE("deposit_settlement_id");--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_source" CHECK ("disputes"."source" in ('guest', 'chargeback', 'deposit'));