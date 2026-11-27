-- Extra renditions attached to a share token (per-shot photos, 6s video, GIF,
-- 8s slideshow). Each entry is { "<variant-id>": { "url": "...", "type": "..." } }.
ALTER TABLE photo_outputs ADD COLUMN IF NOT EXISTS variants JSONB DEFAULT '{}'::jsonb;
