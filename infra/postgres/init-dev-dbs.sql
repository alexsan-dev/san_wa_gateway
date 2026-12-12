-- Create the automated test database used by `pnpm -r test` (alongside POSTGRES_DB=san_whatsapp_api).
SELECT 'CREATE DATABASE san_whatsapp_api_test OWNER san_wa'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'san_whatsapp_api_test')\gexec
