DROP INDEX "resident_cards_user_region_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "resident_cards_user_region_unique" ON "resident_cards" USING btree ("user_id","region");