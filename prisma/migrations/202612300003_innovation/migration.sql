-- CreateEnum
CREATE TYPE "IdeaStatus" AS ENUM ('DRAFT', 'PROPOSED', 'EVALUATION', 'CHANGES', 'APPROVED', 'POSTPONED', 'REJECTED', 'CONVERTED');

-- CreateEnum
CREATE TYPE "IdeaDecision" AS ENUM ('APPROVE', 'REJECT', 'CHANGES', 'POSTPONE');

-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('COMMERCIAL', 'INTERNAL', 'EXPERIMENTAL');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('PLANNING', 'DEVELOPMENT', 'TESTING', 'DEPLOYED', 'MAINTENANCE', 'PAUSED', 'RETIRED');

-- CreateEnum
CREATE TYPE "MetricSource" AS ENUM ('MANUAL', 'INTEGRATION');

-- CreateEnum
CREATE TYPE "SprintStatus" AS ENUM ('PLANNED', 'ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "BacklogKind" AS ENUM ('EPIC', 'STORY', 'FEATURE', 'TASK', 'BUG', 'IMPROVEMENT');

-- CreateEnum
CREATE TYPE "QualityKind" AS ENUM ('TEST', 'BUG', 'CHECK', 'INCIDENT', 'REQUEST', 'DEBT');

-- CreateEnum
CREATE TYPE "QualityStatus" AS ENUM ('OPEN', 'DOING', 'PASSED', 'FAILED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "DeploymentEnvironment" AS ENUM ('TEST', 'STAGING', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "DeploymentStatus" AS ENUM ('PLANNED', 'SUCCESS', 'FAILED', 'ROLLED_BACK');

-- CreateEnum
CREATE TYPE "AppArchitecture" AS ENUM ('CORPORATE', 'TECH_TOWER', 'OPERATIONS', 'LABORATORY', 'STORAGE', 'MODULAR');

-- CreateEnum
CREATE TYPE "InternalAppStatus" AS ENUM ('DRAFT', 'ACTIVE', 'DISABLED', 'RETIRED');

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "dedupeKey" TEXT;

-- CreateTable
CREATE TABLE "InnovationSettings" (
    "orgId" UUID NOT NULL,
    "criteria" JSONB NOT NULL,
    "approvals" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InnovationSettings_pkey" PRIMARY KEY ("orgId")
);

-- CreateTable
CREATE TABLE "InnovationIdea" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "brief" JSONB NOT NULL,
    "status" "IdeaStatus" NOT NULL DEFAULT 'DRAFT',
    "round" INTEGER NOT NULL DEFAULT 0,
    "criteria" JSONB,
    "approvals" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InnovationIdea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdeaAuthor" (
    "ideaId" UUID NOT NULL,
    "userId" UUID NOT NULL,

    CONSTRAINT "IdeaAuthor_pkey" PRIMARY KEY ("ideaId","userId")
);

-- CreateTable
CREATE TABLE "IdeaEvaluation" (
    "id" UUID NOT NULL,
    "ideaId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "scores" JSONB NOT NULL,
    "weightedScore" DECIMAL(4,2) NOT NULL,
    "comment" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdeaEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdeaVote" (
    "id" UUID NOT NULL,
    "ideaId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "decision" "IdeaDecision" NOT NULL,
    "comment" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdeaVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "ideaId" UUID,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "logoUrl" TEXT,
    "objectives" TEXT NOT NULL DEFAULT '',
    "scope" TEXT NOT NULL DEFAULT '',
    "audience" TEXT NOT NULL DEFAULT '',
    "type" "ProductType" NOT NULL,
    "internalUse" BOOLEAN NOT NULL DEFAULT false,
    "status" "ProductStatus" NOT NULL DEFAULT 'PLANNING',
    "startOn" DATE NOT NULL,
    "launchOn" DATE NOT NULL,
    "technology" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "repositories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "url" TEXT,
    "deployedOn" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductMember" (
    "productId" UUID NOT NULL,
    "userId" UUID NOT NULL,

    CONSTRAINT "ProductMember_pkey" PRIMARY KEY ("productId","userId")
);

-- CreateTable
CREATE TABLE "BusinessModel" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "BusinessModel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductBudget" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "recordedOn" DATE NOT NULL,
    "actual" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductBudget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductMetric" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "month" DATE NOT NULL,
    "source" "MetricSource" NOT NULL DEFAULT 'MANUAL',
    "currency" CHAR(3) NOT NULL,
    "registered" INTEGER,
    "active" INTEGER,
    "revenue" DECIMAL(16,2),
    "expense" DECIMAL(16,2),
    "recurring" DECIMAL(16,2),
    "custom" JSONB NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductMetric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductRoadmap" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "milestone" TEXT NOT NULL DEFAULT '',
    "startOn" DATE,
    "endOn" DATE,
    "assigneeId" UUID,
    "position" INTEGER NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductRoadmap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductColumn" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "terminal" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ProductColumn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sprint" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "startOn" DATE NOT NULL,
    "endOn" DATE NOT NULL,
    "capacity" INTEGER NOT NULL,
    "status" "SprintStatus" NOT NULL DEFAULT 'PLANNED',
    "review" TEXT NOT NULL DEFAULT '',
    "retrospective" TEXT NOT NULL DEFAULT '',
    "eventId" UUID,
    "completedPoints" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Sprint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SprintSnapshot" (
    "sprintId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "total" INTEGER NOT NULL,
    "remaining" INTEGER NOT NULL,

    CONSTRAINT "SprintSnapshot_pkey" PRIMARY KEY ("sprintId","day")
);

