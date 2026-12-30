-- Folder moves are recorded in the activity log.
ALTER TYPE "ActivityAction" ADD VALUE IF NOT EXISTS 'CATEGORY_MOVED';
