CREATE TYPE "public"."stay_type" AS ENUM('nightly', 'monthly');--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "monthly_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "monthly_price" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "monthly_deposit_months" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "min_months" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "max_months" integer DEFAULT 12 NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "electricity_rate" integer DEFAULT 700 NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "water_rate" integer DEFAULT 2000 NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "stay_type" "stay_type" DEFAULT 'nightly' NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "months" integer;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "monthly_rent" integer;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "deposit" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "deposit_months" integer;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "electricity_rate" integer;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "water_rate" integer;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_monthly_valid" CHECK ("listings"."monthly_deposit_months" between 0 and 2 and "listings"."min_months" >= 1 and "listings"."max_months" between "listings"."min_months" and 12
        and "listings"."electricity_rate" >= 0 and "listings"."water_rate" >= 0 and (not "listings"."monthly_enabled" or "listings"."monthly_price" > 0));--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_monthly_terms" CHECK ("bookings"."stay_type" = 'nightly' or ("bookings"."months" >= 1 and "bookings"."monthly_rent" > 0 and "bookings"."deposit_months" is not null
        and "bookings"."electricity_rate" is not null and "bookings"."water_rate" is not null));