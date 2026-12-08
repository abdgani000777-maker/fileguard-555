-- AlterTable
ALTER TABLE "File" ADD COLUMN     "defaultCanDownload" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "defaultCanEdit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "defaultCanView" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sharedWithAllStudents" BOOLEAN NOT NULL DEFAULT false;