-- CreateTable
CREATE TABLE "DevelopmentTask" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "columnId" UUID NOT NULL,
    "sprintId" UUID,
    "parentId" UUID,
    "dependencies" UUID[] DEFAULT ARRAY[]::UUID[],
    "assigneeId" UUID,
    "missionId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "acceptance" TEXT NOT NULL DEFAULT '',
    "kind" "BacklogKind" NOT NULL,
    "priority" "Priority" NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 0,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "dueOn" DATE,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DevelopmentTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityRecord" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "assigneeId" UUID,
    "kind" "QualityKind" NOT NULL,
    "status" "QualityStatus" NOT NULL,
    "severity" "Priority" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "evidence" TEXT NOT NULL DEFAULT '',
    "dueOn" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QualityRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Release" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "version" TEXT NOT NULL,
    "releaseOn" DATE NOT NULL,
    "changes" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Release_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Deployment" (
    "id" UUID NOT NULL,
    "releaseId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "eventId" UUID,
    "environment" "DeploymentEnvironment" NOT NULL,
    "status" "DeploymentStatus" NOT NULL,
    "deployedOn" DATE NOT NULL,
    "productionUrl" TEXT,
    "testUrl" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Deployment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InternalApplication" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "productId" UUID,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "logoUrl" TEXT,
    "url" TEXT,
    "status" "InternalAppStatus" NOT NULL DEFAULT 'DRAFT',
    "roleKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "architecture" "AppArchitecture" NOT NULL DEFAULT 'CORPORATE',
    "showInCity" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InternalApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CityBuilding" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "slot" INTEGER NOT NULL,
    "positionX" DOUBLE PRECISION NOT NULL,
    "positionZ" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CityBuilding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InnovationResource" (
    "id" UUID NOT NULL,
    "ideaId" UUID,
    "productId" UUID,
    "documentId" UUID,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "url" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InnovationResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InnovationComment" (
    "id" UUID NOT NULL,
    "ideaId" UUID,
    "productId" UUID,
    "taskId" UUID,
    "authorId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InnovationComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InnovationIdea_orgId_status_idx" ON "InnovationIdea"("orgId", "status");

-- CreateIndex
CREATE INDEX "IdeaAuthor_userId_idx" ON "IdeaAuthor"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "IdeaEvaluation_ideaId_userId_round_key" ON "IdeaEvaluation"("ideaId", "userId", "round");

-- CreateIndex
CREATE UNIQUE INDEX "IdeaVote_ideaId_userId_round_key" ON "IdeaVote"("ideaId", "userId", "round");

-- CreateIndex
CREATE UNIQUE INDEX "Product_ideaId_key" ON "Product"("ideaId");

