-- AlterTable
ALTER TABLE `Workspace` ADD COLUMN `formKey` VARCHAR(64) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `Workspace_formKey_key` ON `Workspace`(`formKey`);

