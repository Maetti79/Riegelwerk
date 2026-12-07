-- Update the shipped wordmark only. Preserve custom branding and all other settings.
UPDATE settings
SET data = json_set(data, '$.brand', 'Riegelwerk')
WHERE id = 'design' AND json_extract(data, '$.brand') IN ('WebAssembler', 'WebA#');
