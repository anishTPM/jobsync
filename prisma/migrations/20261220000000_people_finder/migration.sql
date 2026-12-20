-- Fork addition (Find a person): daily free-call counters and a result cache.

-- CreateTable
CREATE TABLE "PeopleFinderUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PeopleFinderUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeopleFinderCache" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "cacheKey" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PeopleFinderCache_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PeopleFinderUsage_userId_endpoint_day_key" ON "PeopleFinderUsage"("userId", "endpoint", "day");

-- CreateIndex
CREATE UNIQUE INDEX "PeopleFinderCache_userId_cacheKey_key" ON "PeopleFinderCache"("userId", "cacheKey");

-- AddForeignKey
ALTER TABLE "PeopleFinderUsage" ADD CONSTRAINT "PeopleFinderUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeopleFinderCache" ADD CONSTRAINT "PeopleFinderCache_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
