-- Only replace the retired default label. Keep uploaded logos and other editor settings.
UPDATE settings
SET data = json_set(data, '$.brand', 'WebAssembler')
WHERE id = 'design' AND hex(json_extract(data, '$.brand')) = '426C6F636B5369676E';
