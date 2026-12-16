-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "audit_action" AS ENUM ('SESSION_LOGIN', 'CAPTAIN_CREATED', 'NAME_CHANGED', 'DELETION_REQUESTED', 'ADMIN_BANNED', 'ADMIN_UNBANNED', 'ADMIN_DELETED');

-- CreateEnum
CREATE TYPE "ClanRole" AS ENUM ('LEADER', 'OFFICER', 'MEMBER');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "wallet_address" VARCHAR(56) NOT NULL,
    "name" VARCHAR(24) NOT NULL,
    "is_banned" BOOLEAN NOT NULL DEFAULT false,
    "banned_at" TIMESTAMPTZ(3),
    "moderation_note" VARCHAR(500),
    "deletion_requested_at" TIMESTAMPTZ(3),
    "faucet_at" TIMESTAMPTZ(3),
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "wallet_address" VARCHAR(56),
    "wallet_verified_at" TIMESTAMPTZ(3),
    "user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_nonces" (
    "id" UUID NOT NULL,
    "nonce_hash" CHAR(64) NOT NULL,
    "session_id" UUID NOT NULL,
    "wallet_address" VARCHAR(56) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_nonces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit" (
    "id" BIGSERIAL NOT NULL,
    "user_id" UUID,
    "actor" VARCHAR(64) NOT NULL DEFAULT 'system',
    "action" "audit_action" NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clans" (
    "id" UUID NOT NULL,
    "name" VARCHAR(24) NOT NULL,
    "name_key" VARCHAR(24) NOT NULL,
    "tag" VARCHAR(5) NOT NULL,
    "description" VARCHAR(160) NOT NULL DEFAULT '',
    "flag" SMALLINT NOT NULL DEFAULT 0,
    "is_open" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clan_members" (
    "user_id" UUID NOT NULL,
    "clan_id" UUID NOT NULL,
    "role" "ClanRole" NOT NULL DEFAULT 'MEMBER',
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clan_members_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "game_profiles" (
    "user_id" UUID NOT NULL,
    "gold_earned" BIGINT NOT NULL DEFAULT 0,
    "island_level" SMALLINT NOT NULL DEFAULT 0,
    "voyages" INTEGER NOT NULL DEFAULT 0,
    "diamonds_week_no" INTEGER NOT NULL DEFAULT 0,
    "diamonds_week" INTEGER NOT NULL DEFAULT 0,
    "diamonds_total" BIGINT NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "game_profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "game_islands" (
    "user_id" UUID NOT NULL,
    "state" JSONB NOT NULL,
    "rev" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "game_islands_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "game_deposits" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "tx_hash" CHAR(64) NOT NULL,
    "from_address" VARCHAR(56) NOT NULL,
    "amount" VARCHAR(80) NOT NULL,
    "gold" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_deposits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_withdrawals" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "to_address" VARCHAR(56) NOT NULL,
    "gold" BIGINT NOT NULL,
    "amount" VARCHAR(80) NOT NULL,
    "fee_gold" BIGINT NOT NULL,
    "status" VARCHAR(12) NOT NULL,
    "tx_hash" CHAR(64),
    "note" VARCHAR(300),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "game_withdrawals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_wallet_address_key" ON "users"("wallet_address");

-- CreateIndex
CREATE INDEX "users_created_at_idx" ON "users"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_nonces_nonce_hash_key" ON "auth_nonces"("nonce_hash");

-- CreateIndex
CREATE INDEX "auth_nonces_expires_at_idx" ON "auth_nonces"("expires_at");

-- CreateIndex
CREATE INDEX "audit_user_id_idx" ON "audit"("user_id");

-- CreateIndex
CREATE INDEX "audit_action_created_at_idx" ON "audit"("action", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "clans_name_key_key" ON "clans"("name_key");

-- CreateIndex
CREATE UNIQUE INDEX "clans_tag_key" ON "clans"("tag");

-- CreateIndex
CREATE INDEX "clan_members_clan_id_role_idx" ON "clan_members"("clan_id", "role");

-- CreateIndex
CREATE INDEX "game_profiles_gold_earned_idx" ON "game_profiles"("gold_earned" DESC);

-- CreateIndex
CREATE INDEX "game_profiles_diamonds_week_no_diamonds_week_idx" ON "game_profiles"("diamonds_week_no", "diamonds_week" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "game_deposits_tx_hash_key" ON "game_deposits"("tx_hash");

-- CreateIndex
CREATE INDEX "game_deposits_user_id_created_at_idx" ON "game_deposits"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "game_withdrawals_tx_hash_key" ON "game_withdrawals"("tx_hash");

-- CreateIndex
CREATE INDEX "game_withdrawals_status_created_at_idx" ON "game_withdrawals"("status", "created_at");

-- CreateIndex
CREATE INDEX "game_withdrawals_user_id_created_at_idx" ON "game_withdrawals"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_nonces" ADD CONSTRAINT "auth_nonces_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clan_members" ADD CONSTRAINT "clan_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clan_members" ADD CONSTRAINT "clan_members_clan_id_fkey" FOREIGN KEY ("clan_id") REFERENCES "clans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_profiles" ADD CONSTRAINT "game_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_islands" ADD CONSTRAINT "game_islands_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_deposits" ADD CONSTRAINT "game_deposits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_withdrawals" ADD CONSTRAINT "game_withdrawals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------------------------------
-- Rules the API also checks, enforced by the database too.

-- Stellar accounts: a G… account or a C… contract (passkey smart account), base32 upper-case, 56 characters.
ALTER TABLE "users" ADD CONSTRAINT "users_wallet_address_stellar" CHECK ("wallet_address" ~ '^[GC][A-Z2-7]{55}$');
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_wallet_address_stellar" CHECK ("wallet_address" IS NULL OR "wallet_address" ~ '^[GC][A-Z2-7]{55}$');
ALTER TABLE "auth_nonces" ADD CONSTRAINT "auth_nonces_wallet_address_stellar" CHECK ("wallet_address" ~ '^[GC][A-Z2-7]{55}$');
ALTER TABLE "game_deposits" ADD CONSTRAINT "game_deposits_from_stellar" CHECK ("from_address" ~ '^[GC][A-Z2-7]{55}$');
ALTER TABLE "game_withdrawals" ADD CONSTRAINT "game_withdrawals_to_stellar" CHECK ("to_address" ~ '^[GC][A-Z2-7]{55}$');
ALTER TABLE "game_deposits" ADD CONSTRAINT "game_deposits_tx_hash_hex" CHECK ("tx_hash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "game_withdrawals" ADD CONSTRAINT "game_withdrawals_tx_hash_hex" CHECK ("tx_hash" IS NULL OR "tx_hash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "users" ADD CONSTRAINT "users_name_length" CHECK (char_length(btrim("name")) BETWEEN 3 AND 24);

ALTER TABLE "clans" ADD CONSTRAINT "clans_tag_format" CHECK ("tag" ~ '^[A-Z0-9]{3,5}$');
ALTER TABLE "clans" ADD CONSTRAINT "clans_name_key_lower" CHECK ("name_key" = lower("name"));
ALTER TABLE "clans" ADD CONSTRAINT "clans_name_length" CHECK (char_length("name") BETWEEN 3 AND 24);
ALTER TABLE "clans" ADD CONSTRAINT "clans_flag_range" CHECK ("flag" BETWEEN 0 AND 15);
ALTER TABLE "game_profiles" ADD CONSTRAINT "game_profiles_ranges" CHECK ("gold_earned" >= 0 AND "island_level" BETWEEN 0 AND 8 AND "voyages" >= 0);
ALTER TABLE "game_deposits" ADD CONSTRAINT "game_deposits_gold_positive" CHECK ("gold" > 0);
ALTER TABLE "game_withdrawals" ADD CONSTRAINT "game_withdrawals_amounts" CHECK ("gold" > 0 AND "fee_gold" >= 0);
ALTER TABLE "game_withdrawals" ADD CONSTRAINT "game_withdrawals_status" CHECK ("status" IN ('pending', 'review', 'sending', 'sent', 'failed', 'rejected'));

-- One leader per clan (the primary key already allows one clan per captain).
CREATE UNIQUE INDEX "clan_members_one_leader" ON "clan_members"("clan_id") WHERE "role" = 'LEADER';

-- A captain's Stellar account is their identity: it never changes.
CREATE FUNCTION "users_wallet_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."wallet_address" IS DISTINCT FROM OLD."wallet_address" THEN
    RAISE EXCEPTION 'wallet_address is immutable (user %)', OLD."id" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "users_wallet_immutable" BEFORE UPDATE ON "users"
  FOR EACH ROW EXECUTE FUNCTION "users_wallet_immutable"();

-- The audit trail is append-only for the application role.
CREATE FUNCTION "audit_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit is append-only' USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER "audit_append_only" BEFORE UPDATE OR DELETE ON "audit"
  FOR EACH ROW EXECUTE FUNCTION "audit_append_only"();
