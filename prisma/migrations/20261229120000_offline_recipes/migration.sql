-- Profile preference for saving the recipe library on a device for offline reading.
ALTER TABLE "User" ADD COLUMN "offlineEnabled" BOOLEAN NOT NULL DEFAULT false;
