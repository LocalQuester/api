CREATE TABLE "guestbook_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"spot" text NOT NULL,
	"text" text NOT NULL,
	"color" text NOT NULL,
	"angle" double precision NOT NULL,
	"radius" double precision NOT NULL,
	"height" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "guestbook_messages" ADD CONSTRAINT "guestbook_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guestbook_messages_spot_created_idx" ON "guestbook_messages" USING btree ("spot","created_at");--> statement-breakpoint
CREATE INDEX "guestbook_messages_created_idx" ON "guestbook_messages" USING btree ("created_at");