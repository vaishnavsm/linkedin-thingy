-- CreateEnum
CREATE TYPE "UserTagKind" AS ENUM ('MANUAL', 'TEMPORARY');

-- AlterTable
ALTER TABLE "badge_mapping"
ADD COLUMN "followUpDueAt" TIMESTAMP(3),
ADD COLUMN "followUpLeadDays" INTEGER;

-- CreateTable
CREATE TABLE "user_tag" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "normalizedLabel" TEXT NOT NULL,
    "kind" "UserTagKind" NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "mappingId" TEXT NOT NULL,

    CONSTRAINT "user_tag_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_tag_mappingId_idx" ON "user_tag"("mappingId");

-- CreateIndex
CREATE INDEX "user_tag_mappingId_expiresAt_idx" ON "user_tag"("mappingId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "user_tag_mappingId_normalizedLabel_kind_key" ON "user_tag"("mappingId", "normalizedLabel", "kind");

-- AddForeignKey
ALTER TABLE "user_tag" ADD CONSTRAINT "user_tag_mappingId_fkey" FOREIGN KEY ("mappingId") REFERENCES "badge_mapping"("id") ON DELETE CASCADE ON UPDATE CASCADE;
