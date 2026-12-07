DROP TRIGGER IF EXISTS user_security_version ON users;--> statement-breakpoint
DROP FUNCTION IF EXISTS advance_user_security_version();--> statement-breakpoint
DROP TABLE "oidc_objects" CASCADE;--> statement-breakpoint
DROP TABLE "oidc_clients" CASCADE;--> statement-breakpoint
DROP TABLE "oidc_keys" CASCADE;--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "security_version";
