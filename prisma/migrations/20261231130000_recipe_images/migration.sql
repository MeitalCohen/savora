-- Optional dish photo per recipe, stored in the database (already resized to JPEG by the app).
ALTER TABLE "Recipe" ADD COLUMN "imageMimeType" TEXT;
ALTER TABLE "Recipe" ADD COLUMN "imageData" BYTEA;
