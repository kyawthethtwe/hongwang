CREATE TABLE "rent_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"due_on" date NOT NULL,
	"amount" integer NOT NULL,
	"status" varchar(12) DEFAULT 'due' NOT NULL,
	"notice_sent_at" timestamp with time zone,
	"charge_tried_at" timestamp with time zone,
	"declined_at" timestamp with time zone,
	"demand_sent_at" timestamp with time zone,
	"reminder_sent_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"method" "payment_method",
	"last4" varchar(4),
	"autopaid" boolean DEFAULT false NOT NULL,
	"days_stayed" integer,
	"rent_owed" integer,
	"deposit_used" integer DEFAULT 0 NOT NULL,
	"still_owed" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rent_payments_status" CHECK ("rent_payments"."status" in ('due', 'paid', 'late', 'terminated', 'void')),
	CONSTRAINT "rent_payments_amounts" CHECK ("rent_payments"."amount" > 0 AND "rent_payments"."deposit_used" >= 0 AND "rent_payments"."seq" >= 1)
);
--> statement-breakpoint
ALTER TABLE "payouts" DROP CONSTRAINT "payouts_booking_id_unique";--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "rent_autopay" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "rent_card_pm" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "rent_card_brand" varchar(20);--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "rent_card_last4" varchar(4);--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "terminated_on" date;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "rent_payment_id" uuid;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "rent_payment_id" uuid;--> statement-breakpoint
ALTER TABLE "rent_payments" ADD CONSTRAINT "rent_payments_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rent_payments_booking_seq" ON "rent_payments" USING btree ("booking_id","seq");--> statement-breakpoint
CREATE INDEX "rent_payments_open_idx" ON "rent_payments" USING btree ("due_on") WHERE "rent_payments"."status" in ('due', 'late');--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_rent_payment_id_rent_payments_id_fk" FOREIGN KEY ("rent_payment_id") REFERENCES "public"."rent_payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_rent_payment_id_rent_payments_id_fk" FOREIGN KEY ("rent_payment_id") REFERENCES "public"."rent_payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payments_rent_idx" ON "payments" USING btree ("rent_payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payouts_one_per_booking" ON "payouts" USING btree ("booking_id") WHERE "payouts"."rent_payment_id" is null;--> statement-breakpoint
CREATE INDEX "payouts_booking_idx" ON "payouts" USING btree ("booking_id");--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_rent_payment_id_unique" UNIQUE("rent_payment_id");