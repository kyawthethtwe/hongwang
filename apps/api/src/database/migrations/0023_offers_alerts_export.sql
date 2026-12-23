CREATE TABLE "data_exports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"status" varchar(10) DEFAULT 'preparing' NOT NULL,
	"file_key" text,
	"size" integer,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Rooms saved before price-drop alerts start from today's price.
ALTER TABLE "saved_listings" ADD COLUMN "saved_price" integer;--> statement-breakpoint
ALTER TABLE "saved_listings" ADD COLUMN "alert_price" integer;--> statement-breakpoint
UPDATE "saved_listings" s SET "saved_price" = l."base_price", "alert_price" = l."base_price" FROM "listings" l WHERE l."id" = s."listing_id";--> statement-breakpoint
ALTER TABLE "saved_listings" ALTER COLUMN "saved_price" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_listings" ALTER COLUMN "alert_price" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "offer_discount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "offer_nights_total" integer;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "offer_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "data_exports" ADD CONSTRAINT "data_exports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "data_exports_user_idx" ON "data_exports" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "data_exports_expiry_idx" ON "data_exports" USING btree ("expires_at") WHERE "data_exports"."file_key" is not null;