-- CreateIndex
CREATE INDEX "Product_orgId_status_type_idx" ON "Product"("orgId", "status", "type");

-- CreateIndex
CREATE INDEX "ProductMember_userId_idx" ON "ProductMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessModel_productId_name_key" ON "BusinessModel"("productId", "name");

-- CreateIndex
CREATE INDEX "ProductBudget_productId_recordedOn_idx" ON "ProductBudget"("productId", "recordedOn");

-- CreateIndex
CREATE INDEX "ProductMetric_month_idx" ON "ProductMetric"("month");

-- CreateIndex
CREATE UNIQUE INDEX "ProductMetric_productId_month_key" ON "ProductMetric"("productId", "month");

-- CreateIndex
CREATE INDEX "ProductRoadmap_productId_position_idx" ON "ProductRoadmap"("productId", "position");

-- CreateIndex
CREATE INDEX "ProductColumn_productId_position_idx" ON "ProductColumn"("productId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Sprint_eventId_key" ON "Sprint"("eventId");

-- CreateIndex
CREATE INDEX "Sprint_productId_startOn_idx" ON "Sprint"("productId", "startOn");

-- CreateIndex
CREATE UNIQUE INDEX "DevelopmentTask_missionId_key" ON "DevelopmentTask"("missionId");

-- CreateIndex
CREATE INDEX "DevelopmentTask_productId_columnId_idx" ON "DevelopmentTask"("productId", "columnId");

-- CreateIndex
CREATE INDEX "DevelopmentTask_sprintId_idx" ON "DevelopmentTask"("sprintId");

-- CreateIndex
CREATE INDEX "DevelopmentTask_assigneeId_dueOn_idx" ON "DevelopmentTask"("assigneeId", "dueOn");

-- CreateIndex
CREATE INDEX "QualityRecord_productId_kind_status_idx" ON "QualityRecord"("productId", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Release_productId_version_key" ON "Release"("productId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "Deployment_eventId_key" ON "Deployment"("eventId");

-- CreateIndex
CREATE INDEX "Deployment_releaseId_deployedOn_idx" ON "Deployment"("releaseId", "deployedOn");

-- CreateIndex
CREATE UNIQUE INDEX "InternalApplication_productId_key" ON "InternalApplication"("productId");

-- CreateIndex
CREATE INDEX "InternalApplication_orgId_status_sortOrder_idx" ON "InternalApplication"("orgId", "status", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CityBuilding_applicationId_key" ON "CityBuilding"("applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "CityBuilding_orgId_slot_key" ON "CityBuilding"("orgId", "slot");

-- CreateIndex
CREATE UNIQUE INDEX "InnovationResource_documentId_key" ON "InnovationResource"("documentId");

-- CreateIndex
CREATE INDEX "InnovationResource_ideaId_idx" ON "InnovationResource"("ideaId");

-- CreateIndex
CREATE INDEX "InnovationResource_productId_idx" ON "InnovationResource"("productId");

-- CreateIndex
CREATE INDEX "InnovationComment_ideaId_createdAt_idx" ON "InnovationComment"("ideaId", "createdAt");

-- CreateIndex
CREATE INDEX "InnovationComment_productId_createdAt_idx" ON "InnovationComment"("productId", "createdAt");

-- CreateIndex
CREATE INDEX "InnovationComment_taskId_createdAt_idx" ON "InnovationComment"("taskId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");

-- AddForeignKey
ALTER TABLE "InnovationSettings" ADD CONSTRAINT "InnovationSettings_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InnovationIdea" ADD CONSTRAINT "InnovationIdea_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InnovationIdea" ADD CONSTRAINT "InnovationIdea_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdeaAuthor" ADD CONSTRAINT "IdeaAuthor_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "InnovationIdea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdeaAuthor" ADD CONSTRAINT "IdeaAuthor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdeaEvaluation" ADD CONSTRAINT "IdeaEvaluation_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "InnovationIdea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdeaEvaluation" ADD CONSTRAINT "IdeaEvaluation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdeaVote" ADD CONSTRAINT "IdeaVote_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "InnovationIdea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdeaVote" ADD CONSTRAINT "IdeaVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "InnovationIdea"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductMember" ADD CONSTRAINT "ProductMember_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductMember" ADD CONSTRAINT "ProductMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessModel" ADD CONSTRAINT "BusinessModel_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductBudget" ADD CONSTRAINT "ProductBudget_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductMetric" ADD CONSTRAINT "ProductMetric_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductRoadmap" ADD CONSTRAINT "ProductRoadmap_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductRoadmap" ADD CONSTRAINT "ProductRoadmap_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductColumn" ADD CONSTRAINT "ProductColumn_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sprint" ADD CONSTRAINT "Sprint_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sprint" ADD CONSTRAINT "Sprint_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CalendarEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SprintSnapshot" ADD CONSTRAINT "SprintSnapshot_sprintId_fkey" FOREIGN KEY ("sprintId") REFERENCES "Sprint"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentTask" ADD CONSTRAINT "DevelopmentTask_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentTask" ADD CONSTRAINT "DevelopmentTask_columnId_fkey" FOREIGN KEY ("columnId") REFERENCES "ProductColumn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentTask" ADD CONSTRAINT "DevelopmentTask_sprintId_fkey" FOREIGN KEY ("sprintId") REFERENCES "Sprint"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentTask" ADD CONSTRAINT "DevelopmentTask_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "DevelopmentTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentTask" ADD CONSTRAINT "DevelopmentTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentTask" ADD CONSTRAINT "DevelopmentTask_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "Mission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityRecord" ADD CONSTRAINT "QualityRecord_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityRecord" ADD CONSTRAINT "QualityRecord_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deployment" ADD CONSTRAINT "Deployment_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deployment" ADD CONSTRAINT "Deployment_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deployment" ADD CONSTRAINT "Deployment_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CalendarEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalApplication" ADD CONSTRAINT "InternalApplication_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalApplication" ADD CONSTRAINT "InternalApplication_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalApplication" ADD CONSTRAINT "InternalApplication_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CityBuilding" ADD CONSTRAINT "CityBuilding_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CityBuilding" ADD CONSTRAINT "CityBuilding_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "InternalApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InnovationResource" ADD CONSTRAINT "InnovationResource_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "InnovationIdea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InnovationResource" ADD CONSTRAINT "InnovationResource_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InnovationResource" ADD CONSTRAINT "InnovationResource_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InnovationComment" ADD CONSTRAINT "InnovationComment_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "InnovationIdea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InnovationComment" ADD CONSTRAINT "InnovationComment_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InnovationComment" ADD CONSTRAINT "InnovationComment_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "DevelopmentTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InnovationComment" ADD CONSTRAINT "InnovationComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "InnovationResource" ADD CONSTRAINT "innovation_resource_parent" CHECK (num_nonnulls("ideaId", "productId") = 1);
ALTER TABLE "InnovationComment" ADD CONSTRAINT "innovation_comment_parent" CHECK (num_nonnulls("ideaId", "productId", "taskId") = 1);
ALTER TABLE "Product" ADD CONSTRAINT "innovation_product_schedule" CHECK ("launchOn" >= "startOn");
ALTER TABLE "Sprint" ADD CONSTRAINT "innovation_sprint_schedule" CHECK ("endOn" >= "startOn" AND "capacity" >= 0);
ALTER TABLE "DevelopmentTask" ADD CONSTRAINT "innovation_task_scores" CHECK ("points" >= 0 AND "progress" BETWEEN 0 AND 100);
ALTER TABLE "ProductMetric" ADD CONSTRAINT "innovation_metric_month_start" CHECK (EXTRACT(DAY FROM "month") = 1);

INSERT INTO "Permission" ("key", "updatedAt")
SELECT permission, CURRENT_TIMESTAMP FROM unnest(ARRAY[
  'innovation.read', 'innovation.ideas', 'innovation.vote', 'innovation.approve', 'innovation.develop',
  'innovation.budget', 'innovation.sprints', 'innovation.deploy', 'innovation.publish', 'innovation.finance'
]) AS permission ON CONFLICT DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionKey")
SELECT r."id", p."key" FROM "Role" r CROSS JOIN "Permission" p
WHERE r."key" = 'PARTNER' AND p."key" LIKE 'innovation.%' ON CONFLICT DO NOTHING;
