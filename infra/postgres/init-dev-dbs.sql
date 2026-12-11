-- Crée la base de test utilisée par `pnpm -r test` (en plus de POSTGRES_DB=san_whatsapp_api).
SELECT 'CREATE DATABASE san_whatsapp_api_test OWNER san_wa'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'san_whatsapp_api_test')\gexec
