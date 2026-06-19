-- CreateEnum
CREATE TYPE "RoleGlobal" AS ENUM ('USER', 'BETA', 'ADMIN');

-- AlterTable
ALTER TABLE "users" ADD COLUMN "role" "RoleGlobal" NOT NULL DEFAULT 'USER';
