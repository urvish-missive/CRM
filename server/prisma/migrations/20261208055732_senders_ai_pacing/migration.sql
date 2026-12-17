-- AlterTable
ALTER TABLE `Automation` ADD COLUMN `senderId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `Campaign` ADD COLUMN `sendIntervalSeconds` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `senderId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `EmailMessage` ADD COLUMN `scheduledFor` DATETIME(3) NULL,
    ADD COLUMN `senderId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `SenderAccount` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `label` VARCHAR(100) NOT NULL,
    `provider` VARCHAR(30) NOT NULL,
    `fromName` VARCHAR(100) NOT NULL,
    `fromEmail` VARCHAR(191) NOT NULL,
    `replyTo` VARCHAR(191) NULL,
    `host` VARCHAR(191) NOT NULL,
    `port` INTEGER NOT NULL,
    `secure` BOOLEAN NOT NULL DEFAULT false,
    `username` VARCHAR(191) NULL,
    `passwordEnc` TEXT NULL,
    `isDefault` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('UNVERIFIED', 'VERIFIED', 'FAILED') NOT NULL DEFAULT 'UNVERIFIED',
    `lastError` TEXT NULL,
    `verifiedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `SenderAccount_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `SenderAccount` ADD CONSTRAINT `SenderAccount_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Campaign` ADD CONSTRAINT `Campaign_senderId_fkey` FOREIGN KEY (`senderId`) REFERENCES `SenderAccount`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Automation` ADD CONSTRAINT `Automation_senderId_fkey` FOREIGN KEY (`senderId`) REFERENCES `SenderAccount`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmailMessage` ADD CONSTRAINT `EmailMessage_senderId_fkey` FOREIGN KEY (`senderId`) REFERENCES `SenderAccount`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
