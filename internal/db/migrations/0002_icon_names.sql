-- Project icons become lucide icon names (kebab-case, 1-32 chars of a-z, 0-9, -).
-- Anything else (emoji, empty, free text) falls back to "folder".
UPDATE projects SET icon = 'folder'
WHERE icon = '' OR length(icon) > 32 OR icon GLOB '*[^a-z0-9-]*';
