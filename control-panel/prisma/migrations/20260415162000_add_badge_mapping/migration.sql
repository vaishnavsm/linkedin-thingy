-- CreateTable
CREATE TABLE "badge_mapping" (
    "id" TEXT NOT NULL,
    "linkedinUrl" TEXT NOT NULL,
    "normalizedLinkedinUrl" TEXT NOT NULL,
    "name" TEXT,
    "normalizedName" TEXT,
    "badgeLabels" TEXT[] NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "ownerId" TEXT NOT NULL,

    CONSTRAINT "badge_mapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "badge_mapping_ownerId_idx" ON "badge_mapping"("ownerId");

-- CreateIndex
CREATE INDEX "badge_mapping_ownerId_normalizedName_idx" ON "badge_mapping"("ownerId", "normalizedName");

-- CreateIndex
CREATE UNIQUE INDEX "badge_mapping_ownerId_normalizedLinkedinUrl_key" ON "badge_mapping"("ownerId", "normalizedLinkedinUrl");

-- AddForeignKey
ALTER TABLE "badge_mapping" ADD CONSTRAINT "badge_mapping_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
